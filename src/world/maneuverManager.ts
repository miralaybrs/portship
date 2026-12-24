import { BALANCE } from '../data/balance';
import { SHIP_SPECS } from '../data/ships';
import { applyCollisionBounce, type ShipPhysicsState } from '../ship/shipPhysics';
import type { BerthZone, ColliderBox, DepartureGate } from './portScene';

export type ManeuverMode = 'docking' | 'departure';

export interface ManeuverResult {
  mode: ManeuverMode;
  success: boolean;
  usedTugboat: boolean;
  tugboatAutoCalled: boolean;
  tugboatCost: number;
  elapsedSec: number;
  timeLimitSec: number;
  damageTaken: number; // 0..1 fraction of hull condition lost
  collisions: number;
  stars: 1 | 2 | 3;
}

export interface ManeuverLiveStatus {
  mode: ManeuverMode;
  remainingSec: number;
  timeLimitSec: number;
  damageTaken: number;
  collisions: number;
  inBerthZone: boolean;
  angleDiffDeg: number;
  angleOk: boolean;
  speedOk: boolean;
  holdProgress: number; // 0..1
  distanceToGoal: number;
  justCollided: boolean;
}

export class ManeuverSession {
  readonly mode: ManeuverMode;
  readonly timeLimitSec: number;
  readonly isStorm: boolean;

  private elapsedSec = 0;
  private damageTaken = 0;
  private collisions = 0;
  private collisionCooldown = 0;
  private holdTimer = 0;
  private finished = false;
  private result: ManeuverResult | null = null;

  constructor(mode: ManeuverMode, isStorm = false) {
    this.mode = mode;
    this.isStorm = isStorm;
    this.timeLimitSec =
      mode === 'docking'
        ? BALANCE.maneuver.dockingTimeLimitSec
        : BALANCE.maneuver.departureTimeLimitSec;
  }

  getTugboatCost(): number {
    return (
      BALANCE.economy.tugboatFee *
      (this.isStorm ? BALANCE.economy.tugboatStormMultiplier : 1)
    );
  }

  isFinished(): boolean {
    return this.finished;
  }

  getResult(): ManeuverResult | null {
    return this.result;
  }

  callTugboat(autoCalled = false): ManeuverResult {
    if (this.result) return this.result;
    this.finished = true;
    this.result = {
      mode: this.mode,
      success: true,
      usedTugboat: true,
      tugboatAutoCalled: autoCalled,
      tugboatCost: this.getTugboatCost(),
      elapsedSec: this.elapsedSec,
      timeLimitSec: this.timeLimitSec,
      damageTaken: this.damageTaken,
      collisions: this.collisions,
      stars: 1,
    };
    return this.result;
  }

