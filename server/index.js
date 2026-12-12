const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const crypto = require('node:crypto');
const { calcPoints, createComboMilestonePayload, normalizePin, shouldShowLeaderboardAfterQuestion, getEscapeLockProgress, isCurrentPhase, cachedPhaseAdvance, awardRoundFastestBonus } = require('./game-utils');
const { getInstanceId } = require('./build-info');
const { resolveCourtroomVotes, redactCourtroomReveal } = require('./courtroom-utils');
const { pickBotIdentities, chooseBotAnswer, chooseBotVote, MAX_ROOM_PLAYERS } = require('./bot-players');
const { normalizeReactionEmoji, canSendReaction } = require('./reaction-utils');

const app = express();
const START_PORT = Number(process.env.PORT || 3001);
let activePort = Number.isInteger(START_PORT) && START_PORT >= 1024 && START_PORT <= 65535 ? START_PORT : 3001;
// buildId identifies the source tree; instanceId is deliberately unique for every
// Node process. Two copies of the same build must never look like the same server.
const BUILD_ID = getInstanceId(path.resolve(__dirname, '..'));
const INSTANCE_ID = `${process.pid}-${crypto.randomBytes(12).toString('hex')}`;
app.use(cors());
app.use(compression());
app.use(express.json());
app.get('/api/health', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, service: 'PsychoQuiz', port: activePort, instanceId: INSTANCE_ID, buildId: BUILD_ID, launchToken: process.env.PQ_LAUNCH_TOKEN || null, pid: process.pid, time: Date.now() }));
app.get('/api/public-url', (_req, res) => {
  // Cloud deployments set PUBLIC_URL explicitly (Caddy domain, Render URL,
  // tunnel hostname). Render injects RENDER_EXTERNAL_URL on its own, so the QR
  // code keeps pointing at the right place with zero configuration.
  const configured = String(
    process.env.PUBLIC_URL ||
    process.env.PQ_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.RENDER_EXTERNAL_HOSTNAME ? 'https://' + process.env.RENDER_EXTERNAL_HOSTNAME : '')
  ).trim().replace(/\/$/, '');
  if (configured) return res.json({ url: configured });
  try {
    const fs = require('fs');
    const domain = fs.readFileSync(path.join(__dirname, '..', 'ngrok_domain.txt'), 'utf8').trim().replace(/^https?:\/\//, '');
    if (domain) return res.json({ url: 'https://' + domain });
  } catch {}
  res.json({ url: '' });
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] }, maxHttpBufferSize: 4 * 1024 * 1024 });

const clientDist = path.join(__dirname, '..', 'client', 'dist');
// The face model + wasm runtime are ~8MB compressed. Without a cache header a
// phone re-downloads them on every reload, which is what made the face effect
// fail on a cold join. Static media is safe to cache for a week.
const CACHEABLE_STATIC = /[\\/](mediapipe|models|audio|face-filter-reference|fx-collage)[\\/]|\.(?:wasm|task|mp3|webp|woff2?)$/i;
app.use(express.static(clientDist, {
  setHeaders(res, filePath) {
    if (CACHEABLE_STATIC.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=604800');
  },
}));

const sessions = new Map(); // token -> userId
const games = new Map(); // pin -> game

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const userId = sessions.get(token);
  if (!userId) return res.status(401).json({ error: 'לא מחובר' });
  const user = db.findUserById(userId);
  if (!user) return res.status(401).json({ error: 'משתמש לא נמצא' });
  req.user = user; req.token = token; next();
}
function optionalAuth(req, _res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const userId = sessions.get(token);
  if (userId) req.user = db.findUserById(userId) || null;
  next();
}

// Auth
app.post('/api/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 24);
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!name || !email || password.length < 4) return res.status(400).json({ error: 'שם, אימייל וסיסמה (לפחות 4 תווים) נדרשים.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'אימייל לא תקין.' });
    if (db.findUserByEmail(email)) return res.status(400).json({ error: 'האימייל כבר רשום.' });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = db.createUser({ name, email, passwordHash });
    const token = uuidv4(); sessions.set(token, user.id);
    res.json({ token, user });
  } catch (e) { res.status(500).json({ error: 'שגיאה בהרשמה.' }); }
});
app.post('/api/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const u = db.findUserByEmail(email);
    if (!u) return res.status(400).json({ error: 'אימייל או סיסמה שגויים.' });
    const ok = await bcrypt.compare(password, u.passwordHash);
    if (!ok) return res.status(400).json({ error: 'אימייל או סיסמה שגויים.' });
    const token = uuidv4(); sessions.set(token, u.id);
    res.json({ token, user: db.publicUser(u) });
  } catch { res.status(500).json({ error: 'שגיאה בהתחברות.' }); }
});
app.get('/api/me', auth, (req, res) => res.json({ user: db.publicUser(req.user) }));
app.post('/api/logout', auth, (req, res) => { sessions.delete(req.token); res.json({ ok: true }); });

// Quizzes
app.get('/api/quizzes', auth, (req, res) => res.json({ quizzes: db.listQuizzesByUser(req.user.id) }));
app.post('/api/quizzes', auth, (req, res) => {
  const { id, title, description, category, isPublic, questions } = req.body || {};
  const norm = normalizeQuiz(questions);
  if (!String(title||'').trim()) return res.status(400).json({ error: 'חסר שם לחידון.' });
  if (norm.length === 0) return res.status(400).json({ error: 'החידון ריק. הוסף לפחות שאלה אחת.' });
  const q = db.saveQuiz({ id: id || null, ownerId: req.user.id, title: String(title).trim().slice(0,80), description, category, isPublic: isPublic === true, questions: norm });
  res.json({ quiz: q });
});
app.delete('/api/quizzes/:id', auth, (req, res) => { res.json({ ok: db.deleteQuiz(req.params.id, req.user.id) }); });
app.post('/api/quizzes/:id/duplicate', auth, (req, res) => {
  const q = db.duplicateQuiz(req.params.id, req.user.id);
  if (!q) return res.status(404).json({ error: 'לא נמצא חידון.' });
  res.json({ quiz: q });
});
app.get('/api/history', auth, (req, res) => res.json({ history: db.listHistoryByUser(req.user.id) }));
app.get('/api/recommended', optionalAuth, (req, res) => res.json({ quizzes: db.recommendedQuizzes() }));

app.get(/^(?!\/api|\/socket\.io).*/, (req, res, next) => {
  const index = path.join(clientDist, 'index.html');
  res.sendFile(index, (err) => { if (err) next(); });
});

