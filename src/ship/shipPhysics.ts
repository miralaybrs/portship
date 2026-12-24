import { BALANCE } from '../data/balance';
import { SHIP_SPECS, type ShipClassId, type ShipSpec } from '../data/ships';
import { sampleGerstnerWave } from '../world/waves';

export interface ShipControlInput {
  throttleInput: number; // -1 (S), 0, +1 (W)
  steerInput: number; // -1 (D right), 0, +1 (A left)
}

export interface ShipPhysicsState {
  shipClass: ShipClassId;
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = +Z, +PI/2 = +X
  pitch: number; // radians
  roll: number; // radians
  vx: number;
  vz: number;
  vy: number;
  angularVel: number;
  pitchVel: number;
  rollVel: number;
  throttle: number; // -1 .. +1
  rudder: number; // -1 .. +1
  cargoRatio: number; // 0 .. 1
  forwardSpeed: number; // world units/sec along heading
  lateralSpeed: number; // world units/sec sideways
  speedKnots: number;
}

export function createShipPhysicsState(
  shipClass: ShipClassId,
  x = 0,
  z = 0,
  heading = 0,
  cargoRatio = 0.5,
): ShipPhysicsState {
  return {
    shipClass,
    x,
    y: 0,
    z,
    heading,
    pitch: 0,
    roll: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    angularVel: 0,
    pitchVel: 0,
    rollVel: 0,
    throttle: 0,
    rudder: 0,
    cargoRatio,
    forwardSpeed: 0,
    lateralSpeed: 0,
    speedKnots: 0,
  };
}

export function getShipSpec(state: ShipPhysicsState): ShipSpec {
  return SHIP_SPECS[state.shipClass];
}

/**
 * Steps ship physics at fixed timestep (1/60s).
 * Samples Gerstner waves at 8 hull points (exceeds 6-point requirement) for heave, pitch, roll.
 * Models inertial acceleration/braking, leeway lateral drift, turn banking, reverse rudder,
 * and cargo weight draft/inertia penalties.
 */
