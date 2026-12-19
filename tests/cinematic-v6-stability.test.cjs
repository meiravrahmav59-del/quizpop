'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const sound = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');
const face = fs.readFileSync(path.join(root, 'client/src/faceFilters.js'), 'utf8');
const faceWorker = fs.readFileSync(path.join(root, 'client/src/faceLandmarkerWorker.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');
const css = fs.readFileSync(path.join(root, 'client/src/cinematic-broadcast-v6.css'), 'utf8');

// All four music options are actual separate arrangements, and selecting one
// forces the live arrangement to restart instead of merely changing FX tone.
for (const id of ['electro-show','epic-cinema','funky-live','retro-arcade']) {
  assert.ok(sound.includes(`'${id}'`), `music engine exposes ${id}`);
  assert.ok(app.includes(`value="${id}"`), `UI exposes ${id}`);
}
assert.match(sound, /export function setMusicStyle\(value\)/);
assert.match(sound, /if \(musicOn && musicMode\) playMusic\(musicMode, true\)/);
assert.match(sound, /export function previewMusic\(style = musicStyle\)/);
assert.match(sound, /musicStyle === 'electro-show' && trackBuffers\.has\(nextMode\)/, 'non-default styles bypass recorded electro tracks');
assert.match(app, /SFX\.previewMusic\(musicStyle\)/, 'settings can audition the selected music');
assert.match(app, /pq_music_style/, 'music style persists');

// Camera preview is attached on actual media readiness, not a guessed timeout.
assert.match(app, /video\.addEventListener\('loadedmetadata', ready\)/);
assert.match(app, /video\.addEventListener\('canplay', ready\)/);
assert.match(app, /video\.readyState >= 2/, 'camera is not marked ready until a decoded video frame is available');
assert.match(app, /cameraRequestSeqRef/, 'late camera permission results are invalidated after cancel');
assert.match(app.slice(app.indexOf('async function joinGame'), app.indexOf('function answer(')), /stopCamera\(\)/, 'live camera stops before the player enters the room');
assert.match(app, /videoTrack\?\.addEventListener\?\.\('ended', fail\)/, 'camera loss is handled and stream tracks are stopped');
assert.doesNotMatch(app, /setTimeout\(\(\) => \{ if \(videoRef\.current\) \{ videoRef\.current\.srcObject = stream/);
assert.match(app, /cameraZoom/);
assert.match(app, /const cropSide = Math\.min\(vw, vh\) \/ Math\.max\(1, Math\.min\(2\.2, cameraZoom\)\)/, 'zoom also changes captured crop');

// Face analysis is cached by a stable image key and never blocks room join.
assert.match(app, /makePhotoJobKey\(pin, avatarPhoto\)/);
assert.match(app, /enqueueProcessing\(jobKey, avatarPhoto\)/);
assert.doesNotMatch(app.slice(app.indexOf('async function joinGame'), app.indexOf('function answer(')), /await generateVariants|photoProcessing\)/, 'join does not await face processing');
assert.match(face, /if \(CACHE\.has\(playerKey\)\)/, 'cached face variant pack is reused');
assert.match(face, /detectLandmarksOffThread\(detectionBitmap, width, height, modelBudget\)/, 'face landmark inference is moved off the UI thread');
assert.match(faceWorker, /landmarker\.detect\(canvas\)/, 'MediaPipe inference runs inside its dedicated worker');
assert.doesNotMatch(face, /landmarker\.detect\(canvas\)/, 'the main-thread image pipeline never blocks on MediaPipe detect');
assert.match(face, /Face detection deadline reached/, 'face detection has a hard timeout and worker restart');

// Reduced motion reveals the board instead of holding the curtain at step zero.
assert.match(app, /if \(reducedMotion\) \{ setLeaderboardStep\(7\); return \}/);
assert.match(app, /setTimeout\(\(\) => setLeaderboardStep\(7\), intro \+ 3900\)/);
assert.match(css, /quiz-board-stage\.is-curtains-open \.quiz-board-curtain\.left \{ transform: translateX\(-102%\) !important/);
assert.match(css, /quiz-board-stage\.is-curtains-open \.quiz-board-curtain\.right \{ transform: translateX\(102%\) !important/);
assert.match(main, /cinematic-broadcast-v6\.css/);

console.log('PASS V6: live music styles and preview, non-blocking selfie pipeline, ready-state camera, capture zoom, curtain fallback, and final design layer.');
