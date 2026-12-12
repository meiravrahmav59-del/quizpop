// PsychoQuiz Event Director - decides cinematic events based on real game state.
// Events are gameplay-justified, not random.

export const EVENT = {
  ENERGY_AWAKENING: 'ENERGY_AWAKENING', // 2 streak
  CINEMATIC_AWAKENING: 'CINEMATIC_AWAKENING', // 3 streak
  POWER_UNLEASHED: 'POWER_UNLEASHED', // 5 streak
  DOMINANCE: 'DOMINANCE', // 7 streak
  LEGENDARY: 'LEGENDARY', // 10 streak
  LAST_SECOND: 'LAST_SECOND',
  SPEED_BONUS: 'SPEED_BONUS',
  QUICK_THINKER: 'QUICK_THINKER',
  COMEBACK: 'COMEBACK',
  EPIC_COMEBACK: 'EPIC_COMEBACK',
  OVERTAKE: 'OVERTAKE',
  RIVALRY: 'RIVALRY',
  PERFECT_CROWD: 'PERFECT_CROWD',
  MYSTERY_REVEAL: 'MYSTERY_REVEAL',
  CLUTCH_VICTORY: 'CLUTCH_VICTORY',
  FINAL_STRIKE: 'FINAL_STRIKE',
  STREAK_BROKEN: 'STREAK_BROKEN',
  COMBO_4: 'COMBO_4',
  COMBO_6: 'COMBO_6',
  COMBO_8: 'COMBO_8',
  CROWD_RECOVERY: 'CROWD_RECOVERY',
  FIRST_BLOOD: 'FIRST_BLOOD',
  LEADER_HOLD: 'LEADER_HOLD',
  PHOTO_FINISH: 'PHOTO_FINISH',
  TEAM_SURGE: 'TEAM_SURGE',
  SOLO_HERO: 'SOLO_HERO',
  BONUS_X2: 'BONUS_X2',
  PERFECT_ROUND: 'PERFECT_ROUND',
  SPEED_LEGEND: 'SPEED_LEGEND',
  FINAL_SURGE: 'FINAL_SURGE',
};

const PRIORITY = {
  [EVENT.LEGENDARY]: 100,
  [EVENT.BONUS_X2]: 88,
  [EVENT.PERFECT_ROUND]: 76,
  [EVENT.SPEED_LEGEND]: 62,
  [EVENT.FINAL_SURGE]: 56,
  [EVENT.FINAL_STRIKE]: 95,
  [EVENT.CLUTCH_VICTORY]: 92,
  [EVENT.EPIC_COMEBACK]: 90,
  [EVENT.DOMINANCE]: 85,
  [EVENT.POWER_UNLEASHED]: 80,
  [EVENT.CINEMATIC_AWAKENING]: 75,
  [EVENT.COMEBACK]: 70,
  [EVENT.LAST_SECOND]: 65,
  [EVENT.OVERTAKE]: 60,
  [EVENT.PERFECT_CROWD]: 58,
  [EVENT.MYSTERY_REVEAL]: 55,
  [EVENT.COMBO_8]: 54,
  [EVENT.COMBO_6]: 52,
  [EVENT.COMBO_4]: 50,
  [EVENT.ENERGY_AWAKENING]: 45,
  [EVENT.RIVALRY]: 40,
  [EVENT.SPEED_BONUS]: 35,
  [EVENT.QUICK_THINKER]: 30,
  [EVENT.PHOTO_FINISH]: 28,
  [EVENT.TEAM_SURGE]: 26,
  [EVENT.STREAK_BROKEN]: 20,
  [EVENT.FIRST_BLOOD]: 15,
  [EVENT.LEADER_HOLD]: 10,
  [EVENT.CROWD_RECOVERY]: 10,
  [EVENT.SOLO_HERO]: 10,
};

