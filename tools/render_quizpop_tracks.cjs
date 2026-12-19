'use strict';
/*
 * QUIZPOP soundtrack renderer.
 *
 * Renders six original, royalty-free loop tracks (lobby / game / tension /
 * victory / event / leaderboard) to 44.1 kHz stereo WAV files under
 * client/public/audio/.
 *
 * Why an offline renderer: the browser engine has to synthesise in real time
 * with a tiny look-ahead budget, so it cannot afford proper filters, layered
 * detuned voices or a reverb. Rendering offline lets us produce a produced,
 * mastered loop with an exactly sample-aligned loop point (the reverb tail is
 * folded back into the head of the loop, so `loop = true` is click-free).
 *
 * Tempo/instrumentation follow the reference gameplay recording's measured
 * pulse (~163 BPM with an 81 BPM half-time lobby), not its melody.
 *
 * Usage: node tools/render_quizpop_tracks.cjs
 */

const fs = require('node:fs');
const path = require('node:path');

const SR = 44100;
const OUT_DIR = path.join(__dirname, '..', 'client', 'public', 'audio');

// ---------------------------------------------------------------------------
// DSP helpers
// ---------------------------------------------------------------------------

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const TAU = Math.PI * 2;

// Deterministic noise so every render of the same score is identical.
let seed = 0x9e3779b9;
function rnd() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
}

// Band-limited additive oscillator with a soft harmonic rolloff. Cheaper to
// evaluate than wavetables and it never aliases.
function oscSample(type, phase, hz) {
  const nyq = SR / 2;
  let maxK = Math.min(24, Math.floor(nyq / hz));
  if (maxK < 1) maxK = 1;
  switch (type) {
    case 'sine':
      return Math.sin(TAU * phase);
    case 'saw': {
      // 1/k rolloff keeps the saw bright but not fizzy on phone speakers.
      let s = 0;
      for (let k = 1; k <= maxK; k++) s += Math.sin(TAU * k * phase) / k;
      return s * 0.55;
    }
    case 'square': {
      let s = 0;
      for (let k = 1; k <= maxK; k += 2) s += Math.sin(TAU * k * phase) / k;
      return s * 0.7;
    }
    case 'tri': {
      let s = 0, sign = 1;
      for (let k = 1; k <= maxK; k += 2) { s += (sign * Math.sin(TAU * k * phase)) / (k * k); sign = -sign; }
      return s * 0.9;
    }
    default:
      return Math.sin(TAU * phase);
  }
}

// Transposed-direct-form state variable filter (12 dB/oct, stable, cheap).
class SVF {
  constructor() { this.lp = 0; this.bp = 0; }
  reset() { this.lp = 0; this.bp = 0; }
  process(x, cutoff, q) {
    const f = 2 * Math.sin(Math.PI * clamp(cutoff, 20, SR * 0.45) / SR);
    const damp = clamp(1 / q, 0.02, 2);
    this.lp += f * this.bp;
    const hp = x - this.lp - damp * this.bp;
    this.bp += f * hp;
    return this.lp;
  }
}

// One-pole highpass, used for hats and air.
class OnePoleHP {
  constructor() { this.lp = 0; }
  process(x, cutoff) {
    const a = Math.exp((-TAU * cutoff) / SR);
    this.lp = (1 - a) * x + a * this.lp;
    return x - this.lp;
  }
}

// Stereo mixing bus with three destinations: dry, reverb send, delay send.
class Bus {
  constructor(seconds) {
    const n = Math.ceil(seconds * SR);
    this.n = n;
    this.dryL = new Float32Array(n);
    this.dryR = new Float32Array(n);
    this.revL = new Float32Array(n);
    this.revR = new Float32Array(n);
    this.dlyL = new Float32Array(n);
    this.dlyR = new Float32Array(n);
  }
  write(i, l, r, pan) {
    if (i < 0 || i >= this.n) return;
    if (pan === 0) { this.dryL[i] += l; this.dryR[i] += r; return; }
    const gl = Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = Math.sin(((pan + 1) * Math.PI) / 4);
    this.dryL[i] += l * gl * 1.414;
    this.dryR[i] += r * gr * 1.414;
  }
  send(i, l, r, rev, dly) {
    if (i < 0 || i >= this.n) return;
    if (rev) { this.revL[i] += l * rev; this.revR[i] += r * rev; }
    if (dly) { this.dlyL[i] += l * dly; this.dlyR[i] += r * dly; }
  }
}

// ---------------------------------------------------------------------------
// Instruments
// ---------------------------------------------------------------------------

/*
 * Voice renderer. Every instrument writes into the bus dry plus its sends.
 * vel: 0..1, dur in seconds, freq in Hz.
 */
