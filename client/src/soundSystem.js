// Layered sound system: prerecorded MP3 soundtrack for music + WebAudio one-shots for SFX.
// Background music always uses the separate MP3 files under /public/audio; synthesis is
// reserved for short sound effects only and is never used as a melody fallback.
let ctx = null;
let masterFx = null;
let masterMusic = null;
let limiter = null;
let musicOn = true;
let fxOn = true;
let fxVolume = 0.7;
let musicVolume = 0.35;
let soundStyle = 'cinematic';
const FX_SOUND_STYLES = Object.freeze({
  cinematic: { pitch: 1.00, gain: 1.00, wave: null, noiseGain: 1.00, noiseColor: 1.00 },
  arcade:    { pitch: 1.22, gain: 0.92, wave: 'square', noiseGain: 0.76, noiseColor: 1.18 },
  neon:      { pitch: 1.43, gain: 0.82, wave: 'sine', noiseGain: 0.68, noiseColor: 1.35 },
  deep:      { pitch: 0.78, gain: 1.04, wave: 'triangle', noiseGain: 0.58, noiseColor: 0.76 },
});
let musicMode = 'idle'; // idle | game | tension | victory | leaderboard
const noiseBufferCache = new Map();

// ---------------------------------------------------------------------------
// Rendered soundtrack layer.
//
// Six separately mastered loops are bundled in /audio. They are decoded once,
// cached for the session, and played directly; if a file cannot be loaded, music
// stays silent rather than replacing the requested track with generated notes.
// ---------------------------------------------------------------------------
const TRACK_URLS = {
  lobby: '/audio/lobby.mp3',
  game: '/audio/game.mp3',
  tension: '/audio/tension.mp3',
  victory: '/audio/victory.mp3',
  leaderboard: '/audio/leaderboard.mp3',
  // Not a music mode: this short hype loop is layered *over* the current bed
  // for the two-to-six seconds a cinematic event is on screen.
  event: '/audio/event.mp3',
}
// Each gameplay phase is mapped to a real, separately mastered MP3 file.
// No synthesized fallback melody is used if an MP3 fails to load.
const MUSIC_TRACK_OPTIONS = Object.freeze([
  { id: 'lobby', label: 'Lobby — פתיחת משחק' },
  { id: 'game', label: 'Game — קצב משחק' },
  { id: 'tension', label: 'Tension — מתח' },
  { id: 'leaderboard', label: 'Leaderboard — מובילים' },
  { id: 'victory', label: 'Victory — ניצחון' },
])
const MUSIC_PHASES = Object.freeze(['idle', 'game', 'tension', 'leaderboard', 'victory'])
const DEFAULT_MUSIC_TRACK_SELECTIONS = Object.freeze({
  idle: 'lobby', game: 'game', tension: 'tension', leaderboard: 'leaderboard', victory: 'victory',
})
let musicTrackSelections = { ...DEFAULT_MUSIC_TRACK_SELECTIONS }
let musicPreviewAudio = null
function selectedTrackForMode(mode) {
  const candidate = musicTrackSelections[mode]
  return TRACK_URLS[candidate] && candidate !== 'event' ? candidate : DEFAULT_MUSIC_TRACK_SELECTIONS[mode] || 'lobby'
}
const TRACK_LEVEL = 0.9     // extra trim so the mastered loops sit under the SFX
const EVENT_LEVEL = 0.82    // the event sting sits loud, the bed is ducked below it
const EVENT_BED = 0.22      // how far the normal loop drops while an event plays
const trackBuffers = new Map()
let trackLoadStarted = false
let trackSource = null
let trackGain = null
let trackMode = null
let duckTimer = null
let eventSource = null
let eventGain = null
let eventBus = null
let eventRequested = false
let eventRate = 1

