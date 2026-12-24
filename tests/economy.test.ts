import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/data/balance';
import { PORTS, computeSeaRoute } from '../src/data/ports';
import { SHIP_SPECS } from '../src/data/ships';
import {
  calcDailyFuelTons,
  calcDeliveryPayout,
  calcFuelCost,
  calcInsurancePayout,
  calcMaxLoan,
  calcMonthlyInsuranceCost,
  calcMonthlyLoanInterest,
  calcRepairCost,
  calcScore,
  calcShipSellValue,
  canShipSail,
  clampReputation,
  generateCargoOffers,
} from '../src/economy/economy';
import { GameController } from '../src/core/gameController';
import type { GameState } from '../src/core/gameState';
import type { SaveStore } from '../src/save/saveStore';

class MemorySaveStore implements SaveStore<GameState> {
  private data: string | null = null;
  save(state: GameState): void {
    this.data = JSON.stringify(state);
  }
  load(): GameState | null {
    return this.data ? (JSON.parse(this.data) as GameState) : null;
  }
  clear(): void {
    this.data = null;
  }
  hasSave(): boolean {
    return this.data !== null;
  }
  exportJson(state: GameState): string {
    return JSON.stringify(state);
  }
  importJson(raw: string): GameState | null {
    return JSON.parse(raw) as GameState;
  }
}