  step(
    dt: number,
    ship: ShipPhysicsState,
    colliders: readonly ColliderBox[],
    berth: BerthZone,
    departureGate: DepartureGate,
  ): ManeuverLiveStatus {
    let justCollided = false;

    if (!this.finished) {
      this.elapsedSec += dt;
      if (this.collisionCooldown > 0) {
        this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
      }

      // Check hull collisions using 3 circles along ship centerline (bow, mid, stern)
      const spec = SHIP_SPECS[ship.shipClass];
      const radius = spec.beam * 0.48;
      const fwdX = Math.sin(ship.heading);
      const fwdZ = Math.cos(ship.heading);
      const offsets = [-spec.length * 0.34, 0, spec.length * 0.34];

      for (const box of colliders) {
        for (const off of offsets) {
          const cx = ship.x + fwdX * off;
          const cz = ship.z + fwdZ * off;
          const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
          const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
          const dx = cx - closestX;
          const dz = cz - closestZ;
          const distSq = dx * dx + dz * dz;

          if (distSq < radius * radius) {
            const dist = Math.sqrt(distSq);
            let nx = 0;
            let nz = 0;
            if (dist > 0.0001) {
              nx = dx / dist;
              nz = dz / dist;
            } else {
              // Inside box fallback: push out along nearest axis
              const dl = Math.abs(cx - box.minX);
              const dr = Math.abs(box.maxX - cx);
              const dtz = Math.abs(cz - box.minZ);
              const dbz = Math.abs(box.maxZ - cz);
              const m = Math.min(dl, dr, dtz, dbz);
              if (m === dl) nx = -1;
              else if (m === dr) nx = 1;
              else if (m === dtz) nz = -1;
              else nz = 1;
            }
            const penetration = radius - dist + 0.05;
            const impactSpeed = applyCollisionBounce(ship, nx, nz, penetration);

            if (
              impactSpeed >= BALANCE.maneuver.collisionMinSpeed &&
              this.collisionCooldown <= 0
            ) {
              const dmg = Math.min(0.35, impactSpeed * BALANCE.maneuver.collisionDamageScale);
              this.damageTaken = Math.min(1, this.damageTaken + dmg);
              this.collisions += 1;
              this.collisionCooldown = BALANCE.maneuver.collisionCooldownSec;
              justCollided = true;
            }
          }
        }
      }

      // Check timeout -> automatic tugboat call
      if (this.elapsedSec >= this.timeLimitSec) {
        this.callTugboat(true);
      }
    }

    // Evaluate mode-specific criteria
    let inBerthZone = false;
    let angleDiffDeg = 0;
    let angleOk = false;
    let speedOk = false;
    let distanceToGoal = 0;

    if (this.mode === 'docking') {
      const dx = Math.abs(ship.x - berth.x);
      const dz = Math.abs(ship.z - berth.z);
      inBerthZone = dx <= berth.halfWidth && dz <= berth.halfLength;
      distanceToGoal = Math.hypot(ship.x - berth.x, ship.z - berth.z);

      // Parallel to pier (either bow +Z or bow -Z is valid within ±10 deg)
      const normHeading = ((ship.heading % Math.PI) + Math.PI) % Math.PI;
      const diffRad = Math.min(normHeading, Math.PI - normHeading);
      angleDiffDeg = (diffRad * 180) / Math.PI;
      angleOk = angleDiffDeg <= BALANCE.maneuver.dockingMaxAngleDeg;
      speedOk = ship.speedKnots < BALANCE.maneuver.dockingMaxSpeedKnots;

      if (!this.finished) {
        if (inBerthZone && angleOk && speedOk) {
          this.holdTimer += dt;
          if (this.holdTimer >= BALANCE.maneuver.dockingHoldSeconds) {
            this.completeManual();
          }
        } else {
          this.holdTimer = Math.max(0, this.holdTimer - dt * 1.5);
        }
      }
    } else {
      // Departure: cross departure gate Z within gate X bounds
      distanceToGoal = Math.max(0, departureGate.z - ship.z);
      const inGateX = Math.abs(ship.x - departureGate.x) <= departureGate.halfWidth;
      if (!this.finished && ship.z >= departureGate.z && inGateX) {
        this.completeManual();
      }
    }

    return {
      mode: this.mode,
      remainingSec: Math.max(0, this.timeLimitSec - this.elapsedSec),
      timeLimitSec: this.timeLimitSec,
      damageTaken: this.damageTaken,
      collisions: this.collisions,
      inBerthZone,
      angleDiffDeg,
      angleOk,
      speedOk,
      holdProgress: Math.min(1, this.holdTimer / BALANCE.maneuver.dockingHoldSeconds),
      distanceToGoal,
      justCollided,
    };
  }

  private completeManual(): void {
    this.finished = true;
    let stars: 1 | 2 | 3 = 1;
    if (this.collisions === 0 && this.damageTaken === 0) {
      stars = this.elapsedSec < this.timeLimitSec * 0.5 ? 3 : 2;
    }
    this.result = {
      mode: this.mode,
      success: true,
      usedTugboat: false,
      tugboatAutoCalled: false,
      tugboatCost: 0,
      elapsedSec: this.elapsedSec,
      timeLimitSec: this.timeLimitSec,
      damageTaken: this.damageTaken,
      collisions: this.collisions,
      stars,
    };
  }
}
