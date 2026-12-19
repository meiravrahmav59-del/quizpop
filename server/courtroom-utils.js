'use strict';

/**
 * Resolve a courtroom round without touching player scores or streaks.
 * Votes from missing/disconnected voters, missing/disconnected targets, and
 * self-votes are ignored so a stale socket cannot decide the result.
 */
function resolveCourtroomVotes(votes, players, random = Math.random) {
  const table = players && typeof players === 'object' ? players : {};
  const connectedIds = new Set(
    Object.values(table).filter((player) => player && player.connected).map((player) => String(player.id))
  );
  const counts = new Map();
  let totalVotes = 0;

  for (const [voterIdRaw, targetIdRaw] of Object.entries(votes || {})) {
    const voterId = String(voterIdRaw);
    const targetId = String(targetIdRaw);
    if (!connectedIds.has(voterId) || !connectedIds.has(targetId) || voterId === targetId) continue;
    counts.set(targetId, (counts.get(targetId) || 0) + 1);
    totalVotes += 1;
  }

  const highest = Math.max(0, ...counts.values());
  const tiedIds = highest > 0
    ? [...counts.entries()].filter(([, count]) => count === highest).map(([id]) => id)
    : [];
  const choice = Number(random());
  const safeRandom = Number.isFinite(choice) ? Math.min(0.999999999, Math.max(0, choice)) : 0;
  const targetId = tiedIds.length ? tiedIds[Math.floor(safeRandom * tiedIds.length)] : null;

  return {
    targetId,
    votes: highest,
    totalVotes,
    tie: tiedIds.length > 1,
    noVotes: !targetId,
    counts: Object.fromEntries(counts),
  };
}


/** Keep only non-image courtroom metadata in the room snapshot after the live reveal. */
function redactCourtroomReveal(result) {
  return {
    ...(result && typeof result === 'object' ? result : {}),
    photo: null,
    funnyPhoto: null,
    funnyStyle: null,
    hasPhotoConsent: false,
  };
}

module.exports = { resolveCourtroomVotes, redactCourtroomReveal };