describe('Economy formulas', () => {
  it('computes cubic daily fuel consumption accurately', () => {
    // At design speed: equals table value
    expect(calcDailyFuelTons('old_freighter', 12)).toBeCloseTo(22, 5);
    expect(calcDailyFuelTons('standard', 14)).toBeCloseTo(30, 5);
    expect(calcDailyFuelTons('modern', 16)).toBeCloseTo(40, 5);

    // At half design speed: 1/8 of table value
    expect(calcDailyFuelTons('old_freighter', 6)).toBeCloseTo(22 / 8, 5);
    // At 1.2x design speed: 1.728x table value
    expect(calcDailyFuelTons('modern', 19.2)).toBeCloseTo(40 * Math.pow(1.2, 3), 5);
  });

  it('computes fuel cost, sell value, and repair cost per spec', () => {
    expect(calcFuelCost(100)).toBe(50_000);
    // Sell value = price * condition * 0.85
    expect(calcShipSellValue('old_freighter', 0.6)).toBe(Math.round(1_200_000 * 0.6 * 0.85));
    expect(calcShipSellValue('standard', 1.0)).toBe(Math.round(3_500_000 * 0.85));
    // Repair: 1% = 0.2% of price -> 10% = 2% of price
    expect(calcRepairCost('old_freighter', 0.01)).toBe(2_400);
    expect(calcRepairCost('standard', 0.1)).toBe(70_000);
    expect(canShipSail(0.2)).toBe(true);
    expect(canShipSail(0.19)).toBe(false);
  });

  it('computes credit limit (50% fleet sell value including prospective ship), interest, and insurance', () => {
    const fleet = [{ shipClass: 'standard' as const, condition: 1.0 }];
    const sellVal = calcShipSellValue('standard', 1.0); // 2,975,000
    expect(calcMaxLoan(fleet)).toBe(Math.floor(sellVal * 0.5));

    // Buying a new ship includes new ship as collateral
    const withNew = calcMaxLoan([], 'standard');
    expect(withNew).toBe(Math.floor(sellVal * 0.5));

    expect(calcMonthlyLoanInterest(1_000_000)).toBe(10_000);
    expect(calcMonthlyInsuranceCost([{ shipClass: 'modern', insured: true }])).toBe(9_000);
    expect(calcMonthlyInsuranceCost([{ shipClass: 'modern', insured: false }])).toBe(0);
    expect(calcInsurancePayout('standard', 0.5)).toBe(
      Math.round(calcShipSellValue('standard', 0.5) * 0.7),
    );
  });

  it('computes score and clamps reputation to [0.8, 1.5]', () => {
    const fleet = [{ shipClass: 'old_freighter' as const, condition: 0.6 }];
    const sell = calcShipSellValue('old_freighter', 0.6);
    expect(calcScore(800_000, fleet, 200_000, 1.2)).toBe(Math.round((800_000 + sell - 200_000) * 1.2));
    expect(clampReputation(0.5)).toBe(0.8);
    expect(clampReputation(2.0)).toBe(1.5);
  });

  it('generates 4-6 valid cargo offers and applies timed bonus / late penalty', () => {
    const offers = generateCargoOffers('istanbul', SHIP_SPECS.old_freighter.capacityTons, 4242);
    expect(offers.length).toBeGreaterThanOrEqual(4);
    expect(offers.length).toBeLessThanOrEqual(6);
    for (const o of offers) {
      expect(o.originPortId).toBe('istanbul');
      expect(o.destinationPortId).not.toBe('istanbul');
      expect(o.tons).toBeGreaterThanOrEqual(8_000 * 0.58);
      expect(o.tons).toBeLessThanOrEqual(8_000);
      expect(o.distanceNm).toBeGreaterThan(0);
    }

    const timedOffer = {
      ...offers[0],
      timed: true,
      deadlineDays: 5,
      totalFreight: 100_000,
    };
    expect(calcDeliveryPayout(timedOffer, 4)).toEqual({ payout: 100_000, onTime: true });
    expect(calcDeliveryPayout(timedOffer, 6)).toEqual({ payout: 50_000, onTime: false });
  });

  it('connects all 12 ports with valid maritime routes and flags northern routes', () => {
    expect(PORTS.length).toBe(12);
    for (const p of PORTS) {
      if (p.id === 'istanbul') continue;
      const route = computeSeaRoute('istanbul', p.id);
      expect(route.distanceNm).toBeGreaterThan(100);
      expect(route.waypoints.length).toBeGreaterThanOrEqual(2);
    }
    expect(computeSeaRoute('rotterdam', 'new_york').isNorthernRoute).toBe(true);
    expect(computeSeaRoute('singapur', 'sidney').isNorthernRoute).toBe(false);
  });

  it('can complete a full 180-day Race game from start to finish', () => {
    const ctrl = new GameController(new MemorySaveStore());
    ctrl.startNewGame('Test Shipping Co', 'race');
    expect(ctrl.state.cash).toBe(BALANCE.economy.startingCash);

    const buy = ctrl.buyShip('old_freighter', false);
    expect(buy.ok).toBe(true);

    let safety = 0;
    while (!ctrl.state.finishedReason && safety < 200) {
      safety += 1;
      const ship = ctrl.getActiveShip()!;
      if (ship.condition < 0.5) ctrl.repairShip(0.5);
      const offers = ctrl.ensurePortOffersForActiveShip(true);
      const best = offers.sort((a, b) => a.distanceNm - b.distanceNm)[0];
      ctrl.acceptCargo(best.id);
      ctrl.buyFuel(SHIP_SPECS[ship.shipClass].fuelCapacityTons - ship.fuelTons);
      const dep = ctrl.beginDeparture(best.destinationPortId, 12, true);
      expect(dep.ok).toBe(true);

      // Step voyage in 1-day increments until arrival or race completion
      while (ctrl.state.activeVoyage && !ctrl.state.finishedReason) {
        const res = ctrl.stepVoyage(1.0);
        if (res.triggeredEvent) {
          ctrl.resolveActiveEvent(res.triggeredEvent.autoOutcome);
        }
        if (res.arrivedAtPort) {
          ctrl.completeManeuver({
            mode: 'docking',
            success: true,
            usedTugboat: false,
            tugboatAutoCalled: false,
            tugboatCost: 0,
            elapsedSec: 40,
            timeLimitSec: 180,
            damageTaken: 0,
            collisions: 0,
            stars: 3,
          });
        }
      }
    }

    expect(ctrl.state.finishedReason).toBe('race_complete');
    expect(ctrl.state.day).toBeGreaterThanOrEqual(180);
    expect(ctrl.getCurrentScore()).toBeGreaterThan(0);
  });
});
