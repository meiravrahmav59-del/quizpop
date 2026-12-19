'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'client/src/cinematic-art-pack-v4.css'), 'utf8');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const base = path.join(root, 'client/public/assets/cinematic');
const assets = [
  'quizpop-arena-home.webp', 'quizpop-question-platform.webp', 'quizpop-answer-chamber.webp',
  'quizpop-curtain-stage.webp', 'quizpop-winners-podium.webp', 'quizpop-courtroom-gavel.webp',
  'quizpop-escape-portal.webp', 'quizpop-champion-screen.webp', 'quizpop-player-entry.webp',
];
assert.match(main, /import ['"]\.\/cinematic-art-pack-v4\.css['"]/, 'V4 art layer is loaded after earlier visual themes');
for (const asset of assets) {
  const full = path.join(base, asset);
  assert.ok(fs.existsSync(full), `missing dedicated art asset ${asset}`);
  const data = fs.readFileSync(full);
  assert.ok(data.length > 12000, `${asset} is not a real rendered asset`);
  assert.equal(data.subarray(0, 4).toString('ascii'), 'RIFF', `${asset} has a WebP RIFF header`);
  assert.equal(data.subarray(8, 12).toString('ascii'), 'WEBP', `${asset} is a valid WebP container`);
  assert.ok(css.includes(asset), `${asset} is referenced by the active art stylesheet`);
}
for (const cls of ['.quizpop-home', '.quizpop-host-lobby', '.quizpop-host-question', '.quizpop-host-reveal', '.quizpop-player-join', '.quizpop-player-question', '.quizpop-player-result', '.quizpop-courtroom-vote', '.quizpop-escape-screen', '.quizpop-podium-shell', '.quiz-board-stage']) {
  assert.ok(css.includes(cls), `missing dedicated screen art mapping for ${cls}`);
}
assert.match(app, /question\.mode === 'escape' \? ' quizpop-escape-screen'/, 'host escape questions get their dedicated environment');
assert.match(app, /playerQuestion\.mode === 'escape' \? ' quizpop-escape-screen'/, 'player escape questions get their dedicated environment');
console.log('PASS: all nine new cinematic art assets are valid, loaded, and mapped to active game screens.');