function voice(bus, inst, t0, dur, freq, vel, pan = 0, opts = {}) {
  const start = Math.floor(t0 * SR);
  const total = Math.ceil((dur + 0.02) * SR);
  const delay = opts.delay ?? 0;
  const rev = opts.rev ?? 0.12;

  const svf = new SVF();
  const svf2 = new SVF();
  const hp = new OnePoleHP();

  let p1 = 0, p2 = 0, p3 = 0;
  // Fixed phases keep repeated renders identical (no random clicks).
  p2 = 0.33; p3 = 0.67;

  switch (inst) {
    case 'kick': {
      let ph = 0;
      const clickHp = new OnePoleHP();
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const f = 46 + 120 * Math.exp(-tt * 28);
        ph += f / SR;
        const amp = Math.exp(-tt * 9.5) * (1 - Math.exp(-tt * 900));
        let s = Math.sin(TAU * ph) * amp;
        // Beater click for small speakers.
        const click = clickHp.process(rnd() * 2 - 1, 1800) * Math.exp(-tt * 260) * 0.35;
        s = (s + click) * vel * 0.95;
        bus.write(start + k, s, s, 0);
      }
      return;
    }
    case 'snare': {
      let ph = 0;
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        ph += 186 / SR;
        const body = Math.sin(TAU * ph) * Math.exp(-tt * 26) * 0.55;
        const n = svf.process(rnd() * 2 - 1, 3400, 0.9) * Math.exp(-tt * 15) * 1.5;
        const s = (body + n) * vel * 0.6;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.6, 0);
      }
      return;
    }
    case 'clap': {
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        // Three quick bursts then a tail: the classic quiz-show clap.
        let env = 0;
        for (let b = 0; b < 3; b++) {
          const d = tt - b * 0.0105;
          if (d >= 0) env += Math.exp(-d * 170);
        }
        env = env * 0.55 + Math.exp(-tt * 16) * 0.5;
        const s = svf.process(rnd() * 2 - 1, 2400, 1.1) * env * vel * 0.5;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.4, 0);
      }
      return;
    }
    case 'hat': {
      const open = opts.open === true;
      const decay = open ? 10 : 62;
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const s = hp.process(rnd() * 2 - 1, 7200) * Math.exp(-tt * decay) * vel * 0.5;
        bus.write(start + k, s, s, pan);
      }
      return;
    }
    case 'crash': {
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const s = hp.process(rnd() * 2 - 1, 4200) * Math.exp(-tt * 2.2) * vel * 0.5;
        bus.write(start + k, s * 0.9, s, pan);
        bus.send(start + k, s, s, rev * 1.2, 0);
      }
      return;
    }
    case 'bass': {
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const env = Math.exp(-tt * 5.5) * (1 - Math.exp(-tt * 220));
        const cutoff = 240 + 900 * Math.exp(-tt * 12);
        const raw = oscSample('saw', (t0 + tt) * freq, freq) * 0.55 + oscSample('tri', (t0 + tt) * freq, freq) * 0.8;
        const s = svf.process(raw, cutoff, 1.1) * env * vel * 0.62;
        bus.write(start + k, s, s, 0);
      }
      return;
    }
    case 'lead': {
      // Two detuned saws + an octave square sparkle, short pluck envelope.
      const det = opts.detune ?? 0.11;
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const atk = Math.min(1, tt / 0.004);
        const env = atk * Math.exp(-tt / Math.max(0.055, dur * 0.85));
        const cutoff = (opts.cutoff ?? 5200) * (0.55 + 0.45 * Math.exp(-tt * 16));
        const a = oscSample('saw', (t0 + tt) * freq * (1 + det / 100), freq);
        const b = oscSample('saw', (t0 + tt) * freq * (1 - det / 100), freq);
        const c = oscSample('square', (t0 + tt) * freq * 2, freq * 2) * 0.28;
        const s = svf.process(a * 0.6 + b * 0.6 + c, cutoff, 0.9) * env * vel * 0.5;
        bus.write(start + k, s, s * 0.98, pan);
        bus.send(start + k, s, s, rev, delay);
      }
      return;
    }
    case 'stab': {
      // Three slightly detuned saws on the *same* note. The chord arrives from
      // the score (one note per chord tone), so stacking intervals here would
      // create wrong triads.
      const ratio = [1, 1, 1];
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const env = Math.exp(-tt * 17) * (1 - Math.exp(-tt * 500));
        const cutoff = 900 + 3600 * Math.exp(-tt * 22);
        let s = 0;
        for (let v = 0; v < ratio.length; v++) {
          const f = freq * ratio[v];
          s += oscSample('saw', (t0 + tt) * f * (1 + (v - 1) * 0.0026), f);
        }
        s = svf.process(s / ratio.length, cutoff, 1.2) * env * vel * 0.42;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 0.9, delay * 0.5);
      }
      return;
    }
    case 'pad': {
      const ratio = [1, 1.5, 2];
      const svfs = [new SVF(), new SVF(), new SVF()];
      const atk = opts.attack ?? 0.24;
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const env = Math.min(1, tt / atk) * (tt > dur - 0.18 ? Math.max(0, (dur - tt) / 0.18) : 1);
        let s = 0;
        for (let v = 0; v < ratio.length; v++) {
          const f = freq * ratio[v];
          const raw = oscSample('saw', (t0 + tt) * f * (1 + (v - 1) * 0.0022), f);
          s += svfs[v].process(raw, 1100 + v * 240, 0.8);
        }
        s = (s / ratio.length) * env * vel * 0.3;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.3, 0);
      }
      return;
    }
    case 'bell': {
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const env = Math.exp(-tt * 7) * (1 - Math.exp(-tt * 700));
        const mod = Math.sin(TAU * (t0 + tt) * freq * 2.01) * 0.6;
        const s = Math.sin(TAU * (t0 + tt) * freq + mod) * env * vel * 0.3;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.5, 0.12);
      }
      return;
    }
    case 'brass': {
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const atk = Math.min(1, tt / 0.03);
        const env = atk * (tt > dur - 0.12 ? Math.max(0, (dur - tt) / 0.12) : 1) * (0.75 + 0.25 * Math.exp(-tt * 2));
        const vib = 1 + Math.sin(TAU * 5.4 * tt) * 0.0035;
        const f = freq * vib;
        const a = oscSample('saw', (t0 + tt) * f * 1.003, f);
        const b = oscSample('saw', (t0 + tt) * f * 0.997, f);
        const s = svf.process(a * 0.5 + b * 0.5, 2500, 0.9) * env * vel * 0.42;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.1, 0.06);
      }
      return;
    }
    case 'timpani': {
      let ph = 0;
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const f = freq * (1 + 0.06 * Math.exp(-tt * 14));
        ph += f / SR;
        const env = Math.exp(-tt * 3.4) * (1 - Math.exp(-tt * 300));
        const s = (Math.sin(TAU * ph) * 0.8 + Math.sin(TAU * ph * 2.01) * 0.18) * env * vel * 0.6;
        bus.write(start + k, s, s, pan);
        bus.send(start + k, s, s, rev * 1.2, 0);
      }
      return;
    }
    case 'riser': {
      const svfs = new SVF();
      for (let k = 0; k < total; k++) {
        const tt = k / SR;
        if (tt > dur) break;
        const prog = tt / dur;
        const env = Math.pow(prog, 1.7);
        const cutoff = 300 + 9000 * prog * prog;
        const s = svfs.process(rnd() * 2 - 1, cutoff, 1.6) * env * vel * 0.42;
        bus.write(start + k, s * 0.7, s, pan);
        bus.send(start + k, s, s, rev * 0.8, 0);
      }
      return;
    }
    default:
      return;
  }
}

