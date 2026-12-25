import { BALANCE, type QualityLevel } from '../data/balance';
import { PORTS, computeSeaRoute } from '../data/ports';
import { SHIP_LIST, SHIP_SPECS, type ShipClassId } from '../data/ships';
import {
  calcDailyFuelTons,
  calcFuelCost,
  calcMaxLoan,
  calcRepairCost,
  calcShipSellValue,
  calcVoyageDays,
  canShipSail,
} from '../economy/economy';
import type { GameController } from '../core/gameController';
import type { GameMode, Language, ScheduledVoyageEvent, ScreenId } from '../core/gameState';
import {
  formatDateDay,
  formatMoney,
  formatNumber,
  portName,
  setLanguage,
  t,
} from '../i18n/i18n';
import { renderWorldMapSvg } from '../voyage/worldMap';

export interface UiCallbacks {
  onScreenChange: (screen: ScreenId) => void;
  onStartManeuver: () => void;
  onQualityChange: (q: QualityLevel) => void;
  onMuteToggle: () => void;
  onMusicToggle: () => void;
  onVoyageSpeedChange: (mult: number) => void;
  onChooseEventManual: (evt: ScheduledVoyageEvent) => void;
  onChooseEventAuto: (evt: ScheduledVoyageEvent) => void;
  onCallTugboatInManeuver: () => void;
  onCycleCamera: () => void;
  onHorn: () => void;
}

const RIVAL_COMPANIES = [
  { name: 'Bluegale Lines', baseScore: 6_200_000 },
  { name: 'Coral Crest Shipping', baseScore: 4_800_000 },
  { name: 'Northlamp Cargo', baseScore: 3_400_000 },
  { name: 'Amber Tide Co.', baseScore: 2_300_000 },
] as const;

export class AppUI {
  private readonly root: HTMLElement;
  private readonly controller: GameController;
  private readonly callbacks: UiCallbacks;

  private screen: ScreenId = 'main_menu';
  private showNewGameForm = false;
  private showSettingsModal = false;
  private showPauseModal = false;
  private voyageSpeedMult = 1;
  private selectedCruiseSpeed: number | null = null;
  private selectedBallastDest: string = '';
  private backendName: 'WebGPU' | 'WebGL 2' = 'WebGL 2';
  private musicEnabled = true;
  private toastStack: HTMLElement;

  // Live HUD elements for 3D maneuver mode (updated every frame without re-rendering DOM)
  private maneuverHudRefs: {
    fps?: HTMLElement | null;
    timer?: HTMLElement | null;
    dmg?: HTMLElement | null;
    zone?: HTMLElement | null;
    angle?: HTMLElement | null;
    speedCrit?: HTMLElement | null;
    speed?: HTMLElement | null;
    throttle?: HTMLElement | null;
    rudder?: HTMLElement | null;
    cam?: HTMLElement | null;
    helmWheel?: HTMLElement | null;
    telegraphKnob?: HTMLElement | null;
  } = {};

  constructor(root: HTMLElement, controller: GameController, callbacks: UiCallbacks) {
    this.root = root;
    this.controller = controller;
    this.callbacks = callbacks;

    this.toastStack = document.createElement('div');
    this.toastStack.className = 'toast-stack';
    document.body.appendChild(this.toastStack);

    this.controller.onToast((n) => {
      const params = { ...n.params };
      if (typeof params.payout === 'number') {
        params.payout = formatMoney(params.payout, this.controller.state.language);
      }
      if (typeof params.amount === 'number') {
        params.amount = formatMoney(params.amount, this.controller.state.language);
      }
      this.showToast(t(n.textKey, params));
    });
  }

  setBackendName(name: 'WebGPU' | 'WebGL 2'): void {
    this.backendName = name;
  }

  getScreen(): ScreenId {
    return this.screen;
  }

  setScreen(screen: ScreenId): void {
    this.screen = screen;
    this.showPauseModal = false;
    this.callbacks.onScreenChange(screen);
    this.render();
  }

  togglePauseModal(): void {
    if (this.screen === 'main_menu' || this.screen === 'game_over') return;
    this.showPauseModal = !this.showPauseModal;
    this.render();
  }

  isPauseModalOpen(): boolean {
    return this.showPauseModal;
  }