function makePin() {
  for (let i = 0; i < 20; i++) { const pin = String(Math.floor(100000 + Math.random() * 900000)); if (!games.has(pin)) return pin; }
  return String(Date.now()).slice(-6);
}
function sanitizeName(name) { return String(name || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 18) || 'שחקן'; }
function publicPlayers(game) {
  return Object.values(game.players).map(p => ({
    id: p.id, name: p.name, score: p.score, streak: p.streak, connected: !!p.connected, team: p.team || null, avatar: p.avatar || '🙂', lastPoints: p.lastPoints||0, isBot: !!p.isBot
  })).sort((a,b)=>b.score-a.score);
}
function teamScores(game) {
  const teams = {};
  for (const p of Object.values(game.players)) {
    const t = p.team || 'ללא קבוצה';
    teams[t] = (teams[t]||0) + p.score;
  }
  return Object.entries(teams).map(([name,score])=>({name,score})).sort((a,b)=>b.score-a.score);
}
function normalizeQuiz(questions) {
  const src = Array.isArray(questions) ? questions : [];
  return src.slice(0, 100).map((q, idx) => {
    const type = q?.type === 'courtroom' ? 'courtroom' : 'classic';
    if (type === 'courtroom') {
      return { type, text: String(q.text || '').slice(0, 220) || `שאלת משפט ${idx+1}`, options: [], timeLimit: Math.min(60, Math.max(8, Math.round(Number(q.timeLimit) || 20))), points: 0, explanation: '', imageUrl: '' };
    }
    const options = (Array.isArray(q.options) ? q.options : []).slice(0, 6).map((o, i) => ({
      text: String(o.text || '').slice(0, 140) || `תשובה ${i+1}`,
      color: o.color || ['#ff2d95','#00a8ff','#ffb800','#00c853','#a855f7','#ff6a00'][i] || '#fff',
      correct: !!o.correct,
    }));
    while (options.length < 2) options.push({ text: `תשובה ${options.length+1}`, color: ['#ff2d95','#00a8ff','#ffb800','#00c853'][options.length%4], correct: false });
    if (!options.some(o=>o.correct)) options[0].correct = true;
    // ensure single correct for classic mode simplicity
    let found=false; for(const o of options){ if(o.correct){ if(found) o.correct=false; found=true; } }
    return {
      type,
      text: String(q.text || '').slice(0, 220) || `שאלה ${idx+1}`,
      options,
      timeLimit: Math.min(120, Math.max(5, Math.round(Number(q.timeLimit) || 20))),
      points: [500,1000,2000].includes(Number(q.points)) ? Number(q.points) : 1000,
      explanation: String(q.explanation || '').slice(0, 300),
      imageUrl: String(q.imageUrl || '').slice(0, 500),
    };
  }).filter(q => q.text.trim());
}
function shuffle(arr){ const a=[...arr]; for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }
const FACE_PRESET_KEYS = [
  '01_wide_grin','02_round_oversized_eyes','03_puffed_lips','04_wide_cheek_smile','05_oversized_nose',
  '06_giant_forehead_narrow_chin','07_upturned_nose','08_long_nose_face','09_narrow_long_face','10_tall_forehead_surprised',
  '11_stretched_vertical_face','12_wide_lower_face','13_double_chin','14_long_open_mouth','15_wide_round_cheeks',
  '16_oversized_eyes_pout','17_flattened_smile','18_narrow_pout','19_inflated_lower_face','20_asymmetric_smile',
  '21_narrow_pointed_face','22_drooping_lower_face','23_elongated_open_mouth','24_asymmetric_eye_warp','25_oversized_jaw',
  '26_big_eyes_small_pout','27_extreme_wide_grin','28_compressed_brow_face','29_puffed_cheeks','30_spiral_face_warp',
];

function sanitizePhotoVariants(variants) {
  if (!variants || typeof variants !== 'object' || Array.isArray(variants)) return null;
  const valid = {};
  let totalBytes = 0;
  for (const key of FACE_PRESET_KEYS) {
    const value = variants[key];
    if (typeof value !== 'string' || !value.startsWith('data:image/webp;base64,')) continue;
    if (value.length > 110000) continue;
    if (totalBytes + value.length > 2_650_000) continue;
    valid[key] = value;
    totalBytes += value.length;
  }
  return Object.keys(valid).length >= 3 ? valid : null;
}

function sanitizeOriginalPortrait(value) {
  if (typeof value !== 'string' || !value.startsWith('data:image/jpeg;base64,')) return null;
  if (value.length > 140_000) return null;
  return value;
}

function chooseRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pickWinnerFaceVariants(players, sourcePlayers) {
  const usedStyles = new Set();
  return players.map((player, index) => {
    if (index > 2) return player;
    const source = sourcePlayers[player.id] || {};
    const variants = Object.entries(source.photoVariants || {}).filter(([, value]) => typeof value === 'string' && value.startsWith('data:image/webp'));
    if (source.photoConsent !== true || !source.avatarPhoto) return player;
    // Never label an unprocessed selfie as a face effect. If processing did not
    // produce a real warped image, keep the player's normal avatar on the podium.
    if (variants.length < 3) return player;
    const fresh = variants.filter(([style]) => !usedStyles.has(style));
    const [style, photo] = chooseRandom(fresh.length ? fresh : variants);
    usedStyles.add(style);
    return { ...player, originalPhoto: sanitizeOriginalPortrait(source.avatarPhoto), funnyPhoto: photo, funnyStyle: style };
  });
}
function currentQuestionPayload(game) {
  const q = game.quiz[game.currentIndex]; if (!q) return null;
  const escapeProgress = getEscapeLockProgress(game.quiz, game.currentIndex);
  return { index: game.currentIndex, total: game.quiz.length, ...escapeProgress, phaseId: game.phaseId || 0, type: q.type || 'classic', mode: game.mode, text: q.text, options: q.options.map(o => ({ text: o.text, color: o.color })), timeLimit: q.timeLimit||20, points: q.points||1000, startTime: game.questionStartTime, serverTime: Date.now(), imageUrl: q.imageUrl||'' };
}
function playerQuestionPayload(game, player, payload = currentQuestionPayload(game)) {
  if (!payload) return null;
  if (payload.type === 'courtroom') {
    return { index: payload.index, total: payload.total, lockIndex: payload.lockIndex, totalLocks: payload.totalLocks, phaseId: payload.phaseId, type: 'courtroom', mode: game.mode, text: payload.text, showQuestion: true, timeLimit: payload.timeLimit, points: 0, startTime: payload.startTime, serverTime: Date.now(), x2Active: false, players: Object.values(game.players).filter(candidate => candidate.connected && candidate.id !== player?.id).map(candidate => ({ id: candidate.id, name: candidate.name, avatar: candidate.avatar || '🙂' })) };
  }
  const showQuestion = game.showQuestionsOnDevices !== false;
  return {
    index: payload.index, total: payload.total, lockIndex: payload.lockIndex, totalLocks: payload.totalLocks, phaseId: payload.phaseId, type: payload.type || 'classic', mode: game.mode,
    text: showQuestion ? payload.text : '', showQuestion,
    // When the host disables participant-side questions, keep answer labels out
    // of the socket payload as well as hiding them in the UI.
    options: showQuestion ? payload.options : payload.options.map(option => ({ color: option.color })),
    timeLimit: payload.timeLimit, points: payload.points,
    startTime: payload.startTime, serverTime: Date.now(), imageUrl: showQuestion ? payload.imageUrl : '',
    x2Active: !!player?.x2Active,
  };
}
function emitLobby(game) { io.to(game.pin).emit('lobby_update', { pin: game.pin, players: publicPlayers(game), quizTitle: game.quizTitle, questionCount: game.quiz.length, mode: game.mode, teams: teamScores(game) }); }

function clearBotTimers(game) {
  if (!Array.isArray(game.botTimers)) { game.botTimers = []; return; }
  for (const timer of game.botTimers) clearTimeout(timer);
  game.botTimers = [];
}

function addBotTimer(game, delay, run) {
  if (!Array.isArray(game.botTimers)) game.botTimers = [];
  const timer = setTimeout(() => {
    game.botTimers = game.botTimers.filter(item => item !== timer);
    if (games.get(game.pin) !== game) return;
    try { run(); } catch {}
  }, Math.max(350, delay));
  timer.unref?.();
  game.botTimers.push(timer);
}