// ---------------------------------------------------------------------------
// Mixdown: reverb + ping-pong delay + master
// ---------------------------------------------------------------------------

function comb(input, delaySec, feedback, damp) {
  const d = Math.floor(delaySec * SR);
  const out = new Float32Array(input.length);
  const buf = new Float32Array(d);
  let idx = 0, lp = 0;
  for (let i = 0; i < input.length; i++) {
    const y = buf[idx];
    lp = y * (1 - damp) + lp * damp;
    buf[idx] = input[i] + lp * feedback;
    out[i] = y;
    idx = (idx + 1) % d;
  }
  return out;
}
function allpass(input, delaySec, g) {
  const d = Math.floor(delaySec * SR);
  const out = new Float32Array(input.length);
  const buf = new Float32Array(d);
  let idx = 0;
  for (let i = 0; i < input.length; i++) {
    const bufOut = buf[idx];
    const y = -g * input[i] + bufOut;
    buf[idx] = input[i] + g * bufOut;
    out[i] = y;
    idx = (idx + 1) % d;
  }
  return out;
}
function reverb(input, wet) {
  // Small Schroeder plate: four combs + two allpasses per channel.
  const combs = [0.0297, 0.0371, 0.0411, 0.0437].map((d) => comb(input, d, 0.72, 0.28));
  let acc = new Float32Array(input.length);
  for (const c of combs) for (let i = 0; i < acc.length; i++) acc[i] += c[i] * 0.25;
  acc = allpass(acc, 0.005, 0.7);
  acc = allpass(acc, 0.0117, 0.7);
  for (let i = 0; i < acc.length; i++) acc[i] *= wet;
  return acc;
}

function mixBus(bus, { revWet = 1.0, delayTime = 0.185, delayFb = 0.32, delayMix = 0.55 } = {}) {
  const n = bus.n;
  const L = new Float32Array(n);
  const R = new Float32Array(n);

  // Dry
  for (let i = 0; i < n; i++) { L[i] = bus.dryL[i]; R[i] = bus.dryR[i]; }

  // Reverb (slightly different combs per side for stereo width)
  const rvL = reverb(bus.revL, revWet);
  const rvR = reverb(bus.revR, revWet);
  for (let i = 0; i < n; i++) { L[i] += rvL[i] * 0.9; R[i] += rvR[i] * 0.9; }

  // Ping-pong delay
  const d = Math.floor(delayTime * SR);
  let pl = 0, pr = 0;
  for (let i = 0; i < n; i++) {
    const dl = i - d >= 0 ? bus.dlyL[i - d] + pr * delayFb : 0;
    const dr = i - d >= 0 ? bus.dlyR[i - d] + pl * delayFb : 0;
    pl = dl; pr = dr;
    L[i] += dl * delayMix;
    R[i] += dr * delayMix;
  }
  return { L, R };
}

function master(L, R, { drive = 1.15, peak = 0.88 } = {}) {
  let max = 0;
  for (let i = 0; i < L.length; i++) {
    const l = Math.tanh(L[i] * drive);
    const r = Math.tanh(R[i] * drive);
    L[i] = l; R[i] = r;
    const m = Math.max(Math.abs(l), Math.abs(r));
    if (m > max) max = m;
  }
  const g = max > 0 ? peak / max : 1;
  for (let i = 0; i < L.length; i++) { L[i] *= g; R[i] *= g; }
  return { L, R, gain: g, preMax: max };
}

