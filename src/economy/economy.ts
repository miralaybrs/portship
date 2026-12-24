import { BALANCE } from '../data/balance';
import { SHIP_SPECS, type ShipClassId } from '../data/ships';
import { PORTS, computeSeaRoute } from '../data/ports';
import { SeededRng } from '../core/rng';

export interface CargoOffer {
  id: string;
  originPortId: string;
  destinationPortId: string;
  cargoTypeKey: string;
  tons: number;
  distanceNm: number;
  baseFreight: number;
  timed: boolean;
  deadlineDays: number | null;
  totalFreight: number;
}

export interface OwnedShip {
  id: string;
  name: string;
  shipClass: ShipClassId;
  condition: number; // 0 .. 1
  fuelTons: number;
  currentPortId: string;
  insured: boolean;
  cargo: CargoOffer | null;
}

const CARGO_TYPE_KEYS = [
  'cargo.containers',
  'cargo.grain',
  'cargo.machinery',
  'cargo.textiles',
  'cargo.olive_oil',
  'cargo.electronics',
  'cargo.steel',
  'cargo.coffee',
] as const;

/** Daily fuel consumption in tons: tableValue * (speed / designSpeed)^3 */
export function calcDailyFuelTons(shipClass: ShipClassId, speedKnots: number): number {
  const spec = SHIP_SPECS[shipClass];
  const ratio = Math.max(0.1, speedKnots / spec.designSpeedKnots);
  return spec.fuelPerDayTons * Math.pow(ratio, 3);
}

/** Total voyage days at a given cruising speed (knots). 1 knot = 24 nm/day. */
export function calcVoyageDays(distanceNm: number, speedKnots: number): number {
  const nmPerDay = Math.max(1, speedKnots * 24);
  return Math.max(0.5, distanceNm / nmPerDay);
}

/** Total fuel needed for a voyage (tons). */
export function calcVoyageFuelTons(
  shipClass: ShipClassId,
  distanceNm: number,
  speedKnots: number,
): number {
  return calcDailyFuelTons(shipClass, speedKnots) * calcVoyageDays(distanceNm, speedKnots);
}

export function calcFuelCost(tons: number): number {
  return Math.round(Math.max(0, tons) * BALANCE.economy.fuelPricePerTon);
}

/** Ship sell value = price * condition * 0.85 */
export function calcShipSellValue(shipClass: ShipClassId, condition: number): number {
  const spec = SHIP_SPECS[shipClass];
  const c = Math.max(0, Math.min(1, condition));
  return Math.round(spec.price * c * BALANCE.economy.sellValueFactor);
}

/** Repair cost: 1% repair = 0.2% of ship price */
export function calcRepairCost(shipClass: ShipClassId, repairAmount01: number): number {
  const spec = SHIP_SPECS[shipClass];
  const pctPoints = Math.max(0, Math.min(1, repairAmount01)) * 100;
  return Math.round(spec.price * BALANCE.economy.repairCostPercentPerOnePercent * pctPoints);
}

export function canShipSail(condition: number): boolean {
  return condition >= BALANCE.economy.minConditionToSail;
}

/** Fleet total sell value */
export function calcFleetSellValue(ships: readonly Pick<OwnedShip, 'shipClass' | 'condition'>[]): number {
  return ships.reduce((sum, s) => sum + calcShipSellValue(s.shipClass, s.condition), 0);
}

/** Max allowed loan: 50% of fleet sell value (optionally including a ship being bought) */
export function calcMaxLoan(
  ships: readonly Pick<OwnedShip, 'shipClass' | 'condition'>[],
  prospectiveShipClass?: ShipClassId,
): number {
  let collateral = calcFleetSellValue(ships);
  if (prospectiveShipClass) {
    const spec = SHIP_SPECS[prospectiveShipClass];
    collateral += calcShipSellValue(prospectiveShipClass, spec.startCondition);
  }
  return Math.floor(collateral * BALANCE.economy.loanMaxFleetRatio);
}

