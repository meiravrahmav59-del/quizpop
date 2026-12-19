// Layered sound system: separate Music and FX channels (WebAudio synth, no external assets).
// Everything here is an original composition/recording-free synthesis. The goal is the
// energy, tempo and instrumentation of a live quiz show, not a copy of any existing track.
let ctx = null;
let masterFx = null;
let masterMusic = null;
let limiter = null;
let musicDelay = null;
let musicDelaySend = null;
let musicTimer = null;
let musicOn = true;
let fxOn = true;
let fxVolume = 0.7;
let musicVolume = 0.35;
let soundStyle = 'cinematic';
let musicStyle = 'electro-show';
const MUSIC_STYLES = Object.freeze({
  'electro-show': { label: 'Electro Show', bpm: 128 },
  'epic-cinema': { label: 'Epic Cinema', bpm: 96 },
  'funky-live': { label: 'Funky Live', bpm: 116 },
  'retro-arcade': { label: 'Retro Arcade', bpm: 140 },
});
const FX_SOUND_STYLES = Object.freeze({
  cinematic: { pitch: 1.00, gain: 1.00, wave: null, noiseGain: 1.00, noiseColor: 1.00 },
  arcade:    { pitch: 1.22, gain: 0.92, wave: 'square', noiseGain: 0.76, noiseColor: 1.18 },
  neon:      { pitch: 1.43, gain: 0.82, wave: 'sine', noiseGain: 0.68, noiseColor: 1.35 },
  deep:      { pitch: 0.78, gain: 1.04, wave: 'triangle', noiseGain: 0.58, noiseColor: 0.76 },
});
let musicMode = 'idle'; // idle | game | tension | victory | leaderboard
let musicStep = 0;
const noiseBufferCache = new Map();

