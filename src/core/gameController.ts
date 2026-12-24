import { BALANCE, type QualityLevel } from '../data/balance';
import { SHIP_SPECS, type ShipClassId } from '../data/ships';
import { computeSeaRoute } from '../data/ports';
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
  calcVoyageDays,
  canShipSail,
  clampReputation,
  generateCargoOffers,
  type CargoOffer,
  type OwnedShip,
} from '../economy/economy';
import { generateVoyageEvents } from '../voyage/events';
import {
  createNewGameState,
  type GameMode,
  type GameState,
  type Language,
  type PrecomputedAutoOutcome,
  type ScheduledVoyageEvent,
} from './gameState';
import { LocalSaveStore, type SaveStore } from '../save/saveStore';
import type { ManeuverResult } from '../world/maneuverManager';

export interface NotificationEvent {
  textKey: string;
  params?: Record<string, string | number>;
}

const SHIP_NAME_POOL = [
  'MV Bosphorus',
  'MV Aegean Star',
  'MV Anatolian Sun',
  'MV Golden Horn',
  'MV Marmara Crest',
  'MV Horizon Dawn',
  'MV Levant Trader',
  'MV Blue Meridian',
];

export class GameController {
  state: GameState;
  readonly saveStore: SaveStore<GameState>;
  private readonly listeners = new Set<() => void>();
  private readonly toastListeners = new Set<(n: NotificationEvent) => void>();