export function stepShipPhysics(
  state: ShipPhysicsState,
  input: ShipControlInput,
  dt: number,
  waveTime: number,
  waveAmplitudeScale = 1.0,
): void {
  const spec = SHIP_SPECS[state.shipClass];
  const h = BALANCE.shipHandling;

  // Cargo mass makes ship heavier, deeper in water, and slower to turn
  const massFactor = 1.0 + state.cargoRatio * h.cargoMassPenalty;
  const turnFactor = 1.0 / (1.0 + state.cargoRatio * h.cargoTurnPenalty);

  // Smooth throttle adjustment (W/S)
  if (input.throttleInput !== 0) {
    state.throttle = Math.max(
      -1,
      Math.min(1, state.throttle + input.throttleInput * h.throttleRate * dt),
    );
  }

  // Smooth rudder adjustment (A/D) with centering return
  if (input.steerInput !== 0) {
    state.rudder = Math.max(
      -h.maxRudderAngle,
      Math.min(h.maxRudderAngle, state.rudder + input.steerInput * h.rudderRate * dt),
    );
  } else {
    const decay = h.rudderReturnRate * dt;
    if (Math.abs(state.rudder) <= decay) {
      state.rudder = 0;
    } else {
      state.rudder -= Math.sign(state.rudder) * decay;
    }
  }

  const fwdX = Math.sin(state.heading);
  const fwdZ = Math.cos(state.heading);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  // Decompose current horizontal velocity into forward and lateral components
  let fwdSpeed = state.vx * fwdX + state.vz * fwdZ;
  let latSpeed = state.vx * rightX + state.vz * rightZ;

  // Engine thrust (forward or astern)
  const thrust =
    state.throttle >= 0
      ? state.throttle * spec.maxThrust
      : state.throttle * spec.reverseThrust;

  fwdSpeed += (thrust / massFactor) * dt;

  // Hydrodynamic drag (linear + quadratic)
  const fwdDrag = (h.forwardDrag * fwdSpeed + 0.045 * fwdSpeed * Math.abs(fwdSpeed)) / massFactor;
  const latDrag = (h.lateralDrag * latSpeed + 0.18 * latSpeed * Math.abs(latSpeed)) / massFactor;

  fwdSpeed -= fwdDrag * dt;
  latSpeed -= latDrag * dt;

  if (Math.abs(state.throttle) < 0.02 && Math.abs(fwdSpeed) < 0.03) {
    fwdSpeed = 0;
  }

  // Rudder turning torque: depends on water flow over rudder + prop wash.
  // Reverse rudder effect when moving astern!
  const speedSign = fwdSpeed >= -0.15 ? 1 : -1;
  const flowFactor = Math.min(1.15, Math.abs(fwdSpeed) * 0.24 + Math.abs(state.throttle) * 0.28);
  const turnAccel =
    state.rudder * spec.turnTorque * flowFactor * speedSign * turnFactor / massFactor;

  state.angularVel += turnAccel * dt;
  state.angularVel -= state.angularVel * h.angularDrag * dt;
  state.heading += state.angularVel * dt;

  // Re-project velocity with new heading so turning induces realistic sideways drift (leeway)
  const newFwdX = Math.sin(state.heading);
  const newFwdZ = Math.cos(state.heading);
  const newRightX = -newFwdZ;
  const newRightZ = newFwdX;

  // Partial momentum carry-over creates noticeable drift in turns
  const worldVx = fwdX * fwdSpeed + rightX * latSpeed;
  const worldVz = fwdZ * fwdSpeed + rightZ * latSpeed;
  const alignedVx = newFwdX * fwdSpeed + newRightX * latSpeed;
  const alignedVz = newFwdZ * fwdSpeed + newRightZ * latSpeed;

  const grip = 0.55;
  state.vx = worldVx * (1 - grip) + alignedVx * grip;
  state.vz = worldVz * (1 - grip) + alignedVz * grip;

  state.x += state.vx * dt;
  state.z += state.vz * dt;

  state.forwardSpeed = state.vx * newFwdX + state.vz * newFwdZ;
  state.lateralSpeed = state.vx * newRightX + state.vz * newRightZ;
  state.speedKnots = Math.hypot(state.vx, state.vz) * BALANCE.physics.knotsPerUnitSpeed;

  // 8-point Gerstner wave sampling on hull for heave, pitch, and roll
  const halfL = spec.length * 0.44;
  const halfB = spec.beam * 0.44;

  const sampleLocal = (localX: number, localZ: number): number => {
    const wx = state.x + newRightX * localX + newFwdX * localZ;
    const wz = state.z + newRightZ * localX + newFwdZ * localZ;
    return sampleGerstnerWave(wx, wz, waveTime, waveAmplitudeScale).y;
  };

  const yBowPort = sampleLocal(halfB, halfL * 0.8);
  const yBowStbd = sampleLocal(-halfB, halfL * 0.8);
  const yMidPort = sampleLocal(halfB, 0);
  const yMidStbd = sampleLocal(-halfB, 0);
  const ySternPort = sampleLocal(halfB, -halfL * 0.8);
  const ySternStbd = sampleLocal(-halfB, -halfL * 0.8);
  const yBowTip = sampleLocal(0, halfL);
  const ySternTip = sampleLocal(0, -halfL);

  const avgWaveY =
    (yBowPort + yBowStbd + yMidPort + yMidStbd + ySternPort + ySternStbd + yBowTip + ySternTip) /
    8;

  const draftSink = state.cargoRatio * h.cargoDraftExtra;
  const targetY = avgWaveY - draftSink;

  const bowAvg = (yBowPort + yBowStbd + yBowTip) / 3;
  const sternAvg = (ySternPort + ySternStbd + ySternTip) / 3;
  // Positive pitch tilts bow down around local X axis in Three.js when +Z is forward
  const targetPitch = Math.atan2(sternAvg - bowAvg, halfL * 1.75);

  const portAvg = (yBowPort + yMidPort + ySternPort) / 3;
  const stbdAvg = (yBowStbd + yMidStbd + ySternStbd) / 3;
  const waveRoll = Math.atan2(portAvg - stbdAvg, halfB * 2.0);
  const turnBank = -state.angularVel * Math.min(2.2, Math.abs(state.forwardSpeed) * 0.25) * h.turnBankFactor;
  const targetRoll = waveRoll + turnBank;

  // Damped spring integration for smooth buoyant feel
  const yAcc = (targetY - state.y) * h.buoyancySpring - state.vy * h.buoyancyDamping;
  state.vy += yAcc * dt;
  state.y += state.vy * dt;

  const pAcc = (targetPitch - state.pitch) * h.pitchSpring - state.pitchVel * h.pitchDamping;
  state.pitchVel += pAcc * dt;
  state.pitch += state.pitchVel * dt;

  const rAcc = (targetRoll - state.roll) * h.rollSpring - state.rollVel * h.rollDamping;
  state.rollVel += rAcc * dt;
  state.roll += state.rollVel * dt;
}

export function applyCollisionBounce(
  state: ShipPhysicsState,
  normalX: number,
  normalZ: number,
  penetration: number,
): number {
  state.x += normalX * penetration;
  state.z += normalZ * penetration;

  const vn = state.vx * normalX + state.vz * normalZ;
  if (vn < 0) {
    const impactSpeed = -vn;
    const bounce = 1 + BALANCE.maneuver.collisionBounce;
    state.vx -= bounce * vn * normalX;
    state.vz -= bounce * vn * normalZ;
    state.throttle *= 0.25;
    return impactSpeed;
  }
  return 0;
}
