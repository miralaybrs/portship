import * as THREE from 'three/webgpu';
import { BALANCE, PALETTE } from '../data/balance';
import type { ScheduledVoyageEvent, VoyageEventType } from '../core/gameState';
import { SeededRng, hashString } from '../core/rng';
import type { ShipPhysicsState } from '../ship/shipPhysics';
import { applyCollisionBounce } from '../ship/shipPhysics';
import { t } from '../i18n/i18n';

export interface EventMinigameController {
  type: VoyageEventType;
  uses3D: boolean;
  waveScale: number;
  storminess: number;
  step: (dt: number, ship: ShipPhysicsState) => void;
  dispose: () => void;
}

interface Obstacle {
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Object3D;
}

interface Gate {
  x: number;
  z: number;
  halfWidth: number;
  passed: boolean;
}

/**
 * Runs one of the 5 manual sea event mini-games:
 * - storm: stay within ±25° of target heading in heavy waves for 60s
 * - iceberg: navigate past drifting icebergs to z >= 120 without > 2 hits
 * - castaway: approach life raft within 12m at low speed (< 3.5 kn)
 * - reef: pass through 4 buoy gates between reefs without > 2 hits
 * - engine_failure: HTML timing bar mini-game (3 hits in green zone before 3 misses)
 * Aborting mid-scene always counts as failure per spec.
 */
