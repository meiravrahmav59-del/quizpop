'use strict';
// Regression gate: V7 must remain a repair of the stable V5 app, not a reduced rewrite.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server/index.js'), 'utf8');
const sound = fs.readFileSync(path.join(root, 'client/src/soundSystem.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');

// Previous gameplay features remain present.
for (const marker of [
  "<option value=\"classic\">", "<option value=\"team\">", "<option value=\"escape\">",
  "<option value=\"courtroom\">", 'teamCount', 'setAutoCourtroom', 'setRandomizeAnswers',
  'combo_milestone', 'setBonusOffer', 'setPodiumStage', 'host_leaderboard', 'player_leaderboard',
  'DuckBonkReveal', 'PhotoConsentRevokeButton', 'player_join', 'host_next',
]) assert.ok(app.includes(marker), `preserved client feature: ${marker}`);
assert.match(server, /\['classic','team','practice','escape'\]/, 'server still accepts the established core game modes');
assert.match(server, /game\.roundRanksBefore/, 'round ranking baseline is preserved');
assert.match(server, /p\.streak % 6 === 0/, 'six-answer combo logic is preserved');
assert.match(server, /teamScores\(game\)/, 'team scoring is preserved');
assert.match(server, /resolveCourtroomVotes\(/, 'courtroom vote resolution is preserved');
assert.match(server, /getEscapeLockProgress\(/, 'escape room lock progression is preserved');

// Camera and privacy remain optional; the join operation must not wait for workers.
const joinBody = app.slice(app.indexOf('async function joinGame()'), app.indexOf('function answer(choice)'));
assert.ok(joinBody.includes('originalAvatarPhoto: hasPhotoOptIn ? avatarPhoto : null'), 'opt-in selfie is sent only after consent');
assert.ok(!joinBody.includes('await enqueueProcessing'), 'selfie processing never blocks joining');
assert.match(app, /video\.addEventListener\('loadedmetadata', ready\)/, 'camera readiness is event-driven');
assert.match(app, /const cropSide = Math\.min\(vw, vh\) \/ Math\.max\(1, Math\.min\(2\.2, cameraZoom\)\)/, 'camera zoom is applied to the actual captured image');

// Audio controls are centralized in the settings pane, not floating over play.
assert.match(app, /quizpop-track-\$\{mode\}/, 'music phase selectors exist in settings');
assert.ok(!app.includes('<AudioMixer'), 'floating mixer is not rendered over gameplay');
assert.match(app, /SFX\.previewMusicTrack\(musicTrackSelections\[mode\]\)/, 'MP3 preview uses the currently selected track');
assert.match(sound, /const TRACK_URLS = \{[\s\S]*?lobby: '\/audio\/lobby\.mp3'[\s\S]*?game: '\/audio\/game\.mp3'/, 'background music uses the bundled soundtrack files');
assert.doesNotMatch(sound, /function musicScheduler\(|const QUIZPOP_THEME/, 'there is no background AI/live melody scheduler');

// Original launch/ngrok entry points remain in the root package.
for (const name of ['RUN_PUBLIC_SERVER.bat', 'QUIZPOP_START.bat', 'SET_NGROK_TOKEN.bat']) {
  assert.ok(fs.existsSync(path.join(root, name)), `launch file preserved: ${name}`);
}
assert.match(main, /cinematic-restoration-v7\.css/, 'visual restoration stylesheet is loaded last');
console.log('PASS: stable V5 gameplay modes, score/combo/escape/courtroom flow, selfie consent, ngrok launchers, and centralized sound settings are preserved.');