// ---------------------------------------------------------------------------
// Rendered soundtrack layer.
//
// Four original loops are pre-rendered offline (see tools/render_quizpop_tracks.cjs)
// and served from /audio. When a loop is decoded it replaces the live synth for
// that mode: the loop is sample-aligned, so `loop = true` is truly gapless. If
// the files cannot be fetched (offline, blocked, old build) the live synth keeps
// playing exactly as before.
// ---------------------------------------------------------------------------
const TRACK_URLS = {
  idle: '/audio/lobby.mp3',
  game: '/audio/game.mp3',
  tension: '/audio/tension.mp3',
  victory: '/audio/victory.mp3',
  leaderboard: '/audio/leaderboard.mp3',
  // Not a music mode: this short hype loop is layered *over* the current bed
  // for the two-to-six seconds a cinematic event is on screen.
  event: '/audio/event.mp3',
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

    // A short shared echo makes the lead synth feel produced instead of dry.
    musicDelay = ctx.createDelay(0.6);
    musicDelay.delayTime.value = 0.145;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.17;
    const wet = ctx.createGain();
    wet.gain.value = 0.34;
    musicDelaySend = ctx.createGain();
    musicDelaySend.gain.value = 1;
    musicDelaySend.connect(musicDelay);
    musicDelay.connect(feedback);
    feedback.connect(musicDelay);
    musicDelay.connect(wet);
    wet.connect(masterMusic);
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
export function setMusicStyle(value) {
  const next = Object.prototype.hasOwnProperty.call(MUSIC_STYLES, value) ? value : 'electro-show'
  if (next === musicStyle) return musicStyle
  musicStyle = next
  if (musicOn && musicMode) playMusic(musicMode, true)
  return musicStyle
}
export function getMusicStyle() { return musicStyle; }
export function getMusicStyles() { return Object.entries(MUSIC_STYLES).map(([id, value]) => ({ id, label: value.label, bpm: value.bpm })) }
export function previewMusic(style = musicStyle) {
  const selected = Object.prototype.hasOwnProperty.call(MUSIC_STYLES, style) ? style : 'electro-show'
  const c = ensure()
  if (!c || !musicOn || musicVolume <= 0) return false
  if (c.state === 'suspended') c.resume().catch(() => {})
  const at = c.currentTime + 0.045
  const chord = THEME_CHORDS[0]
  if (selected === 'epic-cinema') {
    [chord.root, chord.notes[0], chord.notes[1], chord.notes[2]].forEach((freq, i) => musicNote(freq, 0.72, 0.023, at, 'sawtooth', 0.7, (i - 1.5) * 0.12, 0.16, 1800))
    ;[783.99, 987.77, 1174.66, 1567.98].forEach((freq, i) => musicNote(freq, 0.27, 0.035, at + 0.24 + i * 0.24, 'triangle', 0.22, 0, 0.12, 3800))
    musicKick(at, 0.075); musicHit(0.32, 0.024, at + 0.48, 100, 1200)
  } else if (selected === 'funky-live') {
    ;[0, 0.28, 0.56, 0.84, 1.12].forEach((t, i) => musicNote([110, 146.83, 164.81, 146.83, 123.47][i], 0.12, 0.052, at + t, 'triangle', 0.055, 0, 0.05, 1200))
    ;[chord.notes[0], chord.notes[1], chord.notes[2]].forEach((freq, i) => musicNote(freq, 0.09, 0.038, at + 0.14 + i * 0.36, 'square', 0.07, (i - 1) * 0.2, 0.12, 4200))
    ;[0, 0.56, 1.12].forEach(t => musicKick(at + t, 0.065))
    ;[0.28, 0.84].forEach(t => musicHit(0.09, 0.026, at + t, 500, 8000))
  } else if (selected === 'retro-arcade') {
    const notes = [659.25, 783.99, 987.77, 1318.51, 1174.66, 987.77, 783.99, 1567.98]
    notes.forEach((freq, i) => musicNote(freq, 0.085, 0.038, at + i * 0.14, 'square', 0.045, i % 2 ? 0.17 : -0.17, 0.025, 5200))
    ;[0, 0.28, 0.56, 0.84].forEach(t => musicKick(at + t, 0.052))
    ;[0.14, 0.42, 0.70, 0.98].forEach(t => musicHit(0.035, 0.017, at + t, 5200, 14000))
  } else {
    ;[523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, i) => musicNote(freq, 0.16, 0.04, at + i * 0.18, 'square', 0.12, i % 2 ? 0.12 : -0.12, 0.08, 4600))
    musicKick(at, 0.06); musicKick(at + 0.56, 0.045)
  }
  return true
}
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
  if (!musicOn) stopMusic();
  else if (musicMode) playMusic(musicMode);
}
export function setFxVolume(v){ fxVolume = Math.max(0,Math.min(1,v)); ensure(); if (masterFx) masterFx.gain.value = fxOn ? fxVolume : 0; }
export function setMusicVolume(v){
  musicVolume = Math.max(0,Math.min(1,v)); ensure()
  if (masterMusic) masterMusic.gain.setTargetAtTime(musicOn ? musicVolume * (eventSource ? EVENT_BED : 1) : 0, ctx.currentTime, 0.02)
  if (eventBus) eventBus.gain.setTargetAtTime(musicOn ? musicVolume : 0, ctx.currentTime, 0.02)
}
export function getAudioState(){ return { fxOn, musicOn, fxVolume, musicVolume, soundStyle, musicStyle, musicMode, trackMode, trackPlaying: !!trackSource, synthPlaying: !!musicTimer, tracksLoaded: trackBuffers.size, eventLoaded: trackBuffers.has('event'), eventPlaying: !!eventSource, ctxState: ctx ? ctx.state : 'none' }; }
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

// ---------------------------------------------------------------------------
// QUIZPOP soundtrack: bright, bouncy original quiz-show theme.
// Four bars over a I-V-vi-IV bounce (G - D - Em - C), 16th-note grid.
// The hook is reused in every mode so the game keeps one recognizable identity.
// ---------------------------------------------------------------------------
const THEME_CHORDS = [
  { root: 98.00, notes: [392.00, 493.88, 587.33] }, // G
  { root: 73.42, notes: [293.66, 369.99, 440.00] }, // D
  { root: 82.41, notes: [329.63, 392.00, 493.88] }, // Em
  { root: 65.41, notes: [261.63, 329.63, 392.00] }, // C
];

