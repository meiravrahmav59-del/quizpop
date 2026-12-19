'use strict';

const assert = require('node:assert/strict');
const {
  MAX_BOTS,
  normalizeCount,
  pickBotIdentities,
  chooseBotAnswer,
  chooseBotVote,
} = require('../server/bot-players');

// normalizeCount clamps to a sane bot range.
assert.equal(normalizeCount(undefined), 0);
assert.equal(normalizeCount('4'), 4);
assert.equal(normalizeCount(-3), 0);
assert.equal(normalizeCount(99), MAX_BOTS);
assert.equal(normalizeCount(2.9), 2);

// Names stay unique and never collide with a human already in the room.
const names = pickBotIdentities(['נועה', 'מאיר'], 5).map(bot => bot.name);
assert.equal(names.length, 5);
assert.equal(new Set(names.map(name => name.toLowerCase())).size, 5);
assert.ok(!names.includes('נועה'));
assert.ok(names.every(name => typeof name === 'string' && name.length > 0));

// More bots than the identity pool still produces unique names.
const many = pickBotIdentities([], MAX_BOTS + 3).map(bot => bot.name);
assert.equal(new Set(many).size, many.length);

// A perfect bot always hits the correct option; a zero-skill bot never does.
for (let i = 0; i < 20; i += 1) {
  assert.equal(chooseBotAnswer(2, 4, 1), 2);
  assert.notEqual(chooseBotAnswer(2, 4, 0), 2);
}
// Wrong answers stay inside the option range.
for (let i = 0; i < 50; i += 1) {
  const choice = chooseBotAnswer(0, 4, 0);
  assert.ok(choice >= 1 && choice < 4, `unexpected choice ${choice}`);
}
// Degenerate questions never crash.
assert.equal(chooseBotAnswer(-1, 2, 0.5) >= 0, true);
assert.equal(chooseBotAnswer(0, 1, 0.5), 0);

// Court votes skip yourself and prefer a human target when one exists.
const players = {
  a: { id: 'a', connected: true, isBot: true },
  b: { id: 'b', connected: true, isBot: true },
  c: { id: 'c', connected: true, isBot: false },
  d: { id: 'd', connected: false, isBot: false },
};
for (let i = 0; i < 20; i += 1) {
  const vote = chooseBotVote(players, 'a');
  assert.equal(vote.id, 'c', 'bots should prefer the connected human');
}
const botOnly = { a: players.a, b: players.b };
assert.equal(chooseBotVote(botOnly, 'a').id, 'b');
assert.equal(chooseBotVote({ only: players.a }, 'a'), null);

process.stdout.write('[PASS] virtual players: bounded counts, unique names, sane answers, and safe court votes.\n');