function ensure() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }

    // One gentle limiter on the master output prevents overlapping voices from
    // clipping, which is what made loud moments crackle on phone speakers.
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 18;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.22;
    limiter.connect(ctx.destination);

    masterFx = ctx.createGain();
    masterMusic = ctx.createGain();
    masterFx.gain.value = fxOn ? fxVolume : 0;
    masterMusic.gain.value = musicOn ? musicVolume : 0;
    masterFx.connect(limiter);
    masterMusic.connect(limiter);

    // The event sting lives on its own bus so it can stay loud while the
    // regular loop underneath is ducked to a background pulse.
    eventBus = ctx.createGain();
    eventBus.gain.value = musicOn ? musicVolume : 0;
    eventBus.connect(limiter);


  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone({ freq=440, dur=0.12, type='sine', vol=0.08, when=0, at=null, slide=0, attack=0.01, release=0.08, pan=0, bus='fx' }) {
  const c = ensure(); if (!c) return;
  const style = bus === 'music' ? null : (FX_SOUND_STYLES[soundStyle] || FX_SOUND_STYLES.cinematic);
  const stylePitch = style?.pitch || 1;
  if (bus !== 'music') duckMusic();
  const o = c.createOscillator();
  const g = c.createGain();
  const p = c.createStereoPanner ? c.createStereoPanner() : null;
  o.type = style?.wave || type;
  freq = freq * stylePitch;
  slide = slide * stylePitch;
  vol = vol * (style?.gain || 1);
  const startAt = Number.isFinite(at) ? Math.max(c.currentTime, at) : c.currentTime + when;
  o.frequency.setValueAtTime(Math.max(40, freq), startAt);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), startAt + dur);
  g.gain.setValueAtTime(0.0001, startAt);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), startAt + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur + release);
  o.connect(g);
  const dest = bus === 'music' ? masterMusic : masterFx;
  if (p) { p.pan.value = pan; g.connect(p); p.connect(dest); }
  else g.connect(dest);
  o.start(startAt);
  o.stop(startAt + dur + release + 0.02);
}

function noise({ dur=0.2, vol=0.05, when=0, at=null, high=1200, low=200, bus='fx' }) {
  const c = ensure(); if (!c) return;
  const style = bus === 'music' ? null : (FX_SOUND_STYLES[soundStyle] || FX_SOUND_STYLES.cinematic);
  if (style) { vol *= style.noiseGain; high = Math.min(c.sampleRate * 0.45, high * style.noiseColor); low = Math.max(35, low * style.noiseColor); }
  if (bus !== 'music') duckMusic();
  const bufferSize = Math.max(1, Math.floor(c.sampleRate * dur));
  const cacheKey = `${c.sampleRate}:${bufferSize}`;
  let buffer = noiseBufferCache.get(cacheKey);
  if (!buffer) {
    buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i=0;i<bufferSize;i++) data[i] = Math.random()*2-1;
    // Keep the cache small and reusable; repeated hi-hats no longer allocate
    // a fresh multi-thousand-sample buffer on every music tick.
    if (noiseBufferCache.size >= 12) noiseBufferCache.delete(noiseBufferCache.keys().next().value);
    noiseBufferCache.set(cacheKey, buffer);
  }
  const src = c.createBufferSource(); src.buffer = buffer;
  const g = c.createGain();
  const hp = c.createBiquadFilter(); hp.type='highpass'; hp.frequency.value = low;
  const lp = c.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value = high;
  const startAt = Number.isFinite(at) ? Math.max(c.currentTime, at) : c.currentTime + when;
  g.gain.setValueAtTime(0.0001, startAt);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), startAt + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
  src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(bus==='music'?masterMusic:masterFx);
  src.start(startAt); src.stop(startAt + dur + 0.02);
}

