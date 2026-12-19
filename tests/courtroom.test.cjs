'use strict';
const assert = require('node:assert/strict');
const { resolveCourtroomVotes, redactCourtroomReveal } = require('../server/courtroom-utils');

const players = Object.freeze({
  a: Object.freeze({ id: 'a', connected: true, score: 1200, streak: 4 }),
  b: Object.freeze({ id: 'b', connected: true, score: 900, streak: 2 }),
  c: Object.freeze({ id: 'c', connected: true, score: 500, streak: 0 }),
  d: Object.freeze({ id: 'd', connected: true, score: 300, streak: 1 }),
  offline: Object.freeze({ id: 'offline', connected: false, score: 9999, streak: 99 }),
});
const scoreSnapshot = Object.fromEntries(Object.entries(players).map(([id, p]) => [id, { score: p.score, streak: p.streak }]));

const top = resolveCourtroomVotes({ a: 'd', b: 'd', c: 'a', offline: 'd' }, players, () => 0);
assert.deepEqual(top, {
  targetId: 'd', votes: 2, totalVotes: 3, tie: false, noVotes: false,
  counts: { d: 2, a: 1 },
});
process.stdout.write('PASS highest accusation target is selected; offline vote is ignored.\n');

const tie = resolveCourtroomVotes({ a: 'b', b: 'a', c: 'd', d: 'c' }, players, () => 0.99);
assert.equal(tie.tie, true);
assert.equal(tie.targetId, 'c');
assert.equal(tie.votes, 1);
process.stdout.write('PASS tie is reported and resolved to one of the tied participants.\n');

const filtered = resolveCourtroomVotes({ a: 'a', b: 'missing', c: 'offline', offline: 'a' }, players, () => 0);
assert.equal(filtered.noVotes, true);
assert.equal(filtered.targetId, null);
assert.equal(filtered.totalVotes, 0);
process.stdout.write('PASS self-votes, missing targets, and disconnected votes are ignored.\n');

const none = resolveCourtroomVotes({}, players);
assert.equal(none.noVotes, true);
assert.equal(none.votes, 0);
process.stdout.write('PASS empty vote round closes without a selected participant.\n');

assert.deepEqual(Object.fromEntries(Object.entries(players).map(([id, p]) => [id, { score: p.score, streak: p.streak }])), scoreSnapshot,
  'vote resolution must not mutate player scores or streaks');
process.stdout.write('PASS vote resolution leaves all player points and streaks unchanged.\n');


const liveReveal = {
  targetName: 'Player', photo: 'data:image/jpeg;base64,original',
  funnyPhoto: 'data:image/webp;base64,distorted', funnyStyle: 'warp-1', hasPhotoConsent: true,
};
const storedReveal = redactCourtroomReveal(liveReveal);
assert.equal(storedReveal.targetName, 'Player');
assert.equal(storedReveal.photo, null);
assert.equal(storedReveal.funnyPhoto, null);
assert.equal(storedReveal.funnyStyle, null);
assert.equal(storedReveal.hasPhotoConsent, false);
assert.equal(liveReveal.photo, 'data:image/jpeg;base64,original', 'redaction does not mutate live broadcast payload');
process.stdout.write('PASS server room snapshot drops personal portrait data after the live reveal.\n');

process.stdout.write('\n6 courtroom logic/privacy tests passed.\n');
