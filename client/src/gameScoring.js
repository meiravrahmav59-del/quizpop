/**
 * Predict the points available for a correct answer using the same continuous
 * speed formula as the server (Kahoot-style). Under 500ms earns full points.
 */
export function pointsForElapsedMs(maxPoints, timeLimitSeconds, elapsedMs, multiplier = 1) {
  const max = Math.max(0, Number(maxPoints) || 0)
  const seconds = Math.max(1, Number(timeLimitSeconds) || 20)
  const totalMs = seconds * 1000
  const numericElapsed = Number(elapsedMs)
  const elapsed = Number.isFinite(numericElapsed)
    ? Math.max(0, Math.min(totalMs, numericElapsed))
    : totalMs
  const base = elapsed < 500
    ? Math.round(max)
    : Math.max(0, Math.min(Math.round(max), Math.round(max * (1 - (elapsed / totalMs) / 2))))
  return base * Math.max(1, Number(multiplier) || 1)
}
