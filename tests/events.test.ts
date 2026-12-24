import { describe, expect, it } from 'vitest';
import { computeAutoOutcome, computeManualOutcome, generateVoyageEvents } from '../src/voyage/events';
import { SeededRng } from '../src/core/rng';

describe('Voyage event calculations', () => {
  it('pre-computes identical events & outcomes for the same seed (anti-reload-scumming)', () => {
    const a = generateVoyageEvents('standard', true, 98765);
    const b = generateVoyageEvents('standard', true, 98765);
    expect(a).toEqual(b);
  });

  it('respects 0 (45%), 1 (40%), 2 (15%) event count distribution over many voyages', () => {
    let c0 = 0;
    let c1 = 0;
    let c2 = 0;
    const N = 2000;
    for (let i = 1; i <= N; i++) {
      const evts = generateVoyageEvents('standard', true, i * 31 + 7);
      if (evts.length === 0) c0 += 1;
      else if (evts.length === 1) c1 += 1;
      else if (evts.length === 2) c2 += 1;
    }
    expect(c0 / N).toBeGreaterThan(0.4);
    expect(c0 / N).toBeLessThan(0.5);
    expect(c1 / N).toBeGreaterThan(0.35);
    expect(c1 / N).toBeLessThan(0.45);
    expect(c2 / N).toBeGreaterThan(0.11);
    expect(c2 / N).toBeLessThan(0.19);
  });

  it('never spawns iceberg events on non-northern routes', () => {
    for (let i = 1; i <= 500; i++) {
      const evts = generateVoyageEvents('standard', false, i * 17 + 3);
      for (const e of evts) {
        expect(e.type).not.toBe('iceberg');
      }
    }
  });

  it('spawns engine_failure more frequently on old_freighter (2x multiplier)', () => {
    let oldBreakdowns = 0;
    let stdBreakdowns = 0;
    const N = 1500;
    for (let i = 1; i <= N; i++) {
      for (const e of generateVoyageEvents('old_freighter', false, i * 13 + 5)) {
        if (e.type === 'engine_failure') oldBreakdowns += 1;
      }
      for (const e of generateVoyageEvents('standard', false, i * 13 + 5)) {
        if (e.type === 'engine_failure') stdBreakdowns += 1;
      }
    }
    expect(oldBreakdowns).toBeGreaterThan(stdBreakdowns * 1.35);
  });

  it('applies exact autopilot outcome bounds for every event type', () => {
    const rng = new SeededRng(123456);
    for (let i = 0; i < 200; i++) {
      const eng = computeAutoOutcome('engine_failure', rng);
      expect([1, 3]).toContain(eng.delayDays);
      expect(eng.costCash).toBe(20_000);

      const ice = computeAutoOutcome('iceberg', rng);
      if (ice.delayDays > 0) {
        expect(ice.delayDays).toBe(1);
        expect(ice.damageFraction).toBe(0);
      } else {
        expect(ice.damageFraction).toBeGreaterThanOrEqual(0.1);
        expect(ice.damageFraction).toBeLessThanOrEqual(0.2);
      }

      const cast = computeAutoOutcome('castaway', rng);
      expect([0, 0.02]).toContain(cast.reputationDelta);
    }
  });

  it('gives free success (+0.05 rep for castaway) and heavier penalty on manual failure', () => {
    const winStorm = computeManualOutcome('storm', true);
    expect(winStorm.damageFraction).toBe(0);
    expect(winStorm.delayDays).toBe(0);
    expect(winStorm.costCash).toBe(0);

    const winCastaway = computeManualOutcome('castaway', true);
    expect(winCastaway.reputationDelta).toBe(0.05);

    const failStorm = computeManualOutcome('storm', false);
    expect(failStorm.damageFraction).toBeGreaterThanOrEqual(0.15);
    expect(failStorm.delayDays).toBeGreaterThanOrEqual(3);
  });
});
