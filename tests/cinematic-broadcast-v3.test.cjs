const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8')
const css = fs.readFileSync(path.join(root, 'client/src/cinematic-broadcast-v3.css'), 'utf8')

assert.match(main, /import ['"]\.\/cinematic-broadcast-v3\.css['"]/, 'V3 visual layer must be loaded by the app')
for (const selector of [
  '.quizpop-home', '.quizpop-create', '.quizpop-settings', '.quizpop-editor-shell',
  '.quizpop-host-lobby', '.quizpop-host-question', '.quizpop-host-reveal',
  '.quizpop-player-join', '.quizpop-player-lobby', '.quizpop-player-wait',
  '.quizpop-player-result', '.quizpop-courtroom-vote', '.quizpop-podium-shell',
]) {
  assert.ok(css.includes(selector), `missing visual coverage for ${selector}`)
}
assert.match(css, /--qpc-gold:/, 'cinematic gold token must be defined')
assert.match(css, /--qpc-bg:/, 'midnight stage token must be defined')
assert.match(css, /@media\s*\(max-width:\s*760px\)/, 'mobile layout rules must exist')
assert.match(css, /prefers-reduced-motion/, 'reduced motion support must remain')
assert.doesNotMatch(css, /display\s*:\s*none\s*!important/, 'visual pass must not hide functional UI')
console.log('PASS V3 broadcast theme is imported and covers home, authoring, host, player, courtroom, and podium screens.')
