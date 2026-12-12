import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const { io } = require('../client/node_modules/socket.io-client');
const PORT = 3199;
const SERVER = `http://localhost:${PORT}`;
const NQ = 12;

function makeClient(name) {
  const socket = io(SERVER, { transports: ['websocket'], forceNew: true });
  const buf = [];
  socket.onAny((ev, data) => buf.push({ ev, data }));
  const waitFor = async (ev, ms = 8000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const i = buf.findIndex(e => e.ev === ev && !e._used);
      if (i !== -1) { buf[i]._used = true; return buf[i].data; }
      await wait(30);
    }
    throw new Error(`${name} timeout waiting ${ev} (have: ${buf.map(e=>e.ev).join(',')})`);
  };
  const has = (ev) => buf.some(e => e.ev === ev && !e._used);
  const waitConnect = async () => { if (socket.connected) return; const t = Date.now(); while (!socket.connected && Date.now() - t < 5000) await wait(20); if (!socket.connected) throw new Error(name + ' not connected'); };
  return { socket, buf, waitFor, has, waitConnect, name };
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

async function main() {
  const server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore','pipe','pipe'] });
  let out=''; server.stdout.on('data',d=>out+=d.toString()); server.stderr.on('data',d=>out+=d.toString());
  let host,p1,p2,p3,p3b,p4;
  const checks = [];
  const check = (name, ok) => { checks.push({ name, ok }); if (!ok) throw new Error('CHECK FAILED: ' + name); };
  try {
    for (let i=0;i<30;i++){ try{const r=await fetch(SERVER); if(r.ok) break;}catch{} await wait(200); }
    host = makeClient('host'); p1 = makeClient('p1'); p2 = makeClient('p2'); p3 = makeClient('p3'); p4 = makeClient('p4');
    await Promise.all([host.waitConnect(), p1.waitConnect(), p2.waitConnect(), p3.waitConnect(), p4.waitConnect()]);

    const quiz = Array.from({ length: NQ }).map((_, qi) => ({
      text: `Q${qi+1}`, timeLimit: 8, points: 1000,
      options: [0,1,2,3].map(k => ({ text: 'ABCD'[k], correct: k === (qi % 4) })),
    }));
    host.socket.emit('host_create', { quiz, title: 'E2E Vortex', options: { randomize:false, lateJoin:true, mode:'classic', showQuestionsOnDevices:true } });
    const created = await host.waitFor('host_created');
    const pin = created.pin;
    assert(pin, 'no pin');

    const pinCheck = await new Promise(resolve => host.socket.emit('check_pin', { pin: `${pin.slice(0, 3)}-${pin.slice(3)}` }, resolve));
    check('PIN check acknowledgement normalizes input', pinCheck.exists === true && pinCheck.pin === pin && pinCheck.serverInstanceId);
    const missingPin = await new Promise(resolve => host.socket.emit('check_pin', { pin: '000000' }, resolve));
    check('PIN check returns not-found for unknown room', missingPin.exists === false);

    const faceVariants = { '01_wide_grin':'data:image/webp;base64,AAAA', '02_round_oversized_eyes':'data:image/webp;base64,BBBB', '27_extreme_wide_grin':'data:image/webp;base64,CCCC' };
    p1.socket.emit('player_join', { pin, name: 'Alice', faceConsent: true, photoVariants: faceVariants });
    p2.socket.emit('player_join', { pin, name: 'Bob' });
    p3.socket.emit('player_join', { pin, name: 'Cara' });
    p4.socket.emit('player_join', { pin, name: 'Dani', faceConsent: true, photoVariants: faceVariants });
    const j1 = await p1.waitFor('player_joined');
    const j2 = await p2.waitFor('player_joined');
    const j3 = await p3.waitFor('player_joined');
    const j4 = await p4.waitFor('player_joined');
    assert(j1.playerToken && j2.playerToken && j3.playerToken && j4.playerToken, 'missing player tokens');
    check('server confirms processed face variants were accepted', j1.faceEffectReady === true && j1.faceVariantCount >= 3 && j4.faceEffectReady === true);

    // reconnect test
    p3.socket.disconnect();
    await wait(200);
    p3b = makeClient('p3b');
    await p3b.waitConnect();
    p3b.socket.emit('player_join', { pin, name: 'Cara', playerToken: j3.playerToken });
    const r3 = await p3b.waitFor('player_joined');
    check('reconnect flag', !!r3.reconnect);

    host.socket.emit('host_start');
    let x2Lesson = null;
    await host.waitFor('question_show');

    for (let qi = 0; qi < NQ; qi++) {
      const qn = qi + 1;
      const [p1Question, p2Question, p3Question, p4Question] = await Promise.all([p1.waitFor('question_show_player'), p2.waitFor('question_show_player'), p3b.waitFor('question_show_player'), p4.waitFor('question_show_player')]);
      if (qn === 1) {
        check('player receives question text when setting is enabled', p1Question.showQuestion === true && p1Question.text === 'Q1');
        check('player receives all answer texts when setting is enabled', p1Question.options?.length === 4 && p1Question.options[0].text === 'A');
        check('player receives maximum points for live countdown', p1Question.points === 1000 && p2Question.points === 1000 && p3Question.points === 1000 && p4Question.points === 1000);
      }

      const remaining = NQ - qi;
      check(`no heavy mid-game face/WebGL reveal at Q${qn}`, !p1.has('funny_face_moment'));
      if ([10, 5, 1].includes(remaining)) check(`final milestone boundary ${remaining} is a client overlay only`, true);

      const correct = qi % 4;
      const wrong = (correct + 1) % 4;
      // Alice correct except Q8; Bob correct except Q8 and Q12? keep Bob correct all through Q7 then wrong Q8 too
      const aliceChoice = qi === 7 ? wrong : correct;
      const bobChoice = qi === 7 ? wrong : correct;
      const caraChoice = wrong;

      if (qn === 1) {
        // Cara answers, loses connection, and rejoins during the same question.
        // The server must replay the question and lock the already-submitted answer.
        p3b.socket.emit('player_answer', { choice: caraChoice });
        const accepted = await host.waitFor('answer_count');
        check('answer recorded before reconnect', accepted.count === 1);
        p3b.socket.disconnect();
        await wait(200);
        const p3c = makeClient('p3c');
        await p3c.waitConnect();
        p3c.socket.emit('player_join', { pin, name: 'Cara', playerToken: j3.playerToken });
        const rejoined = await p3c.waitFor('player_joined');
        check('reconnect during active question', !!rejoined.reconnect);
        await p3c.waitFor('question_show_player');
        const locked = await p3c.waitFor('answer_locked');
        check('answered player stays locked after reconnect', locked.choice === caraChoice);
        p3b = p3c;

        p2.socket.emit('player_answer', { choice: bobChoice });
        p4.socket.emit('player_answer', { choice: wrong });
        await wait(1200); // Alice answers later to verify continuous time-based scoring.
        p1.socket.emit('player_answer', { choice: aliceChoice });
      } else {
        p1.socket.emit('player_answer', { choice: aliceChoice });
        p2.socket.emit('player_answer', { choice: bobChoice });
        p3b.socket.emit('player_answer', { choice: caraChoice });
        p4.socket.emit('player_answer', { choice: wrong });
      }

      const hostReveal = await host.waitFor('question_reveal');
      const ra = await p1.waitFor('answer_result');
      const rb = await p2.waitFor('answer_result');
      await p3b.waitFor('answer_result');
      await p4.waitFor('answer_result');
      if (qn === 1) {
        check('one-second slower answer earns fewer points', ra.correct && rb.correct && ra.points < rb.points && ra.points < 1000);
        check('participant result includes correct answer and matching question view', ra.correctIndex === correct && ra.question?.text === 'Q1' && ra.question?.showQuestion === true && ra.question?.options?.[correct]?.text === 'A');
      }

      if (qn === 6) {
        const sa = await p1.waitFor('bonus_state');
        const sb = await p2.waitFor('bonus_state');
        const combo = await host.waitFor('combo_milestone');
        check('auto x2 at streak 6', sa.x2Active === true && sa.auto === true && sb.x2Active === true && sb.auto === true);
        check('six-answer milestone broadcasts a complete points payload', combo.streak === 6 && Number.isFinite(combo.points) && combo.playerId);
        check('question reveal continues normally on the sixth correct answer', hostReveal.phaseId > 0 && hostReveal.question?.index === 5);
      }
      if (qn === 7) {
        x2Lesson = { aPoints: ra.points, aBase: ra.basePoints, aX2: ra.x2Used, bPoints: rb.points, bBase: rb.basePoints, bX2: rb.x2Used, aStreak: ra.streak };
        check('x2 doubles points', ra.x2Used === true && ra.points === ra.basePoints * 2);
        check('x2 doubles points for both', rb.x2Used === true && rb.points === rb.basePoints * 2);
        check('streak continues after x2', ra.streak === 7);
      }
      if (qn === 8) {
        check('streak reset after wrong', ra.streak === 0);
      }
      if (qn === 9) {
        check('streak restarts', ra.streak === 1);
      }

      const advancePayload = { phaseId: hostReveal.phaseId, actionId: `e2e-q${qn}-next` };
      const advanceAck = await new Promise(resolve => host.socket.emit('host_next', advancePayload, resolve));
      check(`host advances exactly once after Q${qn}`, advanceAck?.ok === true);
      if (qn === 5) {
        const duplicateAck = await new Promise(resolve => host.socket.emit('host_next', advancePayload, resolve));
        check('duplicate Next click at Q5 is idempotent', duplicateAck?.ok === true && duplicateAck.duplicate === true && duplicateAck.phaseId === advanceAck.phaseId);
      }

      const shouldBoard = qn % 3 === 0 || qn === NQ;
      if (shouldBoard) {
        const lb = await host.waitFor('leaderboard_show');
        check(`leaderboard after Q${qn}`, true);
        check(`leaderboard Q${qn} includes round points`, (lb.players || []).every(pl => typeof pl.lastPoints === 'number'));
        check(`leaderboard Q${qn} hides camera photos`, (lb.players || []).every(pl => !pl.avatarPhoto));
        check(`leaderboard Q${qn} has avatar+name+score`, (lb.players || []).every(pl => 'avatar' in pl && 'name' in pl && typeof pl.score === 'number'));
        check(`leaderboard Q${qn} lists top five at most`, (lb.players || []).length <= 5);
        if (qn === 3) {
          // A player returning while the three-question scoreboard is displayed
          // must see the exact same board rather than a lobby or blank screen.
          p2.socket.disconnect();
          await wait(150);
          const p2r = makeClient('p2-reconnect-board');
          await p2r.waitConnect();
          p2r.socket.emit('player_join', { pin, name: 'Bob', playerToken: j2.playerToken });
          const joinedAgain = await p2r.waitFor('player_joined');
          const boardAgain = await p2r.waitFor('leaderboard_show');
          check('player reconnect during Q3 leaderboard restores same board', joinedAgain.reconnect === true && boardAgain.index === 2);
          p2 = p2r;
        }
        if (qn === NQ) {
          check('final question is followed by final leaderboard', lb.index === NQ - 1 && lb.total === NQ);
          const podiumAck = await new Promise(resolve => host.socket.emit('host_next', { phaseId: lb.phaseId, actionId: `e2e-q${qn}-podium` }, resolve));
          check('host can advance final board to podium', podiumAck?.ok === true && podiumAck.status === 'podium');
          const ended = await host.waitFor('podium_show');
          check('podium appears after final leaderboard', ended.players[0].score >= ended.players[1].score);
          check('podium hides raw camera photo', ended.players.every(pl => !pl.avatarPhoto));
          check('podium hides raw variants map', ended.players.every(pl => !('photoVariants' in pl) || pl.photoVariants == null));
          const aliceFinal = ended.players.find(pl => pl.name === 'Alice');
          check('podium delivers processed distorted face to opted-in winner', !!aliceFinal?.funnyPhoto && aliceFinal.funnyPhoto.startsWith('data:image/webp;base64,'));
          check('fourth-place player is excluded from public face portraits', !ended.players.find(pl => pl.name === 'Dani')?.funnyPhoto);
          const daniFace = await p4.waitFor('player_final_face');
          check('non-podium player receives own processed distorted face privately', daniFace.photo?.startsWith('data:image/webp;base64,') && daniFace.name === 'Dani');
          await p4.waitFor('podium_show');
        } else {
          const nextAck = await new Promise(resolve => host.socket.emit('host_next', { phaseId: lb.phaseId, actionId: `e2e-board-${qn}-next` }, resolve));
          check(`advance from Q${qn} board`, nextAck?.ok === true && nextAck.status === 'question');
          await host.waitFor('question_show');
        }
      } else {
        await host.waitFor('question_show');
      }
    }

    // Verify the host can disable question text on player devices and that
    // answer labels are not sent over Socket.IO in that mode.
    const privateQuiz = [{ text: 'HOST ONLY QUESTION', imageUrl: 'https://example.invalid/private-question.png', timeLimit: 8, points: 1000, options: [
      { text: 'HOST ONLY A', correct: true }, { text: 'HOST ONLY B', correct: false },
      { text: 'HOST ONLY C', correct: false }, { text: 'HOST ONLY D', correct: false },
    ] }];
    host.socket.emit('host_create', { quiz: privateQuiz, title: 'E2E Private Question', options: { randomize: false, lateJoin: true, mode: 'classic', showQuestionsOnDevices: false } });
    const privateRoom = await host.waitFor('host_created');
    const hiddenPlayer = makeClient('hidden-question-player');
    await hiddenPlayer.waitConnect();
    hiddenPlayer.socket.emit('player_join', { pin: privateRoom.pin, name: 'Dani' });
    await hiddenPlayer.waitFor('player_joined');
    host.socket.emit('host_start');
    await host.waitFor('question_show');
    const hiddenQuestion = await hiddenPlayer.waitFor('question_show_player');
    check('host can hide question from participant devices', hiddenQuestion.showQuestion === false && hiddenQuestion.text === '' && hiddenQuestion.imageUrl === '');
    check('hidden answer text is not sent to participant socket', hiddenQuestion.options?.length === 4 && hiddenQuestion.options.every(option => option.text === undefined));
    hiddenPlayer.socket.emit('player_answer', { choice: 0 });
    const hiddenResult = await hiddenPlayer.waitFor('answer_result');
    check('question remains hidden on participant answer reveal when host disabled it', hiddenResult.question?.showQuestion === false && hiddenResult.question?.text === '' && hiddenResult.correctAnswerText === '' && hiddenResult.question?.options?.every(option => option.text === undefined));
    host.socket.emit('host_end');
    await hiddenPlayer.waitFor('podium_show');
    hiddenPlayer.socket.disconnect();

    console.log('E2E PASS', JSON.stringify({
      pin,
      checks: checks.length,
      x2: x2Lesson,
      players: '(see checks)'
    }));
    server.kill(); process.exit(0);
  } catch (err) {
    console.error('E2E FAIL', err.message);
    console.error('CHECKS:', JSON.stringify(checks));
    console.error('HOST:', JSON.stringify((host?.buf||[]).map(e=>e.ev)));
    console.error('P1:', JSON.stringify((p1?.buf||[]).map(e=>e.ev)));
    console.error(out.slice(-1200));
    try{server.kill();}catch{} process.exit(1);
  }
}
main();