  constructor(saveStore: SaveStore<GameState> = new LocalSaveStore<GameState>()) {
    this.saveStore = saveStore;
    const loaded = this.saveStore.load();
    this.state = loaded ?? createNewGameState('Marmara Maritime', 'race', 'tr', 'medium', false);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onToast(fn: (n: NotificationEvent) => void): () => void {
    this.toastListeners.add(fn);
    return () => this.toastListeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private toast(textKey: string, params?: Record<string, string | number>): void {
    for (const fn of this.toastListeners) fn({ textKey, params });
  }

  save(): void {
    this.saveStore.save(this.state);
  }

  hasSavedGame(): boolean {
    return this.saveStore.hasSave();
  }

  loadSavedGame(): boolean {
    const loaded = this.saveStore.load();
    if (!loaded) return false;
    this.state = loaded;
    this.emit();
    return true;
  }

  importSaveJson(raw: string): boolean {
    const parsed = this.saveStore.importJson(raw);
    if (!parsed) return false;
    this.state = parsed;
    this.save();
    this.emit();
    return true;
  }

  exportSaveJson(): string {
    return this.saveStore.exportJson(this.state);
  }

  startNewGame(companyName: string, mode: GameMode): void {
    const { language, quality, muted } = this.state;
    this.state = createNewGameState(companyName, mode, language, quality, muted);
    this.save();
    this.emit();
  }

  setLanguage(lang: Language): void {
    this.state.language = lang;
    this.save();
    this.emit();
  }

  setQuality(quality: QualityLevel): void {
    this.state.quality = quality;
    this.save();
    this.emit();
  }

  setMuted(muted: boolean): void {
    this.state.muted = muted;
    this.save();
    this.emit();
  }

  skipTutorial(): void {
    this.state.tutorialStep = -1;
    this.save();
    this.emit();
  }

  advanceTutorial(expectedStep: number): void {
    if (this.state.tutorialStep === expectedStep) {
      this.state.tutorialStep = expectedStep >= 5 ? -1 : expectedStep + 1;
      this.save();
      this.emit();
    }
  }

  getActiveShip(): OwnedShip | null {
    if (!this.state.activeShipId) return this.state.ships[0] ?? null;
    return this.state.ships.find((s) => s.id === this.state.activeShipId) ?? this.state.ships[0] ?? null;
  }

  setActiveShip(shipId: string): void {
    if (this.state.ships.some((s) => s.id === shipId)) {
      this.state.activeShipId = shipId;
      this.ensurePortOffersForActiveShip();
      this.save();
      this.emit();
    }
  }

  getCurrentScore(): number {
    return calcScore(this.state.cash, this.state.ships, this.state.loan, this.state.reputation);
  }

  /** Buy a ship with cash or with optional loan (new ship counts as collateral). */
  buyShip(shipClass: ShipClassId, useLoan: boolean): { ok: boolean; error?: string } {
    const spec = SHIP_SPECS[shipClass];
    const maxLoanWithNewShip = calcMaxLoan(this.state.ships, shipClass);
    const availableLoan = Math.max(0, maxLoanWithNewShip - this.state.loan);

    let neededLoan = 0;
    if (this.state.cash < spec.price) {
      if (!useLoan) return { ok: false, error: 'insufficient_cash' };
      neededLoan = spec.price - this.state.cash;
      if (neededLoan > availableLoan) return { ok: false, error: 'exceeds_loan_limit' };
    }

    this.state.loan += neededLoan;
    this.state.cash += neededLoan - spec.price;

    const active = this.getActiveShip();
    const spawnPort = active ? active.currentPortId : 'istanbul';
    const shipIndex = this.state.ships.length;
    const ship: OwnedShip = {
      id: `ship_${Date.now()}_${shipIndex}`,
      name: SHIP_NAME_POOL[shipIndex % SHIP_NAME_POOL.length],
      shipClass,
      condition: spec.startCondition,
      fuelTons: Math.round(spec.fuelCapacityTons * 0.6),
      currentPortId: spawnPort,
      insured: false,
      cargo: null,
    };

    this.state.ships.push(ship);
    this.state.activeShipId = ship.id;
    this.ensurePortOffersForActiveShip();
    this.advanceTutorial(0);
    this.save();
    this.emit();
    return { ok: true };
  }

  sellShip(shipId: string): boolean {
    const idx = this.state.ships.findIndex((s) => s.id === shipId);
    if (idx === -1) return false;
    if (this.state.activeVoyage?.shipId === shipId) return false;
    if (this.state.pendingManeuver?.shipId === shipId) return false;

    const ship = this.state.ships[idx];
    const sellVal = calcShipSellValue(ship.shipClass, ship.condition);
    this.state.ships.splice(idx, 1);
    this.state.cash += sellVal;

    // Ensure loan does not exceed new collateral limit; auto-repay excess if cash allows
    const newMaxLoan = calcMaxLoan(this.state.ships);
    if (this.state.loan > newMaxLoan) {
      const excess = this.state.loan - newMaxLoan;
      const repay = Math.min(excess, Math.max(0, this.state.cash));
      this.state.loan -= repay;
      this.state.cash -= repay;
    }

    if (this.state.activeShipId === shipId) {
      this.state.activeShipId = this.state.ships[0]?.id ?? null;
    }

    this.checkFleetBankruptcy();
    this.save();
    this.emit();
    return true;
  }

  toggleInsurance(shipId: string): void {
    const ship = this.state.ships.find((s) => s.id === shipId);
    if (!ship) return;
    ship.insured = !ship.insured;
    this.save();
    this.emit();
  }

  borrowLoan(amount: number): boolean {
    const amt = Math.round(amount);
    if (amt <= 0) return false;
    const maxLoan = calcMaxLoan(this.state.ships);
    const available = Math.max(0, maxLoan - this.state.loan);
    if (amt > available) return false;
    this.state.loan += amt;
    this.state.cash += amt;
    this.save();
    this.emit();
    return true;
  }

  repayLoan(amount: number): boolean {
    const amt = Math.min(Math.round(amount), this.state.loan, Math.max(0, this.state.cash));
    if (amt <= 0) return false;
    this.state.loan -= amt;
    this.state.cash -= amt;
    this.save();
    this.emit();
    return true;
  }

  ensurePortOffersForActiveShip(forceRefresh = false): CargoOffer[] {
    const ship = this.getActiveShip();
    if (!ship) return [];
    const portId = ship.currentPortId;
    if (!forceRefresh && this.state.offersByPort[portId]?.length) {
      return this.state.offersByPort[portId];
    }
    this.state.rngSeed = (this.state.rngSeed + 7919) % 1_000_000_000;
    const spec = SHIP_SPECS[ship.shipClass];
    const offers = generateCargoOffers(portId, spec.capacityTons, this.state.rngSeed + this.state.day);
    this.state.offersByPort[portId] = offers;
    this.save();
    return offers;
  }

  acceptCargo(offerId: string): boolean {
    const ship = this.getActiveShip();
    if (!ship || this.state.activeVoyage || this.state.pendingManeuver) return false;
    const offers = this.state.offersByPort[ship.currentPortId] ?? [];
    const found = offers.find((o) => o.id === offerId);
    if (!found) return false;
    ship.cargo = { ...found };
    this.advanceTutorial(1);
    this.save();
    this.emit();
    return true;
  }

  cancelCargo(): void {
    const ship = this.getActiveShip();
    if (!ship || this.state.activeVoyage || this.state.pendingManeuver) return;
    ship.cargo = null;
    this.save();
    this.emit();
  }

  buyFuel(tons: number): boolean {
    const ship = this.getActiveShip();
    if (!ship) return false;
    const spec = SHIP_SPECS[ship.shipClass];
    const room = Math.max(0, spec.fuelCapacityTons - ship.fuelTons);
    const actualTons = Math.min(room, Math.max(0, tons));
    if (actualTons <= 0.1) return false;
    const cost = calcFuelCost(actualTons);
    if (this.state.cash < cost) return false;
    ship.fuelTons = Math.min(spec.fuelCapacityTons, ship.fuelTons + actualTons);
    this.state.cash -= cost;
    this.save();
    this.emit();
    return true;
  }

  repairShip(amount01: number): boolean {
    const ship = this.getActiveShip();
    if (!ship) return false;
    const room = Math.max(0, 1 - ship.condition);
    const actual = Math.min(room, Math.max(0, amount01));
    if (actual <= 0.001) return false;
    const cost = calcRepairCost(ship.shipClass, actual);
    if (this.state.cash < cost) return false;
    ship.condition = Math.min(1, Math.round((ship.condition + actual) * 1000) / 1000);
    this.state.cash -= cost;
    this.save();
    this.emit();
    return true;
  }

  /** Initiates harbor departure (either manual 3D scene or immediate tugboat). */
  beginDeparture(
    destinationPortId: string,
    speedKnots: number,
    useTugboat: boolean,
  ): { ok: boolean; error?: string; launchManeuver?: boolean } {
    const ship = this.getActiveShip();
    if (!ship) return { ok: false, error: 'no_ship' };
    if (!canShipSail(ship.condition)) return { ok: false, error: 'condition_low' };
    if (destinationPortId === ship.currentPortId) return { ok: false, error: 'same_port' };

    const route = computeSeaRoute(ship.currentPortId, destinationPortId);
    const estFuel = calcDailyFuelTons(ship.shipClass, speedKnots) * calcVoyageDays(route.distanceNm, speedKnots);
    if (ship.fuelTons < estFuel * 0.98) {
      return { ok: false, error: 'insufficient_fuel' };
    }

    // Pay port fee
    this.state.cash -= BALANCE.economy.portFee;

    if (useTugboat) {
      const tugCost = BALANCE.economy.tugboatFee;
      if (this.state.cash < tugCost) {
        this.state.cash += BALANCE.economy.portFee;
        return { ok: false, error: 'insufficient_cash_tug' };
      }
      this.state.cash -= tugCost;
      this.launchVoyage(ship, destinationPortId, speedKnots);
      if (this.state.tutorialStep === 2 || this.state.tutorialStep === 3) {
        this.state.tutorialStep = 4;
      }
      this.save();
      this.emit();
      return { ok: true, launchManeuver: false };
    }

    this.state.pendingManeuver = {
      shipId: ship.id,
      portId: ship.currentPortId,
      mode: 'departure',
      isStorm: false,
      plannedDestinationPortId: destinationPortId,
      plannedSpeedKnots: speedKnots,
    };
    this.advanceTutorial(2);
    this.save();
    this.emit();
    return { ok: true, launchManeuver: true };
  }

  private launchVoyage(ship: OwnedShip, destinationPortId: string, speedKnots: number): void {
    const spec = SHIP_SPECS[ship.shipClass];
    const route = computeSeaRoute(ship.currentPortId, destinationPortId);
    const totalDays = calcVoyageDays(route.distanceNm, speedKnots);
    const dailyFuel = calcDailyFuelTons(ship.shipClass, speedKnots);

    this.state.rngSeed = (this.state.rngSeed + 104729) % 1_000_000_000;
    const events = generateVoyageEvents(ship.shipClass, route.isNorthernRoute, this.state.rngSeed);

    this.state.activeVoyage = {
      shipId: ship.id,
      fromPortId: ship.currentPortId,
      toPortId: destinationPortId,
      distanceNm: route.distanceNm,
      speedKnots,
      totalDays,
      elapsedDays: 0,
      progress: 0,
      dailyFuelTons: dailyFuel,
      dailyOperatingCost: spec.operatingCostPerDay,
      cargo: ship.cargo,
      events,
      activeEventId: null,
      stormAtArrival: events.some((e) => e.type === 'storm'),
    };
    this.state.pendingManeuver = null;
  }

  /** Called every frame on World Map while a voyage is active and no event is blocking. */
  stepVoyage(deltaGameDays: number): {
    triggeredEvent: ScheduledVoyageEvent | null;
    arrivedAtPort: boolean;
  } {
    const v = this.state.activeVoyage;
    if (!v || v.activeEventId || this.state.finishedReason) {
      return { triggeredEvent: null, arrivedAtPort: false };
    }
    const ship = this.state.ships.find((s) => s.id === v.shipId);
    if (!ship) return { triggeredEvent: null, arrivedAtPort: false };

    const prevWholeDay = Math.floor(this.state.day);
    const prevElapsed = v.elapsedDays;
    v.elapsedDays += deltaGameDays;
    v.progress = Math.min(1, v.elapsedDays / Math.max(0.1, v.totalDays));
    this.state.day += deltaGameDays;

    // Burn fuel and operating costs proportionally
    const actualDelta = v.elapsedDays - prevElapsed;
    ship.fuelTons = Math.max(0, ship.fuelTons - v.dailyFuelTons * actualDelta);
    this.state.cash -= Math.round(v.dailyOperatingCost * actualDelta);

    // Whole game-day boundary checks (monthly interest/insurance, bankruptcy, race end, auto-save)
    const curWholeDay = Math.floor(this.state.day);
    if (curWholeDay > prevWholeDay) {
      for (let d = prevWholeDay + 1; d <= curWholeDay; d++) {
        this.onNewGameDay(d);
      }
      this.save();
    }

    if (this.state.finishedReason) {
      this.emit();
      return { triggeredEvent: null, arrivedAtPort: false };
    }

    // Check if an event triggers
    for (const evt of v.events) {
      if (!evt.triggered && v.progress >= evt.triggerProgress) {
        evt.triggered = true;
        v.activeEventId = evt.id;
        this.save();
        this.emit();
        return { triggeredEvent: evt, arrivedAtPort: false };
      }
    }

    // Check arrival at destination port
    if (v.progress >= 1) {
      ship.currentPortId = v.toPortId;
      // Condition loss per voyage (-1%)
      ship.condition = Math.max(0, ship.condition - BALANCE.economy.conditionLossPerVoyage);
      if (this.checkShipSinking(ship)) {
        this.state.activeVoyage = null;
        this.save();
        this.emit();
        return { triggeredEvent: null, arrivedAtPort: false };
      }

      this.state.pendingManeuver = {
        shipId: ship.id,
        portId: v.toPortId,
        mode: 'docking',
        isStorm: v.stormAtArrival,
      };
      this.save();
      this.emit();
      return { triggeredEvent: null, arrivedAtPort: true };
    }

    return { triggeredEvent: null, arrivedAtPort: false };
  }

  /** Applies an event's outcome (either pre-computed autopilot or manual mini-game result). */
  resolveActiveEvent(outcome: PrecomputedAutoOutcome): void {
    const v = this.state.activeVoyage;
    if (!v || !v.activeEventId) return;
    const evt = v.events.find((e) => e.id === v.activeEventId);
    const ship = this.state.ships.find((s) => s.id === v.shipId);
    if (!evt || !ship) return;

    evt.resolved = true;
    v.activeEventId = null;

    if (outcome.delayDays > 0) {
      v.totalDays += outcome.delayDays;
      v.elapsedDays += outcome.delayDays;
      this.state.day += outcome.delayDays;
      this.state.cash -= Math.round(v.dailyOperatingCost * outcome.delayDays);
    }
    if (outcome.costCash > 0) {
      this.state.cash -= outcome.costCash;
    }
    if (outcome.reputationDelta !== 0) {
      this.state.reputation = clampReputation(this.state.reputation + outcome.reputationDelta);
      if (evt.type === 'castaway' && outcome.reputationDelta > 0) {
        this.state.stats.castawaysRescued += 1;
      }
    }
    if (outcome.damageFraction > 0) {
      ship.condition = Math.max(0, ship.condition - outcome.damageFraction);
      if (this.checkShipSinking(ship)) {
        this.state.activeVoyage = null;
      }
    }

    this.save();
    this.emit();
  }

  /** Applies result of a 3D Harbor Maneuver (Departure or Docking). */
  completeManeuver(result: ManeuverResult): {
    deliveryPayout?: number;
    onTime?: boolean;
    sunk?: boolean;
  } {
    const pm = this.state.pendingManeuver;
    if (!pm) return {};
    const ship = this.state.ships.find((s) => s.id === pm.shipId);
    if (!ship) {
      this.state.pendingManeuver = null;
      return {};
    }

    if (result.tugboatCost > 0) {
      this.state.cash -= result.tugboatCost;
    }

    if (result.damageTaken > 0) {
      ship.condition = Math.max(0, ship.condition - result.damageTaken);
    }

    if (result.collisions > 0) {
      this.state.reputation = clampReputation(
        this.state.reputation + BALANCE.economy.reputationChanges.collision * result.collisions,
      );
    } else if (!result.usedTugboat && result.mode === 'docking') {
      this.state.reputation = clampReputation(
        this.state.reputation + BALANCE.economy.reputationChanges.cleanDocking,
      );
      this.state.stats.cleanDockings += 1;
    }

    if (this.checkShipSinking(ship)) {
      this.state.pendingManeuver = null;
      this.state.activeVoyage = null;
      this.save();
      this.emit();
      return { sunk: true };
    }

    if (pm.mode === 'departure') {
      const dest = pm.plannedDestinationPortId ?? 'izmir';
      const spd = pm.plannedSpeedKnots ?? SHIP_SPECS[ship.shipClass].designSpeedKnots;
      this.launchVoyage(ship, dest, spd);
      this.advanceTutorial(3);
      this.save();
      this.emit();
      return {};
    }

    // Docking completed -> finalize voyage & delivery payout
    const v = this.state.activeVoyage;
    let deliveryPayout = 0;
    let onTime = true;

    if (v?.cargo) {
      const res = calcDeliveryPayout(v.cargo, v.elapsedDays);
      deliveryPayout = res.payout;
      onTime = res.onTime;
      this.state.cash += deliveryPayout;
      this.state.stats.totalRevenue += deliveryPayout;
      if (onTime) {
        this.state.stats.deliveriesOnTime += 1;
        this.state.reputation = clampReputation(
          this.state.reputation + BALANCE.economy.reputationChanges.onTimeDelivery,
        );
      } else {
        this.state.stats.deliveriesLate += 1;
        this.state.reputation = clampReputation(
          this.state.reputation + BALANCE.economy.reputationChanges.lateDelivery,
        );
      }
      this.toast('toast.delivered', { payout: deliveryPayout });
    }

    // New port discovery bonus
    if (!this.state.visitedPorts.includes(pm.portId)) {
      this.state.visitedPorts.push(pm.portId);
      this.state.reputation = clampReputation(
        this.state.reputation + BALANCE.economy.reputationChanges.newPort,
      );
      this.toast('toast.new_port');
    }

    ship.cargo = null;
    ship.currentPortId = pm.portId;
    this.state.stats.voyagesCompleted += 1;
    this.state.activeVoyage = null;
    this.state.pendingManeuver = null;
    this.ensurePortOffersForActiveShip(true);
    this.advanceTutorial(4);
    this.save();
    this.emit();
    return { deliveryPayout, onTime };
  }

  private onNewGameDay(day: number): void {
    // Monthly interest (1%) and insurance (0.1% of insured ship price) every 30 days
    if (day - this.state.lastMonthlyBillingDay >= 30) {
      this.state.lastMonthlyBillingDay = day;
      const interest = calcMonthlyLoanInterest(this.state.loan);
      const ins = calcMonthlyInsuranceCost(this.state.ships);
      this.state.cash -= interest + ins;
    }

    // Negative cash bankruptcy countdown (7 days)
    if (this.state.cash < 0) {
      this.state.negativeCashDays += 1;
      if (this.state.negativeCashDays >= BALANCE.economy.bankruptcyGraceDays) {
        this.state.finishedReason = 'bankruptcy_cash';
      }
    } else {
      this.state.negativeCashDays = 0;
    }

    // Race mode 180-day limit
    if (
      this.state.mode === 'race' &&
      day >= BALANCE.economy.raceModeDays &&
      !this.state.finishedReason
    ) {
      this.state.finishedReason = 'race_complete';
    }
  }

  private checkShipSinking(ship: OwnedShip): boolean {
    if (ship.condition > 0) return false;
    const preCondition = 0.2;
    if (ship.insured) {
      const payout = calcInsurancePayout(ship.shipClass, preCondition);
      this.state.cash += payout;
      this.toast('toast.insurance_paid', { amount: payout });
    }
    this.toast('toast.ship_sunk', { name: ship.name });
    this.state.ships = this.state.ships.filter((s) => s.id !== ship.id);
    if (this.state.activeShipId === ship.id) {
      this.state.activeShipId = this.state.ships[0]?.id ?? null;
    }
    this.checkFleetBankruptcy();
    return true;
  }

  private checkFleetBankruptcy(): void {
    if (this.state.ships.length > 0) return;
    // Can player afford an Old Freighter with cash + credit (with new ship as collateral)?
    const oldPrice = SHIP_SPECS.old_freighter.price;
    const maxLoan = calcMaxLoan([], 'old_freighter');
    const availableLoan = Math.max(0, maxLoan - this.state.loan);
    if (this.state.cash + availableLoan < oldPrice) {
      this.state.finishedReason = 'bankruptcy_fleet';
    }
  }
}
