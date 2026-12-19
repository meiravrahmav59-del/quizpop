import assert from 'node:assert/strict'

class Param {
  constructor(value = 0) { this.value = value }
  setValueAtTime(value) { this.value = value }
  setTargetAtTime(value) { this.value = value }
  linearRampToValueAtTime(value) { this.value = value }
  exponentialRampToValueAtTime(value) { this.value = value }
  cancelScheduledValues() {}
}
class AudioNodeMock {
  constructor() {
    this.gain = new Param(1)
    this.frequency = new Param(440)
    this.Q = new Param(0.8)
    this.detune = new Param(0)
    this.pan = new Param(0)
    this.delayTime = new Param(0)
    this.playbackRate = new Param(1)
    this.threshold = new Param(-24)
    this.knee = new Param(30)
    this.ratio = new Param(12)
    this.attack = new Param(0.003)
    this.release = new Param(0.25)
    this.type = 'sine'
    this.connections = 0
  }
  connect() { this.connections++; return this }
  disconnect() {}
  start() {}
  stop() {}
}
class AudioContextMock {
  constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 44100; this.destination = {}; this.oscillatorCount = 0 }
  createDynamicsCompressor() { return new AudioNodeMock() }
  createGain() { return new AudioNodeMock() }
  createDelay() { return new AudioNodeMock() }
  createOscillator() { this.oscillatorCount++; return new AudioNodeMock() }
  createBiquadFilter() { return new AudioNodeMock() }
  createStereoPanner() { return new AudioNodeMock() }
  createBuffer(_channels, length, sampleRate) { return { getChannelData: () => new Float32Array(length), length, sampleRate } }
  createBufferSource() { return new AudioNodeMock() }
  resume() { this.state = 'running'; return Promise.resolve() }
  decodeAudioData() { return Promise.resolve({ duration: 1 }) }
}

globalThis.window = { AudioContext: AudioContextMock }
globalThis.document = { addEventListener() {} }
globalThis.fetch = async () => ({ ok: false })

const sound = await import('../client/src/soundSystem.js?runtime-test')
sound.unlockAudio()
sound.setFxEnabled(true)
sound.setFxVolume(0.7)
sound.setMusicEnabled(true)
sound.setMusicVolume(0.35)

const initialAudioState = sound.getAudioState()
assert.equal(initialAudioState.ctxState, 'running', 'audio engine creates/resumes an AudioContext')

sound.setSoundStyle('arcade')
assert.equal(sound.getSoundStyle(), 'arcade')
assert.equal(sound.sfxPreview(), true, 'FX preview can be scheduled')

for (const style of ['electro-show', 'epic-cinema', 'funky-live', 'retro-arcade']) {
  sound.setMusicStyle(style)
  sound.playMusic('game', true)
  assert.equal(sound.getMusicStyle(), style, `${style} can be selected live`)
  assert.equal(sound.previewMusic(style), true, `${style} has a playable preview`)
  const state = sound.getAudioState()
  assert.equal(state.musicStyle, style)
  assert.equal(state.musicOn, true)
  assert.equal(state.synthPlaying, true, `${style} starts the live arrangement when no MP3 track is loaded`)
  sound.stopMusic()
}

sound.setMusicVolume(0)
assert.equal(sound.previewMusic('epic-cinema'), false, 'preview respects muted volume')
sound.setMusicVolume(0.35)
sound.setMusicEnabled(false)
assert.equal(sound.getAudioState().musicOn, false)
sound.setMusicEnabled(true)
sound.stopMusic()

console.log('PASS WebAudio runtime mock: FX preview, all four live music arrangements, preview gating, volume, and stop/restart controls.')