export function calcMonthlyLoanInterest(loanBalance: number): number {
  return Math.round(Math.max(0, loanBalance) * BALANCE.economy.loanMonthlyInterest);
}

export function calcMonthlyInsuranceCost(
  ships: readonly Pick<OwnedShip, 'shipClass' | 'insured'>[],
): number {
  return ships.reduce((sum, s) => {
    if (!s.insured) return sum;
    return sum + Math.round(SHIP_SPECS[s.shipClass].price * BALANCE.economy.insuranceMonthlyRate);
  }, 0);
}

export function calcInsurancePayout(shipClass: ShipClassId, conditionBeforeSinking: number): number {
  return Math.round(
    calcShipSellValue(shipClass, conditionBeforeSinking) * BALANCE.economy.insurancePayoutRatio,
  );
}

export function clampReputation(rep: number): number {
  return Math.round(
    Math.max(BALANCE.economy.minReputation, Math.min(BALANCE.economy.maxReputation, rep)) * 100,
  ) / 100;
}

/** Score = (cash + fleet sell value - debts) * reputation multiplier */
export function calcScore(
  cash: number,
  ships: readonly Pick<OwnedShip, 'shipClass' | 'condition'>[],
  loan: number,
  reputation: number,
): number {
  const netWorth = cash + calcFleetSellValue(ships) - loan;
  return Math.round(netWorth * reputation);
}

/** Generate 4-6 cargo offers at a port for a given ship capacity. */
export function generateCargoOffers(
  originPortId: string,
  shipCapacityTons: number,
  seed: number,
): CargoOffer[] {
  const rng = new SeededRng(seed);
  const count = rng.int(BALANCE.economy.cargoOffersMin, BALANCE.economy.cargoOffersMax);
  const candidates = PORTS.filter((p) => p.id !== originPortId);

  // Shuffle candidates deterministically
  const shuffled = [...candidates];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const offers: CargoOffer[] = [];
  for (let i = 0; i < Math.min(count, shuffled.length); i++) {
    const dest = shuffled[i];
    const route = computeSeaRoute(originPortId, dest.id);
    const loadRatio = rng.range(
      BALANCE.economy.cargoLoadMinRatio,
      BALANCE.economy.cargoLoadMaxRatio,
    );
    const tons = Math.round((shipCapacityTons * loadRatio) / 100) * 100;
    const randMult = rng.range(
      BALANCE.economy.cargoPriceRandomMin,
      BALANCE.economy.cargoPriceRandomMax,
    );
    const baseFreight = Math.round(
      tons * route.distanceNm * BALANCE.economy.cargoRatePerTonNm * randMult,
    );
    const timed = rng.next() < BALANCE.economy.timedCargoChance;
    // Deadline gives comfortable margin at 12-13 knots
    const estDays = calcVoyageDays(route.distanceNm, 12.5);
    const deadlineDays = timed ? Math.max(2, Math.ceil(estDays * 1.15)) : null;
    const totalFreight = timed
      ? Math.round(baseFreight * (1 + BALANCE.economy.timedCargoBonus))
      : baseFreight;

    offers.push({
      id: `${originPortId}_${dest.id}_${seed}_${i}`,
      originPortId,
      destinationPortId: dest.id,
      cargoTypeKey: rng.pick(CARGO_TYPE_KEYS),
      tons,
      distanceNm: route.distanceNm,
      baseFreight,
      timed,
      deadlineDays,
      totalFreight,
    });
  }
  return offers;
}

/** Calculate final delivery payout (applying -50% late penalty if timed & late). */
export function calcDeliveryPayout(
  offer: CargoOffer,
  actualDays: number,
): { payout: number; onTime: boolean } {
  if (!offer.timed || offer.deadlineDays === null) {
    return { payout: offer.totalFreight, onTime: true };
  }
  const onTime = actualDays <= offer.deadlineDays;
  if (onTime) {
    return { payout: offer.totalFreight, onTime: true };
  }
  return {
    payout: Math.round(offer.totalFreight * (1 - BALANCE.economy.timedCargoLatePenalty)),
    onTime: false,
  };
}