const QUIZPOP_THEME = [
  // Bar 1 - G (short, staccato call)
  [0, 783.99, 0.075], [1, 783.99, 0.05], [2, 987.77, 0.08], [4, 1174.66, 0.10],
  [6, 987.77, 0.06], [8, 1174.66, 0.075], [10, 1318.51, 0.10], [12, 1174.66, 0.07],
  [14, 987.77, 0.09],
  // Bar 2 - D (sequenced answer)
  [16, 880.00, 0.075], [18, 880.00, 0.05], [20, 1108.73, 0.08], [24, 1174.66, 0.10],
  [26, 880.00, 0.06], [28, 739.99, 0.09], [30, 880.00, 0.14],
  // Bar 3 - Em (climbing)
  [32, 987.77, 0.075], [34, 987.77, 0.05], [36, 1318.51, 0.10], [38, 1174.66, 0.075],
  [40, 987.77, 0.07], [42, 783.99, 0.07], [44, 880.00, 0.08], [46, 987.77, 0.10],
  // Bar 4 - C (resolve + pickup)
  [48, 1046.50, 0.08], [50, 987.77, 0.07], [52, 783.99, 0.07], [54, 659.25, 0.08],
  [56, 783.99, 0.07], [58, 880.00, 0.08], [60, 987.77, 0.10], [62, 1174.66, 0.20],
];

const QUIZPOP_LOBBY = [
  // Relaxed version of the same hook: half-time, no kick drive.
  [0, 783.99, 0.14], [4, 987.77, 0.16], [8, 1174.66, 0.18], [12, 987.77, 0.14],
  [16, 880.00, 0.14], [20, 1174.66, 0.18], [24, 1108.73, 0.14], [28, 880.00, 0.16],
  [32, 987.77, 0.14], [36, 1318.51, 0.18], [40, 1174.66, 0.16], [44, 987.77, 0.14],
  [48, 1046.50, 0.15], [52, 880.00, 0.15], [56, 783.99, 0.15], [60, 987.77, 0.20],
];

const QUIZPOP_VICTORY = [
  // Triumphant fanfare phrase.
  [0, 783.99, 0.10], [2, 987.77, 0.10], [4, 1174.66, 0.14], [6, 987.77, 0.08],
  [8, 1567.98, 0.22], [12, 1318.51, 0.14], [16, 1174.66, 0.11], [18, 1174.66, 0.07],
  [20, 1567.98, 0.20], [24, 1760.00, 0.26], [32, 1318.51, 0.12], [36, 1174.66, 0.12],
  [40, 987.77, 0.12], [44, 1174.66, 0.18], [48, 1046.50, 0.12], [52, 987.77, 0.12],
  [56, 783.99, 0.14], [60, 1567.98, 0.32],
];

const MUSIC_LOOKAHEAD_MS = 120
const MUSIC_SCHEDULER_MS = 25
let musicNextTime = 0
let musicStepSeconds = 60 / 128 / 4

// A single synth voice with envelope, optional detune, upper harmonic and
// echo send. Used for every melodic/percussive music layer.
function musicVoice({ freq, dur, vol, at, type = 'triangle', release = 0.10, pan = 0, send = 0, detune = 0, harmonic = 0, cutoff = 0 }) {
  const c = ensure()
  if (!c || !masterMusic) return
  const startAt = Math.max(c.currentTime, Number.isFinite(at) ? at : c.currentTime)
  const endAt = startAt + Math.max(0.02, dur) + release
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, startAt)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), startAt + 0.005)
  g.gain.exponentialRampToValueAtTime(0.0001, endAt)

  // Optional lowpass shapes a square/saw voice into a warm, plucky "toy synth"
  // instead of a harsh buzzer.
  let out = g
  if (cutoff > 0) {
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(cutoff, startAt)
    lp.Q.value = 0.8
    g.connect(lp)
    out = lp
  }

  const p = c.createStereoPanner ? c.createStereoPanner() : null
  if (p) { p.pan.value = pan; out.connect(p); p.connect(masterMusic) }
  else out.connect(masterMusic)

  if (send > 0 && musicDelaySend) {
    const s = c.createGain()
    s.gain.value = send
    out.connect(s)
    s.connect(musicDelaySend)
  }

  const addOsc = (f, wave, tune, level) => {
    const o = c.createOscillator()
    o.type = wave
    o.frequency.setValueAtTime(Math.max(30, f), startAt)
    if (tune) o.detune.setValueAtTime(tune, startAt)
    const og = c.createGain()
    og.gain.value = level
    o.connect(og)
    og.connect(g)
    o.start(startAt)
    o.stop(endAt + 0.02)
  }
  addOsc(freq, type, detune, 1)
  if (harmonic > 0) addOsc(freq * 2, 'sine', 0, harmonic)
}

function musicNote(freq, dur, vol, at, type = 'triangle', release = 0.10, pan = 0, send = 0, cutoff = 0) {
  musicVoice({ freq, dur, vol, at, type, release, pan, send, cutoff })
}

