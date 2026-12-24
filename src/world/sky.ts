import * as THREE from 'three/webgpu';
import {
  color,
  dot,
  float,
  mix,
  normalize,
  positionLocal,
  pow,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import { PALETTE } from '../data/balance';

export interface SkySystem {
  group: THREE.Group;
  sunDirection: THREE.Vector3;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  setStorminess: (amount: number) => void;
  updateCenter: (x: number, z: number) => void;
}

export function createSky(scene: THREE.Scene): SkySystem {
  const group = new THREE.Group();
  const sunDirection = new THREE.Vector3(0.58, 0.42, -0.69).normalize();

  const uSunDir = uniform(sunDirection.clone());
  const uStorm = uniform(0.0);

  const dir = normalize(positionLocal);
  const h = dir.y.clamp(0.0, 1.0);

  const calmHorizon = color(PALETTE.skyHorizon);
  const calmZenith = color(PALETTE.skyZenith);
  const stormHorizon = color('#9AA8B0');
  const stormZenith = color('#4A5E6D');

  const horizonCol = mix(calmHorizon, stormHorizon, uStorm);
  const zenithCol = mix(calmZenith, stormZenith, uStorm);
  const skyGrad = mix(horizonCol, zenithCol, pow(h, float(0.55)));

  const sunDot = dot(dir, uSunDir).clamp(0.0, 1.0);
  const sunHalo = pow(sunDot, float(18.0)).mul(0.35).mul(float(1.0).sub(uStorm.mul(0.8)));
  const sunDisc = smoothstep(float(0.996), float(0.9992), sunDot).mul(
    float(1.0).sub(uStorm.mul(0.9)),
  );
  const sunCol = vec3(1.0, 0.96, 0.84);

  const finalSky = skyGrad.add(sunCol.mul(sunHalo)).add(sunCol.mul(sunDisc));

  const skyGeo = new THREE.SphereGeometry(900, 24, 16);
  const skyMat = new THREE.MeshBasicNodeMaterial();
  skyMat.side = THREE.BackSide;
  skyMat.depthWrite = false;
  skyMat.colorNode = finalSky;

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);

  // Warm sunlight + turquoise/sand hemisphere light
  const sunLight = new THREE.DirectionalLight('#FFF3DC', 2.2);
  sunLight.position.copy(sunDirection).multiplyScalar(180);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 420;
  const d = 110;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  group.add(sunLight);
  group.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#F8E7CA', '#2A7285', 0.95);
  group.add(hemiLight);

  scene.fog = new THREE.FogExp2(PALETTE.skyHorizon, 0.00145);
  scene.add(group);

  const setStorminess = (amount: number): void => {
    const s = Math.min(1, Math.max(0, amount));
    uStorm.value = s;
    sunLight.intensity = 2.2 - s * 1.15;
    hemiLight.intensity = 0.95 - s * 0.25;
    if (scene.fog instanceof THREE.FogExp2) {
      const calm = new THREE.Color(PALETTE.skyHorizon);
      const storm = new THREE.Color('#8D9BA3');
      scene.fog.color.copy(calm).lerp(storm, s);
      scene.fog.density = 0.00145 + s * 0.0014;
    }
  };

  const updateCenter = (x: number, z: number): void => {
    skyMesh.position.set(x, 0, z);
    sunLight.position.set(
      x + sunDirection.x * 180,
      sunDirection.y * 180,
      z + sunDirection.z * 180,
    );
    sunLight.target.position.set(x, 0, z);
    sunLight.target.updateMatrixWorld();
  };

  return {
    group,
    sunDirection,
    sunLight,
    hemiLight,
    setStorminess,
    updateCenter,
  };
}