function emitAnswerCount(game) {
  if (!game.hostSocketId) return;
  io.to(game.hostSocketId).emit('answer_count', {
    count: Object.keys(game.answers || {}).length,
    total: Object.values(game.players).filter(player => player.connected).length,
  });
}

function emitCourtVoteCount(game) {
  if (!game.hostSocketId) return;
  const connected = Object.values(game.players).filter(player => player.connected);
  const eligible = connected.filter(player => connected.some(other => other.id !== player.id)).length;
  io.to(game.hostSocketId).emit('court_vote_count', { count: Object.keys(game.courtVotes || {}).length, total: eligible });
}

function maybeFinishCourtroomEarly(game) {
  const connected = Object.values(game.players).filter(player => player.connected);
  const eligible = connected.filter(player => connected.some(other => other.id !== player.id)).length;
  const votes = Object.keys(game.courtVotes || {}).length;
  if (eligible > 0 && votes >= eligible) {
    clearTimeout(game.timer);
    game.timer = setTimeout(() => finishCourtroomQuestion(game), 350);
    game.timer.unref?.();
  }
}

// Shared by real sockets and virtual players so both follow identical rules.
function submitCourtVote(game, voter, target) {
  if (!game || game.status !== 'question' || game.quiz[game.currentIndex]?.type !== 'courtroom') {
    return { ok: false, reason: 'question_closed' };
  }
  if (!voter || !voter.connected) return { ok: false, reason: 'player_missing' };
  if (game.courtVotes?.[voter.id]) {
    const priorTarget = game.players[game.courtVotes[voter.id]];
    return { ok: false, reason: 'already_voted', locked: true, targetName: priorTarget?.name || '' };
  }
  if (!target || !target.connected || target.id === voter.id) return { ok: false, reason: 'invalid_target' };
  game.courtVotes = game.courtVotes || {};
  game.courtVotes[voter.id] = target.id;
  emitCourtVoteCount(game);
  maybeFinishCourtroomEarly(game);
  return { ok: true, accepted: true, targetName: target.name };
}

// Schedule one answer (or court vote) per virtual player for the current
// question. Timers are cleared on every phase change, so a stale bot can never
// answer a question that has already ended.
function scheduleBotAnswers(game) {
  clearBotTimers(game);
  const questionIndex = game.currentIndex;
  const phaseId = game.phaseId || 0;
  const question = game.quiz[questionIndex];
  if (!question) return;
  const bots = Object.values(game.players).filter(player => player.isBot && player.connected);
  if (!bots.length) return;

  if (question.type === 'courtroom') {
    for (const bot of bots) {
      addBotTimer(game, 1100 + Math.random() * 3100, () => {
        if (!game.players[bot.id] || game.status !== 'question' || game.currentIndex !== questionIndex || (game.phaseId || 0) !== phaseId) return;
        if (game.courtVotes?.[bot.id]) return;
        const target = chooseBotVote(game.players, bot.id);
        if (!target) return;
        submitCourtVote(game, bot, target);
      });
    }
    return;
  }

  const correctIndex = question.options.findIndex(option => option.correct);
  const limitMs = (Number(question.timeLimit) || 20) * 1000;
  for (const bot of bots) {
    const skill = Number.isFinite(bot.botSkill) ? bot.botSkill : 0.68;
    const choice = chooseBotAnswer(correctIndex, question.options.length, skill);
    // Spread answers across the whole timer. A few bots deliberately answer in
    // the final seconds, which makes the host timer and last-second moments
    // feel like a real room instead of a burst of instant clicks.
    const fraction = Math.random() < 0.18
      ? 0.82 + Math.random() * 0.12
      : 0.12 + Math.random() * 0.7;
    const delay = Math.min(limitMs - 900, 700 + fraction * (limitMs - 1400));
    addBotTimer(game, delay, () => {
      if (!game.players[bot.id] || game.status !== 'question' || game.currentIndex !== questionIndex || (game.phaseId || 0) !== phaseId) return;
      if (game.answers[bot.id]) return;
      const responseMs = Math.max(250, Math.min(limitMs, Date.now() - game.questionStartTime));
      game.answers[bot.id] = { choice, responseMs };
      emitAnswerCount(game);
      maybeFinishEarly(game);
    });
  }
}


function playerAnswerResultPayload(game, playerId, result) {
  const q = game.quiz[game.currentIndex] || {};
  const showQuestion = game.showQuestionsOnDevices !== false;
  const correctIndex = game.lastReveal?.correctIndex ?? q.options?.findIndex(option => option.correct) ?? -1;
  const options = (q.options || []).map(option => showQuestion
    ? ({ text: option.text, color: option.color })
    : ({ color: option.color }));
  return {
    ...result,
    correctIndex,
    correctAnswerText: showQuestion ? (q.options?.[correctIndex]?.text || '') : '',
    question: {
      index: game.currentIndex,
      total: game.quiz.length,
      ...getEscapeLockProgress(game.quiz, game.currentIndex),
      mode: game.mode,
      type: q.type || 'classic',
      text: showQuestion ? (q.text || '') : '',
      showQuestion,
      options,
      imageUrl: showQuestion ? (q.imageUrl || '') : '',
    },
    explanation: showQuestion ? (q.explanation || '') : '',
  };
}

