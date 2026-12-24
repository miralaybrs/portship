/**
 * Procedural Web Audio synthesizer for PortShip:
 * - Ocean waves (filtered noise with slow LFO)
 * - Ship engine (low-pass rumble tracking throttle/speed)
 * - Ship foghorn (dual detuned brass oscillators)
 * - Seagulls (soft descending harbor cries)
 * - Calm nautical background music (gentle pentatonic arpeggio)
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private waveGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private muted: boolean;
  private initialized = false;
  private musicTimer: number | null = null;
  private gullTimer: number | null = null;
  private musicStep = 0;
  private inHarbor = false;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
    const unlock = () => {
      this.ensureInit();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private ensureInit(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      this.setupOceanWaves();
      this.setupEngine();
      this.startMusicLoop();
      this.startSeagullLoop();
      this.initialized = true;
    } catch {
      // Audio unavailable in headless/restricted contexts
    }
  }

  private setupOceanWaves(): void {
    if (!this.ctx || !this.masterGain) return;
    const bufferSize = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Soft brown/pinkish noise for surf
      lastOut = (lastOut + 0.035 * white) / 1.035;
      data[i] = lastOut * 2.4;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    this.waveGain = this.ctx.createGain();
    this.waveGain.gain.value = 0.14;

    // Slow LFO for wave swell
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.16;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(this.waveGain.gain);

    noise.connect(filter);
    filter.connect(this.waveGain);
    this.waveGain.connect(this.masterGain);

    noise.start();
    lfo.start();
  }

  private setupEngine(): void {
    if (!this.ctx || !this.masterGain) return;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 44;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 140;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc.start();
  }

  private startMusicLoop(): void {
    // Calm C-major / A-minor nautical pentatonic motif
    const notes = [261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 392.0];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
      const freq = notes[this.musicStep % notes.length];
      this.musicStep += 1;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.4);
    }, 1500);
  }

  private startSeagullLoop(): void {
    this.gullTimer = window.setInterval(() => {
      if (!this.inHarbor || !this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
        return;
      }
      if (Math.random() > 0.55) return;
      this.playSeagull();
    }, 6500);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.08);
    }
  }

  setInHarbor(inHarbor: boolean): void {
    this.inHarbor = inHarbor;
  }

  updateEngine(active: boolean, throttleAbs: number, speedKnots: number): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.15);
      return;
    }
    const load = Math.min(1, throttleAbs * 0.7 + (speedKnots / 16) * 0.3);
    this.engineOsc.frequency.setTargetAtTime(40 + load * 42, now, 0.12);
    this.engineGain.gain.setTargetAtTime(0.03 + load * 0.11, now, 0.12);
  }

  playHorn(): void {
    this.ensureInit();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [110, 138.59];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.12);
      gain.gain.setValueAtTime(0.18, now + 0.95);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 1.5);
    }
  }

  playCollision(): void {
    this.ensureInit();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.25);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  private playSeagull(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const startFreq = 1450 + Math.random() * 350;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.62, now + 0.36);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  dispose(): void {
    if (this.musicTimer !== null) clearInterval(this.musicTimer);
    if (this.gullTimer !== null) clearInterval(this.gullTimer);
    if (this.ctx) void this.ctx.close();
  }
}