export function setFxEnabled(v){ fxOn = !!v; ensure(); if (masterFx) masterFx.gain.value = fxOn ? fxVolume : 0; }
export function setSoundStyle(v) { soundStyle = Object.prototype.hasOwnProperty.call(FX_SOUND_STYLES, v) ? v : 'cinematic'; return soundStyle; }
export function getSoundStyle() { return soundStyle; }
export function sfxPreview() {
  if (!fxOn || fxVolume <= 0) return false;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => tone({ freq, dur: 0.13, type: 'triangle', vol: 0.075, when: i * 0.095, attack: 0.006, release: 0.15 }));
  tone({ freq: 1567.98, dur: 0.32, type: 'sine', vol: 0.045, when: 0.42, release: 0.24 });
  noise({ dur: 0.12, vol: 0.018, when: 0.38, low: 3600, high: 12500 });
  return true;
}
export function setMusicEnabled(v){
  const next = !!v;
  if (musicOn === next) return;
  musicOn = next;
  ensure();
  if (masterMusic) {
    const target = musicOn ? musicVolume : 0
    try { masterMusic.gain.setTargetAtTime(target, ctx.currentTime, 0.035) } catch { masterMusic.gain.value = target }
  }
  if (eventBus) {
    const target = musicOn ? musicVolume : 0
    try { eventBus.gain.setTargetAtTime(target, ctx.currentTime, 0.035) } catch { eventBus.gain.value = target }
  }
  if (!musicOn) { stopMusicPreview(false); stopMusic(); }
  else if (musicMode) playMusic(musicMode, true);
}
export function setFxVolume(v){ fxVolume = Math.max(0,Math.min(1,v)); ensure(); if (masterFx) masterFx.gain.value = fxOn ? fxVolume : 0; }
export function setMusicVolume(v){
  musicVolume = Math.max(0,Math.min(1,v)); ensure()
  if (masterMusic) masterMusic.gain.setTargetAtTime(musicOn ? musicVolume * (eventSource ? EVENT_BED : 1) : 0, ctx.currentTime, 0.02)
  if (eventBus) eventBus.gain.setTargetAtTime(musicOn ? musicVolume : 0, ctx.currentTime, 0.02)
  if (musicPreviewAudio) musicPreviewAudio.volume = Math.max(0, Math.min(1, musicVolume))
}
export function getMusicTrackOptions(){ return MUSIC_TRACK_OPTIONS.map(option => ({ ...option })) }
export function getMusicTrackSelections(){ return { ...musicTrackSelections } }
export function setMusicTrackSelections(next = {}) {
  const updated = { ...musicTrackSelections }
  for (const mode of MUSIC_PHASES) {
    const candidate = next?.[mode]
    if (MUSIC_TRACK_OPTIONS.some(option => option.id === candidate)) updated[mode] = candidate
  }
  const changed = MUSIC_PHASES.some(mode => updated[mode] !== musicTrackSelections[mode])
  musicTrackSelections = updated
  if (changed && musicMode && musicOn) playMusic(musicMode, true)
  return { ...musicTrackSelections }
}
export function stopMusicPreview(resumeMusic = true) {
  const hadPreview = !!musicPreviewAudio
  const audio = musicPreviewAudio
  musicPreviewAudio = null
  if (audio) {
    try { audio.pause(); audio.currentTime = 0 } catch {}
  }
  if (hadPreview && resumeMusic && musicOn && musicMode) playMusic(musicMode, true)
}
export function previewMusicTrack(trackId) {
  const option = MUSIC_TRACK_OPTIONS.find(item => item.id === trackId)
  const url = TRACK_URLS[trackId]
  if (!option || !url || typeof Audio === 'undefined') return Promise.resolve(false)
  stopMusicPreview(false)
  // Pause the background bed while previewing so users hear the selected file
  // by itself; restore the current game phase when playback ends or is stopped.
  stopTrack(0.08)
  try {
    const audio = new Audio(url)
    audio.preload = 'auto'
    audio.loop = false
    audio.volume = Math.max(0, Math.min(1, musicVolume || 0.35))
    musicPreviewAudio = audio
    const finish = () => {
      if (musicPreviewAudio !== audio) return
      musicPreviewAudio = null
      if (musicOn && musicMode) playMusic(musicMode, true)
    }
    audio.addEventListener('ended', finish, { once: true })
    audio.addEventListener('error', finish, { once: true })
    return audio.play().then(() => true).catch(() => { finish(); return false })
  } catch {
    if (musicOn && musicMode) playMusic(musicMode, true)
    return Promise.resolve(false)
  }
}
export function getAudioState(){ return { fxOn, musicOn, fxVolume, musicVolume, musicMode, trackMode, selectedTrack: musicMode ? selectedTrackForMode(musicMode) : null, trackPlaying: !!trackSource, tracksLoaded: trackBuffers.size, eventLoaded: trackBuffers.has('event'), eventPlaying: !!eventSource, ctxState: ctx ? ctx.state : 'none' }; }
export function unlockAudio(){ ensure(); loadTracks(); }