function writeWav(file, L, R) {
  const n = L.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);       // PCM
  buf.writeUInt16LE(2, 22);       // stereo
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(clamp(L[i], -1, 1) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(clamp(R[i], -1, 1) * 32767), 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

// Fold the reverb/delay tail that rings past the loop end back into the head of
// the loop. This is what makes an exact-length loop click-free.
function foldTail(L, R, loopSamples) {
  const l = L.subarray(0, loopSamples).slice();
  const r = R.subarray(0, loopSamples).slice();
  for (let i = loopSamples; i < L.length; i++) {
    const j = i - loopSamples;
    l[j] += L[i];
    r[j] += R[i];
  }
  return { L: l, R: r };
}

// ---------------------------------------------------------------------------
// Score helpers
// ---------------------------------------------------------------------------
class Track {
  constructor({ name, bpm, bars, tail = 3.0 }) {
    this.name = name;
    this.bpm = bpm;
    this.bars = bars;
    this.stepSec = 60 / bpm / 4;
    this.loopSec = bars * 16 * this.stepSec;
    this.loopSamples = Math.round(this.loopSec * SR);
    this.bus = new Bus(this.loopSec + tail);
  }
  at(bar, step) { return (bar * 16 + step) * this.stepSec; }
  note(inst, bar, step, dur16, midi, vel, pan = 0, opts = {}) {
    voice(this.bus, inst, this.at(bar, step), dur16 * this.stepSec, midiHz(midi), vel, pan, opts);
  }
  hit(inst, bar, step, vel, pan = 0, opts = {}) {
    const dur = opts.dur ?? 0.3;
    voice(this.bus, inst, this.at(bar, step), dur, opts.freq ?? 60, vel, pan, opts);
  }
  render(opts) {
    const { L, R } = mixBus(this.bus, opts);
    const folded = foldTail(L, R, this.loopSamples);
    const m = master(folded.L, folded.R, opts?.master);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const file = path.join(OUT_DIR, `${this.name}.wav`);
    writeWav(file, m.L, m.R);
    const peakDb = (20 * Math.log10(Math.max(1e-9, m.preMax))).toFixed(1);
    const sec = (this.loopSamples / SR).toFixed(3);
    console.log(`${this.name.padEnd(8)} ${this.bpm} BPM  ${this.bars} bars  ${sec}s  loop=${this.loopSamples} samples  peak(pre)=${peakDb}dB  -> ${path.relative(process.cwd(), file)}`);
    return { name: this.name, asset: `/audio/${this.name}.mp3`, seconds: Number(sec), samples: this.loopSamples, bpm: this.bpm, bars: this.bars };
  }
}

// Chord voicings (MIDI) for G major I-V-vi-IV.
const CH = {
  G: { root: 43, notes: [67, 71, 74] },   // G  B  D
  D: { root: 38, notes: [62, 66, 69] },   // D  F# A
  Em: { root: 40, notes: [64, 67, 71] },  // E  G  B
  C: { root: 36, notes: [60, 64, 67] },   // C  E  G
};
const PROG = [CH.G, CH.D, CH.Em, CH.C];

// ---------------------------------------------------------------------------
// 1) LOBBY - half-time, inviting, keeps the countdown screens alive.
//    81 BPM so the 8th-note pluck feels like the reference's 162 BPM pulse.
// ---------------------------------------------------------------------------
function buildLobby() {
  const t = new Track({ name: 'lobby', bpm: 81, bars: 8 });
  // Warm pad + bass bed.
  for (let bar = 0; bar < 8; bar++) {
    const ch = PROG[bar % 4];
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.5, (m - ch.notes[1]) * 0.04);
    t.note('bass', bar, 0, 6, ch.root, 0.75, 0);
    t.note('bass', bar, 8, 6, ch.root, 0.6, 0);
  }
  // Gentle kick/rim pulse + off-beat hats.
  for (let bar = 0; bar < 8; bar++) {
    t.hit('kick', bar, 0, 0.55, 0, { dur: 0.4 });
    t.hit('kick', bar, 8, 0.4, 0, { dur: 0.4 });
    t.hit('snare', bar, 4, 0.16, 0.1, { dur: 0.16 });
    t.hit('snare', bar, 12, 0.16, -0.1, { dur: 0.16 });
    for (let s = 2; s < 16; s += 4) t.hit('hat', bar, s, 0.16, 0.12, { dur: 0.08 });
  }
  // Hook: bright bell/pluck call and answer over the last four bars.
  const hook = [
    // bar 4 (G)
    [4, 0, 2, 74], [4, 2, 2, 79], [4, 4, 3, 83], [4, 8, 2, 79], [4, 12, 2, 74],
    // bar 5 (D)
    [5, 0, 2, 78], [5, 2, 2, 74], [5, 4, 3, 81], [5, 8, 2, 78], [5, 12, 2, 74],
    // bar 6 (Em)
    [6, 0, 2, 79], [6, 2, 2, 83], [6, 4, 3, 86], [6, 8, 2, 83], [6, 12, 2, 79],
    // bar 7 (C) - answer that lifts into the next loop
    [7, 0, 2, 84], [7, 2, 2, 79], [7, 4, 2, 76], [7, 8, 2, 79], [7, 10, 2, 83], [7, 12, 4, 86],
  ];
  for (const [bar, step, dur, m] of hook) {
    t.note('lead', bar, step, dur, m, 0.55, step % 4 === 0 ? -0.1 : 0.1, { delay: 0.16, cutoff: 3600 });
    t.note('bell', bar, step, Math.min(6, dur + 2), m + 12, 0.22, step % 4 === 0 ? 0.22 : -0.22);
  }
  // Sparse sparkle arp under the hook.
  for (let bar = 4; bar < 8; bar++) {
    const ch = PROG[bar % 4];
    const tones = [ch.notes[0], ch.notes[1], ch.notes[2], ch.notes[1] + 12];
    for (let s = 0; s < 16; s += 2) {
      t.note('lead', bar, s, 1, tones[(s / 2) % 4] + 12, 0.12, s % 4 ? 0.25 : -0.25, { cutoff: 2600, delay: 0.05, detune: 0.06 });
    }
  }
  return t;
}