function musicHit(dur, vol, at, low, high) {
  noise({ dur, vol, at, low, high, bus: 'music' })
}

// Punchy pitch-dropping kick; the backbone of the game groove.
function musicKick(at, vol) {
  const c = ensure()
  if (!c || !masterMusic) return
  const startAt = Math.max(c.currentTime, Number.isFinite(at) ? at : c.currentTime)
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = 'sine'
  o.frequency.setValueAtTime(168, startAt)
  o.frequency.exponentialRampToValueAtTime(47, startAt + 0.105)
  g.gain.setValueAtTime(0.0001, startAt)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), startAt + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.16)
  o.connect(g)
  g.connect(masterMusic)
  o.start(startAt)
  o.stop(startAt + 0.2)
  // Click transient so the kick reads on tiny phone speakers.
  musicHit(0.018, vol * 0.22, startAt, 1600, 9000)
}

function musicTickAlternate(step, at) {
  const stepInBar = step % 16
  const bar = Math.floor(step / 16) % 4
  const chord = THEME_CHORDS[bar]
  const mode = musicMode
  const lobby = mode === 'idle'
  const tension = mode === 'tension'
  const victory = mode === 'victory'
  const leaderboard = mode === 'leaderboard'
  const game = mode === 'game' || tension
  const style = musicStyle
  if (style === 'epic-cinema') {
    if ([0, 8].includes(stepInBar)) musicKick(at, tension ? 0.105 : victory ? 0.085 : lobby ? 0.04 : 0.07)
    if ([4, 12].includes(stepInBar) && !lobby) {
      musicHit(0.17, 0.028, at, 120, 1900)
      musicNote(196, 0.12, 0.018, at, 'triangle', 0.12, 0, 0.08, 900)
    }
    if (stepInBar === 0 || (stepInBar === 8 && !lobby)) {
      const padVol = lobby ? 0.012 : victory ? 0.026 : tension ? 0.022 : 0.019
      chord.notes.forEach((freq, i) => musicNote(freq, 0.68, padVol, at, 'sawtooth', 0.56, (i - 1) * 0.12, 0.22, 2100))
      musicNote(chord.root / 2, 0.54, 0.025, at, 'sine', 0.38, 0, 0.05, 500)
    }
    if ([0, 4, 8, 12].includes(stepInBar)) {
      const melody = victory ? [783.99, 987.77, 1174.66, 1567.98] : leaderboard ? [659.25, 783.99, 987.77, 1174.66] : [523.25, 659.25, 783.99, 987.77]
      const index = stepInBar / 4
      musicNote(melody[index], 0.32, tension ? 0.026 : 0.031, at, 'triangle', 0.25, index % 2 ? 0.12 : -0.12, 0.14, 4200)
    }
    if (tension && stepInBar % 2 === 0) musicHit(0.035, 0.012, at, 2800, 11000)
    return
  }
  if (style === 'funky-live') {
    const bass = [0, 3, 6, 8, 11, 14]
    if ([0, 8].includes(stepInBar) || (game && [7, 15].includes(stepInBar))) musicKick(at, tension ? 0.105 : 0.075)
    if ([4, 12].includes(stepInBar)) { musicHit(0.10, 0.037, at, 450, 8200); musicNote(196, 0.06, 0.016, at, 'triangle', 0.05) }
    if (stepInBar % 2 === 0) musicHit(0.018, stepInBar % 4 ? 0.008 : 0.012, at, 7200, 15000)
    if (bass.includes(stepInBar)) {
      const n = stepInBar === 6 || stepInBar === 14 ? chord.root * 2 : stepInBar === 11 ? chord.notes[2] / 2 : chord.root
      musicNote(n, stepInBar === 6 ? 0.065 : 0.12, tension ? 0.055 : 0.045, at, 'triangle', 0.045, 0, 0.04, 1050)
    }
    if ([2, 6, 10, 14].includes(stepInBar)) chord.notes.forEach((freq, i) => musicNote(freq, 0.095, lobby ? 0.014 : 0.026, at + i * 0.004, 'square', 0.06, (i - 1) * 0.25, 0.08, 3600))
    if ([0, 2, 4, 6, 8, 10, 12, 14].includes(stepInBar) && !tension) {
      const riff = [chord.notes[0] * 2, chord.notes[2] * 2, chord.notes[1] * 2, chord.notes[2] * 2]
      musicNote(riff[(stepInBar / 2) % 4], 0.075, victory ? 0.034 : 0.024, at, 'sawtooth', 0.055, stepInBar % 4 ? 0.16 : -0.16, 0.08, 4100)
    }
    if (leaderboard && [0, 4, 8, 12].includes(stepInBar)) musicNote([783.99, 987.77, 1174.66, 1567.98][stepInBar / 4], 0.2, 0.032, at, 'triangle', 0.12, 0, 0.1, 4800)
    return
  }
  if (style === 'retro-arcade') {
    if (stepInBar % 4 === 0 && !lobby) musicKick(at, tension ? 0.095 : 0.067)
    if ([4, 12].includes(stepInBar)) musicHit(0.075, 0.03, at, 1100, 9000)
    if (stepInBar % 2 === 0) musicHit(0.018, 0.009, at, 6800, 15000)
    if (stepInBar % 4 === 0 || (lobby && stepInBar === 8)) musicNote(chord.root / 2, 0.09, 0.03, at, 'square', 0.045, 0, 0, 900)
    const arp = [chord.notes[0], chord.notes[1], chord.notes[2], chord.notes[1], chord.notes[0] * 2, chord.notes[2], chord.notes[1] * 2, chord.notes[2]]
    const idx = (stepInBar / 2) % arp.length
    if (stepInBar % 2 === 0) musicNote(arp[idx] * (leaderboard || victory ? 2 : 1), 0.075, tension ? 0.024 : 0.033, at, 'square', 0.04, idx % 2 ? 0.17 : -0.17, 0.025, 5200)
    if (victory && [0, 4, 8, 12].includes(stepInBar)) musicNote([1046.5, 1318.51, 1567.98, 2093][stepInBar / 4], 0.22, 0.03, at, 'square', 0.12, 0, 0.05, 5500)
  }
}

