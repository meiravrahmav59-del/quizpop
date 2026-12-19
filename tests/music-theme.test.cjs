'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const audioDir = path.join(root, 'client/public/audio');

const options = ['lobby', 'game', 'tension', 'leaderboard', 'victory'];
const hashes = new Set();
for (const id of options) {
  const file = path.join(audioDir, `${id}.mp3`);
  assert.ok(fs.existsSync(file), `${id} MP3 exists`);
  const data = fs.readFileSync(file);
  assert.ok(data.length > 40_000, `${id} is a real audio file`);
  hashes.add(crypto.createHash('sha256').update(data).digest('hex'));
  assert.ok(source.includes(`${id}: '/audio/${id}.mp3'`), `${id} maps to its own public URL`);
}
assert.equal(hashes.size, options.length, 'all five gameplay music choices use different MP3 content');
assert.match(source, /const MUSIC_TRACK_OPTIONS = Object\.freeze\(\[/, 'real MP3 choices are exposed');
assert.match(source, /const MUSIC_PHASES = Object\.freeze\(/, 'each stage has a selectable track');
assert.match(source, /export function setMusicTrackSelections\(/, 'selected track can be changed live');
assert.match(source, /export function previewMusicTrack\(/, 'selected MP3 can be previewed');
assert.match(source, /const url = TRACK_URLS\[trackId\][\s\S]*new Audio\(url\)/, 'preview plays the selected MP3 file');
assert.match(source, /trackBuffers\.has\(selectedTrack\)\) startTrack\(selectedTrack/, 'gameplay starts the chosen decoded MP3');
assert.doesNotMatch(source, /QUIZPOP_THEME|QUIZPOP_LOBBY|QUIZPOP_VICTORY|function musicScheduler\(/, 'background melody is never synthesized');
assert.doesNotMatch(source, /Fallback: live synthesis|live synth remains as a fallback|function musicScheduler\(|const QUIZPOP_THEME/, 'missing MP3 never triggers generated music');
assert.match(app, /SFX\.previewMusicTrack\(musicTrackSelections\[mode\]\)/, 'settings preview the selected track');
assert.match(app, /SFX\.setMusicTrackSelections\(p\.musicTrackSelections\)/, 'server shares the host selection with players');
console.log('PASS: five distinct MP3 tracks are wired to the five game phases; no generated melody fallback remains.');
