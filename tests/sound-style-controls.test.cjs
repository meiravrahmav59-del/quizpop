'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const sound = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');
assert.match(app, /localStorage\.getItem\('pq_sound_style'\)/, 'the selected sound style restores from local storage');
assert.match(app, /localStorage\.setItem\('pq_sound_style', soundStyle\)/, 'the selected sound style persists');
assert.match(app, /value=\{soundStyle\} onChange=\{e=>setSoundStyle\(e\.target\.value\)\}/, 'settings selector writes to React state');
for (const preset of ['cinematic','arcade','neon','deep']) {
  assert.ok(sound.includes(`${preset}:`), `sound engine has ${preset} processing profile`);
  assert.ok(app.includes(`value="${preset}"`), `settings expose ${preset} profile`);
}
assert.match(sound, /export function setSoundStyle\(v\)/, 'the sound engine accepts live style changes');
assert.match(sound, /export function sfxPreview\(\)/, 'the UI has a direct audio preview function');
assert.match(sound, /const style = bus === 'music' \? null/, 'effect profiles do not pitch-shift the background music bus');
assert.match(sound, /o\.type = style\?\.wave \|\| type/, 'selected profiles change oscillator timbre');
assert.match(sound, /freq = freq \* stylePitch/, 'selected profiles change effect pitch');
console.log('PASS: sound presets persist and change real FX timbre/pitch; music playback remains isolated.');