function musicTick(step, at) {
  if (!musicOn) return
  if (musicStyle !== 'electro-show') { musicTickAlternate(step, at); return }
  const stepInBar = step % 16
  const bar = Math.floor(step / 16) % 4
  const position = step % 64
  const chord = THEME_CHORDS[bar]
  const game = musicMode === 'game' || musicMode === 'tension'
  const tension = musicMode === 'tension'
  const victory = musicMode === 'victory'
  const leaderboard = musicMode === 'leaderboard'
  const lobby = musicMode === 'idle'

  // Four-on-the-floor kick with two syncopated pushes for the bounce.
  if (game && (stepInBar % 4 === 0 || stepInBar === 7 || stepInBar === 15)) {
    musicKick(at, tension ? 0.11 : 0.095)
  } else if (victory && stepInBar % 4 === 0) {
    musicKick(at, 0.07)
  } else if (lobby && stepInBar % 4 === 0) {
    musicKick(at, 0.04)
  } else if (leaderboard && (stepInBar === 0 || stepInBar === 8)) {
    musicKick(at, stepInBar === 0 ? 0.055 : 0.038)
  }

  // Clap/snare backbeat on beats 2 and 4.
  if ((stepInBar === 4 || stepInBar === 12) && !lobby) {
    musicHit(0.105, tension ? 0.052 : 0.043, at, 420, 7600)
    musicHit(0.055, 0.018, at + 0.012, 1600, 9000)
    musicNote(196, 0.055, 0.016, at, 'triangle', 0.05)
  }

  // Hi-hats: eighth-note pulse plus sixteenth ghosts and an open hat lift.
  if (game && stepInBar % 2 === 0) {
    const offBeat = stepInBar % 4 === 2
    musicHit(0.022, offBeat ? 0.014 : 0.008, at, 7200, 15000)
  }
  if (game && stepInBar % 2 === 1) {
    musicHit(0.014, 0.0045, at, 9500, 16000)
  }
  if (game && stepInBar === 14) {
    musicHit(0.14, 0.011, at, 6000, 13000)
  }
  if (victory && stepInBar % 2 === 0) {
    musicHit(0.03, stepInBar % 4 === 2 ? 0.009 : 0.005, at, 7000, 14000)
  }
  if (lobby && stepInBar % 2 === 0) {
    musicHit(0.02, 0.0055, at, 7600, 15000)
  }
  if (leaderboard && [4, 12].includes(stepInBar)) {
    musicHit(0.032, 0.010, at, 5200, 11000)
  }

  // Bass: syncopated push-pull pulse with octave and fifth lifts.
  const bassVol = lobby ? 0.022 : leaderboard ? 0.034 : tension ? 0.055 : 0.046
  const bassSteps = [0, 3, 6, 8, 11, 14]
  if (game && bassSteps.includes(stepInBar)) {
    const lift = stepInBar === 6 || stepInBar === 14
    const note = lift ? chord.root * 2 : stepInBar === 11 ? chord.notes[2] / 2 : chord.root
    musicNote(note, lift ? 0.07 : 0.1, bassVol * (lift ? 0.72 : 1), at, 'triangle', 0.05, 0, 0, 1100)
  } else if (victory && stepInBar % 2 === 0) {
    musicNote(chord.root, 0.13, bassVol, at, 'triangle', 0.06, 0, 0, 900)
  } else if (lobby && stepInBar % 4 === 0) {
    musicNote(chord.root, 0.14, bassVol, at, 'triangle', 0.06, 0, 0, 900)
  } else if (leaderboard && (stepInBar === 0 || stepInBar === 8)) {
    musicNote(chord.root, 0.12, bassVol, at, 'triangle', 0.06, 0, 0, 900)
  }

  // Off-beat chord stabs create the quiz-show bounce.
  if ([2, 6, 10, 14].includes(stepInBar) && (game || lobby || leaderboard)) {
    chord.notes.forEach((freq, index) => {
      musicNote(freq, 0.07, lobby ? 0.012 : leaderboard ? 0.014 : tension ? 0.02 : 0.018, at + index * 0.003, 'square', 0.05, (index - 1) * 0.22, 0.08, 4200)
    })
  }

  // Fast bubbling arpeggio - the signature sparkle of the theme.
  if ((game || victory || lobby) && !tension) {
    const arp = [chord.notes[0], chord.notes[2], chord.notes[1], chord.notes[2]]
    const arpNote = arp[stepInBar % 4] * (stepInBar % 8 < 4 ? 2 : 4)
    musicNote(arpNote, 0.04, lobby ? 0.006 : victory ? 0.011 : 0.0075, at, 'square', 0.035, stepInBar % 2 ? 0.18 : -0.18, 0.05, 6500)
  }
  if (leaderboard && stepInBar % 2 === 0) {
    const arp = [chord.notes[0], chord.notes[1], chord.notes[2], chord.notes[1]]
    const note = arp[(stepInBar / 2) % 4] * 2
    musicNote(note, 0.06, 0.012, at, 'triangle', 0.05, stepInBar % 4 ? 0.14 : -0.14, 0.08, 5200)
  }

  // The same main hook is heard in every mode. Every fourth loop the game
  // drops into the lighter lobby phrase as a short breakdown.
  const loop = Math.floor(step / 64)
  const melody = victory ? QUIZPOP_VICTORY
    : leaderboard ? QUIZPOP_LEADERBOARD
    : lobby ? QUIZPOP_THEME
    : (!tension && loop % 4 === 3) ? QUIZPOP_LOBBY
    : QUIZPOP_THEME
  for (const [positionInLoop, freq, dur] of melody) {
    if (positionInLoop !== position) continue
    const leadVol = lobby ? 0.038 : leaderboard ? 0.042 : victory ? 0.046 : tension ? 0.042 : 0.05
    // Plucky square lead through a lowpass: the bright "toy synth" quiz voice.
    musicNote(freq, dur, leadVol, at, leaderboard ? 'triangle' : 'square', lobby ? 0.1 : 0.06, -0.05, 0.14, lobby ? 3200 : 4600)
    musicNote(freq * 2, Math.min(0.06, dur), leadVol * 0.22, at + 0.004, 'sine', 0.05, 0.09)
    if (game) musicNote(freq * 0.5, Math.min(0.08, dur), 0.010, at + 0.004, 'triangle', 0.05, 0, 0, 900)
  }

  // Rising arpeggio under the final five-second countdown.
  if (tension && [0, 2, 4, 6].includes(stepInBar)) {
    const arpeggio = [chord.notes[0], chord.notes[1], chord.notes[2], chord.notes[1]][stepInBar / 2]
    musicNote(arpeggio * 2, 0.06, 0.02, at, 'square', 0.05, 0.12, 0, 5200)
  }

  // Small end-of-loop flourish, never a full stop between bars.
  if (stepInBar === 15 && bar === 3 && game) {
    [987.77, 1174.66, 1567.98].forEach((freq, index) => {
      musicNote(freq, 0.075, 0.019, at + index * 0.035, 'sine', 0.06, (index - 1) * 0.25, 0.12)
    })
  }
}


