import { BALANCE, type GerstnerWaveConfig } from '../data/balance';

export interface WaveSample {
  y: number;
  dx: number;
  dz: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface NormalizedWave {
  dirX: number;
  dirZ: number;
  amplitude: number;
  k: number;
  omega: number;
  steepness: number;
}

export const NORMALIZED_WAVES: readonly NormalizedWave[] = BALANCE.waves.components.map(
  (w: GerstnerWaveConfig) => {
    const len = Math.hypot(w.dirX, w.dirZ) || 1;
    const dirX = w.dirX / len;
    const dirZ = w.dirZ / len;
    const k = (Math.PI * 2) / w.wavelength;
    const omega = k * w.speed;
    return {
      dirX,
      dirZ,
      amplitude: w.amplitude,
      k,
      omega,
      steepness: w.steepness,
    };
  },
);

/**
 * Evaluates the 4-component Gerstner wave height and analytical normal at world (x, z).
 * Identical formula is implemented in TSL in src/world/ocean.ts so CPU and GPU match.
 */
export function sampleGerstnerWave(
  x: number,
  z: number,
  time: number,
  amplitudeScale = 1.0,
): WaveSample {
  let y = 0;
  let dx = 0;
  let dz = 0;
  let nx = 0;
  let nz = 0;
  let nyTerm = 0;

  for (let i = 0; i < NORMALIZED_WAVES.length; i++) {
    const w = NORMALIZED_WAVES[i];
    const amp = w.amplitude * amplitudeScale;
    const phase = w.k * (w.dirX * x + w.dirZ * z) - w.omega * time;
    const s = Math.sin(phase);
    const c = Math.cos(phase);

    y += amp * s;
    dx += w.steepness * amp * w.dirX * c;
    dz += w.steepness * amp * w.dirZ * c;

    const wa = w.k * amp;
    nx -= w.dirX * wa * c;
    nz -= w.dirZ * wa * c;
    nyTerm += w.steepness * wa * s;
  }

  const ny = Math.max(0.15, 1.0 - nyTerm);
  const invLen = 1.0 / Math.hypot(nx, ny, nz);
  return {
    y,
    dx,
    dz,
    nx: nx * invLen,
    ny: ny * invLen,
    nz: nz * invLen,
  };
}
