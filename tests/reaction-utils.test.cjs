'use strict';
const assert = require('node:assert/strict');
const {
  ALLOWED_REACTIONS,
  REACTION_COOLDOWN_MS,
  normalizeReactionEmoji,
  canSendReaction,
} = require('../server/reaction-utils');

assert.deepEqual(ALLOWED_REACTIONS, ['😂', '🔥', '😱', '👏', '🤯', '👑']);
for (const emoji of ALLOWED_REACTIONS) assert.equal(normalizeReactionEmoji(emoji), emoji);
for (const invalid of [null, undefined, '', '💣', '😂😂', 3, {}]) assert.equal(normalizeReactionEmoji(invalid), null);
assert.equal(REACTION_COOLDOWN_MS, 900);
assert.equal(canSendReaction(undefined, 1000), true, 'first reaction is allowed');
assert.equal(canSendReaction(1000, 1899), false, 'cooldown blocks a fast repeat');
assert.equal(canSendReaction(1000, 1900), true, 'reaction is allowed at cooldown boundary');
assert.equal(canSendReaction('not-a-time', 1900), true, 'invalid previous timestamp fails open for usability');
assert.equal(canSendReaction(1000, Number.NaN), false, 'invalid current time is rejected');
console.log('PASS reaction allow-list, validation, and per-player cooldown');