// ---------------------------------------------------------------------------
// 2) GAME - 162 BPM, four-on-the-floor, off-beat stabs, fast arp, pluck hook.
// ---------------------------------------------------------------------------
function buildGame() {
  const t = new Track({ name: 'game', bpm: 162, bars: 8 });
  for (let bar = 0; bar < 8; bar++) {
    const ch = PROG[bar % 4];
    // Drums
    for (let s = 0; s < 16; s += 4) t.hit('kick', bar, s, 0.95, 0, { dur: 0.3 });
    t.hit('kick', bar, 7, 0.55, 0, { dur: 0.25 });
    if (bar % 4 === 3) t.hit('kick', bar, 15, 0.5, 0, { dur: 0.25 });
    t.hit('clap', bar, 4, 0.72, 0.08, { dur: 0.22 });
    t.hit('clap', bar, 12, 0.72, -0.08, { dur: 0.22 });
    for (let s = 0; s < 16; s += 2) t.hit('hat', bar, s, s % 4 === 2 ? 0.34 : 0.22, 0.12, { dur: 0.06 });
    for (let s = 1; s < 16; s += 2) t.hit('hat', bar, s, 0.11, -0.15, { dur: 0.045 });
    t.hit('hat', bar, 14, 0.3, 0.2, { dur: 0.24, open: true });
    if (bar % 8 === 0) t.hit('crash', bar, 0, 0.5, 0, { dur: 1.1 });

    // Syncopated bass
    for (const [s, oct, v] of [[0, 0, 0.9], [3, 0, 0.6], [6, 12, 0.62], [8, 0, 0.85], [11, 7, 0.6], [14, 12, 0.66]]) {
      t.note('bass', bar, s, s === 6 || s === 14 ? 2 : 3, ch.root + oct, v, 0);
    }
    // Off-beat chord stabs
    for (const s of [2, 6, 10, 14]) {
      for (const m of ch.notes) t.note('stab', bar, s, 2, m, 0.42, (m - ch.notes[1]) * 0.05, { delay: 0.1 });
    }
    // 16th arp sparkle
    const arp = [ch.notes[0] + 12, ch.notes[2] + 12, ch.notes[1] + 12, ch.notes[2] + 24];
    for (let s = 0; s < 16; s++) {
      t.note('lead', bar, s, 1, arp[s % 4], 0.14, s % 2 ? 0.3 : -0.3, { cutoff: 6200, delay: 0.04, detune: 0.05 });
    }
    // Pad glue, quiet
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.16, 0, { attack: 0.08 });
  }

  // Hook: two 4-bar phrases, call then response.
  const hook = [
    [0, 0, 2, 79], [0, 2, 2, 74], [0, 4, 1, 71], [0, 6, 1, 74], [0, 8, 2, 79], [0, 11, 1, 81], [0, 12, 2, 83], [0, 14, 1, 81],
    [1, 0, 2, 81], [1, 2, 2, 78], [1, 4, 1, 74], [1, 6, 1, 78], [1, 8, 2, 81], [1, 10, 1, 83], [1, 12, 3, 86],
    [2, 0, 2, 83], [2, 2, 2, 79], [2, 4, 1, 76], [2, 6, 1, 79], [2, 8, 2, 83], [2, 11, 1, 86], [2, 12, 2, 88], [2, 14, 1, 86],
    [3, 0, 2, 84], [3, 2, 2, 79], [3, 4, 1, 76], [3, 6, 1, 72], [3, 8, 3, 79], [3, 12, 4, 84],
    [4, 0, 2, 83], [4, 2, 2, 79], [4, 4, 1, 74], [4, 6, 1, 79], [4, 8, 2, 83], [4, 11, 1, 86], [4, 12, 2, 88], [4, 14, 1, 86],
    [5, 0, 2, 81], [5, 2, 2, 78], [5, 4, 1, 74], [5, 6, 1, 78], [5, 8, 2, 81], [5, 10, 1, 83], [5, 12, 3, 86],
    [6, 0, 2, 83], [6, 2, 2, 86], [6, 4, 1, 83], [6, 6, 1, 79], [6, 8, 2, 76], [6, 11, 1, 79], [6, 12, 2, 83], [6, 14, 1, 86],
    [7, 0, 2, 88], [7, 2, 2, 84], [7, 4, 1, 79], [7, 6, 1, 84], [7, 8, 4, 79],
  ];
  for (const [bar, step, dur, m] of hook) {
    t.note('lead', bar, step, dur, m, 0.62, 0, { cutoff: 5200, delay: 0.13, detune: 0.13 });
    t.note('lead', bar, step, dur, m - 12, 0.2, 0, { cutoff: 3000, delay: 0, detune: 0.05 });
  }
  // Build into the loop point: riser + snare roll on the last bar.
  t.hit('riser', 7, 8, 0.5, 0, { dur: 8 * t.stepSec, freq: 200 });
  for (let s = 8; s < 16; s += 2) t.hit('snare', 7, s, 0.18 + (s - 8) * 0.02, (s % 4 ? 0.15 : -0.15), { dur: 0.12 });
  return t;
}