// ---------------------------------------------------------------------------
// One-shot effects. Kept short, layered and slightly sparkling so they cut
// through the music without ever becoming harsh.
// ---------------------------------------------------------------------------

export function sfxJoin() {
  tone({ freq: 659.25, dur: 0.09, type: 'triangle', vol: 0.065, release: 0.12 });
  tone({ freq: 987.77, dur: 0.12, type: 'triangle', vol: 0.06, when: 0.075, release: 0.16 });
  tone({ freq: 1318.51, dur: 0.09, type: 'sine', vol: 0.028, when: 0.095, release: 0.14 });
  noise({ dur: 0.05, vol: 0.008, when: 0.08, low: 5000, high: 13000 });
}

export function sfxCorrect() {
  const notes = [523.25, 659.25, 783.99, 1046.50];
  notes.forEach((freq, index) => {
    const when = index * 0.062;
    tone({ freq, dur: 0.16, type: 'triangle', vol: 0.075, when, attack: 0.005, release: 0.14 });
    tone({ freq: freq * 2, dur: 0.08, type: 'sine', vol: 0.02, when: when + 0.008, release: 0.1 });
  });
  noise({ dur: 0.16, vol: 0.016, when: 0.22, low: 4200, high: 12000 });
  tone({ freq: 1567.98, dur: 0.3, type: 'sine', vol: 0.03, when: 0.26, release: 0.2 });
}

export function sfxWrong() {
  tone({ freq: 233.08, dur: 0.22, type: 'sawtooth', vol: 0.055, slide: -70, release: 0.14 });
  tone({ freq: 174.61, dur: 0.26, type: 'sawtooth', vol: 0.05, when: 0.11, slide: -40, release: 0.16 });
  tone({ freq: 87.31, dur: 0.3, type: 'sine', vol: 0.07, when: 0.02, release: 0.2 });
  noise({ dur: 0.2, vol: 0.024, low: 90, high: 700 });
}

export function sfxTick() {
  tone({ freq: 1100, dur: 0.035, type: 'square', vol: 0.028, release: 0.05 });
  tone({ freq: 550, dur: 0.05, type: 'sine', vol: 0.026, release: 0.06 });
  noise({ dur: 0.028, vol: 0.007, low: 2400, high: 9000 });
}

export function sfxTickFinal() {
  tone({ freq: 1600, dur: 0.045, type: 'square', vol: 0.042, release: 0.06 });
  tone({ freq: 800, dur: 0.07, type: 'triangle', vol: 0.03, when: 0.012, release: 0.07 });
  noise({ dur: 0.05, vol: 0.012, low: 2000, high: 11000 });
}

export function sfxGo() {
  const notes = [440, 659.25, 880, 1318.51];
  notes.forEach((freq, index) => {
    tone({ freq, dur: 0.11, type: 'triangle', vol: 0.07, when: index * 0.07, release: 0.14 });
    tone({ freq: freq * 2, dur: 0.07, type: 'sine', vol: 0.018, when: index * 0.07 + 0.01 });
  });
  noise({ dur: 0.28, vol: 0.018, when: 0.02, low: 900, high: 9000 });
}

export function sfxLeaderboard() {
  // Original curtain-reveal sting for the between-round board.
  const notes = [523.25, 659.25, 783.99, 1046.50];
  notes.forEach((freq, index) => {
    const last = index === notes.length - 1;
    tone({ freq, dur: last ? 0.34 : 0.12, type: 'triangle', vol: last ? 0.058 : 0.04, when: index * 0.075, release: 0.18 });
  });
  tone({ freq: 261.63, dur: 0.24, type: 'sine', vol: 0.03, when: 0.06, release: 0.2 });
  noise({ dur: 0.3, vol: 0.012, when: 0.24, low: 5000, high: 13000 });
}

