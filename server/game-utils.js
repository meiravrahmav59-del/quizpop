'use strict';

/**
 * Kahoot-style speed scoring for a correct single-select answer.
 * Answers received in under 500ms receive the maximum. Otherwise, points
 * decline continuously with response time and are rounded only once at the end:
 * maxPoints * (1 - (responseMs / totalMs) / 2).
 * Incorrect and unanswered questions always score zero.
 */
function calcPoints(correct, responseMs, totalMs, maxPoints = 1000) {
  if (!correct) return 0;
  const safeMax = Math.max(0, Number(maxPoints) || 0);
  const safeTotal = Math.max(1000, Number(totalMs) || 1000);
  const numericResponse = Number(responseMs);
  const elapsedMs = Number.isFinite(numericResponse)
    ? Math.max(0, Math.min(safeTotal, numericResponse))
    : safeTotal;
  if (elapsedMs < 500) return Math.round(safeMax);
  const speedFactor = 1 - (elapsedMs / safeTotal) / 2;
  return Math.max(0, Math.min(Math.round(safeMax), Math.round(safeMax * speedFactor)));
}

function createComboMilestonePayload(player, points, metadata = {}) {
  const source = player && typeof player === 'object' ? player : {};
  const meta = metadata && typeof metadata === 'object' ? metadata : {};
  const earned = Number(points);
  const total = Number(source.score);
  const streak = Number(source.streak);
  const payload = {
    x2Active: true,
    auto: true,
    streak: Number.isFinite(streak) ? Math.max(0, Math.floor(streak)) : 0,
    name: String(source.name || 'שחקן').slice(0, 24),
    playerId: String(source.id || ''),
    points: Number.isFinite(earned) ? Math.max(0, Math.round(earned)) : 0,
    total: Number.isFinite(total) ? Math.max(0, Math.round(total)) : 0,
  };
  if (Number.isFinite(Number(meta.questionNumber))) payload.questionNumber = Math.max(1, Math.floor(Number(meta.questionNumber)));
  if (Number.isFinite(Number(meta.phaseId))) payload.phaseId = Math.max(0, Math.floor(Number(meta.phaseId)));
  return payload;
}

const FASTEST_ROUND_BONUS = 250;

/**
 * Award the once-per-round speed bonus to the quickest correct answerer.
 * The round stays "open" until the leaderboard is shown (or the game ends),
 * so the fastest correct answer across all three questions wins the bonus.
 * Mutates the player and the roundFastest marker, and is idempotent.
 */
function awardRoundFastestBonus(players, roundFastest, bonus = FASTEST_ROUND_BONUS) {
  if (!roundFastest || !roundFastest.id) return null;
  if (roundFastest.bonusAwarded) return null;
  const player = players && players[roundFastest.id];
  roundFastest.bonusAwarded = true;
  if (!player) return null;
  const amount = Math.max(0, Math.round(Number(bonus) || 0));
  if (!amount) return null;
  player.score = Math.max(0, Math.round(Number(player.score) || 0)) + amount;
  if (Number.isFinite(Number(player.lastPoints))) player.lastPoints = Number(player.lastPoints) + amount;
  roundFastest.bonus = amount;
  return { id: String(player.id), name: String(player.name || roundFastest.name || ''), bonus: amount, total: player.score };
}

function normalizePin(value) {  return String(value ?? '').replace(/\D/g, '').slice(0, 6);
}

// QUIZPOP's requested rhythm: show the progress board after every third
// question, and always show a final board before the podium.
function shouldShowLeaderboardAfterQuestion(questionNumber, interval = 3, totalQuestions = null) {
  const q = Number(questionNumber);
  const every = Math.max(1, Math.floor(Number(interval) || 3));
  const total = Number(totalQuestions);
  if (!Number.isInteger(q) || q < 1) return false;
  return q % every === 0 || (Number.isInteger(total) && total > 0 && q === total);
}

function getEscapeLockProgress(quiz, questionIndex) {
  const questions = Array.isArray(quiz) ? quiz : [];
  const index = Math.max(-1, Math.min(questions.length - 1, Math.floor(Number(questionIndex) || 0)));
  const totalLocks = questions.filter((question) => question?.type !== 'courtroom').length;
  const lockIndex = questions.slice(0, index + 1).filter((question) => question?.type !== 'courtroom').length;
  return { lockIndex, totalLocks };
}

function isCurrentPhase(expectedPhaseId, currentPhaseId) {
  return Number.isInteger(expectedPhaseId) && expectedPhaseId === currentPhaseId;
}

// Returns the committed response when a request repeats the phase that it
// already advanced. The caller must still verify host ownership first.
function cachedPhaseAdvance(lastAdvance, requestedPhaseId) {
  if (!lastAdvance || !Number.isInteger(requestedPhaseId)) return null;
  if (lastAdvance.fromPhaseId !== requestedPhaseId || !lastAdvance.result) return null;
  return { ...lastAdvance.result, duplicate: true, actionId: lastAdvance.actionId || null };
}

module.exports = { calcPoints, createComboMilestonePayload, normalizePin, shouldShowLeaderboardAfterQuestion, getEscapeLockProgress, isCurrentPhase, cachedPhaseAdvance, awardRoundFastestBonus, FASTEST_ROUND_BONUS };