function finishQuestion(game) {
  if (game.status !== 'question') return;
  if (game.quiz[game.currentIndex]?.type === 'courtroom') return finishCourtroomQuestion(game);
  clearTimeout(game.timer);
  clearBotTimers(game);
  game.status = 'reveal';
  game.phaseId = (game.phaseId || 0) + 1;
  const q = game.quiz[game.currentIndex];
  const correctIndex = q.options.findIndex(o => o.correct);
  const counts = q.options.map((_, i) => Object.values(game.answers).filter(a => a.choice === i).length);
  const playerResults = {};
  for (const [pid, ans] of Object.entries(game.answers)) {
    const p = game.players[pid]; if (!p) continue;
    const pendingBonusAtQuestionStart = !!p.pendingBonus;
    const correct = ans.choice === correctIndex;
    const x2 = !!p.x2Active;
    const basePoints = calcPoints(correct, ans.responseMs, (q.timeLimit || 20) * 1000, q.points || 1000);
    const points = correct && x2 ? basePoints * 2 : basePoints;
    p.x2Active = false;
    if (correct) { p.score += points; p.streak = (p.streak||0) + 1; } else { p.streak = 0; }
    p.lastPoints = points; p.lastCorrect = correct; p.lastAnswer = ans.choice;
    p.correctCount = (p.correctCount||0) + (correct?1:0);
    p.totalAnswered = (p.totalAnswered||0) + 1;
    p.totalResponseMs = (p.totalResponseMs||0) + ans.responseMs;
    playerResults[pid] = { correct, points, basePoints, x2Used: correct && x2, x2Lost: !correct && x2, total: p.score, streak: p.streak, choice: ans.choice, responseMs: ans.responseMs };

    // Every six-answer milestone automatically grants double points on the next
    // question - no approval needed. The X2 effect is announced on screen.
    const opensNewBonus = correct && p.streak > 0 && p.streak % 6 === 0 && game.currentIndex + 1 < game.quiz.length;
    if (opensNewBonus) {
      playerResults[pid].unlockedX2 = true;
      p.x2Active = true;
      p.pendingBonus = null;
      const payload = createComboMilestonePayload(p, points, { questionNumber: game.currentIndex + 1, phaseId: game.phaseId });
      if (p.socketId) io.to(p.socketId).emit('bonus_state', payload);
      io.to(game.pin).emit('combo_milestone', payload);
    } else if (pendingBonusAtQuestionStart && p.pendingBonus) {
      p.pendingBonus = null;
      if (p.socketId) io.to(p.socketId).emit('bonus_state', { x2Active: false, expired: true });
    }
  }
  for (const p of Object.values(game.players)) {
    if (!playerResults[p.id]) {
      const x2Lost = !!p.x2Active;
      const bonusExpired = !!p.pendingBonus;
      p.pendingBonus = null;
      if (bonusExpired && p.socketId) io.to(p.socketId).emit('bonus_state', { x2Active: false, expired: true });
      p.streak = 0; p.x2Active = false; p.lastPoints = 0; p.lastCorrect = false; p.lastAnswer = null;
      p.totalAnswered = (p.totalAnswered||0) + 1;
      playerResults[p.id] = { correct: false, points: 0, total: p.score, streak: 0, choice: null, x2Lost, responseMs: null };
    }
  }
  const ranked = publicPlayers(game);
  const rankNow = Object.fromEntries(ranked.map((p, i) => [p.id, i + 1]));
  for (const [pid, r] of Object.entries(playerResults)) {
    r.rank = rankNow[pid] || null;
    r.rankChange = (game.ranksBefore && game.ranksBefore[pid]) ? (game.ranksBefore[pid] - (rankNow[pid] || 0)) : 0;
  }
  // fastest correct answerer for this round (for the every-3 "fastest of round" moment)
  let fastest = null;
  for (const [pid, ans] of Object.entries(game.answers)) {
    const res = playerResults[pid];
    const p = game.players[pid];
    if (!p || !res || !res.correct) continue;
    if (!fastest || ans.responseMs < fastest.ms) fastest = { id: pid, name: p.name, ms: ans.responseMs, points: res.points };
  }
  game.lastReveal = { correctIndex, counts, playerResults, fastest, phaseId: game.phaseId };
  // Keep the fastest correct response across the current three-question round.
  // The board reports the quickest correct answer from the full round, not only
  // from the final question in that block.
  for (const [pid, ans] of Object.entries(game.answers)) {
    const result = playerResults[pid];
    const player = game.players[pid];
    if (!player || !result?.correct) continue;
    if (!game.roundFastest || ans.responseMs < game.roundFastest.ms) {
      game.roundFastest = {
        id: pid, name: player.name, ms: ans.responseMs, points: result.points,
        questionNumber: game.currentIndex + 1,
      };
    }
  }
  if (game.hostSocketId) io.to(game.hostSocketId).emit('question_reveal', {
    question: { ...currentQuestionPayload(game), options: q.options },
    correctIndex, counts, players: publicPlayers(game), playerResults, teams: teamScores(game), explanation: q.explanation || '', fastest, phaseId: game.phaseId,
  });
  for (const [pid, res] of Object.entries(playerResults)) {
    const p = game.players[pid];
    if (p && p.socketId) io.to(p.socketId).emit('answer_result', playerAnswerResultPayload(game, pid, res));
  }
  // Mid-game webcam/3D surprises are intentionally disabled. Processed portraits
  // are reserved for the end-of-game podium so the live question flow stays smooth.
}


function finishCourtroomQuestion(game) {
  if (game.status !== 'question') return;
  clearTimeout(game.timer);
  clearBotTimers(game);
  game.status = 'courtroom_reveal';
  game.phaseId = (game.phaseId || 0) + 1;

  const verdict = resolveCourtroomVotes(game.courtVotes || {}, game.players, Math.random);
  const targetId = verdict.targetId;
  const target = targetId ? game.players[targetId] : null;
  // How hard the crowd came down on the accused decides how strong the warp is:
  // a lone accusation gets a light squash, a near-unanimous vote the full melt.
  const voteShare = verdict.totalVotes > 0 ? verdict.votes / verdict.totalVotes : 0;
  const accusationLevel = !verdict.totalVotes
    ? 0
    : Math.max(1, Math.min(5, Math.round((voteShare * 4) + (verdict.tie ? 0 : 1))));

  let photo = null;
  let funnyPhoto = null;
  let funnyStyle = null;
  if (target?.photoConsent === true && target.avatarPhoto) {
    const variants = Object.entries(target.photoVariants || {}).filter(([, value]) => typeof value === 'string' && value.startsWith('data:image/webp;base64,'));
    if (variants.length) {
      photo = target.avatarPhoto;
      // Deterministic severity: the same accusation strength always shows the
      // same warp for that participant, and more votes pick a stronger variant.
      [funnyStyle, funnyPhoto] = variants[Math.min(variants.length - 1, Math.max(0, accusationLevel - 1))];
    } else {
      // The meme variants may still be cooking on a slow phone. Show the
      // consented portrait anyway so the client can warp it with CSS instead
      // of falling back to a plain emoji.
      photo = sanitizeOriginalPortrait(target.avatarPhoto);
    }
  }

  const result = {
    question: game.quiz[game.currentIndex]?.text || '',
    targetId,
    targetName: target?.name || null,
    targetAvatar: target?.avatar || '🦆',
    votes: verdict.votes,
    totalVotes: verdict.totalVotes,
    tie: verdict.tie,
    noVotes: verdict.noVotes,
    photo,
    funnyPhoto,
    funnyStyle,
    hasPhotoConsent: !!(target?.photoConsent === true && photo && funnyPhoto),
    accusationLevel,
    voteShare,
    voteCount: verdict.votes,
    phaseId: game.phaseId,
    questionNumber: game.currentIndex + 1,
    totalQuestions: game.quiz.length,
  };
  // Send the opt-in portraits once for the live reveal, then keep only a
  // redacted snapshot in room state. Reconnecting clients see the safe avatar
  // fallback rather than retaining/replaying personal photos from server memory.
  io.to(game.pin).emit('courtroom_show', result);
  game.courtroomReveal = redactCourtroomReveal(result);
  // Courtroom votes are a comedy interlude: they never change points,
  // streaks, answer totals, team scores, or speed bonuses.
}

function startQuestion(game) {
  clearTimeout(game.timer);
  game.ranksBefore = Object.fromEntries(publicPlayers(game).map((p, i) => [p.id, i + 1]));
  if (game.currentIndex % 3 === 0 || !game.roundRanksBefore) {
    game.roundRanksBefore = { ...game.ranksBefore };
    game.roundScoresBefore = Object.fromEntries(publicPlayers(game).map(p => [p.id, p.score]));
    game.roundStartQuestion = game.currentIndex + 1;
  }
  game.status = 'question';
  game.phaseId = (game.phaseId || 0) + 1;
  game.answers = {};
  // Every question starts with a clean vote/reveal state. Without this reset,
  // votes from an earlier courtroom question could lock a later one.
  game.courtVotes = {};
  game.courtroomReveal = null;
  game.questionStartTime = Date.now();
  const payload = currentQuestionPayload(game);
  if (!payload) return endGame(game);
  const questionsLeft = game.quiz.length - game.currentIndex; // includes current
  const finalPhase = [10, 5, 1].includes(questionsLeft) ? { questionsLeft, questionNumber: game.currentIndex + 1, total: game.quiz.length } : null;
  if (game.hostSocketId) io.to(game.hostSocketId).emit('question_show', { ...payload, playersCount: Object.values(game.players).filter(p=>p.connected).length, mode: game.mode, finalPhase });
  for (const p of Object.values(game.players)) {
    if (p.socketId) io.to(p.socketId).emit('question_show_player', { ...playerQuestionPayload(game, p, payload), finalPhase });
  }
  if (finalPhase) io.to(game.pin).emit('final_phase', finalPhase);
  game.timer = setTimeout(() => finishQuestion(game), (payload.timeLimit * 1000) + 700);
  scheduleBotAnswers(game);
}

