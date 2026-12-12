'use strict';

const ALLOWED_REACTIONS = Object.freeze(['😂', '🔥', '😱', '👏', '🤯', '👑']);
const REACTION_COOLDOWN_MS = 900;

function normalizeReactionEmoji(value) {
  return typeof value === 'string' && ALLOWED_REACTIONS.includes(value) ? value : null;
}

function canSendReaction(lastSentAt, now = Date.now(), cooldownMs = REACTION_COOLDOWN_MS) {
  const last = Number(lastSentAt);
  const current = Number(now);
  const cooldown = Math.max(0, Number(cooldownMs) || REACTION_COOLDOWN_MS);
  if (!Number.isFinite(current)) return false;
  return !Number.isFinite(last) || current - last >= cooldown;
}

module.exports = { ALLOWED_REACTIONS, REACTION_COOLDOWN_MS, normalizeReactionEmoji, canSendReaction };