export function sfxWin() {
  // Victory fanfare: rising run, held chord, then a bright final hit.
  const run = [523.25, 659.25, 783.99, 1046.50, 1318.51];
  run.forEach((freq, index) => {
    tone({ freq, dur: 0.15, type: 'triangle', vol: 0.07, when: index * 0.085, release: 0.14 });
    tone({ freq: freq * 2, dur: 0.1, type: 'sine', vol: 0.02, when: index * 0.085 + 0.01 });
  });
  [523.25, 659.25, 783.99, 1046.50].forEach((freq) => {
    tone({ freq, dur: 0.5, type: 'triangle', vol: 0.045, when: 0.46, release: 0.4 });
    tone({ freq: freq * 2, dur: 0.36, type: 'sine', vol: 0.014, when: 0.47, release: 0.3 });
  });
  tone({ freq: 1567.98, dur: 0.55, type: 'sine', vol: 0.032, when: 0.5, release: 0.5 });
  noise({ dur: 0.55, vol: 0.02, when: 0.46, low: 4000, high: 14000 });
  tone({ freq: 65.41, dur: 0.45, type: 'sine', vol: 0.09, when: 0.46, release: 0.35 });
}

export function sfxPodium() {
  sfxWin();
  tone({ freq: 1046.50, dur: 0.3, type: 'sine', vol: 0.03, when: 1.0, release: 0.3 });
  tone({ freq: 2093.00, dur: 0.4, type: 'sine', vol: 0.022, when: 1.12, release: 0.4 });
}

export function sfxReveal() {
  // Drum-roll-ish rise into the answer reveal, then a soft hit.
  for (let i = 0; i < 8; i++) {
    noise({ dur: 0.035, vol: 0.008 + i * 0.0015, when: i * 0.045, low: 1200, high: 7000 });
  }
  tone({ freq: 329.63, dur: 0.4, type: 'triangle', vol: 0.05, when: 0.1, slide: 260, release: 0.25 });
  tone({ freq: 659.25, dur: 0.22, type: 'sine', vol: 0.03, when: 0.4, release: 0.2 });
  noise({ dur: 0.14, vol: 0.02, when: 0.4, low: 300, high: 5000 });
}

export function sfxAnswer() {
  tone({ freq: 880, dur: 0.05, type: 'triangle', vol: 0.03, release: 0.06 });
  tone({ freq: 1320, dur: 0.04, type: 'sine', vol: 0.016, when: 0.03, release: 0.05 });
}

function whoosh() { noise({dur:0.25,vol:0.06,low:300,high:5000}); tone({freq:220,dur:0.2,type:'sawtooth',vol:0.02,slide:900}); }
function impact() { tone({freq:90,dur:0.25,type:'sine',vol:0.12}); noise({dur:0.12,vol:0.06,low:60,high:900}); }
function bassDrop() { tone({freq:70,dur:0.5,type:'sine',vol:0.14,slide:-20}); tone({freq:140,dur:0.2,type:'triangle',vol:0.04,when:0.02}); }
function riser() { tone({freq:220,dur:0.5,type:'sawtooth',vol:0.03,slide:1200}); noise({dur:0.4,vol:0.03,low:800,high:7000}); }

export function sfxCombo(level=2) {
  // Warm, melodic original combo fanfare. It is one short FX phrase (not an
  // extra looping music track), so it cannot stack with a second event layer.
  const intensity = Math.max(2, Math.min(10, Number(level) || 2))
  const notes = intensity >= 10
    ? [587.33, 698.46, 880.00, 1046.50, 1318.51, 1567.98]
    : intensity >= 8
      ? [587.33, 698.46, 880.00, 1174.66, 1396.91]
      : [523.25, 659.25, 783.99, 1046.50]
  // A soft tonic chord makes the fanfare feel musical rather than a buzzer.
  ;[196.00, 246.94, 293.66].forEach((freq, index) => tone({
    freq, dur: 0.82, type: 'sine', vol: index === 0 ? 0.028 : 0.021,
    when: 0.02, attack: 0.08, release: 0.42, bus: 'fx',
  }))
  tone({ freq: 146.83, dur: 0.42, type: 'sine', vol: 0.045, when: 0.02, slide: -8, release: 0.24, bus: 'fx' })
  notes.forEach((freq, index) => {
    const when = 0.08 + index * (intensity >= 8 ? 0.115 : 0.145)
    const last = index === notes.length - 1
    tone({ freq, dur: last ? 0.42 : 0.17, type: 'triangle', vol: last ? 0.075 : 0.052, when, attack: 0.012, release: last ? 0.30 : 0.15, bus: 'fx' })
    tone({ freq: freq * 2, dur: last ? 0.28 : 0.10, type: 'sine', vol: last ? 0.025 : 0.012, when: when + 0.025, release: 0.18, bus: 'fx' })
  })
  if (intensity >= 6) {
    tone({ freq: 392.00, dur: 0.48, type: 'triangle', vol: 0.026, when: 0.40, attack: 0.04, release: 0.30, bus: 'fx' })
    tone({ freq: 493.88, dur: 0.48, type: 'triangle', vol: 0.026, when: 0.40, attack: 0.04, release: 0.30, bus: 'fx' })
  }
  if (intensity >= 9) tone({ freq: 2093.00, dur: 0.25, type: 'sine', vol: 0.025, when: 0.95, release: 0.25, bus: 'fx' })
}

