import { BALANCE, type QualityLevel } from '../data/balance';
import type { CargoOffer, OwnedShip } from '../economy/economy';
import { SAVE_SCHEMA_VERSION } from '../save/saveStore';
import type { ManeuverMode } from '../world/maneuverManager';

export type GameMode = 'race' | 'free';
export type Language = 'tr' | 'en';
export type ScreenId =
  | 'main_menu'
  | 'map'
  | 'port_office'
  | 'broker'
  | 'bank'
  | 'maneuver'
  | 'event_minigame'
  | 'game_over';

export type VoyageEventType = 'storm' | 'iceberg' | 'castaway' | 'reef' | 'engine_failure';

export interface PrecomputedAutoOutcome {
  delayDays: number;
  damageFraction: number; // 0..1
  costCash: number;
  reputationDelta: number;
  summaryKey: string;
}

export interface ScheduledVoyageEvent {
  id: string;
  type: VoyageEventType;
  triggerProgress: number; // 0.15 .. 0.85
  triggered: boolean;
  resolved: boolean;
  autoOutcome: PrecomputedAutoOutcome;
}

export interface ActiveVoyage {
  shipId: string;
  fromPortId: string;
  toPortId: string;
  distanceNm: number;
  speedKnots: number;
  totalDays: number;
  elapsedDays: number;
  progress: number; // 0 .. 1
  dailyFuelTons: number;
  dailyOperatingCost: number;
  cargo: CargoOffer | null;
  events: ScheduledVoyageEvent[];
  activeEventId: string | null;
  stormAtArrival: boolean;
}

export interface PendingManeuver {
  shipId: string;
  portId: string;
  mode: ManeuverMode;
  isStorm: boolean;
  // For departure, stores planned voyage params to launch after clearing gate
  plannedDestinationPortId?: string;
  plannedSpeedKnots?: number;
}

export interface GameStats {
  voyagesCompleted: number;
  deliveriesOnTime: number;
  deliveriesLate: number;
  cleanDockings: number;
  castawaysRescued: number;
  totalRevenue: number;
}

export interface GameState {
  version: number;
  companyName: string;
  mode: GameMode;
  language: Language;
  quality: QualityLevel;
  muted: boolean;
  day: number; // integer game day starting at 1
  lastMonthlyBillingDay: number;
  cash: number;
  loan: number;
  reputation: number;
  negativeCashDays: number;
  visitedPorts: string[];
  ships: OwnedShip[];
  activeShipId: string | null;
  offersByPort: Record<string, CargoOffer[]>;
  activeVoyage: ActiveVoyage | null;
  pendingManeuver: PendingManeuver | null;
  tutorialStep: number; // 0..5, -1 = skipped/done
  stats: GameStats;
  rngSeed: number;
  finishedReason: null | 'race_complete' | 'bankruptcy_cash' | 'bankruptcy_fleet';
}

export function createNewGameState(
  companyName: string,
  mode: GameMode,
  language: Language,
  quality: QualityLevel,
  muted: boolean,
): GameState {
  return {
    version: SAVE_SCHEMA_VERSION,
    companyName: companyName.trim() || 'Marmara Maritime',
    mode,
    language,
    quality,
    muted,
    day: 1,
    lastMonthlyBillingDay: 1,
    cash: BALANCE.economy.startingCash,
    loan: 0,
    reputation: BALANCE.economy.startingReputation,
    negativeCashDays: 0,
    visitedPorts: ['istanbul'],
    ships: [],
    activeShipId: null,
    offersByPort: {},
    activeVoyage: null,
    pendingManeuver: null,
    tutorialStep: 0,
    stats: {
      voyagesCompleted: 0,
      deliveriesOnTime: 0,
      deliveriesLate: 0,
      cleanDockings: 0,
      castawaysRescued: 0,
      totalRevenue: 0,
    },
    rngSeed: Math.floor(Date.now() % 1_000_000) + 1337,
    finishedReason: null,
  };
}
