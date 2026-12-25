/**
 * Procedural Web Audio soundscape for PortShip:
 * - Warm layered ocean surf & lapping coastal waves (double LFO swell)
 * - Gentle distant seagulls & coastal birds
 * - Ship engine rumble tracking throttle/speed
 * - Deep resonant ship foghorn
 * - Subtle warm ambient maritime pad (optional, independently mutable)
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private muted: boolean;
  private musicEnabled = true;
  private initialized = false;
  private musicTimer: number | null = null;
  private gullTimer: number | null = null;
  private musicStep = 0;
  private inHarbor = true;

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
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.6;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.35 : 0;
      this.musicGain.connect(this.masterGain);

      this.setupOceanWaves();
      this.setupEngine();
      this.startAmbientPadLoop();
      this.startSeagullLoop();
      this.initialized = true;
    } catch {
      // Audio unavailable in headless/restricted contexts
    }
  }

  /** Two-layer warm surf: deep rolling swell + gentle shimmering shoreline wash */
  private setupOceanWaves(): void {
    if (!this.ctx || !this.masterGain) return;
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = sampleRate * 5;
    const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    // Pinkish-brown noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 1.45;
    }

    // Layer 1: Deep rolling sea swell
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = buffer;
    surfSrc.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 340;
    surfFilter.Q.value = 0.6;

    const surfGain = this.ctx.createGain();
    surfGain.gain.value = 0.24;

    const lfoSwell = this.ctx.createOscillator();
    lfoSwell.frequency.value = 0.13; // ~7.7s natural wave period
    const lfoSwellGain = this.ctx.createGain();
    lfoSwellGain.gain.value = 0.11;
    lfoSwell.connect(lfoSwellGain);
    lfoSwellGain.connect(surfGain.gain);

    // Sweep filter cutoff gently as each wave crests
    const lfoFilterGain = this.ctx.createGain();
    lfoFilterGain.gain.value = 180;
    lfoSwell.connect(lfoFilterGain);
    lfoFilterGain.connect(surfFilter.frequency);

    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(this.masterGain);

    // Layer 2: Soft high-frequency foam / water hiss
    const washSrc = this.ctx.createBufferSource();
    washSrc.buffer = buffer;
    washSrc.loop = true;

    const washFilter = this.ctx.createBiquadFilter();
    washFilter.type = 'bandpass';
    washFilter.frequency.value = 950;
    washFilter.Q.value = 0.85;

    const washGain = this.ctx.createGain();
    washGain.gain.value = 0.055;

    const lfoWash = this.ctx.createOscillator();
    lfoWash.frequency.value = 0.19;
    const lfoWashGain = this.ctx.createGain();
    lfoWashGain.gain.value = 0.032;
    lfoWash.connect(lfoWashGain);
    lfoWashGain.connect(washGain.gain);

    washSrc.connect(washFilter);
    washFilter.connect(washGain);
    washGain.connect(this.masterGain);

    surfSrc.start();
    washSrc.start();
    lfoSwell.start();
    lfoWash.start();
  }

  private setupEngine(): void {
    if (!this.ctx || !this.masterGain) return;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 42;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 125;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc.start();
  }

  /** Warm, very soft ambient chord swells (Cmaj7 -> Am7 -> Fmaj7 -> G6) */
  private startAmbientPadLoop(): void {
    const chords: readonly (readonly number[])[] = [
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [110.0, 164.81, 196.0, 261.63], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 329.63], // G6
    ];

    const playChord = () => {
      if (
        !this.ctx ||
        !this.musicGain ||
        this.muted ||
        !this.musicEnabled ||
        this.ctx.state !== 'running'
      ) {
        return;
      }
      const notes = chords[this.musicStep % chords.length];
      this.musicStep += 1;
      const now = this.ctx.currentTime;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 620;
      lp.connect(this.musicGain);

      for (const freq of notes) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.022, now + 1.8);
        g.gain.setValueAtTime(0.022, now + 3.6);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 5.6);

        osc.connect(g);
        g.connect(lp);
        osc.start(now);
        osc.stop(now + 5.7);
      }
    };

    this.musicTimer = window.setInterval(playChord, 5400);
  }

  /** Gentle coastal seagulls and distant sea birds */
  private startSeagullLoop(): void {
    this.gullTimer = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') {
        return;
      }
      const chance = this.inHarbor ? 0.68 : 0.35;
      if (Math.random() > chance) return;
      this.playSeagullCall();
    }, 4200);
  }

  private playSeagullCall(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const calls = Math.random() < 0.55 ? 2 : 1;

    for (let i = 0; i < calls; i++) {
      const start = now + i * 0.42;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const baseFreq = 1650 + Math.random() * 480;
      osc.frequency.setValueAtTime(baseFreq * 0.88, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.08, start + 0.08);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, start + 0.34);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = baseFreq;
      filter.Q.value = 2.5;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.032, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.38);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.08);
    }
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.35 : 0, this.ctx.currentTime, 0.12);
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
    this.engineOsc.frequency.setTargetAtTime(38 + load * 38, now, 0.12);
    this.engineGain.gain.setTargetAtTime(0.025 + load * 0.095, now, 0.12);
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
      filter.frequency.value = 390;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.12);
      gain.gain.setValueAtTime(0.16, now + 0.92);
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
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  dispose(): void {
    if (this.musicTimer !== null) clearInterval(this.musicTimer);
    if (this.gullTimer !== null) clearInterval(this.gullTimer);
    if (this.ctx) void this.ctx.close();
  }
}