export function startEventMinigame(
  evt: ScheduledVoyageEvent,
  scene: THREE.Scene,
  uiRoot: HTMLElement,
  ship: ShipPhysicsState,
  onComplete: (succeeded: boolean) => void,
): EventMinigameController {
  const rng = new SeededRng(hashString(evt.id));
  let finished = false;

  const finish = (succeeded: boolean) => {
    if (finished) return;
    finished = true;
    dispose();
    onComplete(succeeded);
  };

  // --- 5. Engine Failure: Timing Bar Mini-Game ---
  if (evt.type === 'engine_failure') {
    let needle = 0.1;
    let dir = 1;
    let hits = 0;
    let misses = 0;
    const zoneStart = 0.38;
    const zoneEnd = 0.62;

    uiRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card" style="max-width:480px;">
          <h2>🔧 ${t('event.engine_failure.name')}</h2>
          <p style="font-size:14px;">${t('minigame.engine.instruction')}</p>
          <div class="timing-track">
            <div class="timing-zone" style="left:${zoneStart * 100}%;width:${(zoneEnd - zoneStart) * 100}%;"></div>
            <div class="timing-needle" id="eng-needle" style="left:10%;"></div>
          </div>
          <div class="space-between" style="font-size:14px;">
            <span>Başarılı: <strong id="eng-hits">0 / 3</strong></span>
            <span>Hata: <strong id="eng-misses">0 / 3</strong></span>
          </div>
          <div class="row">
            <button class="btn btn-accent btn-lg" id="btn-eng-hit" style="flex:1;">${t('minigame.engine.hit')}</button>
            <button class="btn btn-sm" id="btn-eng-abort">${t('minigame.abort')}</button>
          </div>
        </div>
      </div>
    `;

    const needleEl = uiRoot.querySelector<HTMLElement>('#eng-needle');
    const hitsEl = uiRoot.querySelector<HTMLElement>('#eng-hits');
    const missesEl = uiRoot.querySelector<HTMLElement>('#eng-misses');

    const tryHit = () => {
      if (finished) return;
      if (needle >= zoneStart && needle <= zoneEnd) {
        hits += 1;
        if (hitsEl) hitsEl.textContent = `${hits} / 3`;
        if (hits >= 3) finish(true);
      } else {
        misses += 1;
        if (missesEl) missesEl.textContent = `${misses} / 3`;
        if (misses >= 3) finish(false);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        tryHit();
      }
    };
    window.addEventListener('keydown', onKey);
    uiRoot.querySelector('#btn-eng-hit')?.addEventListener('click', tryHit);
    uiRoot.querySelector('#btn-eng-abort')?.addEventListener('click', () => finish(false));

    const dispose = () => {
      window.removeEventListener('keydown', onKey);
    };

    return {
      type: evt.type,
      uses3D: false,
      waveScale: BALANCE.waves.calmScale,
      storminess: 0,
      step: (dt) => {
        if (finished) return;
        const speed = 1.15 + hits * 0.22;
        needle += dir * speed * dt;
        if (needle >= 0.96) {
          needle = 0.96;
          dir = -1;
        } else if (needle <= 0.04) {
          needle = 0.04;
          dir = 1;
        }
        if (needleEl) needleEl.style.left = `${(needle * 100).toFixed(1)}%`;
      },
      dispose,
    };
  }

  // --- 3D Sea Event Scenes (storm, iceberg, castaway, reef) ---
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const obstacles: Obstacle[] = [];
  const gates: Gate[] = [];
  let raftPos = { x: 0, z: 68 };

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Reset ship at origin facing +Z
  ship.x = 0;
  ship.z = 0;
  ship.heading = 0;
  ship.vx = 0;
  ship.vz = 0;
  ship.angularVel = 0;
  ship.throttle = 0.4;
  ship.rudder = 0;

  let elapsed = 0;
  let offCourseSec = 0;
  let hits = 0;
  let hitCooldown = 0;
  const targetDuration = evt.type === 'storm' ? BALANCE.voyage.stormDurationSec : 90;

  if (evt.type === 'iceberg') {
    const iceMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#E8F4F8', roughness: 0.35, flatShading: true }),
    );
    const iceGeo = trackGeo(new THREE.DodecahedronGeometry(6.5, 0));
    for (let i = 0; i < 10; i++) {
      const ix = rng.range(-36, 36);
      const iz = 28 + i * 11 + rng.range(-3, 3);
      if (Math.abs(ix) < 8 && iz < 45) continue;
      const sc = rng.range(0.7, 1.35);
      const m = new THREE.Mesh(iceGeo, iceMat);
      m.position.set(ix, 1.8 * sc, iz);
      m.scale.set(sc, sc * 0.85, sc);
      m.rotation.set(rng.range(0, 1), rng.range(0, 3), 0);
      group.add(m);
      obstacles.push({ x: ix, z: iz, radius: 5.5 * sc, mesh: m });
    }
    // Finish line buoys at z = 140
    const finishMat = trackMat(new THREE.MeshBasicMaterial({ color: '#2ECC71', transparent: true, opacity: 0.5 }));
    const finishLine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(84, 0.3, 1.2)), finishMat);
    finishLine.position.set(0, 0.6, 140);
    group.add(finishLine);
  } else if (evt.type === 'castaway') {
    raftPos = { x: rng.range(-18, 18), z: 65 };
    const raftMat = trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.craneOrange, flatShading: true }));
    const raft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 2.6, 0.9, 6)), raftMat);
    raft.position.set(raftPos.x, 0.5, raftPos.z);
    group.add(raft);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#2ECC71', transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    const ring = new THREE.Mesh(trackGeo(new THREE.RingGeometry(10.5, 12.0, 24)), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(raftPos.x, 0.4, raftPos.z);
    group.add(ring);
  } else if (evt.type === 'reef') {
    const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: '#8A7B6A', flatShading: true }));
    const redMat = trackMat(new THREE.MeshStandardMaterial({ color: '#E74C3C', flatShading: true }));
    const greenMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2ECC71', flatShading: true }));
    const buoyGeo = trackGeo(new THREE.ConeGeometry(1.4, 4.0, 6));
    const rockGeo = trackGeo(new THREE.DodecahedronGeometry(5.5, 0));

    const gateXs = [0, 14, -12, 6];
    for (let i = 0; i < gateXs.length; i++) {
      const gx = gateXs[i];
      const gz = 34 + i * 28;
      gates.push({ x: gx, z: gz, halfWidth: 12, passed: false });

      const lb = new THREE.Mesh(buoyGeo, redMat);
      lb.position.set(gx - 12, 1.5, gz);
      const rb = new THREE.Mesh(buoyGeo, greenMat);
      rb.position.set(gx + 12, 1.5, gz);
      group.add(lb, rb);

      // Reef rocks outside the channel
      const r1 = new THREE.Mesh(rockGeo, rockMat);
      r1.position.set(gx - 22, 0.8, gz);
      const r2 = new THREE.Mesh(rockGeo, rockMat);
      r2.position.set(gx + 22, 0.8, gz);
      group.add(r1, r2);
      obstacles.push({ x: gx - 22, z: gz, radius: 5.5, mesh: r1 });
      obstacles.push({ x: gx + 22, z: gz, radius: 5.5, mesh: r2 });
    }
  }

  scene.add(group);

  uiRoot.innerHTML = `
    <div class="hud-panel hud-top-left" style="min-width:290px;">
      <strong style="color:var(--ship-hull);font-size:15px;">⚠️ ${t(`event.${evt.type}.name`)}</strong>
      <div style="font-size:13px;" id="evt-status">--</div>
      <div class="row" style="font-size:12px;">
        <span>${t('maneuver.timer')}: <strong id="evt-timer">${targetDuration} s</strong></span>
        <span>·</span>
        <span>${t('hud.speed')}: <strong id="evt-spd">0.0 kn</strong></span>
      </div>
    </div>
    <div class="hud-panel hud-top-right">
      <button class="btn btn-accent btn-sm" id="btn-evt-abort">${t('minigame.abort')}</button>
    </div>
    <div class="hud-panel hud-bottom-right">
      ${t('maneuver.controls_hint')}
    </div>
  `;

  const statusEl = uiRoot.querySelector('#evt-status');
  const timerEl = uiRoot.querySelector('#evt-timer');
  const spdEl = uiRoot.querySelector('#evt-spd');
  uiRoot.querySelector('#btn-evt-abort')?.addEventListener('click', () => finish(false));

  const dispose = () => {
    scene.remove(group);
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return {
    type: evt.type,
    uses3D: true,
    waveScale: evt.type === 'storm' ? BALANCE.waves.stormScale : 1.15,
    storminess: evt.type === 'storm' ? 0.92 : 0.15,
    step: (dt, s) => {
      if (finished) return;
      elapsed += dt;
      if (hitCooldown > 0) hitCooldown = Math.max(0, hitCooldown - dt);

      if (timerEl) timerEl.textContent = `${Math.max(0, Math.ceil(targetDuration - elapsed))} s`;
      if (spdEl) spdEl.textContent = `${s.speedKnots.toFixed(1)} kn`;

      // Obstacle collisions
      for (const ob of obstacles) {
        const dx = s.x - ob.x;
        const dz = s.z - ob.z;
        const minD = ob.radius + 3.2;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq) || 0.01;
          applyCollisionBounce(s, dx / d, dz / d, minD - d + 0.1);
          if (hitCooldown <= 0) {
            hits += 1;
            hitCooldown = 1.0;
            if (hits >= 3) {
              finish(false);
              return;
            }
          }
        }
      }

      if (evt.type === 'storm') {
        // Random storm wave torque pushes ship off course
        s.angularVel += Math.sin(elapsed * 1.3) * 0.22 * dt;
        const normH = ((s.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        const degOff = Math.abs((normH * 180) / Math.PI);
        if (degOff > 28) offCourseSec += dt;
        if (statusEl) {
          statusEl.textContent = `Rota sapması: ${degOff.toFixed(0)}° (Limit ±28°) · İhlal: ${offCourseSec.toFixed(1)}/12 s`;
        }
        if (offCourseSec >= 12) finish(false);
        else if (elapsed >= targetDuration) finish(true);
      } else if (evt.type === 'iceberg') {
        const rem = Math.max(0, Math.round(140 - s.z));
        if (statusEl) statusEl.textContent = `Çıkışa mesafe: ${rem} m · Çarpma: ${hits}/3`;
        if (s.z >= 140) finish(true);
        else if (elapsed >= targetDuration) finish(false);
      } else if (evt.type === 'castaway') {
        const dist = Math.hypot(s.x - raftPos.x, s.z - raftPos.z);
        if (statusEl) {
          statusEl.textContent = `Sal mesafesi: ${dist.toFixed(0)} m (Kurtarma için <12 m ve <3.5 kn)`;
        }
        if (dist <= 12 && s.speedKnots < 3.5) finish(true);
        else if (elapsed >= targetDuration) finish(false);
      } else if (evt.type === 'reef') {
        let passedCount = 0;
        for (const g of gates) {
          if (!g.passed && s.z >= g.z && Math.abs(s.x - g.x) <= g.halfWidth) {
            g.passed = true;
          }
          if (g.passed) passedCount += 1;
        }
        if (statusEl) statusEl.textContent = `Şamandıra kapıları: ${passedCount}/${gates.length} · Çarpma: ${hits}/3`;
        if (passedCount >= gates.length) finish(true);
        else if (elapsed >= targetDuration) finish(false);
      }
    },
    dispose,
  };
}