function endGame(game) {
  clearTimeout(game.timer);
  clearBotTimers(game);
  game.status = 'podium';
  game.phaseId = (game.phaseId || 0) + 1;
  // The final round may end without a leaderboard, so pay its speed bonus here.
  awardRoundFastestBonus(game.players, game.roundFastest);
  for (const player of Object.values(game.players)) { player.pendingBonus = null; player.x2Active = false; }
  const ranked = publicPlayers(game);
  // Only the top three receive one already-processed, random funny portrait. The original portrait is included only for an opted-in reveal; variant maps stay server-side.
  const players = pickWinnerFaceVariants(ranked, game.players);
  game.finalPlayers = players;
  // Keep source portraits only long enough for the duck-reveal animation and
  // short reconnects. The finished funny portraits remain available for the podium.
  const sourcePortraitCleanup = setTimeout(() => {
    if (games.get(game.pin) === game && Array.isArray(game.finalPlayers)) {
      game.finalPlayers = game.finalPlayers.map(({ originalPhoto, ...player }) => player);
    }
  }, 60 * 1000);
  sourcePortraitCleanup.unref?.();
  const podiumIds = new Set(players.slice(0, 3).filter(p => p.funnyPhoto).map(p => p.id));
  // Players outside the podium still receive their own processed surprise privately;
  // the room broadcast remains small and contains only the three podium portraits.
  for (const player of Object.values(game.players)) {
    if (podiumIds.has(player.id) || !player.socketId || player.photoConsent !== true || !player.photoVariants) continue;
    const choices = Object.entries(player.photoVariants).filter(([, value]) => typeof value === 'string' && value.startsWith('data:image/webp'));
    if (!choices.length) continue;
    const [style, photo] = chooseRandom(choices);
    io.to(player.socketId).emit('player_final_face', { name: player.name, style, photo, originalPhoto: sanitizeOriginalPortrait(player.avatarPhoto) });
  }
  io.to(game.pin).emit('podium_show', { players, quizTitle: game.quizTitle, teams: teamScores(game), mode: game.mode });
  // Temporary processed images are discarded immediately after the one-time reveal payload is emitted.
  for (const p of Object.values(game.players)) { delete p.photoVariants; delete p.avatarPhoto; }
  clearTimeout(game.cleanupTimer);
  game.cleanupTimer = setTimeout(() => {
    if (games.get(game.pin) === game && game.status === 'podium') games.delete(game.pin);
  }, 20 * 60 * 1000);
  game.cleanupTimer.unref?.();
  // save history
  try {
    if (game.ownerId) {
      db.addHistory({ ownerId: game.ownerId, quizTitle: game.quizTitle, mode: game.mode, playerCount: players.length, topPlayers: players.slice(0,3).map(p=>({name:p.name,score:p.score})) });
      if (game.quizId) db.incPlays(game.quizId);
    }
  } catch {}
}

function maybeFinishEarly(game) {
  const connected = Object.values(game.players).filter(p=>p.connected);
  const isCourtroom = game.quiz[game.currentIndex]?.type === 'courtroom';
  const answered = Object.keys(isCourtroom ? (game.courtVotes || {}) : game.answers).length;
  const eligible = isCourtroom ? connected.filter(player => connected.some(other => other.id !== player.id)).length : connected.length;
  if (eligible > 0 && answered >= eligible) {
    clearTimeout(game.timer);
    game.timer = setTimeout(() => finishQuestion(game), 600);
  }
}

