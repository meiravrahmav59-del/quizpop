'use strict';

// Virtual players for demos and solo testing. They never open a socket: the
// room schedules their answers and courtroom votes with the same validation as
// real players, so the host UI, scoring, effects and podium stay untouched.

const BOT_IDENTITIES = [
  { name: 'נועה', avatar: '🦊' },
  { name: 'איתי', avatar: '🐯' },
  { name: 'ליאור', avatar: '🦄' },
  { name: 'מאיה', avatar: '🐙' },
  { name: 'יונתן', avatar: '🐸' },
  { name: 'שירה', avatar: '🦁' },
  { name: 'עומר', avatar: '🐼' },
  { name: 'תמר', avatar: '🐵' },
  { name: 'דניאל', avatar: '🐨' },
  { name: 'רוני', avatar: '🐱' },
  { name: 'גיא', avatar: '🐶' },
  { name: 'אלה', avatar: '🐰' },
];

const MAX_BOTS = 10;
const MAX_ROOM_PLAYERS = 16;

function normalizeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_BOTS, Math.floor(n)));
}

// Pick names that are not already used by a human or another bot. When the
// identity pool runs out, suffix the reused name so every player stays unique.
function pickBotIdentities(existingNames = [], count = 4) {
  const wanted = normalizeCount(count);
  const used = new Set(
    (Array.isArray(existingNames) ? existingNames : [])
      .map(name => String(name || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const available = BOT_IDENTITIES.filter(identity => !used.has(identity.name.toLowerCase()));
  const picked = [];
  while (picked.length < wanted) {
    const identity = available.shift() || BOT_IDENTITIES[picked.length % BOT_IDENTITIES.length];
    let name = identity.name;
    let suffix = 1;
    while (used.has(name.toLowerCase())) {
      suffix += 1;
      name = `${identity.name} ${suffix}`;
    }
    used.add(name.toLowerCase());
    picked.push({ name, avatar: identity.avatar });
  }
  return picked;
}

// Most bots are decent but not perfect. A miss picks one of the other options.
function chooseBotAnswer(correctIndex, optionCount, skill = 0.68, random = Math.random) {
  const total = Math.max(0, Math.floor(Number(optionCount) || 0));
  const correct = Number.isInteger(correctIndex) ? correctIndex : -1;
  if (total < 2) return 0;
  if (correct >= 0 && correct < total && random() < Math.max(0, Math.min(1, skill))) return correct;
  const wrong = [];
  for (let index = 0; index < total; index += 1) {
    if (index !== correct) wrong.push(index);
  }
  if (!wrong.length) return 0;
  return wrong[Math.floor(random() * wrong.length)] ?? 0;
}

// Courtroom votes are comedy-only. Bots prefer a human target when one is
// available so a consented photo can appear in the reveal; otherwise they vote
// for another connected player. Never self-vote.
function chooseBotVote(players, selfId, random = Math.random) {
  const table = players && typeof players === 'object' ? Object.values(players) : [];
  const candidates = table.filter(player =>
    player && player.connected && String(player.id) !== String(selfId)
  );
  if (!candidates.length) return null;
  const humans = candidates.filter(player => !player.isBot);
  const pool = humans.length ? humans : candidates;
  return pool[Math.floor(random() * pool.length)] || null;
}

module.exports = {
  BOT_IDENTITIES,
  MAX_BOTS,
  MAX_ROOM_PLAYERS,
  normalizeCount,
  pickBotIdentities,
  chooseBotAnswer,
  chooseBotVote,
};
