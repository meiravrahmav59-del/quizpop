'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const sound = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'client/src/cinematic-upgrade.css'), 'utf8');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');

assert.match(app, /function GlobalQuickSettings\(\)/, 'always-on quick settings component exists');
assert.match(app, /createRoot\(host\)/, 'quick settings mount independently of conditional screen returns');
assert.match(app, /qp-global-gear/, 'the top-left settings gear is rendered');
assert.match(app, /role="dialog"/, 'the quick settings panel is accessible as a dialog');
assert.match(app, /quizpop:audio-settings/, 'quick audio controls synchronize to the main app state');
assert.match(app, /localStorage\.setItem\('pq_reduced_motion'/, 'motion preference persists');
assert.match(app, /\['courtroom','בית משפט'\]/, 'sound picker includes courtroom sound');
assert.match(app, /SFX\.previewSound\(key, sounds\[key\]/, 'each sound has a preview action');

assert.match(app, /qp-mode-grid/, 'the game mode picker uses the redesigned card grid');
for (const mode of ['classic','team','escape','practice','fast']) assert.match(css, new RegExp('\\.qp-mode-' + mode + '\\s*\\{'), `${mode} mode card has a dedicated visual theme`);
assert.match(app, /setGameMode\('fast'\).*timeLimit: 10/s, 'fast challenge visibly selects and applies ten-second questions');
assert.match(app, /if \(gameMode === 'fast'\) setQuiz\(rows => rows\.map\(row => \(\{ \.\.\.row, timeLimit: 20 \}\)\)\)/, 'choosing another game mode clears fast challenge state');

assert.match(app, /setRevealStatsVisible\(true\).*1450/, 'answer statistics wait for the anticipation phase');
assert.match(app, /ScoreTicker from=\{0\} to=\{pct\} start=\{revealStatsVisible\} duration=\{reducedMotion \? 0 : 900\}/, 'percentages count upward after the reveal begins');
assert.match(app, /<FinaleCountdown count=\{podiumIntroCount\}/, 'final show countdown precedes both host and player podium');
assert.match(app, /setPodiumIntroCount\(3\); setScreen\(role === 'host' \? 'host_podium' : 'player_podium'\)/, 'final results are hidden before the podium screen becomes active');
assert.match(app, /setPodiumStage\(1\).*2550/, 'third place is the first reveal after the countdown');
assert.match(app, /setPodiumStage\(2\).*6250/, 'second place is revealed after third place');
assert.match(app, /setPodiumStage\(3\).*9950/, 'winner is revealed last with a victory cue');

for (const preset of ['original','cinematic','arcade','retro','soft']) assert.match(sound, new RegExp(`${preset}:`), `${preset} sound preset exists`);
assert.match(sound, /export function setSoundPreset\(/, 'sound choices can be changed independently per event');
assert.match(sound, /SOUND_EVENT_KEYS = \['join','start','countdown'/, 'join, start and countdown sounds are independently configurable');
assert.match(sound, /if \(playSelectedSound\('start'\)\) return/, 'game start uses the selected sound');
assert.match(sound, /if \(playSelectedSound\('countdown'\)\) return/, 'both finale countdown ticks use the selected sound');
assert.match(sound, /export function previewSound\(/, 'sound preview is implemented');
assert.match(sound, /function playSoundVariant\(/, 'the sound styles are locally synthesized');
assert.match(sound, /localStorage\.setItem\('pq_sound_presets'/, 'sound choices persist locally');
assert.match(sound, /if \(playSelectedSound\('podium'\)\) return/, 'podium effects honor the user selection');
assert.match(sound, /if \(playSelectedSound\('event'\)\) return/, 'special game effects honor the user selection');

assert.match(main, /import '\.\/cinematic-upgrade\.css'/, 'cinematic CSS is loaded after the previous design layer');
assert.match(css, /\.qp-mode-card\.is-selected/, 'selected mode has a clear neon highlight');
assert.match(css, /\.qp-global-gear\s*\{\s*position:fixed; left:/, 'settings gear stays fixed at top-left even in RTL');
assert.match(css, /\.qp-quick-sound-row/, 'sound selector rows are styled');
assert.match(css, /@keyframes qp-reveal-card/, 'answer cards reveal with motion');
assert.match(css, /@keyframes qp-number-burst/, 'final countdown has an impact reveal');
console.log('PASS cinematic mode picker, global settings, per-event audio, animated percentage reveal, and final countdown choreography.');