const VARIANTS = {
  [EVENT.ENERGY_AWAKENING]: ['הילה מתעוררת', 'אנרגיה ראשונה', 'הצתה'],
  [EVENT.CINEMATIC_AWAKENING]: ['PERFECT STREAK', 'התעוררות קולנועית', 'טריפל מושלם'],
  [EVENT.POWER_UNLEASHED]: ['POWER UNLEASHED', 'עוצמה משתחררת', 'מצב טורבו'],
  [EVENT.DOMINANCE]: ['DOMINANCE', 'שליטה מוחלטת', 'דומיננטי'],
  [EVENT.LEGENDARY]: ['LEGENDARY', 'אגדי', 'מצב אגדה'],
  [EVENT.LAST_SECOND]: ['LAST SECOND', 'על הקו', 'ברגע האחרון'],
  [EVENT.SPEED_BONUS]: ['SPEED BONUS', 'מהיר מדי', 'בזק'],
  [EVENT.QUICK_THINKER]: ['QUICK THINKER', 'מוח מהיר', 'חד כתער'],
  [EVENT.COMEBACK]: ['COMEBACK', 'חזרה למשחק', 'עלייה מטורפת'],
  [EVENT.EPIC_COMEBACK]: ['EPIC COMEBACK', 'מהפך אגדי', 'מהתחתית לפסגה'],
  [EVENT.OVERTAKE]: ['OVERTAKE', 'עקיפה', 'החלפת מקום'],
  [EVENT.RIVALRY]: ['RIVALRY', 'יריבות', 'ראש בראש'],
  [EVENT.PERFECT_CROWD]: ['PERFECT CROWD', 'כולם צדקו', 'הרמוניה מושלמת'],
  [EVENT.MYSTERY_REVEAL]: ['MYSTERY REVEAL', 'שאלה קשוחה', 'אף אחד לא ראה את זה בא'],
  [EVENT.CLUTCH_VICTORY]: ['CLUTCH VICTORY', 'ניצחון צמוד', 'על חוד הסכין'],
  [EVENT.FINAL_STRIKE]: ['FINAL STRIKE', 'מכת הסיום', 'השאלה שהכריעה'],
  [EVENT.STREAK_BROKEN]: ['STREAK BROKEN', 'הרצף נשבר', 'אופס...'],
  [EVENT.COMBO_4]: ['COMBO x4', 'ארבע ברצף', 'על גל'],
  [EVENT.COMBO_6]: ['COMBO x6', 'שש ברצף', 'בלתי ניתן לעצירה'],
  [EVENT.COMBO_8]: ['COMBO x8', 'שמונה ברצף', 'כמעט אגדי'],
  [EVENT.CROWD_RECOVERY]: ['CROWD RECOVERY', 'הקהל חוזר', 'התעוררות המונית'],
  [EVENT.FIRST_BLOOD]: ['FIRST BLOOD', 'דם ראשון', 'פתיחה חזקה'],
  [EVENT.LEADER_HOLD]: ['LEADER HOLD', 'שומר על ההובלה', 'הכתר נשאר'],
  [EVENT.PHOTO_FINISH]: ['PHOTO FINISH', 'פוטו פיניש', 'הפרש זעום'],
  [EVENT.TEAM_SURGE]: ['TEAM SURGE', 'הקבוצה מתעוררת', 'גל קבוצתי'],
  [EVENT.SOLO_HERO]: ['SOLO HERO', 'גיבור יחיד', 'רק אתה ידעת'],
  [EVENT.BONUS_X2]: ['DOUBLE POINTS', 'X2 READY', 'בונוס אנרגיה'],
  [EVENT.PERFECT_ROUND]: ['PERFECT ROUND', 'סבב מושלם', 'בלי טעויות'],
  [EVENT.SPEED_LEGEND]: ['SPEED LEGEND', 'אגדת מהירות', 'בלתי אנושי'],
  [EVENT.FINAL_SURGE]: ['FINAL SURGE', 'גל אחרון', 'האחריות עולה'],
};

function pick(arr, seed=0) { return arr[Math.abs(seed) % arr.length]; }
function hashSeed(str) { let s=0; for (let i=0;i<str.length;i++) s=(s*31+str.charCodeAt(i))|0; return s; }

export function makeEvent(type, context = {}) {
  const seed = hashSeed(`${type}-${context.playerId||''}-${context.index||0}-${context.score||0}`);
  return {
    id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
    type,
    priority: PRIORITY[type] || 1,
    title: pick(VARIANTS[type] || [type], seed),
    variant: Math.abs(seed) % 3,
    ...context,
  };
}

