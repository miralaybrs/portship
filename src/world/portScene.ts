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
  halfWidth: number; // X half-extent
  halfLength: number; // Z half-extent
  requiredHeading: number; // radians, pier runs along Z (0 or PI)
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
  const concreteMat = trackMat(flatMat('#D2C1A3', 0.88, 0.04));
  const grassMat = trackMat(flatMat(PALETTE.islandGrass, 0.9, 0.0));
  const pineMat = trackMat(flatMat(PALETTE.pineTree, 0.86, 0.0));
  const trunkMat = trackMat(flatMat('#6E4E37', 0.9, 0.0));
  const craneMat = trackMat(flatMat(PALETTE.craneOrange, 0.62, 0.14));
  const yellowMat = trackMat(flatMat(PALETTE.bridgeYellow, 0.62, 0.08));
  const hullBlueMat = trackMat(flatMat(PALETTE.shipHull, 0.68, 0.12));
  const creamMat = trackMat(flatMat('#FFF5E2', 0.72, 0.04));
  const darkMat = trackMat(flatMat(PALETTE.darkSteel, 0.7, 0.25));

  // 1. Main Pier (Quay) on the right side (X = +16 to +44, Z = -36 to +36)
  const pierW = 28;
  const pierL = 72;
  const pierX = 30;
  const pierZ = 0;
  const pierMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW, 4.2, pierL)),
    concreteMat,
  );
  pierMesh.position.set(pierX, 0.7, pierZ);
  pierMesh.receiveShadow = true;
  pierMesh.castShadow = true;
  group.add(pierMesh);

  // Pier top apron strip
  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(pierW - 1.2, 0.35, pierL - 1.2)),
    sandMat,
  );
  apron.position.set(pierX, 2.9, pierZ);
  apron.receiveShadow = true;
  group.add(apron);

  // Rubber fenders along quay wall (X = 16)
  const fenderGeo = trackGeo(new THREE.BoxGeometry(0.65, 1.4, 2.2));
  const fenderInst = new THREE.InstancedMesh(fenderGeo, darkMat, 11);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 11; i++) {
    dummy.position.set(15.8, 1.5, -30 + i * 6);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fenderInst.setMatrixAt(i, dummy.matrix);
  }
  group.add(fenderInst);

  colliders.push({
    minX: pierX - pierW * 0.5,
    maxX: pierX + pierW * 0.5,
    minZ: pierZ - pierL * 0.5,
    maxZ: pierZ + pierL * 0.5,
    label: 'pier',
  });
  shallowZones.push({ x: pierX + 8, z: pierZ, radius: 40 });

  // 2. Northern headwall pier (closes top of basin at Z = -44)
  const headW = 68;
  const headL = 16;
  const headX = 10;
  const headZ = -44;
  const headMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(headW, 4.0, headL)),
    concreteMat,
  );
  headMesh.position.set(headX, 0.6, headZ);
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

  // 3. Port Gantry Cranes (3 orange low-poly cranes along the pier)
  const cranePositionsZ = [-20, 0, 20];
  for (const cz of cranePositionsZ) {
    const craneGroup = new THREE.Group();
    craneGroup.position.set(20.5, 3.0, cz);

    const legGeo = trackGeo(new THREE.BoxGeometry(0.9, 13.5, 0.9));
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

    // Boom extending out over the water (-X)
    const boom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.5, 1.1, 1.8)), craneMat);
    boom.position.set(-4.0, 14.5, 0);
    boom.castShadow = true;
    craneGroup.add(boom);

    const cab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 2.2, 2.4)), yellowMat);
    cab.position.set(-1.5, 11.4, 0);
    cab.castShadow = true;
    craneGroup.add(cab);

    group.add(craneGroup);
  }

  // 4. Harbor Warehouse / Port Office building on headwall
  const office = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 6.5, 8.5)), creamMat);
  office.position.set(16, 5.8, -44);
  office.castShadow = true;
  office.receiveShadow = true;
  group.add(office);

  const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17, 1.4, 9.5)), craneMat);
  roof.position.set(16, 9.6, -44);
  roof.castShadow = true;
  group.add(roof);

  // 5. Instanced Container Stacks on the Pier
  const contGeo = trackGeo(new THREE.BoxGeometry(2.6, 2.2, 5.8));
  const contMats = [craneMat, yellowMat, hullBlueMat, trackMat(flatMat(PALETTE.oceanShallow, 0.7))];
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
  // Group containers by material for instancing
  const buckets: THREE.Matrix4[][] = contMats.map(() => []);
  for (const st of stackPositions) {
    for (let l = 0; l < st.layers; l++) {
      dummy.position.set(st.x, 4.1 + l * 2.25, st.z);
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

  // 6. Western Breakwater & Scenic Island (X = -46, Z = -10)
  const islandX = -48;
  const islandZ = -10 + rng.range(-6, 6);
  const islandR = 24;
  const beachMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(islandR * 0.82, islandR, 3.6, 9)),
    sandMat,
  );
  beachMesh.position.set(islandX, 0.3, islandZ);
  beachMesh.receiveShadow = true;
  group.add(beachMesh);

  const hillMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(islandR * 0.42, islandR * 0.78, 7.5, 8)),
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
  shallowZones.push({ x: islandX, z: islandZ, radius: islandR * 1.15 });

  // Secondary rocky islet behind pier
  const isletX = 68;
  const isletZ = -35 + rng.range(-10, 12);
  const isletR = 22;
  const isletBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(isletR * 0.65, isletR, 5.5, 7)),
    grassMat,
  );
  isletBase.position.set(isletX, 1.5, isletZ);
  isletBase.castShadow = true;
  group.add(isletBase);
  shallowZones.push({ x: isletX, z: isletZ, radius: isletR * 1.2 });

  // Instanced Low-Poly Pine Trees on both islands
  const treeCount = 28;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.4, 2.2, 5));
  const foliageGeo = trackGeo(new THREE.ConeGeometry(2.1, 5.6, 6));
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const foliageInst = new THREE.InstancedMesh(foliageGeo, pineMat, treeCount);
  foliageInst.castShadow = true;

  for (let i = 0; i < treeCount; i++) {
    const onMain = i < 18;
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
  group.add(trunkInst);
  group.add(foliageInst);

  // Lighthouse on the southern tip of the western island
  const lhX = islandX + islandR * 0.55;
  const lhZ = islandZ + islandR * 0.45;
  const lhTower = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.1, 1.7, 11, 7)),
    creamMat,
  );
  lhTower.position.set(lhX, 7.0, lhZ);
  lhTower.castShadow = true;
  group.add(lhTower);

  const lhStripe = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.25, 1.45, 2.4, 7)),
    craneMat,
  );
  lhStripe.position.set(lhX, 8.2, lhZ);
  group.add(lhStripe);

  const lhLantern = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 1.8, 7)),
    yellowMat,
  );
  lhLantern.position.set(lhX, 13.0, lhZ);
  group.add(lhLantern);

  const lhCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.3, 1.8, 7)), craneMat);
  lhCap.position.set(lhX, 14.8, lhZ);
  group.add(lhCap);

  // 7. Berth Target Zone (beside pier at X = +8.5, Z = 0)
  const berth: BerthZone = {
    x: 8.5,
    z: 0,
    halfWidth: 5.5,
    halfLength: 18.0,
    requiredHeading: 0, // parallel to Z axis (0 or PI)
  };

  const berthGroup = new THREE.Group();
  const berthFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: PALETTE.bridgeYellow,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const berthPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(berth.halfWidth * 2, berth.halfLength * 2)),
    berthFillMat,
  );
  berthPlane.rotation.x = -Math.PI / 2;
  berthPlane.position.set(berth.x, 0.35, berth.z);
  berthGroup.add(berthPlane);

  // Corner markers for berth box
  const markerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: PALETTE.bridgeYellow,
    }),
  );
  const edgeGeoX = trackGeo(new THREE.BoxGeometry(berth.halfWidth * 2, 0.25, 0.45));
  const edgeGeoZ = trackGeo(new THREE.BoxGeometry(0.45, 0.25, berth.halfLength * 2));
  const topEdge = new THREE.Mesh(edgeGeoX, markerMat);
  topEdge.position.set(berth.x, 0.45, berth.z - berth.halfLength);
  const botEdge = new THREE.Mesh(edgeGeoX, markerMat);
  botEdge.position.set(berth.x, 0.45, berth.z + berth.halfLength);
  const leftEdge = new THREE.Mesh(edgeGeoZ, markerMat);
  leftEdge.position.set(berth.x - berth.halfWidth, 0.45, berth.z);
  const rightEdge = new THREE.Mesh(edgeGeoZ, markerMat);
  rightEdge.position.set(berth.x + berth.halfWidth, 0.45, berth.z);
  berthGroup.add(topEdge, botEdge, leftEdge, rightEdge);
  group.add(berthGroup);

  // 8. Departure Gate (two channel buoys at Z = +58, X = -28..+24)
  const departureGate: DepartureGate = {
    x: -2,
    z: 58,
    halfWidth: 26,
  };

  const gateGroup = new THREE.Group();
  const portBuoyMat = trackMat(flatMat('#E74C3C', 0.5));
  const stbdBuoyMat = trackMat(flatMat('#2ECC71', 0.5));
  const buoyGeo = trackGeo(new THREE.ConeGeometry(1.5, 4.2, 6));

  const leftBuoy = new THREE.Mesh(buoyGeo, portBuoyMat);
  leftBuoy.position.set(departureGate.x - departureGate.halfWidth, 1.5, departureGate.z);
  const rightBuoy = new THREE.Mesh(buoyGeo, stbdBuoyMat);
  rightBuoy.position.set(departureGate.x + departureGate.halfWidth, 1.5, departureGate.z);

  const gateLineMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#2ECC71',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  const gateLine = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(departureGate.halfWidth * 2, 0.25, 0.9)),
    gateLineMat,
  );
  gateLine.position.set(departureGate.x, 0.35, departureGate.z);
  gateGroup.add(leftBuoy, rightBuoy, gateLine);
  group.add(gateGroup);

  scene.add(group);

  const setBerthHighlight = (ok: boolean, progress: number): void => {
    if (ok) {
      berthFillMat.color.set('#2ECC71');
      markerMat.color.set('#2ECC71');
      berthFillMat.opacity = 0.32 + progress * 0.35;
    } else {
      berthFillMat.color.set(PALETTE.bridgeYellow);
      markerMat.color.set(PALETTE.bridgeYellow);
      berthFillMat.opacity = 0.26;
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
    dockingSpawn: { x: -10, z: 54, heading: Math.PI }, // facing -Z toward harbor
    departureSpawn: { x: 8.5, z: 0, heading: 0 }, // facing +Z toward exit gate
    setBerthHighlight,
    setModeVisuals,
    dispose,
  };
}
