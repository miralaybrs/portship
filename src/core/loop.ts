import { BALANCE } from '../data/balance';

export interface LoopCallbacks {
  fixedUpdate: (dt: number) => void;
  render: (dt: number, alpha: number, fps: number) => void;
}

export class GameLoop {
  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private paused = false;
  private readonly callbacks: LoopCallbacks;

  constructor(callbacks: LoopCallbacks) {
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getFps(): number {
    return this.currentFps;
  }

  private tick = (now: number): void => {
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0), BALANCE.physics.maxFrameDt);

    this.fpsFrames += 1;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    const fixedDt = BALANCE.physics.fixedDt;
    if (!this.paused) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= fixedDt && steps < 6) {
        this.callbacks.fixedUpdate(fixedDt);
        this.accumulator -= fixedDt;
        steps += 1;
      }
      if (steps >= 6) {
        this.accumulator = 0;
      }
    }

    const alpha = this.accumulator / fixedDt;
    this.callbacks.render(dt, alpha, this.currentFps);
  };
}
