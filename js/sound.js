'use strict';

// 2. SOUND ENGINE (Web Audio Procedural SFX + Looping Theme BGM)
// =========================================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.pecanCombo = 0;
    this.lastPecanTime = 0;

    // Independent volume state (0..1), persisted to localStorage
    this.musicVolume = 0.35;
    this.sfxVolume = 1.0;
    this.lastMusicVolume = 0.35;
    this.lastSfxVolume = 1.0;
    this._loadPreferences();

    // Background music state
    this.musicTracks = new Map();
    this.musicAudio = null;
    this.musicSrc = null;
    this.musicWanted = false;
    this.musicPaused = false;
    this.musicPendingUnlock = false;
    this.tabHidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.tabHidden = Boolean(document.hidden);
        this._syncMusicPlayback();
      });
    }

    if (typeof window !== 'undefined') {
      const unlockOnGesture = () => {
        if (
          this.musicPendingUnlock ||
          (this.musicWanted && !this.musicPaused && this.musicVolume > 0 && !this.tabHidden && this.musicAudio && this.musicAudio.paused)
        ) {
          this.unlock();
        }
      };
      window.addEventListener('pointerdown', unlockOnGesture, { capture: true, passive: true });
      window.addEventListener('keydown', unlockOnGesture, { capture: true, passive: true });
      window.addEventListener('click', unlockOnGesture, { capture: true, passive: true });
    }
  }

  _loadPreferences() {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem('chickenGameAudio');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.musicVolume === 'number' && Number.isFinite(saved.musicVolume)) {
        this.musicVolume = Math.max(0, Math.min(1, saved.musicVolume));
        if (this.musicVolume > 0) this.lastMusicVolume = this.musicVolume;
      }
      if (typeof saved.sfxVolume === 'number' && Number.isFinite(saved.sfxVolume)) {
        this.sfxVolume = Math.max(0, Math.min(1, saved.sfxVolume));
        if (this.sfxVolume > 0) this.lastSfxVolume = this.sfxVolume;
      }
    } catch {}
  }

  _savePreferences() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem('chickenGameAudio', JSON.stringify({
        musicVolume: this.musicVolume,
        sfxVolume: this.sfxVolume
      }));
    } catch {}
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (
      this.musicPendingUnlock ||
      (this.musicWanted && !this.musicPaused && this.musicVolume > 0 && !this.tabHidden && this.musicAudio && this.musicAudio.paused)
    ) {
      this._syncMusicPlayback();
    }
  }

  isMuted() {
    return this.musicVolume <= 0 && this.sfxVolume <= 0;
  }

  setMusicVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    this.musicVolume = v;
    if (v > 0) this.lastMusicVolume = v;
    for (const audio of this.musicTracks.values()) {
      audio.volume = v;
    }
    this._savePreferences();
    this._syncMusicPlayback();
    return this.musicVolume;
  }

  setSfxVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    this.sfxVolume = v;
    if (v > 0) this.lastSfxVolume = v;
    this._savePreferences();
    return this.sfxVolume;
  }

  toggleMusicMute() {
    if (this.musicVolume > 0) {
      return this.setMusicVolume(0);
    }
    return this.setMusicVolume(this.lastMusicVolume > 0 ? this.lastMusicVolume : 0.35);
  }

  toggleSfxMute() {
    if (this.sfxVolume > 0) {
      return this.setSfxVolume(0);
    }
    return this.setSfxVolume(this.lastSfxVolume > 0 ? this.lastSfxVolume : 1.0);
  }

  previewSfx() {
    this.unlock();
    this.tone(620, 880, 0.08, 'triangle', 0.11);
  }

  _getMusicTrack(src) {
    let audio = this.musicTracks.get(src);
    if (!audio) {
      audio = new Audio(src);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = this.musicVolume;
      this.musicTracks.set(src, audio);
    }
    return audio;
  }

  _syncMusicPlayback() {
    const audio = this.musicAudio;
    if (!audio) return;
    const musicMuted = this.musicVolume <= 0;
    audio.volume = this.musicVolume;
    audio.muted = musicMuted;

    if (!this.musicWanted || this.musicPaused || musicMuted || this.tabHidden) {
      audio.pause();
      return;
    }

    if (!audio.paused) {
      this.musicPendingUnlock = false;
      return;
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(() => {
        if (this.musicAudio === audio) {
          this.musicPendingUnlock = false;
          if (!this.musicWanted || this.musicPaused || this.musicVolume <= 0 || this.tabHidden) {
            audio.pause();
          }
        }
      }).catch((err) => {
        if (
          err && err.name === 'NotAllowedError' &&
          this.musicAudio === audio &&
          this.musicWanted && !this.musicPaused && this.musicVolume > 0 && !this.tabHidden
        ) {
          this.musicPendingUnlock = true;
        }
      });
    }
  }

  playMusic(src, { restart = true, fallback = null } = {}) {
    if (!src) {
      this.stopMusic();
      return;
    }
    const switchingTrack = this.musicSrc !== src;
    if (switchingTrack && this.musicAudio) {
      this.musicAudio.pause();
      try { this.musicAudio.currentTime = 0; } catch {}
    }
    const audio = this._getMusicTrack(src);
    if (fallback && !audio._fallbackBound) {
      audio._fallbackBound = true;
      audio.addEventListener('error', () => {
        if (this.musicAudio === audio && this.musicWanted && fallback !== src) {
          this.playMusic(fallback, { restart: true });
        }
      }, { once: true });
    }
    this.musicAudio = audio;
    this.musicSrc = src;
    this.musicWanted = true;
    this.musicPaused = false;
    this.musicPendingUnlock = false;
    if (switchingTrack || restart) {
      try { audio.currentTime = 0; } catch {}
    }
    this._syncMusicPlayback();
  }

  pauseMusic() {
    if (!this.musicWanted) return;
    this.musicPaused = true;
    this._syncMusicPlayback();
  }

  resumeMusic() {
    if (!this.musicWanted) return;
    this.musicPaused = false;
    this._syncMusicPlayback();
  }

  stopMusic() {
    this.musicWanted = false;
    this.musicPaused = false;
    this.musicPendingUnlock = false;
    this.musicSrc = null;
    if (this.musicAudio) {
      this.musicAudio.pause();
      try { this.musicAudio.currentTime = 0; } catch {}
    }
  }

  tone(freq, endFreq, duration, type = 'triangle', gainVal = 0.14, delay = 0) {
    if (this.sfxVolume <= 0 || !this.ctx) return;
    const scaledGain = Math.max(0.0001, gainVal * this.sfxVolume);
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(scaledGain, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noise(duration = 0.1, gainVal = 0.06, delay = 0) {
    if (this.sfxVolume <= 0 || !this.ctx) return;
    const scaledGain = Math.max(0.0001, gainVal * this.sfxVolume);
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
    gain.gain.setValueAtTime(scaledGain, now);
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
