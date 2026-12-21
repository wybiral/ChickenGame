'use strict';

// 2. SOUND ENGINE (Web Audio Procedural SFX)
// =========================================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.pecanCombo = 0;
    this.lastPecanTime = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  tone(freq, endFreq, duration, type = 'triangle', gainVal = 0.14, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noise(duration = 0.1, gainVal = 0.06, delay = 0) {
    if (this.muted || !this.ctx) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime + delay;
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  jump() {
    this.tone(260, 580, 0.13, 'triangle', 0.13);
  }

  flutter() {
    this.noise(0.075, 0.045);
    this.tone(240, 310, 0.06, 'sine', 0.04);
  }

  pecan() {
    const now = performance.now();
    if (now - this.lastPecanTime < 650) {
      this.pecanCombo = Math.min(8, this.pecanCombo + 1);
    } else {
      this.pecanCombo = 0;
    }
    this.lastPecanTime = now;
    const base = 587 + this.pecanCombo * 52;
    this.tone(base, base * 1.18, 0.09, 'sine', 0.12);
    this.tone(base * 1.5, base * 1.5, 0.11, 'triangle', 0.08, 0.045);
  }

  cola() {
    // Fizzy pop + sparkling arpeggio!
    this.noise(0.14, 0.075, 0);
    this.tone(523.25, 523.25, 0.1, 'triangle', 0.13, 0.02);
    this.tone(659.25, 659.25, 0.1, 'triangle', 0.13, 0.09);
    this.tone(783.99, 783.99, 0.12, 'triangle', 0.13, 0.16);
    this.tone(1046.5, 1174.66, 0.24, 'sine', 0.14, 0.23);
  }

  stomp() {
    this.tone(260, 95, 0.12, 'square', 0.09);
    this.tone(360, 560, 0.1, 'triangle', 0.09, 0.03);
  }

  spring() {
    this.tone(220, 760, 0.26, 'triangle', 0.15);
  }

  bump() {
    this.tone(160, 80, 0.1, 'square', 0.09);
  }

  plopDrop() {
    this.tone(320, 120, 0.14, 'triangle', 0.13);
  }

  plopLand() {
    this.tone(125, 48, 0.18, 'square', 0.12);
    this.noise(0.11, 0.075, 0);
  }

  crow() {
    // Classic rooster "Er-er-er-ERRR!" procedural crow
    this.tone(420, 620, 0.11, 'sawtooth', 0.09, 0);
    this.tone(540, 720, 0.11, 'sawtooth', 0.09, 0.11);
    this.tone(600, 880, 0.16, 'sawtooth', 0.1, 0.22);
    this.tone(860, 440, 0.48, 'sawtooth', 0.11, 0.37);
    this.tone(430, 220, 0.22, 'triangle', 0.06, 0.37);
  }

  ouuuuh() {
    // Feisty rising-intonation hen threat: "Ouuuuuuh!" + Mario-star sparkle
    this.tone(330, 710, 0.62, 'triangle', 0.14, 0);
    this.tone(336, 722, 0.62, 'sine', 0.1, 0.01);
    this.tone(988, 1318, 0.18, 'triangle', 0.08, 0.46);
    this.tone(1318, 1568, 0.22, 'sine', 0.07, 0.56);
  }

  checkpoint() {
    this.tone(523.25, 523.25, 0.11, 'triangle', 0.12, 0);
    this.tone(659.25, 659.25, 0.11, 'triangle', 0.12, 0.09);
    this.tone(783.99, 783.99, 0.22, 'sine', 0.12, 0.18);
  }

  hurt() {
    this.tone(280, 90, 0.24, 'sawtooth', 0.1);
    this.noise(0.12, 0.06, 0.02);
  }

  oneUp() {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((n, i) => this.tone(n, n, 0.11, 'triangle', 0.12, i * 0.075));
  }

  clear() {
    const melody = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    melody.forEach((n, i) => this.tone(n, n, 0.14 + (i === 6 ? 0.25 : 0), 'triangle', 0.13, i * 0.095));
  }
}
const sfx = new SoundFX();

// =========================================================================