export function sfxFastest() {
  // A short rising quiz-show signature for the fastest correct answer in the round.
  // The FX bus briefly ducks the leaderboard bed so the notes stay clear.
  const notes = [587.33, 739.99, 880.00, 1174.66, 1567.98];
  notes.forEach((freq, index) => {
    const when = 0.035 + index * 0.105;
    tone({ freq, dur: index === notes.length - 1 ? 0.42 : 0.19, type: 'triangle', vol: index === notes.length - 1 ? 0.064 : 0.045, when, attack: 0.012, release: 0.22, bus: 'fx' });
    if (index >= 2) tone({ freq: freq * 2, dur: 0.12, type: 'sine', vol: 0.014, when: when + 0.02, release: 0.12, bus: 'fx' });
  });
  tone({ freq: 293.66, dur: 0.5, type: 'sine', vol: 0.018, when: 0.06, release: 0.3, bus: 'fx' });
}

export function sfxCourtroom() {
  // A harmless cartoon squeak/boing sting; deliberately no realistic impact sound.
  tone({ freq: 520, dur: 0.13, type: 'sine', vol: 0.042, slide: 280, bus: 'fx' });
  tone({ freq: 1046.5, dur: 0.11, type: 'triangle', vol: 0.036, when: 0.13, slide: -220, bus: 'fx' });
  tone({ freq: 659.25, dur: 0.18, type: 'sine', vol: 0.04, when: 0.24, slide: 330, bus: 'fx' });
  noise({ dur: 0.045, vol: 0.012, when: 0.18, low: 2600, high: 7200, bus: 'fx' });
}

export function sfxEvent(type) {
  const t = String(type||'');
  if (t.includes('LEGENDARY')) sfxCombo(10);
  else if (t.includes('DOMINANCE')) sfxCombo(7);
  else if (t.includes('POWER')) sfxCombo(5);
  else if (t.includes('COMBO_8')) sfxCombo(8);
  else if (t.includes('COMBO_6')) sfxCombo(6);
  else if (t.includes('COMBO_4')) sfxCombo(4);
  else if (t.includes('CINEMATIC')) sfxCombo(3);
  else if (t.includes('AWAKENING') || t.includes('COMBO')) sfxCombo(2);
  else if (t.includes('LAST_SECOND')) { tone({freq:1200,dur:0.08,type:'square',vol:0.05}); impact(); tone({freq:220,dur:0.3,type:'sawtooth',vol:0.08,when:0.05,slide:180}); }
  else if (t.includes('COMEBACK') || t.includes('OVERTAKE') || t.includes('FINAL_STRIKE') || t.includes('CLUTCH')) { whoosh(); [330,440,660,880].forEach((f,i)=>tone({freq:f,dur:0.14,type:'triangle',vol:0.06,when:i*0.06})); impact(); }
  else if (t.includes('MYSTERY')) { tone({freq:140,dur:0.4,type:'sine',vol:0.07,slide:-60}); noise({dur:0.5,vol:0.02,low:100,high:800}); }
  else if (t.includes('PERFECT_CROWD') || t.includes('TEAM')) { [440,554,659,880].forEach((f,i)=>tone({freq:f,dur:0.16,type:'triangle',vol:0.05,when:i*0.05})); }
  else { whoosh(); tone({freq:660,dur:0.12,type:'triangle',vol:0.05}); tone({freq:990,dur:0.16,type:'triangle',vol:0.05,when:0.07}); }
}