// ---------------------------------------------------------------------------
// 3) TENSION - last five seconds: urgent pulse, rising arp, riser.
//    Three bars at 144 BPM are exactly five seconds, matching the countdown.
// ---------------------------------------------------------------------------
function buildTension() {
  const t = new Track({ name: 'tension', bpm: 144, bars: 3, tail: 2.0 });
  for (let bar = 0; bar < 3; bar++) {
    const ch = PROG[bar % 4];
    for (let s = 0; s < 16; s += 4) t.hit('kick', bar, s, 1.0, 0, { dur: 0.3 });
    for (let s = 0; s < 16; s += 2) t.hit('hat', bar, s, s % 4 === 2 ? 0.3 : 0.18, 0, { dur: 0.05 });
    // Accelerating snare roll across the four bars.
    const density = bar === 0 ? 4 : bar === 1 ? 2 : 1;
    for (let s = 0; s < 16; s += density) t.hit('snare', bar, s, 0.12 + bar * 0.05 + (s / 16) * 0.08, (s % 4 ? 0.12 : -0.12), { dur: 0.1 });
    // Rising arp in 16ths
    const arp = [ch.notes[0] + 12, ch.notes[1] + 12, ch.notes[2] + 12, ch.notes[0] + 24];
    for (let s = 0; s < 16; s++) t.note('lead', bar, s, 1, arp[s % 4], 0.2 + bar * 0.04, s % 2 ? 0.24 : -0.24, { cutoff: 5200, delay: 0.03, detune: 0.04 });
    t.note('bass', bar, 0, 4, ch.root, 0.8, 0);
    t.note('bass', bar, 8, 4, ch.root, 0.8, 0);
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.18, 0, { attack: 0.05 });
  }
  t.hit('riser', 0, 0, 0.45, 0, { dur: 3 * 16 * t.stepSec * 0.98, freq: 200 });
  return t;
}

// ---------------------------------------------------------------------------
// 4) VICTORY - podium fanfare. Proud, warm, loops every 8 bars.
// ---------------------------------------------------------------------------
function buildVictory() {
  const t = new Track({ name: 'victory', bpm: 132, bars: 8, tail: 3.5 });
  const chordSeq = [CH.C, CH.G, CH.D, CH.Em, CH.C, CH.G, CH.D, CH.G];
  for (let bar = 0; bar < 8; bar++) {
    const ch = chordSeq[bar];
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.4, (m - ch.notes[1]) * 0.05, { attack: 0.18 });
    t.note('bass', bar, 0, 8, ch.root, 0.7, 0);
    t.note('bass', bar, 8, 6, ch.root, 0.5, 0);
    t.hit('kick', bar, 0, 0.7, 0, { dur: 0.4 });
    t.hit('kick', bar, 8, 0.45, 0, { dur: 0.3 });
    t.hit('clap', bar, 4, 0.4, 0.1, { dur: 0.2 });
    t.hit('clap', bar, 12, 0.4, -0.1, { dur: 0.2 });
    for (let s = 2; s < 16; s += 4) t.hit('hat', bar, s, 0.16, 0.15, { dur: 0.07 });
    if (bar % 4 === 0) t.hit('crash', bar, 0, 0.5, 0, { dur: 1.4 });
    if (bar === 0) t.hit('timpani', bar, 0, 0.65, 0, { freq: 98, dur: 1.0 });
  }
  // Fanfare (original): rising triads with a held tonic at the end.
  const fan = [
    [0, 0, 2, 72], [0, 2, 2, 76], [0, 4, 2, 79], [0, 6, 2, 84], [0, 8, 4, 79], [0, 12, 2, 76], [0, 14, 2, 79],
    [1, 0, 2, 83], [1, 2, 2, 79], [1, 4, 2, 74], [1, 6, 2, 71], [1, 8, 6, 79], [1, 14, 2, 83],
    [2, 0, 2, 81], [2, 2, 2, 78], [2, 4, 2, 74], [2, 6, 2, 78], [2, 8, 4, 81], [2, 12, 2, 84], [2, 14, 2, 86],
    [3, 0, 8, 83], [3, 8, 4, 79], [3, 12, 2, 76], [3, 14, 2, 79],
    [4, 0, 2, 84], [4, 2, 2, 79], [4, 4, 2, 76], [4, 6, 2, 72], [4, 8, 4, 76], [4, 12, 2, 79], [4, 14, 2, 84],
    [5, 0, 2, 86], [5, 2, 2, 83], [5, 4, 2, 79], [5, 6, 2, 74], [5, 8, 6, 83], [5, 14, 2, 86],
    [6, 0, 2, 88], [6, 2, 2, 84], [6, 4, 2, 81], [6, 6, 2, 78], [6, 8, 4, 81], [6, 12, 2, 84], [6, 14, 2, 88],
    [7, 0, 8, 91], [7, 8, 8, 79],
  ];
  for (const [bar, step, dur, m] of fan) {
    t.note('brass', bar, step, dur, m, 0.6, 0, {});
    t.note('brass', bar, step, dur, m - 12, 0.28, 0, {});
    t.note('bell', bar, step, Math.min(8, dur + 3), m + 12, 0.16, 0.2);
  }
  // Sparkle run into the loop.
  for (let s = 0; s < 8; s++) {
    t.note('lead', 7, 8 + s, 1, [79, 83, 86, 91, 86, 83, 88, 91][s], 0.2, 0.2, { cutoff: 6500, delay: 0.06 });
  }
  return t;
}

