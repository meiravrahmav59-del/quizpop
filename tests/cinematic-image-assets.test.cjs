const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');
const cssPath = path.join(root, 'client/src/cinematic-image-upgrade.css');
const css = fs.readFileSync(cssPath, 'utf8');
const assets = path.join(root, 'client/public/assets/cinematic');
const empty = path.join(assets, 'quizpop-victory-podium-empty.webp');
const showcase = path.join(assets, 'quizpop-victory-podium-showcase.webp');

assert.match(main, /import '\.\/cinematic-image-upgrade\.css'/, 'cinematic image stylesheet is loaded');
assert.ok(fs.existsSync(empty), 'live-safe blank podium background exists');
assert.ok(fs.existsSync(showcase), 'showcase reference image exists');
assert.match(css, /quizpop-victory-podium-empty\.webp/, 'live podium background is referenced');
assert.match(css, /podium-column\s*\{\s*display:\s*none\s*!important/s, 'live CSS avoids drawing a second podium on top of the artwork');
assert.match(css, /quizpop-host-reveal/, 'answer reveal receives the broadcast palette');
assert.match(css, /quiz-board-stage/, 'leaderboard receives the broadcast palette');
assert.doesNotMatch(css, /quizpop-victory-podium-showcase\.webp/, 'sample names/scores are never used as the live background');
for (const file of [empty, showcase]) {
  assert.ok(fs.statSync(file).size > 100_000, `${path.basename(file)} is not an empty placeholder`);
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', `${path.basename(file)} has a RIFF header`);
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', `${path.basename(file)} is a valid WebP container`);
}
console.log('PASS: cinematic image assets are present, loaded, and live-safe.');