// Duck the music bus briefly whenever an effect fires, so SFX always cut
// through without the music actually stopping.
function duckMusic(depth = 0.55, holdMs = 170) {
  if (!ctx || !masterMusic || !musicOn || !fxOn) return
  const bed = () => musicVolume * (eventSource ? EVENT_BED : 1)
  try {
    const now = ctx.currentTime
    masterMusic.gain.cancelScheduledValues(now)
    masterMusic.gain.setTargetAtTime(Math.max(0.0001, bed() * depth), now, 0.015)
  } catch { return }
  if (duckTimer) clearTimeout(duckTimer)
  duckTimer = setTimeout(() => {
    duckTimer = null
    if (!ctx || !masterMusic) return
    try {
      const t = ctx.currentTime
      masterMusic.gain.cancelScheduledValues(t)
      masterMusic.gain.setTargetAtTime(musicOn ? bed() : 0, t, 0.13)
    } catch {}
  }, holdMs)
}

// ---------------------------------------------------------------------------
// Rendered loop playback (gapless, crossfaded, ducked under SFX)
// ---------------------------------------------------------------------------
function loadTracks() {
  if (trackLoadStarted || typeof fetch !== 'function') return
  const c = ensure()
  if (!c) return
  trackLoadStarted = true
  for (const [mode, url] of Object.entries(TRACK_URLS)) {
    fetch(url, { cache: 'force-cache' })
      .then((res) => (res && res.ok ? res.arrayBuffer() : null))
      .then((ab) => {
        if (!ab) return null
        return c.decodeAudioData(ab).then((buf) => {
          if (!buf) return null
          trackBuffers.set(mode, buf)
          return mode
        })
      })
      .then((loadedMode) => {
        if (!loadedMode || !musicOn) return
        // An event may have fired before its sting finished decoding.
        if (loadedMode === 'event') {
          if (eventRequested && !eventSource) startEventTrack()
          return
        }
        // Start the selected recorded loop as soon as its MP3 has decoded.
        if (musicMode && selectedTrackForMode(musicMode) === loadedMode && !trackSource) {
          startTrack(loadedMode, 0.3)
        }
      })
      .catch(() => {})
  }
}

function startTrack(mode, fade = 0.16) {
  const buf = trackBuffers.get(mode)
  const c = ensure()
  if (!buf || !c || !masterMusic) return false
  stopTrack(Math.max(0.06, fade))
  let src, g
  try {
    src = c.createBufferSource()
    g = c.createGain()
    src.buffer = buf
    src.loop = true
    src.loopStart = 0
    src.loopEnd = buf.duration
    g.gain.value = 0.0001
    src.connect(g)
    g.connect(masterMusic)
    const now = c.currentTime + 0.01
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(TRACK_LEVEL, now + Math.max(0.03, fade))
    src.start(now)
  } catch { return false }
  trackSource = src
  trackGain = g
  trackMode = mode
  return true
}

function stopTrack(fade = 0.14) {
  const src = trackSource
  const g = trackGain
  trackSource = null
  trackGain = null
  trackMode = null
  if (!src || !ctx) return
  try {
    const now = ctx.currentTime
    if (g) {
      g.gain.cancelScheduledValues(now)
      g.gain.setTargetAtTime(0.0001, now, Math.max(0.01, fade / 3))
    }
    src.stop(now + fade + 0.08)
  } catch {}
}

// ---------------------------------------------------------------------------
// Event sting. A cinematic event (combo, speed bonus, final question, ...)
// layers a short original hype loop over the running bed for its duration.
// The event type nudges the playback rate so every effect sounds a little
// different without shipping a file per event.
// ---------------------------------------------------------------------------
function eventHypeRate(type) {
  const t = String(type || '').toUpperCase()
  if (t.includes('SPEED') || t.includes('FAST') || t.includes('QUICK')) return 1.12
  if (t.includes('FINAL')) return 0.94
  if (t.includes('LEGEND') || t.includes('COMBO') || t.includes('DOMINANCE')) return 1.06
  if (t.includes('COMEBACK')) return 1.08
  return 1
}