const QUIZPOP_LEADERBOARD = [
  [0, 659.25, 0.11], [2, 783.99, 0.08], [4, 987.77, 0.10], [6, 1174.66, 0.08],
  [8, 1046.50, 0.11], [10, 1174.66, 0.08], [12, 1318.51, 0.11], [14, 1567.98, 0.12],
  [16, 698.46, 0.11], [18, 880.00, 0.08], [20, 1046.50, 0.10], [22, 1318.51, 0.08],
  [24, 1174.66, 0.11], [26, 1318.51, 0.08], [28, 1567.98, 0.11], [30, 1760.00, 0.12],
  [32, 783.99, 0.11], [34, 987.77, 0.08], [36, 1174.66, 0.10], [38, 1396.91, 0.08],
  [40, 1318.51, 0.11], [42, 1396.91, 0.08], [44, 1567.98, 0.11], [46, 1760.00, 0.12],
  [48, 880.00, 0.11], [50, 1046.50, 0.08], [52, 1318.51, 0.10], [54, 1567.98, 0.08],
  [56, 1396.91, 0.11], [58, 1567.98, 0.08], [60, 1760.00, 0.11], [62, 1975.53, 0.18],
];

function musicScheduler() {
  const c = ensure()
  if (!c || c.state !== 'running' || !musicOn) return
  const horizon = c.currentTime + MUSIC_LOOKAHEAD_MS / 1000
  // If the main thread stalled (tab throttling, heavy render), skip the notes
  // that were missed instead of firing them all at once - that burst sounded
  // like a stutter/gap.
  if (musicNextTime < c.currentTime - 0.02) musicNextTime = c.currentTime + 0.02
  while (musicNextTime < horizon) {
    musicTick(musicStep++, musicNextTime)
    musicNextTime += musicStepSeconds
  }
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
        // The game asked for this mode while the synth was covering for it:
        // swap to the recorded loop at the next safe moment.
        if (musicStyle === 'electro-show' && musicMode === loadedMode && !trackSource && musicTimer) {
          clearInterval(musicTimer)
          musicTimer = null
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


export function playMusic(mode = 'idle', force = false) {
  const nextMode = ['idle', 'game', 'tension', 'victory', 'leaderboard'].includes(mode) ? mode : 'idle'
  const sameMode = musicMode === nextMode
  if (!force && sameMode && (trackSource || musicTimer)) return
  musicMode = nextMode
  if (!musicOn) { stopTrack(0.08); return }
  const c = ensure()
  if (!c) return
  loadTracks()

  // Prefer the rendered loop. It carries the full production (filters,
  // layered voices, reverb) and loops with zero gap on a sample boundary.
  if (musicStyle === 'electro-show' && trackBuffers.has(nextMode)) {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null }
    startTrack(nextMode, 0.16)
    return
  }

  // Fallback: live synthesis (also covers the moment before the files decode).
  stopTrack(0.12)
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null }
  // Keep the step position on a mode change (e.g. game -> last-5-seconds) so
  // the harmony continues instead of jumping back to bar one. stopMusic()
  // already resets the position for a real stop/restart.
  const baseBpm = MUSIC_STYLES[musicStyle]?.bpm || 128
  const bpm = nextMode === 'tension' ? Math.round(baseBpm * (musicStyle === 'epic-cinema' ? 1.18 : 1.08)) : nextMode === 'victory' ? Math.round(baseBpm * 1.02) : nextMode === 'leaderboard' ? Math.round(baseBpm * 0.9) : baseBpm
  musicStepSeconds = 60 / bpm / 4
  musicNextTime = c.currentTime + 0.045
  musicTimer = setInterval(musicScheduler, MUSIC_SCHEDULER_MS)
  musicScheduler()
}

export function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null }
  stopEventMusic(0.12)
  stopTrack(0.16)
  musicStep = 0
  musicNextTime = 0
}

// Pause while hidden to save battery, then resume the same arrangement on return.
let resumeAfterVisibility = false
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resumeAfterVisibility = !!musicTimer || !!trackSource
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
