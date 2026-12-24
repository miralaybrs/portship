import { BALANCE } from '../data/balance';
import { SHIP_SPECS, type ShipClassId } from '../data/ships';
import { SeededRng } from '../core/rng';
import type {
  PrecomputedAutoOutcome,
  ScheduledVoyageEvent,
  VoyageEventType,
} from '../core/gameState';

/**
 * Rolls 0 (45%), 1 (40%), or 2 (15%) events for a voyage, pre-computing each event's
 * autopilot outcome BEFORE the event is ever shown so reloading cannot change outcomes.
 */
export function generateVoyageEvents(
  shipClass: ShipClassId,
  isNorthernRoute: boolean,
  seed: number,
): ScheduledVoyageEvent[] {
  const rng = new SeededRng(seed);
  const w = BALANCE.voyage.eventCountWeights;
  const roll = rng.next();
  let count = 0;
  if (roll < w.zero) count = 0;
  else if (roll < w.zero + w.one) count = 1;
  else count = 2;

  if (count === 0) return [];

  const breakdownMult = SHIP_SPECS[shipClass].breakdownMultiplier;
  const weightedTypes: { type: VoyageEventType; weight: number }[] = [
    { type: 'storm', weight: 1.0 },
    { type: 'castaway', weight: 0.9 },
    { type: 'reef', weight: 1.0 },
    { type: 'engine_failure', weight: 1.0 * breakdownMult },
  ];
  if (isNorthernRoute) {
    weightedTypes.push({ type: 'iceberg', weight: 1.0 });
  }

  const pickEventType = (): VoyageEventType => {
    const totalW = weightedTypes.reduce((s, e) => s + e.weight, 0);
    let r = rng.next() * totalW;
    for (const entry of weightedTypes) {
      r -= entry.weight;
      if (r <= 0) return entry.type;
    }
    return 'storm';
  };

  const progressSlots = count === 1 ? [rng.range(0.28, 0.72)] : [rng.range(0.2, 0.45), rng.range(0.58, 0.84)];
  const events: ScheduledVoyageEvent[] = [];

  for (let i = 0; i < count; i++) {
    const type = pickEventType();
    const autoOutcome = computeAutoOutcome(type, rng);
    events.push({
      id: `evt_${seed}_${i}`,
      type,
      triggerProgress: progressSlots[i],
      triggered: false,
      resolved: false,
      autoOutcome,
    });
  }

  return events;
}

/**
 * Exact probabilities from PortShip-antigravity.md Section 6:
 * - Storm: 50% clean, 30% +1-3 days, 20% 5-15% damage
 * - Iceberg (north only): 60% +1 day, 40% 10-20% damage
 * - Castaway: 50% saved (+0.02 rep), 50% missed
 * - Reef: 70% clean, 30% 5-15% damage
 * - Engine failure: 60% +1 day, 40% +3 days; repair $20,000
 */
export function computeAutoOutcome(type: VoyageEventType, rng: SeededRng): PrecomputedAutoOutcome {
  const r = rng.next();
  switch (type) {
    case 'storm': {
      if (r < 0.5) {
        return { delayDays: 0, damageFraction: 0, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.storm_clean' };
      }
      if (r < 0.8) {
        return { delayDays: rng.int(1, 3), damageFraction: 0, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.storm_delay' };
      }
      const dmg = rng.int(5, 15) / 100;
      return { delayDays: 0, damageFraction: dmg, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.storm_damage' };
    }
    case 'iceberg': {
      if (r < 0.6) {
        return { delayDays: 1, damageFraction: 0, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.iceberg_delay' };
      }
      const dmg = rng.int(10, 20) / 100;
      return { delayDays: 0, damageFraction: dmg, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.iceberg_damage' };
    }
    case 'castaway': {
      if (r < 0.5) {
        return {
          delayDays: 0,
          damageFraction: 0,
          costCash: 0,
          reputationDelta: BALANCE.economy.reputationChanges.rescueAuto,
          summaryKey: 'event.outcome.castaway_saved',
        };
      }
      return { delayDays: 0, damageFraction: 0, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.castaway_missed' };
    }
    case 'reef': {
      if (r < 0.7) {
        return { delayDays: 0, damageFraction: 0, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.reef_clean' };
      }
      const dmg = rng.int(5, 15) / 100;
      return { delayDays: 0, damageFraction: dmg, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.reef_damage' };
    }
    case 'engine_failure': {
      const delay = r < 0.6 ? 1 : 3;
      return {
        delayDays: delay,
        damageFraction: 0,
        costCash: BALANCE.voyage.engineRepairFee,
        reputationDelta: 0,
        summaryKey: 'event.outcome.engine_delay',
      };
    }
  }
}

/**
 * Manual outcome: success is free (and +0.05 rep for castaway);
 * failure or aborting mid-scene is heavier than autopilot.
 */
export function computeManualOutcome(
  type: VoyageEventType,
  succeeded: boolean,
): PrecomputedAutoOutcome {
  if (succeeded) {
    if (type === 'castaway') {
      return {
        delayDays: 0,
        damageFraction: 0,
        costCash: 0,
        reputationDelta: BALANCE.economy.reputationChanges.rescueManual,
        summaryKey: 'event.outcome.castaway_saved',
      };
    }
    return {
      delayDays: 0,
      damageFraction: 0,
      costCash: 0,
      reputationDelta: 0,
      summaryKey: 'event.outcome.manual_win',
    };
  }

  // Failure / aborted manually -> heavier penalty than autopilot
  switch (type) {
    case 'storm':
      return { delayDays: 3, damageFraction: 0.2, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.manual_fail' };
    case 'iceberg':
      return { delayDays: 2, damageFraction: 0.25, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.manual_fail' };
    case 'castaway':
      return { delayDays: 1, damageFraction: 0.05, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.castaway_missed' };
    case 'reef':
      return { delayDays: 2, damageFraction: 0.22, costCash: 0, reputationDelta: 0, summaryKey: 'event.outcome.manual_fail' };
    case 'engine_failure':
      return {
        delayDays: 4,
        damageFraction: 0.08,
        costCash: Math.round(BALANCE.voyage.engineRepairFee * 1.5),
        reputationDelta: 0,
        summaryKey: 'event.outcome.manual_fail',
      };
  }
}