function startEventTrack() {
  const c = ensure()
  const buf = trackBuffers.get('event')
  if (!c || !buf || !eventBus || !musicOn) return false
  stopEventTrack(0.08)
  let src, g
  try {
    src = c.createBufferSource()
    g = c.createGain()
    src.buffer = buf
    src.loop = true
    src.loopStart = 0
    src.loopEnd = buf.duration
    src.playbackRate.value = eventRate
    g.gain.value = 0.0001
    src.connect(g)
    g.connect(eventBus)
    const now = c.currentTime + 0.01
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(EVENT_LEVEL, now + 0.09)
    src.start(now)
  } catch { return false }
  eventSource = src
  eventGain = g
  // Drop the bed so the sting is clearly a different piece of music.
  try {
    const now = c.currentTime
    masterMusic.gain.cancelScheduledValues(now)
    masterMusic.gain.setTargetAtTime(Math.max(0.0001, musicVolume * EVENT_BED), now, 0.04)
  } catch {}
  return true
}

function stopEventTrack(fade = 0.22) {
  const src = eventSource
  const g = eventGain
  eventSource = null
  eventGain = null
  if (src && ctx) {
    try {
      const now = ctx.currentTime
      if (g) {
        g.gain.cancelScheduledValues(now)
        g.gain.setTargetAtTime(0.0001, now, Math.max(0.01, fade / 3))
      }
      src.stop(now + fade + 0.08)
    } catch {}
  }
  if (ctx && masterMusic) {
    try {
      const now = ctx.currentTime
      masterMusic.gain.cancelScheduledValues(now)
      masterMusic.gain.setTargetAtTime(musicOn ? musicVolume : 0, now, 0.12)
    } catch {}
  }
}

export function playEventMusic(type = '') {
  eventRequested = true
  eventRate = eventHypeRate(type)
  const c = ensure()
  if (!c || !musicOn) return false
  loadTracks()
  if (!trackBuffers.has('event')) return false
  if (eventSource) {
    // Same hype level: let the phrase keep rolling instead of stuttering.
    try { if (Math.abs(eventSource.playbackRate.value - eventRate) < 0.001) return true } catch {}
    stopEventTrack(0.06)
  }
  return startEventTrack()
}

export function stopEventMusic(fade = 0.22) {
  eventRequested = false
  stopEventTrack(fade)
}


export function playMusic(mode = 'idle', forceRestart = false) {
  const nextMode = ['idle', 'game', 'tension', 'victory', 'leaderboard'].includes(mode) ? mode : 'idle'
  const selectedTrack = selectedTrackForMode(nextMode)
  const sameTrack = musicMode === nextMode && trackSource && trackMode === selectedTrack
  musicMode = nextMode
  if (!musicOn) { stopTrack(0.08); return }
  if (sameTrack && !forceRestart) return
  const c = ensure()
  if (!c) return
  if (trackMode !== selectedTrack || forceRestart) stopTrack(0.12)
  loadTracks()
  // Wait for the selected original MP3 to decode; never substitute an
  // algorithmically generated melody when the requested file is unavailable.
  if (trackBuffers.has(selectedTrack)) startTrack(selectedTrack, 0.22)
}

export function stopMusic() {
  stopMusicPreview(false)
  stopEventMusic(0.12)
  stopTrack(0.16)
}

// Pause while hidden to save battery, then resume the same arrangement on return.
let resumeAfterVisibility = false
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resumeAfterVisibility = !!trackSource
      if (resumeAfterVisibility) stopMusic()
    } else if (resumeAfterVisibility) {
      resumeAfterVisibility = false
      playMusic(musicMode)
    }
  })
}

// Read-only snapshot used by the QA harness (no playback controls exposed).
if (typeof window !== 'undefined') {
  window.__quizpopAudioState = () => getAudioState()
}