// ---------------------------------------------------------------------------
// 5) EVENT - a 4-bar hype sting layered over the bed when a cinematic event
//    (combo, speed bonus, final question) flashes on screen. A minor, brass
//    and timpani push it away from the G-major game loop so it reads as a
//    different piece of music, not just more of the same.
// ---------------------------------------------------------------------------
function buildEvent() {
  const t = new Track({ name: 'event', bpm: 162, bars: 4, tail: 2.4 });
  const EV = {
    Am: { root: 45, notes: [69, 72, 76] }, // A4 C5 E5
    F: { root: 41, notes: [65, 69, 72] },  // F4 A4 C5
    C: { root: 36, notes: [60, 64, 67] },  // C4 E4 G4
    E: { root: 40, notes: [64, 68, 71] },  // E4 G#4 B4
  };
  const prog = [EV.Am, EV.F, EV.C, EV.E];
  for (let bar = 0; bar < 4; bar++) {
    const ch = prog[bar];
    // Driving drums with a double kick pickup.
    for (let s = 0; s < 16; s += 4) t.hit('kick', bar, s, 1.0, 0, { dur: 0.28 });
    t.hit('kick', bar, 7, 0.7, 0, { dur: 0.2 });
    t.hit('kick', bar, 15, 0.6, 0, { dur: 0.2 });
    t.hit('clap', bar, 4, 0.8, 0.1, { dur: 0.2 });
    t.hit('clap', bar, 12, 0.8, -0.1, { dur: 0.2 });
    for (let s = 0; s < 16; s += 2) t.hit('hat', bar, s, s % 4 === 2 ? 0.3 : 0.18, 0.16, { dur: 0.05 });
    if (bar === 0 || bar === 2) t.hit('crash', bar, 0, 0.55, 0, { dur: 1.3 });
    if (bar === 0 || bar === 2) t.hit('timpani', bar, 0, 0.7, 0, { freq: 110, dur: 0.9 });
    // Pulsing octave bass.
    for (const [s, oct] of [[0, 0], [2, 0], [4, 12], [6, 0], [8, 0], [10, 12], [12, 7], [14, 0]]) {
      t.note('bass', bar, s, 2, ch.root + oct, s % 4 === 0 ? 0.9 : 0.68, 0);
    }
    // Brass fanfare stabs.
    for (const s of [2, 6, 10, 14]) {
      for (const m of ch.notes) {
        t.note('brass', bar, s, s === 14 ? 3 : 2, m, 0.42, (m - ch.notes[1]) * 0.05, {});
        t.note('brass', bar, s, s === 14 ? 3 : 2, m - 12, 0.18, 0, {});
      }
    }
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.2, 0, { attack: 0.04 });
  }
  // Lead hook: an urgent rising motif, then a menacing answer.
  const hook = [
    [0, 0, 2, 81], [0, 2, 2, 84], [0, 4, 2, 88], [0, 6, 2, 86], [0, 8, 2, 84], [0, 10, 2, 81], [0, 12, 2, 84], [0, 14, 2, 88],
    [1, 0, 3, 89], [1, 3, 1, 88], [1, 4, 2, 84], [1, 6, 2, 81], [1, 8, 2, 77], [1, 10, 2, 81], [1, 12, 4, 84],
    [2, 0, 2, 88], [2, 2, 2, 84], [2, 4, 2, 79], [2, 6, 2, 84], [2, 8, 2, 88], [2, 10, 2, 91], [2, 12, 3, 88], [2, 15, 1, 86],
    [3, 0, 2, 83], [3, 2, 2, 80], [3, 4, 2, 76], [3, 6, 2, 80], [3, 8, 2, 83], [3, 10, 2, 88], [3, 12, 4, 91],
  ];
  for (const [bar, step, dur, m] of hook) {
    t.note('lead', bar, step, dur, m, 0.48, step % 4 === 0 ? -0.18 : 0.18, { cutoff: 6800, delay: 0.12, detune: 0.06 });
    t.note('bell', bar, step, Math.min(4, dur + 1), m + 12, 0.16, step % 4 === 0 ? 0.24 : -0.24);
  }
  // Riser in the last bar pulls the ear into whatever happens next.
  t.hit('riser', 3, 8, 0.4, 0, { dur: 8 * t.stepSec, freq: 320 });
  return t;
}

