'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');
const css = fs.readFileSync(path.join(root, 'client/src/design-v11.css'), 'utf8');

const requiredScreens = [
  'quizpop-home', 'quizpop-create', 'quizpop-settings', 'quizpop-editor-shell',
  'quizpop-host-lobby', 'quizpop-courtroom-vote', 'quizpop-player-courtroom',
  'quizpop-host-question', 'quizpop-host-reveal',
  'quizpop-board', 'quizpop-host-podium', 'quizpop-player-join',
  'quizpop-player-lobby', 'quizpop-player-question', 'quizpop-player-wait',
  'quizpop-player-result', 'quizpop-player-podium', 'quizpop-summary',
];
for (const name of requiredScreens) {
  assert.ok(app.includes(name), `screen class missing: ${name}`);
}
assert.ok(main.includes("import './design-v11.css'"), 'design stylesheet is not imported');
assert.ok(css.includes('.quizpop-live-screen .answer-btn'), 'live answer styling missing');
assert.ok(css.includes('@media (max-width: 760px)'), 'mobile layout rules missing');
assert.doesNotMatch(css, /@keyframes|\banimation\s*:/i, 'design layer must not change effect animations');
for (const protectedSelector of ['.cinematic-overlay', '.psy-bg', '.warp', '.grain', '.qintro', '.courtroom-screen']) {
  assert.ok(!css.includes(protectedSelector), `protected effect selector must not be overridden: ${protectedSelector}`);
}
console.log('PASS v11 design screen coverage, stylesheet import, responsive rules, and effects isolation');
