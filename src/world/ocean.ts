import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflector,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { BALANCE, PALETTE, type QualityLevel } from '../data/balance';
import { NORMALIZED_WAVES, sampleGerstnerWave } from './waves';

export interface OceanShipInfo {
  x: number;
  z: number;
  heading: number;
  halfLength: number;
  halfBeam: number;
  speed: number;
}

export interface ShallowZone {
  x: number;
  z: number;
  radius: number;
}

export interface OceanSystem {
  mesh: THREE.Mesh;
  wakeMesh: THREE.InstancedMesh;
  update: (
    time: number,
    dt: number,
    ship: OceanShipInfo,
    amplitudeScale: number,
    shallowZones?: readonly ShallowZone[],
  ) => void;
  setQuality: (quality: QualityLevel) => void;
  dispose: () => void;
}

interface WakeParticle {
  active: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  age: number;
  maxAge: number;
  baseScale: number;
  yaw: number;
}

const OCEAN_SIZE = 1200;

export function createOcean(
  scene: THREE.Scene,
  sunDirection: THREE.Vector3,
  initialQuality: QualityLevel,
): OceanSystem {
  const uTime = uniform(0.0);
  const uAmpScale = uniform(1.0);
  const uShipPos = uniform(new THREE.Vector2(0, 0));
  const uShipDir = uniform(new THREE.Vector2(0, -1));
  const uShipHalf = uniform(new THREE.Vector2(9.5, 2.1));
  const uSunDir = uniform(sunDirection.clone().normalize());

  // Up to 4 shallow zones (islands/shoreline) passed as vec3(x, z, radius)
  const uZone0 = uniform(new THREE.Vector3(0, 0, 0));
  const uZone1 = uniform(new THREE.Vector3(0, 0, 0));
  const uZone2 = uniform(new THREE.Vector3(0, 0, 0));
  const uZone3 = uniform(new THREE.Vector3(0, 0, 0));

  let currentQuality: QualityLevel = initialQuality;
  let reflectionNode: ReturnType<typeof reflector> | null = null;

  const buildMaterial = (quality: QualityLevel): THREE.MeshBasicNodeMaterial => {
    if (reflectionNode) {
      scene.remove(reflectionNode.target);
      reflectionNode = null;
    }

    const preset = BALANCE.quality[quality];
    const mat = new THREE.MeshBasicNodeMaterial();

    const px = positionLocal.x;
    const pz = positionLocal.z;

    let dispX = float(0.0).add(0.0);
    let dispY = float(0.0).add(0.0);
    let dispZ = float(0.0).add(0.0);
    let normX = float(0.0).add(0.0);
    let normZ = float(0.0).add(0.0);
    let normYTerm = float(0.0).add(0.0);

    // 4 Gerstner waves matching CPU sampleGerstnerWave exactly
    for (let i = 0; i < NORMALIZED_WAVES.length; i++) {
      const w = NORMALIZED_WAVES[i];
      const amp = float(w.amplitude).mul(uAmpScale);
      const phase = float(w.k)
        .mul(float(w.dirX).mul(px).add(float(w.dirZ).mul(pz)))
        .sub(float(w.omega).mul(uTime));
      const s = sin(phase);
      const c = cos(phase);

      dispY = dispY.add(amp.mul(s));
      dispX = dispX.add(float(w.steepness).mul(amp).mul(float(w.dirX)).mul(c));
      dispZ = dispZ.add(float(w.steepness).mul(amp).mul(float(w.dirZ)).mul(c));

      const wa = float(w.k).mul(amp);
      normX = normX.sub(float(w.dirX).mul(wa).mul(c));
      normZ = normZ.sub(float(w.dirZ).mul(wa).mul(c));
      normYTerm = normYTerm.add(float(w.steepness).mul(wa).mul(s));
    }

    const displacedPos = vec3(px.add(dispX), dispY, pz.add(dispZ));
    mat.positionNode = displacedPos;

    // Fine procedural surface ripples (fragment-level normal detail for crisp sparkling water)
    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const r1 = sin(wx.mul(0.55).add(wz.mul(0.32)).sub(uTime.mul(1.8)));
    const r2 = cos(wx.mul(-0.42).add(wz.mul(0.68)).sub(uTime.mul(2.3)));
    const r3 = sin(wx.mul(1.15).sub(wz.mul(0.95)).add(uTime.mul(2.9)));

    const detailNx = normX.add(r1.mul(0.085)).add(r3.mul(0.045));
    const detailNz = normZ.add(r2.mul(0.085)).sub(r3.mul(0.045));
    const waveNormal = normalize(
      vec3(detailNx, max(float(0.35), float(1.0).sub(normYTerm)), detailNz),
    );

    // Depth factor from shallow zones (turquoise #3AA6A8 near shore, rich #0F6F86 in open water)
    const worldXZ = vec2(wx, wz);
    const zoneShallow = (uZone: typeof uZone0) => {
      const dist = length(worldXZ.sub(vec2(uZone.x, uZone.y)));
      const rad = max(uZone.z, float(0.001));
      const hasZone = smoothstep(float(0.0), float(0.5), uZone.z);
      return float(1.0).sub(smoothstep(rad.mul(0.92), rad.mul(1.55), dist)).mul(hasZone);
    };

    const shallowFactor = clamp(
      max(
        max(zoneShallow(uZone0), zoneShallow(uZone1)),
        max(zoneShallow(uZone2), zoneShallow(uZone3)),
      ),
      float(0.0),
      float(1.0),
    );

    // Tight, crisp shoreline foam ring (only 1.5-3m around actual coast, never washing out the harbor)
    const shoreBand = (uZone: typeof uZone0) => {
      const dist = length(worldXZ.sub(vec2(uZone.x, uZone.y)));
      const rad = max(uZone.z, float(0.001));
      const hasZone = smoothstep(float(0.0), float(0.5), uZone.z);
      const wavePulse = sin(uTime.mul(2.6).sub(dist.mul(1.4))).mul(0.45).add(0.55);
      const ring = smoothstep(rad.sub(2.2), rad, dist).mul(
        float(1.0).sub(smoothstep(rad, rad.add(2.6), dist)),
      );
      return ring.mul(wavePulse).mul(hasZone).mul(0.82);
    };

    const shoreFoam = clamp(
      max(
        max(shoreBand(uZone0), shoreBand(uZone1)),
        max(shoreBand(uZone2), shoreBand(uZone3)),
      ),
      float(0.0),
      float(0.85),
    );

    // Tight hull foam hugging the ship's waterline
    const rel = worldXZ.sub(uShipPos);
    const fwd = uShipDir;
    const right = vec2(fwd.y.negate(), fwd.x);
    const along = abs(dot(rel, fwd));
    const across = abs(dot(rel, right));
    const dxBox = max(along.sub(uShipHalf.x), float(0.0));
    const dzBox = max(across.sub(uShipHalf.y), float(0.0));
    const hullDist = length(vec2(dxBox, dzBox));
    const hullPulse = sin(uTime.mul(4.2).sub(hullDist.mul(2.8))).mul(0.3).add(0.7);
    const hullFoam = float(1.0)
      .sub(smoothstep(float(0.15), float(1.75), hullDist))
      .mul(hullPulse)
      .mul(0.78);

    // Subtle crisp wave crest highlights + subsurface turquoise scatter
    const normWaveH = dispY.div(max(uAmpScale, float(0.4)));
    const sssFactor = smoothstep(float(0.05), float(0.65), normWaveH);
    const crestFoam = smoothstep(float(0.58), float(0.95), normWaveH)
      .mul(smoothstep(float(0.1), float(0.9), r1.mul(0.5).add(0.5)))
      .mul(0.42);

    // Rich marine water palette with sun-lit turquoise subsurface scattering on wave ridges
    const deepCol = color(PALETTE.oceanDeep);
    const shallowCol = color(PALETTE.oceanShallow);
    const ridgeTurquoise = color('#48C0BE');
    const baseWater = mix(deepCol, shallowCol, shallowFactor.mul(0.85));
    const sssWater = mix(baseWater, ridgeTurquoise, sssFactor.mul(0.38));

    // Directional sun shading + subtle stylized facet contrast
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const ndl = max(dot(waveNormal, uSunDir), float(0.0));
    const litWater = sssWater.mul(float(0.76).add(ndl.mul(0.34)));

    // Balanced Fresnel reflection (keeps water vibrant blue-teal while showing crisp reflections!)
    const ndv = clamp(dot(waveNormal, viewDir), float(0.0), float(1.0));
    const fresnel = pow(float(1.0).sub(ndv), float(3.8)).mul(0.36).add(0.06);

    const skyReflectCol = mix(color('#72B8C6'), color(PALETTE.skyHorizon), float(0.35));
    let waterWithReflect;
    if (preset.usePlanarReflection) {
      reflectionNode = reflector({ resolutionScale: preset.reflectionScale });
      reflectionNode.target.rotateX(-Math.PI / 2);
      scene.add(reflectionNode.target);

      // Wave-broken reflection distortion
      const uvOffset = vec2(waveNormal.x, waveNormal.z).mul(0.055);
      reflectionNode.uvNode = reflectionNode.uvNode!.add(uvOffset);

      // Tint reflected objects slightly toward marine palette so water stays rich & readable
      const reflRgb = mix(skyReflectCol, reflectionNode.rgb, float(0.78));
      waterWithReflect = mix(litWater, reflRgb, fresnel.mul(0.92));
    } else {
      waterWithReflect = mix(litWater, skyReflectCol, fresnel.mul(0.65));
    }

    // Crisp sun specular sparkle on wave facets
    const halfVec = normalize(uSunDir.add(viewDir));
    const specTight = pow(max(dot(waveNormal, halfVec), float(0.0)), float(220.0)).mul(1.65);
    const specBroad = pow(max(dot(waveNormal, halfVec), float(0.0)), float(36.0)).mul(0.14);
    const sunSpec = color('#FFF7E4').mul(specTight.add(specBroad));

    const totalFoam = clamp(max(max(hullFoam, shoreFoam), crestFoam), float(0.0), float(0.86));
    const finalColor = mix(waterWithReflect.add(sunSpec), color(PALETTE.foamWhite), totalFoam);

    mat.colorNode = finalColor;
    return mat;
  };

  const buildGeometry = (quality: QualityLevel): THREE.BufferGeometry => {
    const segs = BALANCE.quality[quality].oceanSegments;
    const geo = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  const mesh = new THREE.Mesh(buildGeometry(initialQuality), buildMaterial(initialQuality));
  mesh.frustumCulled = false;
  scene.add(mesh);

  // Instanced low-poly wake trail behind the ship
  const maxWake = BALANCE.quality.high.wakeMaxParticles;
  const wakeGeo = new THREE.CylinderGeometry(0.75, 1.15, 0.12, 6);
  const wakeMat = new THREE.MeshBasicNodeMaterial({
    color: PALETTE.foamWhite,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const wakeMesh = new THREE.InstancedMesh(wakeGeo, wakeMat, maxWake);
  wakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wakeMesh.frustumCulled = false;
  scene.add(wakeMesh);

  const particles: WakeParticle[] = Array.from({ length: maxWake }, () => ({
    active: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    age: 0,
    maxAge: 3.5,
    baseScale: 1,
    yaw: 0,
  }));

  let spawnCursor = 0;
  let spawnTimer = 0;
  const dummy = new THREE.Object3D();

  dummy.scale.set(0, 0, 0);
  dummy.updateMatrix();
  for (let i = 0; i < maxWake; i++) {
    wakeMesh.setMatrixAt(i, dummy.matrix);
  }
  wakeMesh.instanceMatrix.needsUpdate = true;

  const setQuality = (quality: QualityLevel): void => {
    if (quality === currentQuality) return;
    currentQuality = quality;
    const oldGeo = mesh.geometry;
    const oldMat = mesh.material as THREE.Material;
    mesh.geometry = buildGeometry(quality);
    mesh.material = buildMaterial(quality);
    oldGeo.dispose();
    oldMat.dispose();
  };

  const update = (
    time: number,
    dt: number,
    ship: OceanShipInfo,
    amplitudeScale: number,
    shallowZones: readonly ShallowZone[] = [],
  ): void => {
    uTime.value = time;
    uAmpScale.value = amplitudeScale;
    uShipPos.value.set(ship.x, ship.z);
    const fwdX = Math.sin(ship.heading);
    const fwdZ = Math.cos(ship.heading);
    uShipDir.value.set(fwdX, fwdZ);
    uShipHalf.value.set(ship.halfLength, ship.halfBeam);

    const zones = [uZone0, uZone1, uZone2, uZone3];
    for (let i = 0; i < zones.length; i++) {
      const z = shallowZones[i];
      if (z) {
        zones[i].value.set(z.x, z.z, z.radius);
      } else {
        zones[i].value.set(0, 0, 0);
      }
    }

    if (reflectionNode) {
      reflectionNode.target.position.set(ship.x, 0, ship.z);
    }

    const absSpeed = Math.abs(ship.speed);
    const activeLimit = BALANCE.quality[currentQuality].wakeMaxParticles;
    if (absSpeed > 0.35) {
      spawnTimer += dt * Math.min(4.0, absSpeed * 0.9);
      const interval = 0.08;
      while (spawnTimer >= interval) {
        spawnTimer -= interval;
        const p = particles[spawnCursor % activeLimit];
        spawnCursor = (spawnCursor + 1) % activeLimit;

        const sternSign = ship.speed >= 0 ? -1 : 1;
        const offsetAlong = sternSign * (ship.halfLength * 0.9);
        const sideJitter = (Math.random() - 0.5) * ship.halfBeam * 0.85;
        const rightX = -fwdZ;
        const rightZ = fwdX;

        p.active = true;
        p.x = ship.x + fwdX * offsetAlong + rightX * sideJitter;
        p.z = ship.z + fwdZ * offsetAlong + rightZ * sideJitter;
        p.vx = rightX * sideJitter * 0.4 - fwdX * ship.speed * 0.08;
        p.vz = rightZ * sideJitter * 0.4 - fwdZ * ship.speed * 0.08;
        p.age = 0;
        p.maxAge = 2.8 + Math.random() * 1.4;
        p.baseScale = 0.5 + Math.min(1.05, absSpeed * 0.15);
        p.yaw = ship.heading + (Math.random() - 0.5) * 0.5;
      }
    }

    for (let i = 0; i < maxWake; i++) {
      const p = particles[i];
      if (!p.active || i >= activeLimit) {
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        wakeMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        wakeMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const t = p.age / p.maxAge;
      const wave = sampleGerstnerWave(p.x, p.z, time, amplitudeScale);
      const grow = p.baseScale * (0.65 + t * 2.0);
      const fade = Math.max(0, 1 - t * t);

      dummy.position.set(p.x, wave.y + 0.06, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(grow * fade, 0.32 * fade, grow * fade);
      dummy.updateMatrix();
      wakeMesh.setMatrixAt(i, dummy.matrix);
    }
    wakeMesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = (): void => {
    if (reflectionNode) {
      scene.remove(reflectionNode.target);
    }
    scene.remove(mesh);
    scene.remove(wakeMesh);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    wakeGeo.dispose();
    wakeMat.dispose();
  };

  return {
    mesh,
    wakeMesh,
    update,
    setQuality,
    dispose,
  };
}