  showToast(message: string): void {
    const el = document.createElement('div');
    el.className = 'toast-item';
    el.textContent = message;
    this.toastStack.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 3400);
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.render();
  }

  updateManeuverHud(data: {
    fps: number;
    remainingSec: number;
    damagePct: number;
    mode: 'docking' | 'departure';
    inBerthZone: boolean;
    angleDiffDeg: number;
    angleOk: boolean;
    speedOk: boolean;
    distanceToGoal: number;
    speedKnots: number;
    throttlePct: number;
    rudderDeg: number;
    camLabel: string;
  }): void {
    const r = this.maneuverHudRefs;
    if (r.fps) r.fps.textContent = String(data.fps);
    if (r.timer) r.timer.textContent = `${Math.ceil(data.remainingSec)} s`;
    if (r.dmg) r.dmg.textContent = `${data.damagePct}%`;
    if (r.speed) r.speed.textContent = `${data.speedKnots.toFixed(1)} kn`;
    if (r.throttle) r.throttle.textContent = `${data.throttlePct}%`;
    if (r.rudder) r.rudder.textContent = `${data.rudderDeg}°`;
    if (r.cam) r.cam.textContent = data.camLabel;
    if (r.helmWheel) {
      r.helmWheel.style.transform = `rotate(${(data.rudderDeg * 4.5).toFixed(1)}deg)`;
    }
    if (r.telegraphKnob) {
      // throttlePct in [-100..100] -> top in [92%..8%]
      const topPct = 50 - (data.throttlePct / 100) * 42;
      r.telegraphKnob.style.top = `${topPct.toFixed(1)}%`;
    }

    if (data.mode === 'docking') {
      if (r.zone) {
        r.zone.textContent = data.inBerthZone ? t('maneuver.zone_in') : t('maneuver.zone_out');
        r.zone.className = `badge ${data.inBerthZone ? 'badge-ok' : ''}`;
      }
      if (r.angle) {
        r.angle.textContent = t('maneuver.angle', { deg: data.angleDiffDeg.toFixed(0) }) + (data.angleOk ? ' ✓' : '');
        r.angle.className = `badge ${data.angleOk ? 'badge-ok' : 'badge-warn'}`;
      }
      if (r.speedCrit) {
        r.speedCrit.textContent = t('maneuver.speed', { kn: data.speedKnots.toFixed(1) }) + (data.speedOk ? ' ✓' : '');
        r.speedCrit.className = `badge ${data.speedOk ? 'badge-ok' : 'badge-warn'}`;
      }
    } else {
      if (r.zone) {
        r.zone.textContent = t('maneuver.gate_dist', { m: Math.round(data.distanceToGoal) });
        r.zone.className = 'badge';
      }
      if (r.angle) {
        r.angle.textContent = `${t('maneuver.damage')}: ${data.damagePct}%`;
        r.angle.className = `badge ${data.damagePct === 0 ? 'badge-ok' : 'badge-warn'}`;
      }
      if (r.speedCrit) {
        r.speedCrit.textContent = t('maneuver.speed', { kn: data.speedKnots.toFixed(1) });
        r.speedCrit.className = 'badge';
      }
    }
  }

  /** Fast live update for World Map SVG & voyage progress without blowing away event listeners */
  updateVoyageMapLive(): void {
    if (this.screen !== 'map') return;
    const mapWrap = this.root.querySelector('#live-map-wrap');
    const progBar = this.root.querySelector<HTMLElement>('#live-voyage-prog');
    const progText = this.root.querySelector('#live-voyage-pct');
    const etaText = this.root.querySelector('#live-voyage-eta');
    const dayText = this.root.querySelector('#live-day-val');
    const cashText = this.root.querySelector('#live-cash-val');
    const fuelText = this.root.querySelector('#live-fuel-val');
    const st = this.controller.state;
    const ship = this.controller.getActiveShip();

    if (mapWrap) mapWrap.innerHTML = renderWorldMapSvg(st);
    if (st.activeVoyage) {
      const pct = Math.round(st.activeVoyage.progress * 100);
      const remDays = Math.max(0, st.activeVoyage.totalDays - st.activeVoyage.elapsedDays);
      if (progBar) progBar.style.width = `${pct}%`;
      if (progText) progText.textContent = `${pct}%`;
      if (etaText) etaText.textContent = `${remDays.toFixed(1)} ${t('hud.day').toLowerCase()}`;
    }
    if (dayText) {
      dayText.textContent = `${Math.floor(st.day)} (${formatDateDay(st.day, st.language)})`;
    }
    if (cashText) cashText.textContent = formatMoney(st.cash, st.language);
    if (fuelText && ship) fuelText.textContent = `${Math.round(ship.fuelTons)} t`;
  }

  render(): void {
    const st = this.controller.state;
    setLanguage(st.language);

    if (st.finishedReason && this.screen !== 'game_over' && this.screen !== 'main_menu') {
      this.screen = 'game_over';
      this.callbacks.onScreenChange('game_over');
    }

    if (this.screen === 'main_menu') {
      this.renderMainMenu();
    } else if (this.screen === 'maneuver') {
      this.renderManeuverHud();
    } else if (this.screen === 'event_minigame') {
      // Event mini-game renders its own specialized HUD inside root; leave to eventScene
      return;
    } else if (this.screen === 'game_over') {
      this.renderGameOver();
    } else {
      this.renderManagementShell();
    }

    if (this.showSettingsModal) {
      this.appendSettingsModal();
    }
    if (this.showPauseModal) {
      this.appendPauseModal();
    }
    if (this.screen === 'map' && st.activeVoyage?.activeEventId) {
      const evt = st.activeVoyage.events.find((e) => e.id === st.activeVoyage!.activeEventId);
      if (evt) this.appendEventChoiceModal(evt);
    }
  }

  private renderMainMenu(): void {
    const hasSave = this.controller.hasSavedGame();
    const st = this.controller.state;

    this.root.innerHTML = `
      <div class="menu-overlay">
        <div class="menu-card">
          <h1>${t('app.title')}</h1>
          <div class="menu-sub">${t('app.subtitle')}</div>
          ${
            !this.showNewGameForm
              ? `
            ${hasSave ? `<button class="btn btn-primary btn-lg" id="btn-continue">${t('menu.continue')}</button>` : ''}
            <button class="btn btn-accent btn-lg" id="btn-new-game">${t('menu.new_game')}</button>
            <button class="btn btn-lg" id="btn-menu-settings">${t('menu.settings')}</button>
            <div class="row" style="justify-content:center;margin-top:4px;">
              <button class="btn btn-sm ${st.language === 'tr' ? 'btn-active' : ''}" data-lang="tr">Türkçe</button>
              <button class="btn btn-sm ${st.language === 'en' ? 'btn-active' : ''}" data-lang="en">English</button>
              <span class="badge">${this.backendName}</span>
            </div>
          `
              : `
            <div style="text-align:left;display:flex;flex-direction:column;gap:10px;">
              <label style="font-size:12px;font-weight:700;">${t('menu.company_name')}</label>
              <input class="input-field" id="inp-company" value="${st.companyName}" maxlength="32" />
              <label style="font-size:12px;font-weight:700;">${t('menu.mode')}</label>
              <div class="row">
                <button class="btn btn-active" data-mode="race" id="mode-race" style="flex:1;">${t('menu.mode.race')}</button>
                <button class="btn" data-mode="free" id="mode-free" style="flex:1;">${t('menu.mode.free')}</button>
              </div>
              <div class="row" style="margin-top:6px;">
                <button class="btn btn-primary btn-lg" id="btn-start-confirm" style="flex:1;">${t('menu.start')}</button>
                <button class="btn btn-lg" id="btn-start-cancel">${t('menu.cancel')}</button>
              </div>
            </div>
          `
          }
        </div>
      </div>
    `;

    let chosenMode: GameMode = 'race';
    this.root.querySelector('#btn-continue')?.addEventListener('click', () => {
      if (this.controller.loadSavedGame()) {
        if (this.controller.state.pendingManeuver) {
          this.setScreen('maneuver');
          this.callbacks.onStartManeuver();
        } else {
          this.setScreen('map');
        }
      }
    });

    this.root.querySelector('#btn-new-game')?.addEventListener('click', () => {
      this.showNewGameForm = true;
      this.render();
    });

    this.root.querySelector('#btn-menu-settings')?.addEventListener('click', () => {
      this.showSettingsModal = true;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.controller.setLanguage(btn.dataset.lang as Language);
      });
    });

    const raceBtn = this.root.querySelector('#mode-race');
    const freeBtn = this.root.querySelector('#mode-free');
    raceBtn?.addEventListener('click', () => {
      chosenMode = 'race';
      raceBtn.classList.add('btn-active');
      freeBtn?.classList.remove('btn-active');
    });
    freeBtn?.addEventListener('click', () => {
      chosenMode = 'free';
      freeBtn.classList.add('btn-active');
      raceBtn?.classList.remove('btn-active');
    });

    this.root.querySelector('#btn-start-cancel')?.addEventListener('click', () => {
      this.showNewGameForm = false;
      this.render();
    });

    this.root.querySelector('#btn-start-confirm')?.addEventListener('click', () => {
      const inp = this.root.querySelector<HTMLInputElement>('#inp-company');
      const name = inp?.value.trim() || 'Marmara Maritime';
      this.showNewGameForm = false;
      this.controller.startNewGame(name, chosenMode);
      this.setScreen('broker');
    });
  }

  private renderManagementShell(): void {
    const st = this.controller.state;
    const score = this.controller.getCurrentScore();
    const dayLimit = st.mode === 'race' ? ` / ${BALANCE.economy.raceModeDays}` : '';
    const tutorialHtml =
      st.tutorialStep >= 0 && st.tutorialStep <= 5
        ? `
        <div class="tutorial-banner">
          <span>🧭 ${t(`tutorial.step${st.tutorialStep}`)}</span>
          <button class="btn btn-sm" id="btn-skip-tut">${t('tutorial.skip')}</button>
        </div>`
        : '';

    const bankruptcyHtml =
      st.cash < 0
        ? `<div class="bankruptcy-banner">⚠️ ${t('hud.bankruptcy_warn', {
            days: Math.max(0, BALANCE.economy.bankruptcyGraceDays - st.negativeCashDays),
          })}</div>`
        : '';

    let contentHtml = '';
    if (this.screen === 'map') contentHtml = this.buildMapHtml();
    else if (this.screen === 'port_office') contentHtml = this.buildPortOfficeHtml();
    else if (this.screen === 'broker') contentHtml = this.buildBrokerHtml();
    else if (this.screen === 'bank') contentHtml = this.buildBankHtml();

    this.root.innerHTML = `
      <div class="app-shell">
        <div class="topbar">
          <div class="topbar-brand">
            <span class="topbar-title">⚓ ${st.companyName}</span>
            <span class="badge">${st.mode === 'race' ? t('menu.mode.race') : t('menu.mode.free')}</span>
          </div>
          <div class="topbar-stats">
            <div class="stat-chip ${st.cash < 0 ? 'danger' : ''}">
              <span>${t('hud.cash')}</span>
              <strong id="live-cash-val">${formatMoney(st.cash, st.language)}</strong>
            </div>
            <div class="stat-chip">
              <span>${t('hud.loan')}</span>
              <strong>${formatMoney(st.loan, st.language)}</strong>
            </div>
            <div class="stat-chip">
              <span>${t('hud.reputation')}</span>
              <strong>×${formatNumber(st.reputation, 2, st.language)}</strong>
            </div>
            <div class="stat-chip">
              <span>${t('hud.day')}</span>
              <strong id="live-day-val">${Math.floor(st.day)}${dayLimit} (${formatDateDay(st.day, st.language)})</strong>
            </div>
            <div class="stat-chip">
              <span>${t('hud.score')}</span>
              <strong>${formatNumber(score, 0, st.language)}</strong>
            </div>
          </div>
        </div>

        <div class="nav-bar">
          <div class="row">
            <button class="btn ${this.screen === 'map' ? 'btn-active' : ''}" data-nav="map">🗺️ ${t('nav.map')}</button>
            <button class="btn ${this.screen === 'port_office' ? 'btn-active' : ''}" data-nav="port_office">🏗️ ${t('nav.office')}</button>
            <button class="btn ${this.screen === 'broker' ? 'btn-active' : ''}" data-nav="broker">🚢 ${t('nav.broker')}</button>
            <button class="btn ${this.screen === 'bank' ? 'btn-active' : ''}" data-nav="bank">🏦 ${t('nav.bank')}</button>
          </div>
          <div class="row">
            <button class="btn btn-sm" id="btn-music-top">${this.musicEnabled ? '🎵' : '🎵✕'}</button>
            <button class="btn btn-sm" id="btn-mute-top">${st.muted ? '🔇' : '🔊'} ${st.muted ? t('hud.sound.off') : t('hud.sound.on')}</button>
            <button class="btn btn-sm" id="btn-settings-top">⚙️ ${t('nav.settings')}</button>
            <button class="btn btn-sm" id="btn-main-menu-top">${t('nav.menu')}</button>
          </div>
        </div>

        <div class="screen-body">
          ${tutorialHtml}
          ${bankruptcyHtml}
          ${contentHtml}
        </div>
      </div>
    `;

    this.bindManagementEvents();
  }

  private buildMapHtml(): string {
    const st = this.controller.state;
    const ship = this.controller.getActiveShip();
    const v = st.activeVoyage;

    let statusBlock = '';
    if (!ship) {
      statusBlock = `
        <div class="space-between">
          <div>${t('office.no_ship')}</div>
          <button class="btn btn-accent" id="btn-map-go-broker">${t('map.go_broker')}</button>
        </div>`;
    } else if (st.pendingManeuver) {
      statusBlock = `
        <div class="space-between">
          <div><strong>${ship.name}</strong> — ${portName(st.pendingManeuver.portId, st.language)} (${
            st.pendingManeuver.mode === 'docking' ? t('maneuver.docking') : t('maneuver.departure')
          })</div>
          <button class="btn btn-accent" id="btn-resume-maneuver">${t('map.resume_maneuver')}</button>
        </div>`;
    } else if (v) {
      const pct = Math.round(v.progress * 100);
      const rem = Math.max(0, v.totalDays - v.elapsedDays);
      statusBlock = `
        <div class="space-between">
          <div>
            <strong>${ship.name}</strong>: ${portName(v.fromPortId, st.language)} → <strong>${portName(v.toPortId, st.language)}</strong>
            (${formatNumber(v.distanceNm, 0, st.language)} nm · ${v.speedKnots.toFixed(1)} kn)
          </div>
          <div class="row">
            <span style="font-size:12px;font-weight:700;">${t('map.speed_ctrl')}:</span>
            ${BALANCE.voyage.speedMultipliers
              .map(
                (m) =>
                  `<button class="btn btn-sm ${this.voyageSpeedMult === m ? 'btn-active' : ''}" data-vspeed="${m}">${m}x</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="progress-bar"><div class="progress-fill" id="live-voyage-prog" style="width:${pct}%"></div></div>
        <div class="space-between" style="font-size:13px;">
          <span>${t('map.progress')}: <strong id="live-voyage-pct">${pct}%</strong></span>
          <span>${t('map.eta')}: <strong id="live-voyage-eta">${rem.toFixed(1)} ${t('hud.day').toLowerCase()}</strong></span>
          <span>${t('hud.fuel')}: <strong id="live-fuel-val">${Math.round(ship.fuelTons)} t</strong></span>
          <span>${t('hud.hull')}: <strong>${Math.round(ship.condition * 100)}%</strong></span>
        </div>`;
    } else {
      statusBlock = `
        <div class="space-between">
          <div>
            <strong>${ship.name}</strong> (${t(SHIP_SPECS[ship.shipClass].nameKey)}) — ${t('map.in_port')}: <strong>${portName(ship.currentPortId, st.language)}</strong>
            · ${t('hud.hull')}: <strong>${Math.round(ship.condition * 100)}%</strong>
            · ${t('hud.fuel')}: <strong>${Math.round(ship.fuelTons)} / ${SHIP_SPECS[ship.shipClass].fuelCapacityTons} t</strong>
          </div>
          <button class="btn btn-primary" id="btn-map-go-office">${t('map.go_office')}</button>
        </div>`;
    }

    return `
      <div class="card">
        <div class="world-map-wrap" id="live-map-wrap">
          ${renderWorldMapSvg(st)}
        </div>
        ${statusBlock}
      </div>
    `;
  }

  private buildPortOfficeHtml(): string {
    const st = this.controller.state;
    const ship = this.controller.getActiveShip();
    if (!ship) {
      return `
        <div class="card">
          <h3>${t('office.title')} — ${t('office.harbormaster')}</h3>
          <p>${t('office.no_ship')}</p>
          <div><button class="btn btn-accent" id="btn-office-go-broker">${t('map.go_broker')}</button></div>
        </div>`;
    }

    if (st.activeVoyage) {
      return `
        <div class="card">
          <h3>${t('office.title')}</h3>
          <p>${ship.name} ${t('map.at_sea').toLowerCase()} (${portName(st.activeVoyage.fromPortId, st.language)} → ${portName(st.activeVoyage.toPortId, st.language)}).</p>
          <div><button class="btn btn-primary" data-nav="map">${t('nav.map')}</button></div>
        </div>`;
    }

    const spec = SHIP_SPECS[ship.shipClass];
    const offers = this.controller.ensurePortOffersForActiveShip();
    const minSpd = Math.round(spec.designSpeedKnots * BALANCE.voyage.minSpeedRatio * 2) / 2;
    const maxSpd = Math.round(spec.designSpeedKnots * BALANCE.voyage.maxSpeedRatio * 2) / 2;
    const cruiseSpeed =
      this.selectedCruiseSpeed !== null &&
      this.selectedCruiseSpeed >= minSpd &&
      this.selectedCruiseSpeed <= maxSpd
        ? this.selectedCruiseSpeed
        : spec.designSpeedKnots;

    const destId = ship.cargo?.destinationPortId ?? (this.selectedBallastDest || '');
    const route = destId && destId !== ship.currentPortId ? computeSeaRoute(ship.currentPortId, destId) : null;
    const estDays = route ? calcVoyageDays(route.distanceNm, cruiseSpeed) : 0;
    const estFuel = route ? calcDailyFuelTons(ship.shipClass, cruiseSpeed) * estDays : 0;
    const hasFuel = !route || ship.fuelTons >= estFuel * 0.98;
    const condOk = canShipSail(ship.condition);

    const fuelRoom = Math.max(0, Math.round(spec.fuelCapacityTons - ship.fuelTons));
    const fillCost = calcFuelCost(fuelRoom);
    const fuel100 = Math.min(100, fuelRoom);
    const fuel100Cost = calcFuelCost(fuel100);

    const repairRoom = Math.max(0, 1 - ship.condition);
    const repair10Amt = Math.min(0.1, repairRoom);
    const repair10Cost = calcRepairCost(ship.shipClass, repair10Amt);
    const repairFullCost = calcRepairCost(ship.shipClass, repairRoom);

    const offersHtml = offers
      .map((o) => {
        const isLoaded = ship.cargo?.id === o.id;
        return `
        <div class="offer-card ${isLoaded ? 'selected' : ''}">
          <div class="space-between">
            <strong>${portName(o.destinationPortId, st.language)}</strong>
            <span class="badge ${o.timed ? 'badge-gold' : ''}">${o.timed ? t('office.timed') : t('office.standard_offer')}</span>
          </div>
          <div style="font-size:13px;">
            ${t(o.cargoTypeKey)} · <strong>${formatNumber(o.tons, 0, st.language)} t</strong> · ${formatNumber(o.distanceNm, 0, st.language)} nm
          </div>
          <div class="space-between" style="font-size:13px;">
            <strong style="color:var(--pine-tree);font-size:15px;">${formatMoney(o.totalFreight, st.language)}</strong>
            ${o.deadlineDays ? `<span class="badge badge-warn">${t('office.deadline', { days: o.deadlineDays })}</span>` : ''}
          </div>
          <div class="row">
            ${
              isLoaded
                ? `<button class="btn btn-sm" id="btn-unload-cargo">${t('office.unload_cargo')}</button>`
                : `<button class="btn btn-primary btn-sm" data-accept-offer="${o.id}">${t('office.load_cargo')}</button>`
            }
          </div>
        </div>`;
      })
      .join('');

    const ballastOptions = PORTS.filter((p) => p.id !== ship.currentPortId)
      .map(
        (p) =>
          `<option value="${p.id}" ${this.selectedBallastDest === p.id ? 'selected' : ''}>${portName(p.id, st.language)}</option>`,
      )
      .join('');

    return `
      <div class="card">
        <div class="space-between">
          <div>
            <h3>${t('office.title')} — ${portName(ship.currentPortId, st.language)}</h3>
            <div style="font-size:12px;opacity:0.8;">${t('office.harbormaster')} · ${ship.name} (${t(spec.nameKey)})</div>
          </div>
          <button class="btn btn-sm" id="btn-refresh-offers">${t('office.refresh_offers')}</button>
        </div>
        <div class="grid-3">${offersHtml}</div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3>⛽ ${t('office.fuel_section')}</h3>
          <div style="font-size:14px;">${t('hud.fuel')}: <strong>${Math.round(ship.fuelTons)} / ${spec.fuelCapacityTons} t</strong></div>
          <div class="progress-bar"><div class="progress-fill" style="width:${Math.round((ship.fuelTons / spec.fuelCapacityTons) * 100)}%"></div></div>
          <div class="row">
            <button class="btn" id="btn-fuel-100" ${fuel100 <= 0 || st.cash < fuel100Cost ? 'disabled' : ''}>+${fuel100} t (${formatMoney(fuel100Cost, st.language)})</button>
            <button class="btn btn-primary" id="btn-fuel-full" ${fuelRoom <= 0 || st.cash < fillCost ? 'disabled' : ''}>${t('office.buy_full_fuel')} (${formatMoney(fillCost, st.language)})</button>
          </div>

          <hr style="border:none;border-top:1px solid var(--ui-border);margin:4px 0;" />

          <h3>🔧 ${t('office.repair_section')}</h3>
          <div style="font-size:14px;">${t('hud.hull')}: <strong>${Math.round(ship.condition * 100)}%</strong></div>
          <div class="progress-bar"><div class="progress-fill" style="width:${Math.round(ship.condition * 100)}%"></div></div>
          <div class="row">
            <button class="btn" id="btn-rep-10" ${repair10Amt <= 0.001 || st.cash < repair10Cost ? 'disabled' : ''}>${t('office.repair_10')} (${formatMoney(repair10Cost, st.language)})</button>
            <button class="btn btn-primary" id="btn-rep-full" ${repairRoom <= 0.001 || st.cash < repairFullCost ? 'disabled' : ''}>${t('office.repair_full')} (${formatMoney(repairFullCost, st.language)})</button>
          </div>
        </div>

        <div class="card">
          <h3>🧭 ${t('office.sail_section')}</h3>
          ${
            !ship.cargo
              ? `
            <label style="font-size:12px;font-weight:700;">${t('office.empty_sail')}</label>
            <select class="input-field" id="sel-ballast-dest">
              <option value="">—</option>
              ${ballastOptions}
            </select>`
              : `<div style="font-size:14px;"><strong>${portName(ship.currentPortId, st.language)} → ${portName(ship.cargo.destinationPortId, st.language)}</strong> (${formatNumber(ship.cargo.tons, 0, st.language)} t)</div>`
          }
          <div style="font-size:13px;">
            ${t('office.cruise_speed')}: <strong id="lbl-cruise-speed">${cruiseSpeed.toFixed(1)} kn</strong>
            <input type="range" id="rng-cruise-speed" min="${minSpd}" max="${maxSpd}" step="0.5" value="${cruiseSpeed}" style="width:100%;accent-color:var(--ocean-deep);margin-top:4px;" />
          </div>
          ${
            route
              ? `
            <div style="font-size:13px;line-height:1.6;">
              <div>${t('office.est_days')}: <strong>${estDays.toFixed(1)} ${t('hud.day').toLowerCase()}</strong> (${formatNumber(route.distanceNm, 0, st.language)} nm)</div>
              <div>${t('office.est_fuel')}: <strong>${Math.ceil(estFuel)} t</strong> (${t('hud.fuel')}: ${Math.round(ship.fuelTons)} t)</div>
              <div>${t('office.port_fee')}: <strong>${formatMoney(BALANCE.economy.portFee, st.language)}</strong></div>
            </div>`
              : `<div style="font-size:13px;opacity:0.75;">${t('office.select_dest')}</div>`
          }
          ${!condOk ? `<div class="badge badge-warn">${t('office.need_condition')}</div>` : ''}
          ${route && !hasFuel ? `<div class="badge badge-warn">${t('office.need_fuel')}</div>` : ''}
          <div class="row">
            <button class="btn btn-accent" id="btn-depart-manual" ${!route || !condOk || !hasFuel ? 'disabled' : ''}>${t('office.depart_manual')}</button>
            <button class="btn btn-gold" id="btn-depart-tug" ${!route || !condOk || !hasFuel || st.cash < BALANCE.economy.portFee + BALANCE.economy.tugboatFee ? 'disabled' : ''}>${t('office.depart_tug')} (${formatMoney(BALANCE.economy.tugboatFee, st.language)})</button>
          </div>
        </div>
      </div>
    `;
  }

  private buildBrokerHtml(): string {
    const st = this.controller.state;

    const shopCards = SHIP_LIST.map((spec) => {
      const maxLoanWithNew = calcMaxLoan(st.ships, spec.id);
      const availLoan = Math.max(0, maxLoanWithNew - st.loan);
      const canBuyCash = st.cash >= spec.price;
      const canBuyLoan = !canBuyCash && st.cash + availLoan >= spec.price;

      return `
        <div class="offer-card">
          <div class="space-between">
            <strong style="color:var(--ship-hull);font-size:15px;">${t(spec.nameKey)}</strong>
            <span class="badge">${Math.round(spec.startCondition * 100)}%</span>
          </div>
          <div style="font-size:18px;font-weight:800;color:var(--crane-orange);">${formatMoney(spec.price, st.language)}</div>
          <div style="font-size:12px;line-height:1.6;">
            <div>${t('broker.capacity')}: <strong>${formatNumber(spec.capacityTons, 0, st.language)} t</strong></div>
            <div>${t('broker.design_speed')}: <strong>${spec.designSpeedKnots} kn</strong></div>
            <div>${t('broker.fuel_day')}: <strong>${spec.fuelPerDayTons} t</strong></div>
            <div>${t('broker.op_cost')}: <strong>${formatMoney(spec.operatingCostPerDay, st.language)}</strong></div>
          </div>
          <div class="row">
            <button class="btn btn-primary btn-sm" data-buy-cash="${spec.id}" ${canBuyCash ? '' : 'disabled'}>${t('broker.buy_cash')}</button>
            <button class="btn btn-gold btn-sm" data-buy-loan="${spec.id}" ${canBuyLoan ? '' : 'disabled'}>${t('broker.buy_loan')}</button>
          </div>
        </div>
      `;
    }).join('');

    const fleetCards =
      st.ships.length === 0
        ? `<div style="font-size:13px;opacity:0.75;">${t('office.no_ship')}</div>`
        : st.ships
            .map((ship) => {
              const spec = SHIP_SPECS[ship.shipClass];
              const sellVal = calcShipSellValue(ship.shipClass, ship.condition);
              const isActive = ship.id === st.activeShipId;
              const busy =
                st.activeVoyage?.shipId === ship.id || st.pendingManeuver?.shipId === ship.id;
              return `
              <div class="offer-card ${isActive ? 'selected' : ''}">
                <div class="space-between">
                  <strong>${ship.name}</strong>
                  <span class="badge">${t(spec.nameKey)}</span>
                </div>
                <div style="font-size:12px;line-height:1.6;">
                  <div>${t('map.in_port')}: <strong>${portName(ship.currentPortId, st.language)}</strong></div>
                  <div>${t('broker.condition')}: <strong>${Math.round(ship.condition * 100)}%</strong> · ${t('hud.fuel')}: <strong>${Math.round(ship.fuelTons)} t</strong></div>
                  <div>${t('broker.sell_value')}: <strong>${formatMoney(sellVal, st.language)}</strong></div>
                </div>
                <div class="row">
                  <button class="btn btn-sm ${isActive ? 'btn-active' : ''}" data-select-ship="${ship.id}">${isActive ? t('broker.active') : t('broker.select_active')}</button>
                  <button class="btn btn-sm ${ship.insured ? 'btn-gold' : ''}" data-toggle-ins="${ship.id}">${ship.insured ? t('broker.insured') : t('broker.uninsured')}</button>
                  <button class="btn btn-sm" data-sell-ship="${ship.id}" ${busy ? 'disabled' : ''}>${t('broker.sell')}</button>
                </div>
              </div>
            `;
            })
            .join('');

    return `
      <div class="card">
        <h3>🚢 ${t('broker.agent')}</h3>
        <div class="grid-3">${shopCards}</div>
      </div>
      <div class="card">
        <h3>⚓ ${t('broker.your_fleet')} (${st.ships.length})</h3>
        <div class="grid-3">${fleetCards}</div>
      </div>
    `;
  }

  private buildBankHtml(): string {
    const st = this.controller.state;
    const maxLoan = calcMaxLoan(st.ships);
    const available = Math.max(0, maxLoan - st.loan);

    return `
      <div class="card">
        <h3>🏦 ${t('bank.agent')}</h3>
        <div class="grid-3">
          <div class="offer-card">
            <span class="gauge-label">${t('bank.current_loan')}</span>
            <strong style="font-size:20px;color:var(--crane-orange);">${formatMoney(st.loan, st.language)}</strong>
          </div>
          <div class="offer-card">
            <span class="gauge-label">${t('bank.max_loan')}</span>
            <strong style="font-size:20px;color:var(--ship-hull);">${formatMoney(maxLoan, st.language)}</strong>
          </div>
          <div class="offer-card">
            <span class="gauge-label">${t('bank.available')}</span>
            <strong style="font-size:20px;color:var(--pine-tree);">${formatMoney(available, st.language)}</strong>
          </div>
        </div>
        <p style="font-size:13px;opacity:0.85;">${t('bank.interest_note')}</p>
        <div class="row">
          <button class="btn btn-primary" data-borrow="100000" ${available < 100000 ? 'disabled' : ''}>${t('bank.borrow')} ${formatMoney(100000, st.language)}</button>
          <button class="btn btn-primary" data-borrow="500000" ${available < 500000 ? 'disabled' : ''}>${t('bank.borrow')} ${formatMoney(500000, st.language)}</button>
          <button class="btn btn-gold" data-repay="100000" ${st.loan <= 0 || st.cash < 10000 ? 'disabled' : ''}>${t('bank.repay')} ${formatMoney(Math.min(100000, st.loan), st.language)}</button>
          <button class="btn btn-accent" id="btn-repay-all" ${st.loan <= 0 || st.cash < st.loan ? 'disabled' : ''}>${t('bank.repay_all')}</button>
        </div>
      </div>
    `;
  }

  private renderManeuverHud(): void {
    const st = this.controller.state;
    const pm = st.pendingManeuver;
    const mode = pm?.mode ?? 'docking';
    const tugCost =
      BALANCE.economy.tugboatFee * (pm?.isStorm ? BALANCE.economy.tugboatStormMultiplier : 1);
    const canAffordTug = st.cash >= tugCost;

    const tutorialHtml =
      st.tutorialStep === 3
        ? `<div class="hud-panel" style="position:absolute;top:14px;left:50%;transform:translateX(-50%);padding:8px 14px;font-size:12px;font-weight:700;background:#fff5dc;border-color:var(--bridge-yellow);">🧭 ${t('tutorial.step3')}</div>`
        : '';

    this.root.innerHTML = `
      ${tutorialHtml}
      <div class="hud-panel hud-top-left">
        <div class="space-between">
          <strong style="color:var(--ship-hull);font-size:15px;">${portName(pm?.portId ?? 'istanbul', st.language)}</strong>
          <span class="badge">${this.backendName}</span>
        </div>
        <div style="font-size:13px;font-weight:700;color:var(--ocean-deep);">
          ${mode === 'docking' ? t('maneuver.docking') : t('maneuver.departure')}
        </div>
        <div class="row" style="font-size:12px;">
          <span>${t('maneuver.timer')}: <strong id="m-timer">--</strong></span>
          <span>·</span>
          <span>${t('maneuver.damage')}: <strong id="m-dmg">0%</strong></span>
          <span>·</span>
          <span>FPS: <strong id="m-fps">60</strong></span>
        </div>
        <div class="row" style="font-size:11px;">
          <span class="badge" id="m-zone">--</span>
          <span class="badge" id="m-angle">--</span>
          <span class="badge" id="m-speed-crit">--</span>
        </div>
      </div>

      <div class="hud-panel hud-top-right">
        <button class="btn btn-gold btn-sm" id="btn-m-tug" ${canAffordTug ? '' : 'disabled'}>
          ${t('maneuver.tugboat')} (${formatMoney(tugCost, st.language)})
        </button>
        <button class="btn btn-sm" id="btn-m-cam">🎥 <span id="m-cam">${t('cam.isometric')}</span></button>
        <button class="btn btn-sm" id="btn-m-horn">📯</button>
        <button class="btn btn-sm" id="btn-m-music" title="Müzik">${this.musicEnabled ? '🎵' : '🎵✕'}</button>
        <button class="btn btn-sm" id="btn-m-mute">${st.muted ? '🔇' : '🔊'}</button>
      </div>

      <div class="hud-panel hud-bottom-left" style="gap:16px;">
        <div class="helm-widget">
          <svg class="helm-svg" id="m-helm-wheel" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
            <!-- Outer wooden wheel rim -->
            <circle cx="50" cy="50" r="34" fill="none" stroke="#8C5327" stroke-width="8" />
            <circle cx="50" cy="50" r="34" fill="none" stroke="#E3AE36" stroke-width="1.5" opacity="0.7" />
            <!-- 8 Wooden Spokes & Handles -->
            <g stroke="#6E3D19" stroke-width="5" stroke-linecap="round">
              <line x1="50" y1="6" x2="50" y2="94" />
              <line x1="6" y1="50" x2="94" y2="50" />
              <line x1="19" y1="19" x2="81" y2="81" />
              <line x1="81" y1="19" x2="19" y2="81" />
            </g>
            <!-- Top King Spoke marker (brass/gold so wheel angle is unmistakable) -->
            <line x1="50" y1="4" x2="50" y2="20" stroke="#E3AE36" stroke-width="6.5" stroke-linecap="round" />
            <!-- Center brass hub -->
            <circle cx="50" cy="50" r="11" fill="#E3AE36" stroke="#24406B" stroke-width="2.5" />
            <circle cx="50" cy="50" r="4" fill="#24406B" />
          </svg>
          <span class="gauge-label">${t('hud.rudder')}: <strong id="m-rudder" style="color:var(--ship-hull);">0°</strong></span>
        </div>

        <div class="telegraph-wrap">
          <div class="telegraph-track">
            <div class="telegraph-knob" id="m-telegraph-knob" style="top:50%;"></div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="gauge-block" style="min-width:76px;">
              <span class="gauge-label">${t('hud.speed')}</span>
              <span class="gauge-val" id="m-speed">0.0 kn</span>
            </div>
            <div class="gauge-block" style="min-width:76px;">
              <span class="gauge-label">${t('hud.throttle')}</span>
              <span class="gauge-val" id="m-throttle">0%</span>
            </div>
          </div>
        </div>
      </div>

      <div class="hud-panel hud-bottom-right">
        ${t('maneuver.controls_hint')}
      </div>
    `;

    this.maneuverHudRefs = {
      fps: this.root.querySelector('#m-fps'),
      timer: this.root.querySelector('#m-timer'),
      dmg: this.root.querySelector('#m-dmg'),
      zone: this.root.querySelector('#m-zone'),
      angle: this.root.querySelector('#m-angle'),
      speedCrit: this.root.querySelector('#m-speed-crit'),
      speed: this.root.querySelector('#m-speed'),
      throttle: this.root.querySelector('#m-throttle'),
      rudder: this.root.querySelector('#m-rudder'),
      cam: this.root.querySelector('#m-cam'),
      helmWheel: this.root.querySelector('#m-helm-wheel'),
      telegraphKnob: this.root.querySelector('#m-telegraph-knob'),
    };

    this.root.querySelector('#btn-m-tug')?.addEventListener('click', () => {
      this.callbacks.onCallTugboatInManeuver();
    });
    this.root.querySelector('#btn-m-cam')?.addEventListener('click', () => {
      this.callbacks.onCycleCamera();
    });
    this.root.querySelector('#btn-m-horn')?.addEventListener('click', () => {
      this.callbacks.onHorn();
    });
    this.root.querySelector('#btn-m-music')?.addEventListener('click', () => {
      this.callbacks.onMusicToggle();
    });
    this.root.querySelector('#btn-m-mute')?.addEventListener('click', () => {
      this.callbacks.onMuteToggle();
    });
  }

  private renderGameOver(): void {
    const st = this.controller.state;
    const score = this.controller.getCurrentScore();
    const titleKey =
      st.finishedReason === 'race_complete'
        ? 'gameover.race_complete'
        : st.finishedReason === 'bankruptcy_fleet'
          ? 'gameover.bankruptcy_fleet'
          : 'gameover.bankruptcy_cash';

    const rows = [
      ...RIVAL_COMPANIES.map((r) => ({ name: r.name, score: r.baseScore, isPlayer: false })),
      { name: st.companyName, score, isPlayer: true },
    ].sort((a, b) => b.score - a.score);

    const shareText = `PortShip — ${st.companyName} | ${t('hud.score')}: ${formatNumber(score, 0, st.language)} | ${t('hud.day')}: ${Math.floor(st.day)} | ${t('hud.reputation')}: x${st.reputation.toFixed(2)}`;

    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card" style="max-width:560px;">
          <h2>🏆 ${t(titleKey)}</h2>
          <div style="font-size:15px;">
            <strong>${st.companyName}</strong> — ${t('hud.score')}: <strong style="color:var(--crane-orange);font-size:20px;">${formatNumber(score, 0, st.language)}</strong>
          </div>
          <h3>${t('gameover.leaderboard')}</h3>
          <table class="leaderboard-table">
            <thead>
              <tr><th>#</th><th>${t('menu.company_name')}</th><th>${t('hud.score')}</th></tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (r, i) => `
                <tr class="${r.isPlayer ? 'player-row' : ''}">
                  <td>${i + 1}</td>
                  <td>${r.name}</td>
                  <td>${formatNumber(r.score, 0, st.language)}</td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
          <div class="row">
            <button class="btn btn-gold" id="btn-share-score">${t('gameover.share')}</button>
            <button class="btn btn-primary" id="btn-go-new">${t('gameover.new_game')}</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#btn-share-score')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shareText);
        this.showToast(t('gameover.copied'));
      } catch {
        this.showToast(shareText);
      }
    });

    this.root.querySelector('#btn-go-new')?.addEventListener('click', () => {
      this.showNewGameForm = true;
      this.setScreen('main_menu');
    });
  }

  private appendEventChoiceModal(evt: ScheduledVoyageEvent): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card">
        <h2>⚠️ ${t('event.title')} — ${t(`event.${evt.type}.name`)}</h2>
        <p style="font-size:14px;line-height:1.55;">${t(`event.${evt.type}.desc`)}</p>
        <div class="row">
          <button class="btn btn-accent btn-lg" id="btn-evt-manual" style="flex:1;">${t('event.manual_btn')}</button>
          <button class="btn btn-primary btn-lg" id="btn-evt-auto" style="flex:1;">${t('event.auto_btn')}</button>
        </div>
      </div>
    `;
    this.root.appendChild(backdrop);

    backdrop.querySelector('#btn-evt-manual')?.addEventListener('click', () => {
      this.callbacks.onChooseEventManual(evt);
    });
    backdrop.querySelector('#btn-evt-auto')?.addEventListener('click', () => {
      this.callbacks.onChooseEventAuto(evt);
    });
  }

  private appendSettingsModal(): void {
    const st = this.controller.state;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:440px;">
        <h2>⚙️ ${t('settings.title')}</h2>
        <div class="space-between">
          <strong>${t('hud.language')}</strong>
          <div class="row">
            <button class="btn btn-sm ${st.language === 'tr' ? 'btn-active' : ''}" data-set-lang="tr">Türkçe</button>
            <button class="btn btn-sm ${st.language === 'en' ? 'btn-active' : ''}" data-set-lang="en">English</button>
          </div>
        </div>
        <div class="space-between">
          <strong>${t('hud.quality')}</strong>
          <div class="row">
            <button class="btn btn-sm ${st.quality === 'low' ? 'btn-active' : ''}" data-set-q="low">${t('quality.low')}</button>
            <button class="btn btn-sm ${st.quality === 'medium' ? 'btn-active' : ''}" data-set-q="medium">${t('quality.medium')}</button>
            <button class="btn btn-sm ${st.quality === 'high' ? 'btn-active' : ''}" data-set-q="high">${t('quality.high')}</button>
          </div>
        </div>
        <div class="space-between">
          <strong>${t('hud.sound')}</strong>
          <button class="btn btn-sm" id="btn-set-mute">${st.muted ? t('hud.sound.off') : t('hud.sound.on')}</button>
        </div>
        <hr style="border:none;border-top:1px solid var(--ui-border);" />
        <div class="row">
          <button class="btn btn-primary btn-sm" id="btn-export-save">${t('settings.export')}</button>
          <label class="btn btn-sm" style="cursor:pointer;">
            ${t('settings.import')}
            <input type="file" id="inp-import-save" accept=".json,application/json" style="display:none;" />
          </label>
        </div>
        <div class="row" style="justify-content:flex-end;">
          <button class="btn" id="btn-close-settings">${t('settings.close')}</button>
        </div>
      </div>
    `;
    this.root.appendChild(backdrop);

    backdrop.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach((b) => {
      b.addEventListener('click', () => this.controller.setLanguage(b.dataset.setLang as Language));
    });
    backdrop.querySelectorAll<HTMLButtonElement>('[data-set-q]').forEach((b) => {
      b.addEventListener('click', () => {
        const q = b.dataset.setQ as QualityLevel;
        this.controller.setQuality(q);
        this.callbacks.onQualityChange(q);
      });
    });
    backdrop.querySelector('#btn-set-mute')?.addEventListener('click', () => {
      this.callbacks.onMuteToggle();
    });
    backdrop.querySelector('#btn-export-save')?.addEventListener('click', () => {
      const json = this.controller.exportSaveJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `portship-save-day${Math.floor(this.controller.state.day)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    backdrop.querySelector<HTMLInputElement>('#inp-import-save')?.addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && this.controller.importSaveJson(reader.result)) {
          this.showSettingsModal = false;
          this.setScreen('map');
          this.showToast(t('toast.saved'));
        }
      };
      reader.readAsText(file);
    });
    backdrop.querySelector('#btn-close-settings')?.addEventListener('click', () => {
      this.showSettingsModal = false;
      this.render();
    });
  }

  private appendPauseModal(): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:360px;">
        <h2>⏸ ${t('settings.pause_title')}</h2>
        <button class="btn btn-primary" id="btn-pause-resume">${t('settings.resume')}</button>
        <button class="btn" id="btn-pause-settings">${t('nav.settings')}</button>
        <button class="btn" id="btn-pause-menu">${t('nav.menu')}</button>
      </div>
    `;
    this.root.appendChild(backdrop);

    backdrop.querySelector('#btn-pause-resume')?.addEventListener('click', () => {
      this.showPauseModal = false;
      this.render();
    });
    backdrop.querySelector('#btn-pause-settings')?.addEventListener('click', () => {
      this.showPauseModal = false;
      this.showSettingsModal = true;
      this.render();
    });
    backdrop.querySelector('#btn-pause-menu')?.addEventListener('click', () => {
      this.showPauseModal = false;
      this.setScreen('main_menu');
    });
  }

  private bindManagementEvents(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((b) => {
      b.addEventListener('click', () => {
        this.setScreen(b.dataset.nav as ScreenId);
      });
    });

    this.root.querySelector('#btn-skip-tut')?.addEventListener('click', () => {
      this.controller.skipTutorial();
    });
    this.root.querySelector('#btn-music-top')?.addEventListener('click', () => {
      this.callbacks.onMusicToggle();
    });
    this.root.querySelector('#btn-mute-top')?.addEventListener('click', () => {
      this.callbacks.onMuteToggle();
    });
    this.root.querySelector('#btn-settings-top')?.addEventListener('click', () => {
      this.showSettingsModal = true;
      this.render();
    });
    this.root.querySelector('#btn-main-menu-top')?.addEventListener('click', () => {
      this.setScreen('main_menu');
    });

    // Map buttons
    this.root.querySelector('#btn-map-go-office')?.addEventListener('click', () => this.setScreen('port_office'));
    this.root.querySelector('#btn-map-go-broker')?.addEventListener('click', () => this.setScreen('broker'));
    this.root.querySelector('#btn-office-go-broker')?.addEventListener('click', () => this.setScreen('broker'));
    this.root.querySelector('#btn-resume-maneuver')?.addEventListener('click', () => {
      this.setScreen('maneuver');
      this.callbacks.onStartManeuver();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-vspeed]').forEach((b) => {
      b.addEventListener('click', () => {
        this.voyageSpeedMult = Number(b.dataset.vspeed) || 1;
        this.callbacks.onVoyageSpeedChange(this.voyageSpeedMult);
        this.render();
      });
    });

    // Port Office events
    this.root.querySelector('#btn-refresh-offers')?.addEventListener('click', () => {
      this.controller.ensurePortOffersForActiveShip(true);
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-accept-offer]').forEach((b) => {
      b.addEventListener('click', () => {
        this.controller.acceptCargo(b.dataset.acceptOffer!);
      });
    });
    this.root.querySelector('#btn-unload-cargo')?.addEventListener('click', () => {
      this.controller.cancelCargo();
    });
    this.root.querySelector('#btn-fuel-100')?.addEventListener('click', () => {
      this.controller.buyFuel(100);
    });
    this.root.querySelector('#btn-fuel-full')?.addEventListener('click', () => {
      const ship = this.controller.getActiveShip();
      if (ship) {
        this.controller.buyFuel(SHIP_SPECS[ship.shipClass].fuelCapacityTons - ship.fuelTons);
      }
    });
    this.root.querySelector('#btn-rep-10')?.addEventListener('click', () => {
      this.controller.repairShip(0.1);
    });
    this.root.querySelector('#btn-rep-full')?.addEventListener('click', () => {
      this.controller.repairShip(1);
    });
    this.root.querySelector<HTMLSelectElement>('#sel-ballast-dest')?.addEventListener('change', (e) => {
      this.selectedBallastDest = (e.target as HTMLSelectElement).value;
      this.render();
    });
    this.root.querySelector<HTMLInputElement>('#rng-cruise-speed')?.addEventListener('input', (e) => {
      this.selectedCruiseSpeed = Number((e.target as HTMLInputElement).value);
      this.render();
    });

    const handleDepart = (useTug: boolean) => {
      const ship = this.controller.getActiveShip();
      if (!ship) return;
      const destId = ship.cargo?.destinationPortId ?? this.selectedBallastDest;
      if (!destId) return;
      const spd = this.selectedCruiseSpeed ?? SHIP_SPECS[ship.shipClass].designSpeedKnots;
      const res = this.controller.beginDeparture(destId, spd, useTug);
      if (res.ok) {
        this.selectedCruiseSpeed = null;
        this.selectedBallastDest = '';
        if (res.launchManeuver) {
          this.setScreen('maneuver');
          this.callbacks.onStartManeuver();
        } else {
          this.setScreen('map');
        }
      }
    };
    this.root.querySelector('#btn-depart-manual')?.addEventListener('click', () => handleDepart(false));
    this.root.querySelector('#btn-depart-tug')?.addEventListener('click', () => handleDepart(true));

    // Broker events
    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-cash]').forEach((b) => {
      b.addEventListener('click', () => this.controller.buyShip(b.dataset.buyCash as ShipClassId, false));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-loan]').forEach((b) => {
      b.addEventListener('click', () => this.controller.buyShip(b.dataset.buyLoan as ShipClassId, true));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-select-ship]').forEach((b) => {
      b.addEventListener('click', () => this.controller.setActiveShip(b.dataset.selectShip!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-toggle-ins]').forEach((b) => {
      b.addEventListener('click', () => this.controller.toggleInsurance(b.dataset.toggleIns!));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-sell-ship]').forEach((b) => {
      b.addEventListener('click', () => this.controller.sellShip(b.dataset.sellShip!));
    });

    // Bank events
    this.root.querySelectorAll<HTMLButtonElement>('[data-borrow]').forEach((b) => {
      b.addEventListener('click', () => this.controller.borrowLoan(Number(b.dataset.borrow)));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-repay]').forEach((b) => {
      b.addEventListener('click', () => this.controller.repayLoan(Number(b.dataset.repay)));
    });
    this.root.querySelector('#btn-repay-all')?.addEventListener('click', () => {
      this.controller.repayLoan(this.controller.state.loan);
    });
  }
}