export function evaluatePersonalEvents({ prevRank, newRank, totalPlayers, streak, prevStreak, correct, points, responseMs, timeLimitMs, index, totalQuestions, isLastQuestion, playerId, score, wasLeaderBefore, isLeaderNow }) {
  const events = [];
  if (correct) {
    if (streak === 6) events.push(makeEvent(EVENT.COMBO_6, { playerId, streak, score, index }));
    if (streak === 7) events.push(makeEvent(EVENT.DOMINANCE, { playerId, streak, score, index }));
    if (streak === 8) events.push(makeEvent(EVENT.COMBO_8, { playerId, streak, score, index }));
    if (streak >= 10) events.push(makeEvent(EVENT.LEGENDARY, { playerId, streak, score, index }));
    if (streak > 0 && streak === totalQuestions) events.push(makeEvent(EVENT.PERFECT_ROUND, { playerId, streak, score, index }));

    const ratio = responseMs / Math.max(1, timeLimitMs);
    if (ratio <= 0.12 && responseMs > 400) events.push(makeEvent(EVENT.SPEED_LEGEND, { playerId, score, index }));
    else if (ratio <= 0.20 && responseMs > 500) events.push(makeEvent(EVENT.QUICK_THINKER, { playerId, score, index }));
    else if (ratio <= 0.35) events.push(makeEvent(EVENT.SPEED_BONUS, { playerId, score, index }));
    if (timeLimitMs - responseMs <= 2500 && responseMs > 1000) events.push(makeEvent(EVENT.LAST_SECOND, { playerId, score, index }));

    if (prevRank != null && newRank != null) {
      const climb = prevRank - newRank;
      if (prevRank >= Math.max(2, totalPlayers - 1) && newRank === 0) events.push(makeEvent(EVENT.EPIC_COMEBACK, { playerId, score, index }));
      else if (climb >= 2) events.push(makeEvent(EVENT.COMEBACK, { playerId, score, index, climb }));
      if (climb >= 1 && prevRank > 0 && newRank < prevRank) events.push(makeEvent(EVENT.OVERTAKE, { playerId, score, index, climb }));
      if (!wasLeaderBefore && isLeaderNow) events.push(makeEvent(EVENT.OVERTAKE, { playerId, score, index, tookLead: true }));
    }

    if (isLastQuestion && isLeaderNow) events.push(makeEvent(EVENT.FINAL_STRIKE, { playerId, score, index }));
    if (isLastQuestion && newRank === 0 && prevRank !== 0) events.push(makeEvent(EVENT.CLUTCH_VICTORY, { playerId, score, index }));
  } else {
    if ((prevStreak || 0) >= 3) events.push(makeEvent(EVENT.STREAK_BROKEN, { playerId, streak: prevStreak, score, index }));
  }
  return events.sort((a,b)=>b.priority-a.priority);
}

export function evaluateCrowdEvents({ results, prevLeaderboard, newLeaderboard, index, totalQuestions, mode }) {
  const events = [];
  const vals = Object.values(results || {});
  if (vals.length === 0) return events;
  const correctCount = vals.filter(r => r.correct).length;
  if (correctCount === vals.length && vals.length >= 2) events.push(makeEvent(EVENT.PERFECT_CROWD, { index }));
  if (correctCount === 0) events.push(makeEvent(EVENT.MYSTERY_REVEAL, { index }));
  if (correctCount === 1 && vals.length >= 3) events.push(makeEvent(EVENT.SOLO_HERO, { index }));
  if (totalQuestions > 0 && index >= totalQuestions - 3) events.push(makeEvent(EVENT.FINAL_SURGE, { index }));
  // rivalry / photo finish
  if (newLeaderboard && newLeaderboard.length >= 2) {
    const gap = (newLeaderboard[0].score || 0) - (newLeaderboard[1].score || 0);
    if (gap > 0 && gap <= 150) events.push(makeEvent(EVENT.PHOTO_FINISH, { index, gap }));
    if (gap <= 300) events.push(makeEvent(EVENT.RIVALRY, { index, gap }));
  }
  // comeback on leaderboard
  if (prevLeaderboard && newLeaderboard) {
    const prevLast = prevLeaderboard[prevLeaderboard.length - 1];
    if (prevLast) {
      const now = newLeaderboard.findIndex(p => p.id === prevLast.id);
      if (now === 0) events.push(makeEvent(EVENT.EPIC_COMEBACK, { index, playerId: prevLast.id, name: prevLast.name }));
    }
  }
  return events.sort((a,b)=>b.priority-a.priority);
}

export function pickTopEvents(events, max = 2) {
  const out = [];
  const seen = new Set();
  for (const e of events.sort((a,b)=>b.priority-a.priority)) {
    if (seen.has(e.type)) continue;
    // don't stack multiple mega events
    if (out.length > 0 && out[0].priority >= 85 && e.priority >= 85) continue;
    out.push(e); seen.add(e.type);
    if (out.length >= max) break;
  }
  return out;
}
