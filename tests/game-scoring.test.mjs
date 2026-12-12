import assert from 'node:assert/strict'
import { pointsForElapsedMs } from '../client/src/gameScoring.js'

const cases = [
  ['under 500ms earns full points', pointsForElapsedMs(1000, 20, 499), 1000],
  ['500ms uses continuous formula', pointsForElapsedMs(1000, 20, 500), 988],
  ['one second earns 975', pointsForElapsedMs(1000, 20, 1000), 975],
  ['ten seconds earns 750', pointsForElapsedMs(1000, 20, 10000), 750],
  ['deadline earns half points', pointsForElapsedMs(1000, 20, 20000), 500],
  ['double points multiplier remains available', pointsForElapsedMs(1000, 20, 1000, 2), 1950],
  ['negative elapsed time is clamped', pointsForElapsedMs(1000, 20, -50), 1000],
]
for (const [name, actual, expected] of cases) {
  assert.equal(actual, expected, name)
  process.stdout.write(`PASS ${name}\n`)
}
process.stdout.write(`\n${cases.length} live score tests passed.\n`)
