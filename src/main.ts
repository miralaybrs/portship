import './ui/styles.css';
import * as THREE from 'three/webgpu';
import { BALANCE, type QualityLevel } from './data/balance';
import { GameLoop } from './core/loop';
import { GameController } from './core/gameController';
import { SoundManager } from './core/audio';
import type { ScheduledVoyageEvent, ScreenId } from './core/gameState';
import { createRenderer } from './world/renderer';
import { createSky } from './world/sky';
import { createOcean } from './world/ocean';
import { CameraController } from './world/cameraController';
import { createPortScene, type PortSceneData } from './world/portScene';
import { ManeuverSession, type ManeuverResult } from './world/maneuverManager';
import { computeManualOutcome } from './voyage/events';
import { startEventMinigame, type EventMinigameController } from './voyage/eventScene';
import { createShipModel, type ShipVisual } from './ship/shipModel';
import { createShipPhysicsState, getShipSpec, stepShipPhysics, type ShipPhysicsState } from './ship/shipPhysics';
import { ShipControls } from './ship/shipControls';
import { AppUI } from './ui/appUi';
import { formatMoney, setLanguage, t } from './i18n/i18n';

async function bootstrap(): Promise<void> {
  const canvasRoot = document.getElementById('canvas-root')!;
  const uiRoot = document.getElementById('ui-root')!;

  const controller = new GameController();
  setLanguage(controller.state.language);

  const sound = new SoundManager(controller.state.muted);
  const rendererCtx = await createRenderer(canvasRoot, controller.state.quality);

  const scene = new THREE.Scene();
  const sky = createSky(scene);
  const ocean = createOcean(scene, sky.sunDirection, controller.state.quality);

  let portScene: PortSceneData | null = createPortScene(scene, 'istanbul');
  let shipState: ShipPhysicsState = createShipPhysicsState('standard', -8, 22, 0.3, 0.65);
  let shipVisual: ShipVisual = createShipModel('standard');
  shipVisual.setCargoRatio(0.65);
  scene.add(shipVisual.group);

  const cameraCtrl = new CameraController(
    rendererCtx.renderer.domElement,
    window.innerWidth / Math.max(1, window.innerHeight),
  );
  const controls = new ShipControls();

  let waveTime = 0;
  let voyageSpeedMult = 1;
  let maneuverSession: ManeuverSession | null = null;
  let maneuverResultShown = false;
  let activeMinigame: EventMinigameController | null = null;
  let mapUpdateAccum = 0;

  const rebuildShipVisual = (shipClass: ShipPhysicsState['shipClass'], cargoRatio: number) => {
    scene.remove(shipVisual.group);
    shipVisual.dispose();
    shipVisual = createShipModel(shipClass);
    shipVisual.setCargoRatio(cargoRatio);
    scene.add(shipVisual.group);
  };

  const rebuildPort = (portId: string) => {
    if (portScene) portScene.dispose();
    portScene = createPortScene(scene, portId);
  };

  const startManeuverFromState = () => {
    const pm = controller.state.pendingManeuver;
    const ship = controller.getActiveShip();
    if (!pm || !ship) return;

    rebuildPort(pm.portId);
    portScene!.group.visible = true;
    const cargoRatio = ship.cargo ? Math.min(1, ship.cargo.tons / getShipSpec(shipState).capacityTons) : 0;
    shipState = createShipPhysicsState(ship.shipClass, 0, 0, 0, cargoRatio);
    rebuildShipVisual(ship.shipClass, cargoRatio);

    const spawn = pm.mode === 'docking' ? portScene!.dockingSpawn : portScene!.departureSpawn;
    shipState.x = spawn.x;
    shipState.z = spawn.z;
    shipState.heading = spawn.heading;
    portScene!.setModeVisuals(pm.mode);
    sky.setStorminess(pm.isStorm ? 0.85 : 0);
    sound.setInHarbor(true);

    maneuverSession = new ManeuverSession(pm.mode, pm.isStorm);
    maneuverResultShown = false;
    cameraCtrl.resetToShip(shipState.heading);
    controls.setEnabled(true);
  };

  const showManeuverResultModal = (res: ManeuverResult) => {
    controls.setEnabled(false);
    const starsStr = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    const msg = res.usedTugboat
      ? res.tugboatAutoCalled
        ? t('maneuver.auto_tug')
        : t('maneuver.manual_tug')
      : t('maneuver.manual_ok');

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:420px;">
        <h2>${t('maneuver.complete')}</h2>
        <div style="font-size:26px;color:var(--bridge-yellow);">${starsStr}</div>
        <p style="font-size:14px;">${msg}</p>
        <div style="font-size:13px;line-height:1.6;">
          <div>${t('maneuver.timer')}: <strong>${res.elapsedSec.toFixed(1)} / ${res.timeLimitSec} s</strong></div>
          <div>${t('maneuver.damage')}: <strong>${Math.round(res.damageTaken * 100)}%</strong></div>
          ${res.tugboatCost > 0 ? `<div>${t('maneuver.tugboat')}: <strong>${formatMoney(res.tugboatCost, controller.state.language)}</strong></div>` : ''}
        </div>
        <button class="btn btn-primary" id="btn-m-continue">${t('maneuver.continue')}</button>
      </div>
    `;
    uiRoot.appendChild(backdrop);
    backdrop.querySelector('#btn-m-continue')?.addEventListener('click', () => {
      backdrop.remove();
      const modeWas = res.mode;
      controller.completeManeuver(res);
      maneuverSession = null;
      sky.setStorminess(0);
      sound.setInHarbor(false);
      if (controller.state.finishedReason) {
        ui.setScreen('game_over');
      } else if (modeWas === 'departure') {
        ui.setScreen('map');
      } else {
        ui.setScreen('port_office');
      }
    });
  };

  const applyEventOutcomeAndReturn = (
    evt: ScheduledVoyageEvent,
    manual: boolean,
    manualSucceeded = false,
  ) => {
    const out = manual ? computeManualOutcome(evt.type, manualSucceeded) : evt.autoOutcome;
    controller.resolveActiveEvent(out);
    sky.setStorminess(0);
    if (portScene) portScene.group.visible = true;
    activeMinigame = null;

    ui.setScreen(controller.state.finishedReason ? 'game_over' : 'map');
    ui.showToast(
      t(out.summaryKey, {
        days: out.delayDays,
        dmg: Math.round(out.damageFraction * 100),
        rep: out.reputationDelta.toFixed(2),
      }),
    );
  };

  const ui = new AppUI(uiRoot, controller, {
    onScreenChange: (scr: ScreenId) => {
      const in3D = scr === 'maneuver' || (scr === 'event_minigame' && Boolean(activeMinigame?.uses3D));
      controls.setEnabled(in3D);
      sound.setInHarbor(scr === 'maneuver');
    },
    onStartManeuver: () => {
      startManeuverFromState();
    },
    onQualityChange: (q: QualityLevel) => {
      rendererCtx.applyQuality(q);
      ocean.setQuality(q);
    },
    onMuteToggle: () => {
      const next = !controller.state.muted;
      controller.setMuted(next);
      sound.setMuted(next);
    },
    onMusicToggle: () => {
      const next = !sound.isMusicEnabled();
      sound.setMusicEnabled(next);
      ui.setMusicEnabled(next);
    },
    onVoyageSpeedChange: (m: number) => {
      voyageSpeedMult = m;
    },
    onChooseEventManual: (evt: ScheduledVoyageEvent) => {
      const ship = controller.getActiveShip();
      if (!ship) return;
      if (portScene) portScene.group.visible = false;
      shipState = createShipPhysicsState(ship.shipClass, 0, 0, 0, ship.cargo ? 0.7 : 0);
      rebuildShipVisual(ship.shipClass, ship.cargo ? 0.7 : 0);

      ui.setScreen('event_minigame');
      activeMinigame = startEventMinigame(evt, scene, uiRoot, shipState, (succeeded) => {
        applyEventOutcomeAndReturn(evt, true, succeeded);
      });
      sky.setStorminess(activeMinigame.storminess);
      cameraCtrl.resetToShip(shipState.heading);
      controls.setEnabled(activeMinigame.uses3D);
    },
    onChooseEventAuto: (evt: ScheduledVoyageEvent) => {
      applyEventOutcomeAndReturn(evt, false);
    },
    onCallTugboatInManeuver: () => {
      if (maneuverSession && !maneuverSession.isFinished()) {
        const res = maneuverSession.callTugboat(false);
        maneuverResultShown = true;
        showManeuverResultModal(res);
      }
    },
    onCycleCamera: () => {
      cameraCtrl.cycleMode();
    },
    onHorn: () => {
      sound.playHorn();
    },
  });

  ui.setBackendName(rendererCtx.backendName);
  controller.subscribe(() => {
    if (ui.getScreen() !== 'event_minigame') {
      ui.render();
    }
  });
  ui.render();

  const camLabels = () => ({
    isometric: t('cam.isometric'),
    topdown: t('cam.topdown'),
    chase: t('cam.chase'),
  });

  controls.setActions({
    onCycleCamera: () => cameraCtrl.cycleMode(),
    onResetCamera: () => cameraCtrl.resetToShip(shipState.heading),
    onTogglePause: () => ui.togglePauseModal(),
    onHorn: () => sound.playHorn(),
  });

  const loop = new GameLoop({
    fixedUpdate: (dt) => {
      if (ui.isPauseModalOpen()) {
        sound.updateEngine(false, 0, 0);
        return;
      }
      waveTime += dt;

      const scr = ui.getScreen();
      if (scr === 'maneuver' && maneuverSession && portScene) {
        const ampScale = maneuverSession.isStorm
          ? BALANCE.waves.stormScale
          : BALANCE.waves.calmScale;
        if (!maneuverSession.isFinished()) {
          stepShipPhysics(shipState, controls.getInput(), dt, waveTime, ampScale);
          const st = maneuverSession.step(
            dt,
            shipState,
            portScene.colliders,
            portScene.berth,
            portScene.departureGate,
          );
          if (st.justCollided) sound.playCollision();
          sound.updateEngine(true, Math.abs(shipState.throttle), shipState.speedKnots);

          portScene.setBerthHighlight(st.inBerthZone && st.angleOk && st.speedOk, st.holdProgress);
          ui.updateManeuverHud({
            fps: loop.getFps(),
            remainingSec: st.remainingSec,
            damagePct: Math.round(st.damageTaken * 100),
            mode: st.mode,
            inBerthZone: st.inBerthZone,
            angleDiffDeg: st.angleDiffDeg,
            angleOk: st.angleOk,
            speedOk: st.speedOk,
            distanceToGoal: st.distanceToGoal,
            speedKnots: shipState.speedKnots,
            throttlePct: Math.round(shipState.throttle * 100),
            rudderDeg: Math.round(-shipState.rudder * 35),
            camLabel: camLabels()[cameraCtrl.getMode()],
          });

          if (maneuverSession.isFinished() && !maneuverResultShown) {
            maneuverResultShown = true;
            showManeuverResultModal(maneuverSession.getResult()!);
          }
        }
      } else if (scr === 'event_minigame' && activeMinigame) {
        if (activeMinigame.uses3D) {
          stepShipPhysics(shipState, controls.getInput(), dt, waveTime, activeMinigame.waveScale);
          sound.updateEngine(true, Math.abs(shipState.throttle), shipState.speedKnots);
        } else {
          sound.updateEngine(false, 0, 0);
        }
        activeMinigame.step(dt, shipState);
      } else {
        sound.updateEngine(false, 0, 0);
        stepShipPhysics(shipState, { throttleInput: 0, steerInput: 0 }, dt, waveTime, BALANCE.waves.calmScale);
      }

      // Advance world map voyage
      if (scr === 'map' && controller.state.activeVoyage && !controller.state.activeVoyage.activeEventId) {
        const daysPerSec = voyageSpeedMult / BALANCE.voyage.secondsPerGameDay;
        const { arrivedAtPort } = controller.stepVoyage(dt * daysPerSec);
        mapUpdateAccum += dt;
        if (mapUpdateAccum >= 0.15) {
          mapUpdateAccum = 0;
          ui.updateVoyageMapLive();
        }
        if (arrivedAtPort) {
          ui.setScreen('maneuver');
          startManeuverFromState();
        }
      }
    },
    render: (dt) => {
      const spec = getShipSpec(shipState);
      const ampScale = activeMinigame
        ? activeMinigame.waveScale
        : maneuverSession && maneuverSession.isStorm
          ? BALANCE.waves.stormScale
          : BALANCE.waves.calmScale;

      shipVisual.group.position.set(shipState.x, shipState.y, shipState.z);
      shipVisual.group.rotation.order = 'YXZ';
      shipVisual.group.rotation.set(shipState.pitch, shipState.heading, shipState.roll);

      sky.updateCenter(shipState.x, shipState.z);
      ocean.update(
        waveTime,
        ui.isPauseModalOpen() ? 0 : dt,
        {
          x: shipState.x,
          z: shipState.z,
          heading: shipState.heading,
          halfLength: spec.length * 0.5,
          halfBeam: spec.beam * 0.5,
          speed: shipState.forwardSpeed,
        },
        ampScale,
        activeMinigame ? [] : (portScene?.shallowZones ?? []),
      );

      cameraCtrl.update(
        dt,
        shipState.x,
        shipState.y,
        shipState.z,
        shipState.heading,
        waveTime,
        ampScale,
      );

      rendererCtx.renderer.render(scene, cameraCtrl.camera);
    },
  });

  window.addEventListener('resize', () => {
    rendererCtx.resize(window.innerWidth, window.innerHeight);
    cameraCtrl.resize(window.innerWidth, window.innerHeight);
  });

  loop.start();
}

bootstrap().catch((err) => console.error('PortShip error:', err));