// ---------------------------------------------------------------------------
// 6) LEADERBOARD - suspenseful score reveal, with a steady rising ostinato.
//    108 BPM: enough space for the host to read each row while the score climbs.
// ---------------------------------------------------------------------------
function buildLeaderboard() {
  const t = new Track({ name: 'leaderboard', bpm: 108, bars: 8, tail: 3.2 });
  const prog = [CH.Em, CH.C, CH.Em, CH.D, CH.Em, CH.C, CH.D, CH.Em];
  const scale = [64, 67, 71, 74, 76, 79, 83, 86];
  for (let bar = 0; bar < 8; bar++) {
    const ch = prog[bar];
    const lift = bar >= 4 ? 12 : 0;
    const energy = 0.82 + bar * 0.035;
    for (const m of ch.notes) t.note('pad', bar, 0, 16, m, 0.24 + bar * 0.008, (m - ch.notes[1]) * 0.05, { attack: 0.28 });
    // A soft double-pulse heartbeat supports the count-up without getting noisy.
    t.hit('kick', bar, 0, 0.34 * energy, 0, { dur: 0.28 });
    t.hit('kick', bar, 8, 0.26 * energy, 0, { dur: 0.25 });
    t.note('bass', bar, 0, 7, ch.root, 0.42, 0, { attack: 0.04, cutoff: 850 });
    t.note('bass', bar, 8, 5, ch.root * 1.5, 0.26, 0, { attack: 0.025, cutoff: 1050 });
    for (const step of [4, 12]) t.hit('hat', bar, step, 0.10 + bar * 0.006, step % 8 ? 0.14 : -0.14, { dur: 0.06 });
    // Ascending eighth-note pattern; it grows brighter in the second half.
    for (let step = 0; step < 16; step += 2) {
      const idx = ((bar * 2 + step / 2) % scale.length);
      const note = scale[idx] + lift;
      t.note('bell', bar, step, 2, note, 0.13 + bar * 0.012, step % 4 ? 0.2 : -0.2, { delay: 0.05, cutoff: 5200 });
    }
    // A restrained snare roll appears only near the final champion reveal.
    if (bar >= 6) {
      const density = bar === 6 ? 4 : 2;
      for (let step = 8; step < 16; step += density) {
        t.hit('snare', bar, step, 0.10 + (step - 8) * 0.009, step % 4 ? 0.12 : -0.12, { dur: 0.11 });
      }
    }
  }
  // A simple, ascending hook that resolves warmly instead of sounding ominous.
  const melody = [
    [0, 0, 3, 76], [0, 4, 2, 79], [0, 8, 3, 83], [0, 12, 3, 86],
    [1, 0, 3, 79], [1, 4, 2, 83], [1, 8, 3, 86], [1, 12, 3, 88],
    [2, 0, 3, 76], [2, 4, 2, 79], [2, 8, 3, 83], [2, 12, 3, 86],
    [3, 0, 3, 79], [3, 4, 2, 83], [3, 8, 3, 88], [3, 12, 3, 91],
    [4, 0, 3, 88], [4, 4, 2, 91], [4, 8, 3, 93], [4, 12, 3, 95],
    [5, 0, 3, 86], [5, 4, 2, 88], [5, 8, 3, 91], [5, 12, 3, 93],
    [6, 0, 3, 88], [6, 4, 2, 91], [6, 8, 3, 93], [6, 12, 3, 95],
    [7, 0, 3, 91], [7, 4, 2, 95], [7, 8, 8, 96],
  ];
  for (const [bar, step, dur, midi] of melody) {
    t.note('lead', bar, step, dur, midi, 0.35 + bar * 0.012, step % 4 === 0 ? -0.08 : 0.08, { cutoff: 4300, delay: 0.12 });
    t.note('bell', bar, step, Math.min(6, dur + 2), midi + 12, 0.10 + bar * 0.004, step % 4 ? 0.18 : -0.18, { cutoff: 7200 });
  }
  // A small final lift gives the number reveal a satisfying destination.
  for (let step = 0; step < 8; step++) {
    t.note('lead', 7, 8 + step, 1, [83, 86, 88, 91, 93, 95, 96, 100][step], 0.16, 0.12, { cutoff: 6200, delay: 0.04 });
  }
  return t;
}

// ---------------------------------------------------------------------------
const builders = { lobby: buildLobby, game: buildGame, tension: buildTension, victory: buildVictory, event: buildEvent, leaderboard: buildLeaderboard };
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const names = wanted.length ? wanted : Object.keys(builders);

const meta = [];
for (const name of names) {
  if (!builders[name]) { console.error(`unknown track: ${name}`); process.exit(1); }
  const t = builders[name]();
  const info = t.render({ delayMix: name === 'tension' ? 0.2 : 0.45 });
  meta.push(info);
}
fs.writeFileSync(path.join(OUT_DIR, 'tracks.json'), JSON.stringify(meta, null, 2));
console.log('wrote', path.join(OUT_DIR, 'tracks.json'));
