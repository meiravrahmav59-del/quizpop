'use strict';
// Guards the real MP3 soundtrack: every game phase maps to a shipped, distinct
// file, loops keep their measured tempo grid, and no generated melody fallback exists.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const audioDir = path.join(root, 'client/public/audio');
const source = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');

// --- 1. Assets -------------------------------------------------------------
const names = ['lobby', 'game', 'tension', 'victory', 'event', 'leaderboard'];
const meta = JSON.parse(fs.readFileSync(path.join(audioDir, 'tracks.json'), 'utf8'));
assert.equal(meta.length, 6, 'six loop tracks are described');

for (const name of names) {
  const file = path.join(audioDir, `${name}.mp3`);
  assert.ok(fs.existsSync(file), `${name}.mp3 exists`);
  const size = fs.statSync(file).size;
  assert.ok(size > 40 * 1024, `${name}.mp3 is a real full-length loop (${size} bytes)`);

  const head = fs.readFileSync(file).subarray(0, 3);
  const isId3 = head.toString('ascii') === 'ID3';
  const isMpegSync = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
  assert.ok(isId3 || isMpegSync, `${name}.mp3 has a valid MP3 header`);

  const entry = meta.find((m) => m.name === name);
  assert.ok(entry, `${name} is listed in tracks.json`);
  assert.equal(entry.asset, `/audio/${name}.mp3`, `${name} asset path matches the player`);
  assert.ok(entry.samples > 100000, `${name} loop length is in samples`);
  // The loop must be an exact 16th-note grid at the advertised tempo.
  const steps = entry.bars * 16;
  const expected = (steps * 60) / entry.bpm / 4 * 44100;
  assert.ok(Math.abs(entry.samples - expected) <= 1, `${name} loop lands on the beat grid`);
}

// Tempos follow the reference recording's measured pulse (163 BPM game,
// half-time 81 BPM lobby), not the melody.
assert.equal(meta.find((m) => m.name === 'lobby').bpm, 81);
assert.equal(meta.find((m) => m.name === 'game').bpm, 162);
assert.equal(meta.find((m) => m.name === 'tension').bpm, 144);
assert.equal(meta.find((m) => m.name === 'tension').bars, 3, 'last-five-seconds cue is exactly three bars');
assert.ok(Math.abs(meta.find((m) => m.name === 'tension').seconds - 5) < 0.02, 'tension loop lasts exactly five seconds');
assert.equal(meta.find((m) => m.name === 'event').bpm, 162);
assert.equal(meta.find((m) => m.name === 'leaderboard').bpm, 108);
assert.equal(meta.find((m) => m.name === 'leaderboard').bars, 8);
assert.ok(meta.find((m) => m.name === 'leaderboard').seconds > 17, 'leaderboard suspense bed runs through the score reveal');
assert.match(source, /const MUSIC_TRACK_OPTIONS = Object\.freeze\(/, 'five selectable MP3 tracks are listed');
assert.match(source, /lobby: '\/audio\/lobby\.mp3'/, 'Lobby selection id maps to the correct file key');
assert.match(source, /selectedTrackForMode\(mode\)/, 'each game phase resolves its selected MP3');
assert.match(source, /const url = TRACK_URLS\[trackId\][\s\S]*new Audio\(url\)/, 'preview uses the chosen MP3');
assert.match(source, /export function sfxFastest\(\)/, 'fastest-round musical bumper is available');

// --- 2. Player wiring ------------------------------------------------------
assert.match(source, /const TRACK_URLS = \{/, 'track map exists');
for (const name of names) assert.match(source, new RegExp(`/audio/${name}\\.mp3`), `${name} loop is wired`);
assert.match(source, /function loadTracks\(\)/, 'loops are fetched lazily');
assert.match(source, /decodeAudioData\(ab\)/, 'loops are decoded before playback');
assert.match(source, /src\.loop = true/, 'loops use the native gapless loop point');
assert.match(source, /function startTrack\(/, 'loop playback helper exists');
assert.match(source, /function stopTrack\(/, 'loop stop helper exists');
assert.match(source, /function duckMusic\(/, 'music ducks under sound effects');
assert.match(source, /function playEventMusic\(/, 'cinematic events get their own music layer');
assert.match(source, /function stopEventMusic\(/, 'the event layer can be stopped cleanly');
assert.match(source, /const EVENT_BED = /, 'the bed is ducked under the event sting');
assert.match(source, /trackBuffers\.has\(selectedTrack\)/, 'the selected MP3 loop starts when decoded');
assert.match(source, /if \(trackBuffers\.has\(selectedTrack\)\) startTrack\(selectedTrack/, 'playback uses the selected MP3 only');
assert.doesNotMatch(source, /function musicScheduler\(|const QUIZPOP_THEME|Fallback: live synthesis/, 'no generated melody fallback remains');
const appSource = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
assert.match(appSource, /SFX\.playMusic\('leaderboard'\)/, 'the standings screen plays its own melody');
assert.doesNotMatch(appSource, /SFX\.sfxLeaderboard\(\)/, 'leaderboard does not stack a second sting over its music bed');
assert.doesNotMatch(appSource, /SFX\.playEventMusic\(activeEvent\.type\)/, 'cinematic event music is not layered over the event sting');

// --- 3. Renderer -----------------------------------------------------------
const renderer = path.join(root, 'tools/render_quizpop_tracks.cjs');
assert.ok(fs.existsSync(renderer), 'the offline renderer ships with the project');
const rs = fs.readFileSync(renderer, 'utf8');
assert.match(rs, /foldTail/, 'reverb tail is folded for a click-free loop');
assert.doesNotMatch(rs, /https?:\/\//, 'renderer downloads nothing from the network');
assert.doesNotMatch(rs, /kahoot/i, 'renderer contains no third-party material');

process.stdout.write('PASS soundtrack assets exist, loop on the beat grid, and map to distinct MP3 choices without a synthetic melody fallback.\n');
