'use strict';
const assert = require('node:assert/strict');
const { calcPoints, createComboMilestonePayload, normalizePin, shouldShowLeaderboardAfterQuestion, getEscapeLockProgress, isCurrentPhase, cachedPhaseAdvance, awardRoundFastestBonus, FASTEST_ROUND_BONUS } = require('../server/game-utils');

const cases = [
  ['wrong answer always scores zero', calcPoints(false, 0, 20000, 1000), 0],
  ['answer before 500ms receives full points', calcPoints(true, 499, 20000, 1000), 1000],
  ['500ms answer uses continuous speed formula', calcPoints(true, 500, 20000, 1000), 988],
  ['one second answer earns 975', calcPoints(true, 1000, 20000, 1000), 975],
  ['ten seconds answer earns 750', calcPoints(true, 10000, 20000, 1000), 750],
  ['answer at deadline earns half of maximum', calcPoints(true, 20000, 20000, 1000), 500],
  ['responses after duration are clamped to half score', calcPoints(true, 22000, 20000, 1000), 500],
  ['custom maximum is supported', calcPoints(true, 1000, 10000, 500), 475],
  ['zero or invalid max is safe', calcPoints(true, 500, 10000, 0), 0],
  ['PIN removes separators and non-digits', normalizePin('123-456'), '123456'],
  ['PIN is capped at six digits', normalizePin('123456789'), '123456'],
  ['empty PIN is safe', normalizePin(null), ''],
  ['no progress board after question 1', shouldShowLeaderboardAfterQuestion(1, 3, 10), false],
  ['no progress board after question 2', shouldShowLeaderboardAfterQuestion(2, 3, 10), false],
  ['progress board after question 3', shouldShowLeaderboardAfterQuestion(3, 3, 10), true],
  ['no progress board after question 5', shouldShowLeaderboardAfterQuestion(5, 3, 10), false],
  ['progress board after question 6', shouldShowLeaderboardAfterQuestion(6, 3, 10), true],
  ['final progress board after question 10', shouldShowLeaderboardAfterQuestion(10, 3, 10), true],
]
assert.equal(isCurrentPhase(4, 4), true, 'current phase accepted');
assert.equal(isCurrentPhase(3, 4), false, 'stale phase rejected');
const committed = { fromPhaseId: 8, actionId: 'advance-8-a1', result: { ok: true, status: 'question', phaseId: 9 } };
assert.deepEqual(cachedPhaseAdvance(committed, 8), { ok: true, status: 'question', phaseId: 9, duplicate: true, actionId: 'advance-8-a1' }, 'duplicate phase reuses committed transition');
assert.equal(cachedPhaseAdvance(committed, 7), null, 'older unrelated phase is not replayed');
const comboPayload = createComboMilestonePayload({ id: 'p-1', name: 'Alice', streak: 6, score: 6125 }, 875);
assert.deepEqual(comboPayload, {
  x2Active: true, auto: true, streak: 6, name: 'Alice', playerId: 'p-1', points: 875, total: 6125,
}, 'six-correct streak payload includes points earned without relying on an out-of-scope variable');
assert.equal(createComboMilestonePayload({ id: 'p-2', streak: 'not-a-number' }, Number.NaN).points, 0, 'invalid bonus points are safely normalized');

assert.deepEqual(getEscapeLockProgress([{type:'classic'},{type:'courtroom'},{type:'classic'},{type:'classic'}], 1), {lockIndex:1,totalLocks:3}, 'courtroom interlude does not use an escape lock');
assert.deepEqual(getEscapeLockProgress([{type:'classic'},{type:'courtroom'},{type:'classic'},{type:'classic'}], 2), {lockIndex:2,totalLocks:3}, 'escape lock numbering resumes after courtroom interlude');
assert.deepEqual(getEscapeLockProgress([{type:'courtroom'},{type:'classic'}], 1), {lockIndex:1,totalLocks:1}, 'escape lock count excludes courtroom-only questions');
process.stdout.write('PASS escape mode counts only normal questions as locks.\n');

// Fastest-of-round speed bonus: +250 once, to the quickest correct answerer.
assert.equal(FASTEST_ROUND_BONUS, 250, 'round speed bonus is 250 points');
const bonusPlayers = { p1: { id: 'p1', name: 'Dana', score: 1000, lastPoints: 700 }, p2: { id: 'p2', name: 'Amit', score: 900, lastPoints: 500 } };
const roundFastest = { id: 'p1', name: 'Dana', ms: 900 };
const bonus = awardRoundFastestBonus(bonusPlayers, roundFastest);
assert.deepEqual(bonus, { id: 'p1', name: 'Dana', bonus: 250, total: 1250 }, 'fastest answerer receives 250 bonus points');
assert.equal(bonusPlayers.p1.score, 1250, 'player total includes the speed bonus');
assert.equal(bonusPlayers.p2.score, 900, 'other players are untouched by the speed bonus');
assert.equal(roundFastest.bonus, 250, 'round marker records the awarded bonus');
assert.equal(awardRoundFastestBonus(bonusPlayers, roundFastest), null, 'bonus is never paid twice in the same round');
assert.equal(bonusPlayers.p1.score, 1250, 'repeat call cannot duplicate the bonus');
assert.equal(awardRoundFastestBonus(bonusPlayers, null), null, 'no fastest answer means no bonus');
assert.equal(awardRoundFastestBonus({}, { id: 'ghost' }), null, 'a missing player cannot break the payout');
process.stdout.write('PASS fastest-of-round +250 bonus is idempotent and score-safe.\n');

for (const [name, actual, expected] of cases) {
  assert.equal(actual, expected, name);
  process.stdout.write(`PASS ${name}\n`);
}
process.stdout.write(`\n${cases.length} game utility tests passed.\n`);
