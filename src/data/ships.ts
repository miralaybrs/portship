import { BALANCE } from './balance';

export type ShipClassId = keyof typeof BALANCE.ships;

export interface ShipSpec {
  id: ShipClassId;
  nameKey: string;
  price: number;
  capacityTons: number;
  designSpeedKnots: number;
  fuelPerDayTons: number;
  operatingCostPerDay: number;
  startCondition: number;
  breakdownMultiplier: number;
  length: number;
  beam: number;
  draft: number;
  maxThrust: number;
  reverseThrust: number;
  turnTorque: number;
  fuelCapacityTons: number;
}

export const SHIP_SPECS: Record<ShipClassId, ShipSpec> = {
  old_freighter: {
    id: 'old_freighter',
    nameKey: 'ship.old_freighter',
    ...BALANCE.ships.old_freighter,
  },
  standard: {
    id: 'standard',
    nameKey: 'ship.standard',
    ...BALANCE.ships.standard,
  },
  modern: {
    id: 'modern',
    nameKey: 'ship.modern',
    ...BALANCE.ships.modern,
  },
};

export const SHIP_LIST: ShipSpec[] = [
  SHIP_SPECS.old_freighter,
  SHIP_SPECS.standard,
  SHIP_SPECS.modern,
];
