import * as THREE from 'three/webgpu';
import { PALETTE } from '../data/balance';
import { SeededRng, hashString } from '../core/rng';
import type { ShallowZone } from './ocean';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  label: string;
}

export interface BerthZone {
  x: number;
  z: number;
  halfWidth: number;
  halfLength: number;
  requiredHeading: number;
}

export interface DepartureGate {
  x: number;
  z: number;
  halfWidth: number;
}

export interface PortSceneData {
  group: THREE.Group;
  colliders: ColliderBox[];
  shallowZones: ShallowZone[];
  berth: BerthZone;
  departureGate: DepartureGate;
  dockingSpawn: { x: number; z: number; heading: number };
  departureSpawn: { x: number; z: number; heading: number };
  setBerthHighlight: (ok: boolean, progress: number) => void;
  setModeVisuals: (mode: 'docking' | 'departure') => void;
  dispose: () => void;
}

function flatMat(hex: string, roughness = 0.78, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    flatShading: true,
  });
}

export function createPortScene(scene: THREE.Scene, portId = 'istanbul'): PortSceneData {
  const rng = new SeededRng(hashString(`port:${portId}`));
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const colliders: ColliderBox[] = [];
  const shallowZones: ShallowZone[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const sandMat = trackMat(flatMat(PALETTE.sandPier, 0.85, 0.02));
  const concreteMat = trackMat(flatMat('#CBB898', 0.88, 0.04));
  const grassMat = trackMat(flatMat(PALETTE.islandGrass, 0.9, 0.0));
  const pineMat = trackMat(flatMat(PALETTE.pineTree, 0.86, 0.0));
  const trunkMat = trackMat(flatMat('#6E4E37', 0.9, 0.0));
  const craneMat = trackMat(flatMat(PALETTE.craneOrange, 0.6, 0.14));
  const yellowMat = trackMat(flatMat(PALETTE.bridgeYellow, 0.58, 0.08));
  const hullBlueMat = trackMat(flatMat(PALETTE.shipHull, 0.65, 0.12));
  const creamMat = trackMat(flatMat('#FFF5E2', 0.7, 0.04));
  const windowMat = trackMat(flatMat('#24384D', 0.25, 0.35));
  const darkMat = trackMat(flatMat(PALETTE.darkSteel, 0.7, 0.25));

  // 1. Main Pier (Quay)
  const pierW = 28;
  const pierL = 72;
  const pierX = 30;
  const pierZ = 0;
  const pierMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW, 4.4, pierL)),
    concreteMat,
  );
  pierMesh.position.set(pierX, 0.8, pierZ);
  pierMesh.receiveShadow = true;
  pierMesh.castShadow = true;
  group.add(pierMesh);

  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW - 1.0, 0.32, pierL - 1.0)),
    sandMat,
  );
  apron.position.set(pierX, 3.05, pierZ);
  apron.receiveShadow = true;
  group.add(apron);

  // Safety yellow curb line along quay edge
  const curbLine = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.45, 0.12, pierL - 2)),
    yellowMat,
  );
  curbLine.position.set(16.6, 3.22, pierZ);
  group.add(curbLine);

  // Rubber fenders + Mooring bollards along quay wall (X = 16)
  const fenderGeo = trackGeo(new THREE.BoxGeometry(0.65, 1.5, 2.2));
  const fenderInst = new THREE.InstancedMesh(fenderGeo, darkMat, 11);
  const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.36, 0.85, 6));
  const bollardInst = new THREE.InstancedMesh(bollardGeo, yellowMat, 11);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 11; i++) {
    const z = -30 + i * 6;
    dummy.position.set(15.8, 1.6, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fenderInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(17.1, 3.55, z);
    dummy.updateMatrix();
    bollardInst.setMatrixAt(i, dummy.matrix);
  }
  group.add(fenderInst, bollardInst);

  // Harbor lamp posts along pier
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 6.2, 5));
  const lampHeadGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.28, 0.45));
  for (const lz of [-28, -10, 10, 28]) {
    const pole = new THREE.Mesh(poleGeo, darkMat);
    pole.position.set(25.2, 6.2, lz);
    const head = new THREE.Mesh(lampHeadGeo, creamMat);
    head.position.set(24.9, 9.3, lz);
    group.add(pole, head);
  }

  colliders.push({
    minX: pierX - pierW * 0.5,
    maxX: pierX + pierW * 0.5,
    minZ: pierZ - pierL * 0.5,
    maxZ: pierZ + pierL * 0.5,
    label: 'pier',
  });

  // 2. Northern headwall pier
  const headW = 68;
  const headL = 16;
  const headX = 10;
  const headZ = -44;
  const headMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(headW, 4.2, headL)),
    concreteMat,
  );
  headMesh.position.set(headX, 0.7, headZ);
  headMesh.receiveShadow = true;
  headMesh.castShadow = true;
  group.add(headMesh);

  colliders.push({
    minX: headX - headW * 0.5,
    maxX: headX + headW * 0.5,
    minZ: headZ - headL * 0.5,
    maxZ: headZ + headL * 0.5,
    label: 'headwall',
  });

  // 3. Port Gantry Cranes (with cables & spreader beam)
  const cranePositionsZ = [-20, 0, 20];
  for (const cz of cranePositionsZ) {
    const craneGroup = new THREE.Group();
    craneGroup.position.set(20.5, 3.1, cz);

    const legGeo = trackGeo(new THREE.BoxGeometry(0.85, 13.5, 0.85));
    const offsets: [number, number][] = [
      [-2.4, -2.8],
      [2.4, -2.8],
      [-2.4, 2.8],
      [2.4, 2.8],
    ];
    for (const [lx, lz] of offsets) {
      const leg = new THREE.Mesh(legGeo, craneMat);
      leg.position.set(lx, 6.75, lz);
      leg.castShadow = true;
      craneGroup.add(leg);
    }

    const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 1.3, 6.8)), craneMat);
    crossBeam.position.set(0, 13.4, 0);
    crossBeam.castShadow = true;
    craneGroup.add(crossBeam);

    const boom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.5, 1.1, 1.8)), craneMat);
    boom.position.set(-4.0, 14.5, 0);
    boom.castShadow = true;
    craneGroup.add(boom);

    const cab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 2.2, 2.4)), yellowMat);
    cab.position.set(-2.2, 11.4, 0);
    cab.castShadow = true;
    craneGroup.add(cab);

    const cabWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.7, 0.9, 1.8)), windowMat);
    cabWin.position.set(-2.2, 11.5, 0);
    craneGroup.add(cabWin);

    // Hanging cables + spreader over quay
    const cableGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 4.6, 4));
    const c1 = new THREE.Mesh(cableGeo, darkMat);
    c1.position.set(-7.5, 11.7, -1.2);
    const c2 = new THREE.Mesh(cableGeo, darkMat);
    c2.position.set(-7.5, 11.7, 1.2);
    const spreader = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.45, 3.2)), yellowMat);
    spreader.position.set(-7.5, 9.3, 0);
    craneGroup.add(c1, c2, spreader);

    group.add(craneGroup);
  }

  // 4. Detailed Harbor Office building (windows, awning, roof, control tower)
  const office = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 6.5, 8.5)), creamMat);
  office.position.set(16, 6.0, -44);
  office.castShadow = true;
  office.receiveShadow = true;
  group.add(office);

  const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.2, 1.2, 9.6)), craneMat);
  roof.position.set(16, 9.7, -44);
  roof.castShadow = true;
  group.add(roof);

  // Office front windows + awning
  const winGeo = trackGeo(new THREE.BoxGeometry(2.2, 1.5, 0.2));
  for (let i = 0; i < 4; i++) {
    const w1 = new THREE.Mesh(winGeo, windowMat);
    w1.position.set(11 + i * 3.3, 7.2, -39.7);
    const w2 = new THREE.Mesh(winGeo, windowMat);
    w2.position.set(11 + i * 3.3, 4.7, -39.7);
    group.add(w1, w2);
  }
  const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 3.2, 4.4)), yellowMat);
  tower.position.set(20.5, 11.8, -44);
  tower.castShadow = true;
  group.add(tower);
  const towerWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.5, 1.1, 4.5)), windowMat);
  towerWin.position.set(20.5, 12.1, -44);
  group.add(towerWin);

  // Small moored harbor tugboat parked near headwall (scenic detail)
  const tugGroup = new THREE.Group();
  tugGroup.position.set(-10, 0.3, -31);
  tugGroup.rotation.y = Math.PI * 0.5;
  const tugHull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 1.5, 7.2)), craneMat);
  tugHull.position.y = 0.65;
  const tugCabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 2.2, 2.8)), creamMat);
  tugCabin.position.set(0, 2.3, -0.4);
  const tugRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.45, 3.0)), yellowMat);
  tugRoof.position.set(0, 3.5, -0.4);
  const tugFunnel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.4, 1.6, 6)), darkMat);
  tugFunnel.position.set(0, 4.1, -1.2);
  tugGroup.add(tugHull, tugCabin, tugRoof, tugFunnel);
  group.add(tugGroup);

  // 5. Instanced Container Stacks
  const contGeo = trackGeo(new THREE.BoxGeometry(2.6, 2.2, 5.8));
  const contMats = [craneMat, yellowMat, hullBlueMat, trackMat(flatMat(PALETTE.oceanShallow, 0.68))];
  const stackPositions: { x: number; z: number; layers: number }[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      stackPositions.push({
        x: 29 + row * 3.3,
        z: -25 + col * 9.2 + rng.range(-0.6, 0.6),
        layers: rng.int(1, 3),
      });
    }
  }
  const buckets: THREE.Matrix4[][] = contMats.map(() => []);
  for (const st of stackPositions) {
    for (let l = 0; l < st.layers; l++) {
      dummy.position.set(st.x, 4.2 + l * 2.25, st.z);
      dummy.rotation.set(0, rng.range(-0.04, 0.04), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const bIdx = Math.floor(rng.next() * buckets.length);
      buckets[bIdx].push(dummy.matrix.clone());
    }
  }
  buckets.forEach((mats, bi) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(contGeo, contMats[bi], mats.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    mats.forEach((m, idx) => inst.setMatrixAt(idx, m));
    group.add(inst);
  });

  // 6. Western Scenic Island (tight shoreline radius for clean foam ring)
  const islandX = -48;
  const islandZ = -10 + rng.range(-6, 6);
  const islandR = 24;
  const beachMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(islandR * 0.82, islandR, 3.6, 10)),
    sandMat,
  );
  beachMesh.position.set(islandX, 0.3, islandZ);
  beachMesh.receiveShadow = true;
  group.add(beachMesh);

  const hillMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(islandR * 0.42, islandR * 0.78, 7.5, 9)),
    grassMat,
  );
  hillMesh.position.set(islandX - 2, 5.2, islandZ - 1);
  hillMesh.castShadow = true;
  hillMesh.receiveShadow = true;
  group.add(hillMesh);

  colliders.push({
    minX: islandX - islandR * 0.82,
    maxX: islandX + islandR * 0.82,
    minZ: islandZ - islandR * 0.82,
    maxZ: islandZ + islandR * 0.82,
    label: 'island',
  });
  shallowZones.push({ x: islandX, z: islandZ, radius: islandR * 1.02 });

  const isletX = 68;
  const isletZ = -35 + rng.range(-10, 12);
  const isletR = 22;
  const isletBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(isletR * 0.65, isletR, 5.5, 8)),
    grassMat,
  );
  isletBase.position.set(isletX, 1.5, isletZ);
  isletBase.castShadow = true;
  group.add(isletBase);
  shallowZones.push({ x: isletX, z: isletZ, radius: isletR * 1.04 });

  // Instanced Low-Poly Pine Trees
  const treeCount = 32;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.4, 2.2, 5));
  const foliageGeo = trackGeo(new THREE.ConeGeometry(2.1, 5.6, 6));
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliageInst = new THREE.InstancedMesh(foliageGeo, pineMat, treeCount);
  foliageInst.castShadow = true;

  for (let i = 0; i < treeCount; i++) {
    const onMain = i < 20;
    const cx = onMain ? islandX - 2 : isletX;
    const cz = onMain ? islandZ - 1 : isletZ;
    const maxR = onMain ? islandR * 0.58 : isletR * 0.55;
    const baseY = onMain ? 8.2 : 4.0;
    const angle = rng.range(0, Math.PI * 2);
    const dist = Math.sqrt(rng.next()) * maxR;
    const tx = cx + Math.cos(angle) * dist;
    const tz = cz + Math.sin(angle) * dist;
    const sc = rng.range(0.75, 1.35);

    dummy.position.set(tx, baseY + sc * 0.9, tz);
    dummy.rotation.set(0, rng.range(0, Math.PI), 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, baseY + sc * 3.8, tz);
    dummy.updateMatrix();
    foliageInst.setMatrixAt(i, dummy.matrix);
  }
  group.add(trunkInst, foliageInst);

  // Lighthouse
  const lhX = islandX + islandR * 0.55;
  const lhZ = islandZ + islandR * 0.45;
  const lhTower = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.1, 1.7, 11, 8)),
    creamMat,
  );
  lhTower.position.set(lhX, 7.0, lhZ);
  lhTower.castShadow = true;
  group.add(lhTower);

  const lhStripe = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.25, 1.45, 2.4, 8)),
    craneMat,
  );
  lhStripe.position.set(lhX, 8.2, lhZ);
  group.add(lhStripe);

  const lhLantern = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 1.8, 8)),
    yellowMat,
  );
  lhLantern.position.set(lhX, 13.0, lhZ);
  group.add(lhLantern);

  const lhCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.3, 1.8, 8)), craneMat);
  lhCap.position.set(lhX, 14.8, lhZ);
  group.add(lhCap);

  // 7. Berth Target Zone
  const berth: BerthZone = {
    x: 8.5,
    z: 0,
    halfWidth: 5.5,
    halfLength: 18.0,
    requiredHeading: 0,
  };

  const berthGroup = new THREE.Group();
  const berthFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: PALETTE.bridgeYellow,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const berthPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(berth.halfWidth * 2, berth.halfLength * 2)),
    berthFillMat,
  );
  berthPlane.rotation.x = -Math.PI / 2;
  berthPlane.position.set(berth.x, 0.38, berth.z);
  berthGroup.add(berthPlane);

  const markerMat = trackMat(new THREE.MeshBasicMaterial({ color: PALETTE.bridgeYellow }));
  const edgeGeoX = trackGeo(new THREE.BoxGeometry(berth.halfWidth * 2, 0.25, 0.45));
  const edgeGeoZ = trackGeo(new THREE.BoxGeometry(0.45, 0.25, berth.halfLength * 2));
  const topEdge = new THREE.Mesh(edgeGeoX, markerMat);
  topEdge.position.set(berth.x, 0.48, berth.z - berth.halfLength);
  const botEdge = new THREE.Mesh(edgeGeoX, markerMat);
  botEdge.position.set(berth.x, 0.48, berth.z + berth.halfLength);
  const leftEdge = new THREE.Mesh(edgeGeoZ, markerMat);
  leftEdge.position.set(berth.x - berth.halfWidth, 0.48, berth.z);
  const rightEdge = new THREE.Mesh(edgeGeoZ, markerMat);
  rightEdge.position.set(berth.x + berth.halfWidth, 0.48, berth.z);
  berthGroup.add(topEdge, botEdge, leftEdge, rightEdge);
  group.add(berthGroup);

  // 8. Departure Gate
  const departureGate: DepartureGate = {
    x: -2,
    z: 58,
    halfWidth: 26,
  };

  const gateGroup = new THREE.Group();
  const portBuoyMat = trackMat(flatMat('#E74C3C', 0.45));
  const stbdBuoyMat = trackMat(flatMat('#2ECC71', 0.45));
  const buoyGeo = trackGeo(new THREE.ConeGeometry(1.6, 4.4, 6));

  const leftBuoy = new THREE.Mesh(buoyGeo, portBuoyMat);
  leftBuoy.position.set(departureGate.x - departureGate.halfWidth, 1.6, departureGate.z);
  const rightBuoy = new THREE.Mesh(buoyGeo, stbdBuoyMat);
  rightBuoy.position.set(departureGate.x + departureGate.halfWidth, 1.6, departureGate.z);

  const gateLineMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#2ECC71',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  );
  const gateLine = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(departureGate.halfWidth * 2, 0.25, 0.9)),
    gateLineMat,
  );
  gateLine.position.set(departureGate.x, 0.4, departureGate.z);
  gateGroup.add(leftBuoy, rightBuoy, gateLine);
  group.add(gateGroup);

  scene.add(group);

  const setBerthHighlight = (ok: boolean, progress: number): void => {
    if (ok) {
      berthFillMat.color.set('#2ECC71');
      markerMat.color.set('#2ECC71');
      berthFillMat.opacity = 0.28 + progress * 0.35;
    } else {
      berthFillMat.color.set(PALETTE.bridgeYellow);
      markerMat.color.set(PALETTE.bridgeYellow);
      berthFillMat.opacity = 0.22;
    }
  };

  const setModeVisuals = (mode: 'docking' | 'departure'): void => {
    berthGroup.visible = mode === 'docking';
    gateGroup.visible = mode === 'departure';
  };

  const dispose = (): void => {
    scene.remove(group);
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return {
    group,
    colliders,
    shallowZones,
    berth,
    departureGate,
    dockingSpawn: { x: -10, z: 54, heading: Math.PI },
    departureSpawn: { x: 8.5, z: 0, heading: 0 },
    setBerthHighlight,
    setModeVisuals,
    dispose,
  };
}