io.on('connection', (socket) => {
  const onHostCreate = ({ quiz, title, quizTitle, options, mode, randomize, randomizeAnswers, lateJoin, ownerId, quizId, hostToken, probeToken, showQuestionsOnDevices } = {}) => {
    try {
      const opts = options || { mode, randomize, randomizeAnswers, lateJoin, ownerId, showQuestionsOnDevices };
      const normalized = normalizeQuiz(quiz);
      if (normalized.length === 0) return socket.emit('error_msg', { message: 'החידון ריק. הוסף לפחות שאלה אחת.' });
      const mode2 = ['classic','team','escape','fast'].includes(opts?.mode) ? opts.mode : 'classic';
      let finalQuiz = normalized;
      if (opts?.randomize) finalQuiz = shuffle(finalQuiz);
      if (opts?.randomizeAnswers) {
        finalQuiz = finalQuiz.map(question => ({ ...question, options: shuffle(question.options) }));
      }
      const pin = makePin();
      const game = {
        pin, hostSocketId: socket.id, hostToken: hostToken || null, probeToken: typeof probeToken === 'string' ? probeToken : null, hostGraceTimer: null,
        quizTitle: String(title || quizTitle || 'PsychoQuiz').slice(0, 60),
        quiz: finalQuiz, players: {}, status: 'lobby', currentIndex: -1, answers: {}, questionStartTime: null, timer: null, phaseId: 0, roundFastest: null, roundStartQuestion: 1, roundRanksBefore: null, lastAdvance: null,
        mode: mode2, lateJoin: !!opts?.lateJoin, teamCount: Math.min(6, Math.max(2, Number(opts?.teamCount)||2)),
        showQuestionsOnDevices: (opts?.showQuestionsOnDevices ?? showQuestionsOnDevices) !== false,
        courtVotes: {}, courtroomReveal: null, botTimers: [],
        randomizeAnswers: !!opts?.randomizeAnswers,
        ownerId: opts?.ownerId || null, quizId: quizId || null,
      };
      games.set(pin, game);
      socket.join(pin);
      socket.data.pin = pin; socket.data.role = 'host';
      socket.emit('host_created', { pin, quizTitle: game.quizTitle, questionCount: game.quiz.length, mode: game.mode, serverInstanceId: INSTANCE_ID });
      emitLobby(game);
    } catch (e) { socket.emit('error_msg', { message: 'שגיאה ביצירת המשחק.' }); }
  };
  socket.on('host_create', onHostCreate);
  socket.on('create_game', onHostCreate);

  // Demo helper: create players that answer and vote on their own. Bots are
  // intentionally lobby-only so a running room can never change under players.
  socket.on('host_add_bots', ({ count, demo } = {}, acknowledge) => {
    const reply = (payload) => { if (typeof acknowledge === 'function') acknowledge(payload); };
    const game = games.get(socket.data.pin);
    if (!game || game.hostSocketId !== socket.id) return reply({ ok: false, reason: 'not_host' });
    if (game.status !== 'lobby') return reply({ ok: false, reason: 'already_started' });
    const existing = Object.values(game.players);
    const requested = Math.max(1, Math.min(8, Number(count) || 4));
    const room = Math.max(0, MAX_ROOM_PLAYERS - existing.length);
    const addCount = Math.min(requested, room);
    if (!addCount) return reply({ ok: false, reason: 'room_full' });

    const teamNames = ['קבוצה אדומה','קבוצה כחולה','קבוצה ירוקה','קבוצה צהובה','קבוצה סגולה','קבוצה כתומה'];
    const identities = pickBotIdentities(existing.map(player => player.name), addCount);
    const created = [];
    for (const identity of identities) {
      const id = uuidv4();
      const playerIndex = Object.keys(game.players).length;
      const team = game.mode === 'team' ? teamNames[playerIndex % game.teamCount] : null;
      const skill = [0.86, 0.78, 0.72, 0.64, 0.58][playerIndex % 5];
      const player = {
        id, socketId: null, name: identity.name, score: 0, streak: 0, connected: true,
        lastPoints: 0, lastCorrect: false, correctCount: 0, totalAnswered: 0, totalResponseMs: 0,
        team, photoConsent: false, avatar: identity.avatar, isBot: true, botSkill: skill,
      };
      game.players[id] = player;
      created.push(player);
    }

    // The automatic demo starts two bots close to combo milestones so the host
    // can hear the event track and see COMBO x6 / LEGENDARY without waiting for
    // a ten-question quiz. Manual bot additions start clean.
    if (demo === true && created.length) {
      created[0].streak = 5;
      created[0].botSkill = 1;
    }
    if (demo === true && created.length > 1) {
      created[1].streak = 9;
      created[1].botSkill = 1;
    }

    emitLobby(game);
    reply({ ok: true, added: created.length, bots: created.map(player => ({ id: player.id, name: player.name, avatar: player.avatar })) });
  });

  // Lightweight live reactions: players can hype the room without changing
  // scores or game state. The server validates room membership and throttles
  // each socket so a single phone cannot flood the host display.
  socket.on('player_reaction', (payload = {}) => {
    // Ignore malformed client payloads instead of letting destructuring a null
    // value throw inside the Socket.IO event callback.
    const { emoji } = payload && typeof payload === 'object' ? payload : {};
    const { pin, role, playerId } = socket.data || {};
    if (role !== 'player' || !pin || !playerId) return;
    const game = games.get(pin);
    if (!game || !game.hostSocketId) return;
    const player = game.players[playerId];
    if (!player || player.socketId !== socket.id || player.connected === false || player.isBot) return;
    const reaction = normalizeReactionEmoji(emoji);
    const now = Date.now();
    if (!reaction || !canSendReaction(socket.data.lastReactionAt, now)) return;
    socket.data.lastReactionAt = now;
    io.to(game.hostSocketId).emit('player_reaction', {
      id: uuidv4(), emoji: reaction, name: String(player.name || 'שחקן').slice(0, 24), playerId, at: now,
    });
  });

  // Used only by the launcher's local-to-public Socket.IO canary test.
  // The random token is generated locally and is never exposed in normal rooms.
  socket.on('diagnostic_cleanup', ({ pin, probeToken } = {}, acknowledge) => {
    const cleanPin = normalizePin(pin);
    const game = games.get(cleanPin);
    const ok = !!game && !!probeToken && game.probeToken === probeToken && game.hostSocketId === socket.id;
    if (ok) {
      clearTimeout(game.timer);
      clearTimeout(game.hostGraceTimer);
      games.delete(cleanPin);
      socket.leave(cleanPin);
      socket.data.pin = null;
      socket.data.role = null;
    }
    if (typeof acknowledge === 'function') acknowledge({ ok });
  });

  socket.on('host_rejoin', ({ pin, hostToken }) => {
    const game = games.get(String(pin || '').trim());
    if (!game || !hostToken || game.hostToken !== hostToken) return socket.emit('host_rejoin_failed', {});
    clearTimeout(game.hostGraceTimer);
    game.hostGraceTimer = null;
    game.hostSocketId = socket.id;
    socket.join(game.pin);
    socket.data.pin = game.pin; socket.data.role = 'host';
    socket.emit('host_rejoined', { pin: game.pin, quizTitle: game.quizTitle, status: game.status, phaseId: game.phaseId || 0, serverInstanceId: INSTANCE_ID });
    emitLobby(game);
    if (game.status === 'question') {
      const payload = currentQuestionPayload(game);
      if (payload) socket.emit('question_show', { ...payload, playersCount: Object.values(game.players).filter(p=>p.connected).length, players: publicPlayers(game), mode: game.mode });
    } else if (game.status === 'reveal' && game.lastReveal) {
      const q = game.quiz[game.currentIndex];
      socket.emit('question_reveal', {
        question: { ...currentQuestionPayload(game), options: q.options },
        correctIndex: game.lastReveal.correctIndex, counts: game.lastReveal.counts,
        players: publicPlayers(game), playerResults: game.lastReveal.playerResults,
        teams: teamScores(game), explanation: q.explanation || '', fastest: game.lastReveal.fastest, phaseId: game.lastReveal.phaseId || game.phaseId,
      });
    } else if (game.status === 'leaderboard' && game.lastLeaderboard) {
      socket.emit('leaderboard_show', game.lastLeaderboard);
    } else if (game.status === 'courtroom_reveal' && game.courtroomReveal) {
      socket.emit('courtroom_show', game.courtroomReveal);
    } else if (game.status === 'podium') {
      socket.emit('podium_show', { players: game.finalPlayers || publicPlayers(game), quizTitle: game.quizTitle, teams: teamScores(game), mode: game.mode });
    }
  });

  socket.on('check_pin', ({ pin } = {}, acknowledge) => {
    const cleanPin = normalizePin(pin);
    const game = cleanPin.length === 6 ? games.get(cleanPin) : null;
    const result = {
      pin: cleanPin,
      exists: !!game,
      started: !!game && game.status !== 'lobby',
      lateJoin: !!game && !!game.lateJoin,
      hostConnected: !!game?.hostSocketId,
      serverInstanceId: INSTANCE_ID,
    };
    if (typeof acknowledge === 'function') acknowledge(result);
    socket.emit('pin_check', result);
  });

  socket.on('player_join', ({ pin, name, playerToken, avatarEmoji, faceConsent, photoVariants, originalAvatarPhoto, expectedServerInstanceId } = {}) => {
    if (expectedServerInstanceId && expectedServerInstanceId !== INSTANCE_ID) {
      return socket.emit('error_msg', { message: 'הטלפון והחדר של המנחה הגיעו לשני תהליכי שרת שונים. פתח את קישור ההצטרפות החדש שמופיע אצל המנחה וסרוק את קוד ה-QR מחדש.' });
    }
    const cleanPin = normalizePin(pin);
    const game = cleanPin.length === 6 ? games.get(cleanPin) : null;
    if (!game) return socket.emit('error_msg', { message: 'החדר לא נמצא בשרת שאליו התחברת. בדוק שהמנחה פתח את המשחק דרך אותה כתובת ציבורית ושהמנהרה מפנה לשרת הפעיל.' });
    const clean = sanitizeName(name);
    // reconnect
    if (playerToken && game.players[playerToken]) {
      const p = game.players[playerToken];
      p.socketId = socket.id; p.connected = true; p.name = clean || p.name;
      const reconnectVariants = sanitizePhotoVariants(photoVariants);
      const reconnectPortrait = sanitizeOriginalPortrait(originalAvatarPhoto);
      if (faceConsent === false) { p.photoConsent = false; delete p.photoVariants; delete p.avatarPhoto; }
      else if (faceConsent === true) { p.photoConsent = true; if (reconnectVariants) p.photoVariants = reconnectVariants; if (reconnectPortrait) p.avatarPhoto = reconnectPortrait; }
      socket.join(game.pin); socket.data.pin=game.pin; socket.data.role='player'; socket.data.playerId=playerToken;
      socket.emit('player_joined', { pin: game.pin, name: p.name, playerId: p.id, quizTitle: game.quizTitle, playerToken: p.id, mode: game.mode, reconnect: true, faceEffectReady: p.photoConsent === true && !!p.avatarPhoto && Object.keys(p.photoVariants || {}).length >= 3, faceVariantCount: Object.keys(p.photoVariants || {}).length });
      emitLobby(game);
      // if question active, resend current question
      if (game.status === 'question') {
        const payload = currentQuestionPayload(game);
        socket.emit('question_show_player', playerQuestionPayload(game, p, payload));
        if (game.answers[p.id]) socket.emit('answer_locked', { choice: game.answers[p.id].choice });
        if (game.quiz[game.currentIndex]?.type === 'courtroom' && game.courtVotes?.[p.id]) {
          const target = game.players[game.courtVotes[p.id]];
          socket.emit('court_vote_locked', { targetName: target?.name || 'הבחירה שלך' });
        }
      } else if (game.status === 'reveal' && game.lastReveal) {
        const r = game.lastReveal.playerResults[p.id];
        if (r) socket.emit('answer_result', playerAnswerResultPayload(game, p.id, r));
      } else if (game.status === 'leaderboard' && game.lastLeaderboard) {
        socket.emit('leaderboard_show', game.lastLeaderboard);
      } else if (game.status === 'courtroom_reveal' && game.courtroomReveal) {
        socket.emit('courtroom_show', game.courtroomReveal);
      } else if (game.status === 'podium') {
        socket.emit('podium_show', { players: game.finalPlayers || publicPlayers(game), quizTitle: game.quizTitle, teams: teamScores(game), mode: game.mode });
      }
      return;
    }
    if (game.status !== 'lobby' && !game.lateJoin) return socket.emit('error_msg', { message: 'המשחק כבר התחיל ולא ניתן להצטרף אליו.' });
    if (game.status === 'podium') return socket.emit('error_msg', { message: 'המשחק הסתיים.' });
    const exists = Object.values(game.players).find(p => p.name.toLowerCase() === clean.toLowerCase() && p.connected);
    if (exists) return socket.emit('error_msg', { message: 'השם הזה כבר תפוס. בחר שם אחר.' });
    const id = uuidv4();
    const teamNames = ['קבוצה אדומה','קבוצה כחולה','קבוצה ירוקה','קבוצה צהובה','קבוצה סגולה','קבוצה כתומה'];
    const team = game.mode === 'team' ? teamNames[Object.keys(game.players).length % game.teamCount] : null;
    const safePhotoVariants = faceConsent === true ? sanitizePhotoVariants(photoVariants) : null;
    const safeOriginalPhoto = faceConsent === true ? sanitizeOriginalPortrait(originalAvatarPhoto) : null;
    game.players[id] = { id, socketId: socket.id, name: clean, score: 0, streak: 0, connected: true, lastPoints: 0, lastCorrect: false, correctCount:0, totalAnswered:0, totalResponseMs:0, team, photoConsent: faceConsent === true, photoVariants: safePhotoVariants || undefined, avatarPhoto: safeOriginalPhoto || undefined, avatar: (avatarEmoji && typeof avatarEmoji === 'string') ? avatarEmoji.slice(0,4) : ['🦊','🐯','🦄','🐙','🐸','🦁','🐼','🐵'][Object.keys(game.players).length%8] };
    socket.join(game.pin);
    socket.data.pin = game.pin; socket.data.role = 'player'; socket.data.playerId = id;
    socket.emit('player_joined', { pin: game.pin, name: clean, playerId: id, quizTitle: game.quizTitle, playerToken: id, mode: game.mode, team, faceEffectReady: game.players[id].photoConsent === true && !!game.players[id].avatarPhoto && Object.keys(game.players[id].photoVariants || {}).length >= 3, faceVariantCount: Object.keys(game.players[id].photoVariants || {}).length });
    emitLobby(game);
    // late join during active question
    if (game.status === 'question' && game.lateJoin) {
      const payload = currentQuestionPayload(game);
      socket.emit('question_show_player', playerQuestionPayload(game, game.players[id], payload));
    }
  });

  socket.on('bonus_choice', ({ activate }) => {
    const game = games.get(socket.data.pin);
    if (!game || socket.data.role !== 'player') return;
    const p = game.players[socket.data.playerId];
    if (!p || !p.pendingBonus) return;
    const canChooseBetweenQuestions = game.status === 'reveal' || game.status === 'leaderboard';
    const canChooseBeforeAnswer = game.status === 'question' && !game.answers[p.id];
    if (!canChooseBetweenQuestions && !canChooseBeforeAnswer) return;
    if (activate) {
      p.x2Active = true;
      p.pendingBonus = null;
      socket.emit('bonus_state', { x2Active: true });
    } else {
      p.pendingBonus = null;
      socket.emit('bonus_state', { x2Active: false, skipped: true });
    }
  });

  socket.on('player_photo_variants', ({ variants, originalAvatarPhoto } = {}, acknowledge) => {
    const reply = (payload) => { if (typeof acknowledge === 'function') acknowledge(payload); };
    const game = games.get(socket.data.pin);
    if (!game || socket.data.role !== 'player' || game.status === 'podium') return reply({ ok: false, error: 'חדר המשחק לא נמצא או שהמשחק הסתיים.' });
    const p = game.players[socket.data.playerId];
    if (!p || p.photoConsent !== true) return reply({ ok: false, error: 'אין אישור לשימוש בתמונה.' });
    const valid = sanitizePhotoVariants(variants);
    if (!valid) return reply({ ok: false, error: 'לא התקבלו מספיק תמונות מעובדות.' });
    p.photoVariants = valid;
    const original = sanitizeOriginalPortrait(originalAvatarPhoto);
    if (original) p.avatarPhoto = original;
    reply({ ok: true, count: Object.keys(valid).length, faceEffectReady: !!p.avatarPhoto });
  });

  socket.on('player_clear_photo_variants', () => {
    const game = games.get(socket.data.pin);
    if (!game || socket.data.role !== 'player') return;
    const p = game.players[socket.data.playerId];
    if (!p) return;
    p.photoConsent = false;
    delete p.photoVariants;
    delete p.avatarPhoto;
    if (Array.isArray(game.finalPlayers)) {
      game.finalPlayers = game.finalPlayers.map(player => player.id === p.id ? { ...player, originalPhoto: undefined, funnyPhoto: undefined, funnyStyle: undefined } : player);
      io.to(game.pin).emit('podium_show', { players: game.finalPlayers, quizTitle: game.quizTitle, teams: teamScores(game), mode: game.mode });
    }
    socket.emit('photo_variants_cleared', { ok: true });
  });

  socket.on('host_start', (acknowledge) => {
    const reply = (payload) => { if (typeof acknowledge === 'function') acknowledge(payload); };
    const game = games.get(socket.data.pin);
    if (!game || game.hostSocketId !== socket.id) return reply({ ok: false, reason: 'not_host' });
    if (game.status !== 'lobby') return reply({ ok: false, reason: 'already_started', phaseId: game.phaseId });
    if (Object.keys(game.players).length === 0) {
      socket.emit('error_msg', { message: 'צריך לפחות שחקן אחד כדי להתחיל.' });
      return reply({ ok: false, reason: 'no_players' });
    }
    game.currentIndex = 0;
    startQuestion(game);
    reply({ ok: true, status: game.status, phaseId: game.phaseId });
  });

  socket.on('player_answer', ({ choice } = {}, acknowledge) => {
    const reply = (payload) => { if (typeof acknowledge === 'function') acknowledge(payload); };
    const game = games.get(socket.data.pin);
    if (!game || game.status !== 'question') return reply({ ok: false, reason: 'question_closed' });
    const pid = socket.data.playerId;
    if (!pid || !game.players[pid]) return reply({ ok: false, reason: 'player_missing' });
    if (game.answers[pid]) return reply({ ok: false, reason: 'already_answered', locked: true, choice: game.answers[pid].choice, responseMs: game.answers[pid].responseMs });
    const q = game.quiz[game.currentIndex];
    const idx = Number(choice);
    if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) return reply({ ok: false, reason: 'invalid_choice' });
    const responseMs = Date.now() - game.questionStartTime;
    if (responseMs > (q.timeLimit*1000 + 650)) return reply({ ok: false, reason: 'too_late' });
    game.answers[pid] = { choice: idx, responseMs };
    if (game.hostSocketId) io.to(game.hostSocketId).emit('answer_count', { count: Object.keys(game.answers).length, total: Object.values(game.players).filter(p=>p.connected).length });
    reply({ ok: true, accepted: true });
    maybeFinishEarly(game);
  });


  socket.on('player_court_vote', ({ targetId } = {}, acknowledge) => {
    const reply = (payload) => { if (typeof acknowledge === 'function') acknowledge(payload); };
    const game = games.get(socket.data.pin);
    const voter = game?.players?.[socket.data.playerId];
    const target = game?.players?.[String(targetId || '')];
    reply(submitCourtVote(game, voter, target));
  });

  socket.on('host_next', (payload = {}, acknowledge) => {
    const reply = (result) => { if (typeof acknowledge === 'function') acknowledge(result); };
    const game = games.get(socket.data.pin);
    if (!game || game.hostSocketId !== socket.id) return reply({ ok: false, reason: 'not_host' });

    // Idempotency: a double click or a retry after a lost ACK must not advance
    // two phases. The phase token is the primary key; actionId helps diagnostics.
    const requestedPhase = Number(payload?.phaseId);
    const duplicateResult = cachedPhaseAdvance(game.lastAdvance, requestedPhase);
    if (duplicateResult) return reply({ ...duplicateResult, actionId: duplicateResult.actionId || payload?.actionId || null });
    if (!isCurrentPhase(payload?.phaseId, game.phaseId)) {
      return reply({ ok: false, reason: 'stale_phase', stale: true, phaseId: game.phaseId, status: game.status });
    }

    const commit = (result) => {
      if (result?.ok) {
        game.lastAdvance = {
          fromPhaseId: requestedPhase,
          actionId: typeof payload?.actionId === 'string' ? payload.actionId.slice(0, 120) : null,
          result: { ...result },
        };
      }
      return reply(result);
    };

    if (game.status === 'reveal' || game.status === 'courtroom_reveal') {
      const questionNumber = game.currentIndex + 1;
      const finalQuestion = questionNumber >= game.quiz.length;
      // The final question goes straight to the podium; never insert an
      // intermediate leaderboard after the game is already complete.
      if (!finalQuestion && shouldShowLeaderboardAfterQuestion(questionNumber, 3, game.quiz.length)) {
        game.status = 'leaderboard';
        game.phaseId = (game.phaseId || 0) + 1;
        // The quickest correct answer across the round collects a one-time +250.
        awardRoundFastestBonus(game.players, game.roundFastest);
        const lbPlayers = publicPlayers(game);
        const before = game.roundRanksBefore || game.ranksBefore || {};
        lbPlayers.forEach((pl, i) => { pl.rank = i + 1; pl.rankChange = before[pl.id] ? (before[pl.id] - (i + 1)) : 0; });
        const fastest = game.roundFastest ? { ...game.roundFastest } : null;
        game.lastLeaderboard = {
          players: lbPlayers, index: game.currentIndex, total: game.quiz.length,
          teams: teamScores(game), mode: game.mode, everythree: true, phaseId: game.phaseId,
          fastest, roundStartQuestion: game.roundStartQuestion || Math.max(1, questionNumber - 2),
          roundEndQuestion: questionNumber,
          // Scores at the start of the round, so the board can animate each
          // player's total rising from where it was to where it is now.
          beforeScores: game.roundScoresBefore || {},
          fastestQuestion: (game.lastReveal && game.lastReveal.fastest) || null,
        };
        game.roundFastest = null;
        game.roundStartQuestion = questionNumber + 1;
        io.to(game.pin).emit('leaderboard_show', game.lastLeaderboard);
        return commit({ ok: true, status: game.status, phaseId: game.phaseId });
      }
      if (finalQuestion) {
        endGame(game);
        return commit({ ok: true, status: game.status, phaseId: game.phaseId });
      }
      game.currentIndex += 1;
      startQuestion(game);
      return commit({ ok: true, status: game.status, phaseId: game.phaseId });
    }
    if (game.status === 'leaderboard') {
      if (game.currentIndex + 1 >= game.quiz.length) {
        endGame(game);
        return commit({ ok: true, status: game.status, phaseId: game.phaseId });
      }
      game.currentIndex += 1;
      startQuestion(game);
      return commit({ ok: true, status: game.status, phaseId: game.phaseId });
    }
    return reply({ ok: false, reason: 'wrong_phase', status: game.status, phaseId: game.phaseId });
  });

  socket.on('host_end', () => {
    const game = games.get(socket.data.pin);
    if (!game || game.hostSocketId !== socket.id) return;
    endGame(game);
  });

  socket.on('host_kick', ({ playerId }) => {
    const game = games.get(socket.data.pin);
    if (!game || game.hostSocketId !== socket.id) return;
    const p = game.players[playerId];
    if (p) { if (p.socketId) io.to(p.socketId).emit('kicked', {}); delete game.players[playerId]; emitLobby(game); }
  });

  socket.on('disconnect', () => {
    const { pin, role, playerId } = socket.data || {};
    if (!pin) return;
    const game = games.get(pin); if (!game) return;
    if (role === 'host') {
      game.hostSocketId = null;
      // Grace period: the host tab may reload or the network may blink. The room
      // stays joinable and the host can reclaim it with the saved host token.
      clearTimeout(game.hostGraceTimer);
      game.hostGraceTimer = setTimeout(() => {
        if (games.get(pin) === game && !game.hostSocketId) {
          io.to(pin).emit('host_left', {});
          clearTimeout(game.timer);
          clearTimeout(game.cleanupTimer);
          games.delete(pin);
        }
      }, 5 * 60 * 1000);
      game.hostGraceTimer.unref?.();
    } else if (role === 'player' && playerId && game.players[playerId]) {
      game.players[playerId].connected = false;
      game.players[playerId].socketId = null;
      emitLobby(game);
      if (game.status === 'question') maybeFinishEarly(game);
    }
  });
});

// SPA fallback (serves /preview-lab and other client routes)
app.get(/^(?!\/api).*/, (req, res, next) => {
  if (req.path.includes('.')) return next();
  res.sendFile(path.join(clientDist, 'index.html'));
});

const LAST_AUTO_PORT = Math.min(65535, activePort + 19);
server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE' && activePort < LAST_AUTO_PORT) {
    const previousPort = activePort;
    activePort += 1;
    console.warn(`[WARN] Port ${previousPort} is already in use. Trying port ${activePort}...`);
    server.listen(activePort, '0.0.0.0');
    return;
  }
  console.error(`[ERROR] PsychoQuiz could not listen on port ${activePort}:`, error && error.message ? error.message : error);
  process.exit(1);
});
server.listen(activePort, '0.0.0.0', () => console.log(`PsychoQuiz server listening on port ${activePort} (all network interfaces)`));
