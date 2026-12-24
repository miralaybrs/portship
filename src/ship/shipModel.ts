import * as THREE from 'three/webgpu';
import { PALETTE } from '../data/balance';
import { SHIP_SPECS, type ShipClassId } from '../data/ships';

export interface ShipVisual {
  group: THREE.Group;
  setCargoRatio: (ratio: number) => void;
  dispose: () => void;
}

function makeFlatMat(hex: string, roughness = 0.72, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    flatShading: true,
  });
}

export function createShipModel(shipClass: ShipClassId): ShipVisual {
  const spec = SHIP_SPECS[shipClass];
  const group = new THREE.Group();

  const L = spec.length;
  const B = spec.beam;
  const H = Math.max(2.0, spec.draft * 1.85);

  const hullMat = makeFlatMat(PALETTE.shipHull, 0.68, 0.14);
  const waterlineMat = makeFlatMat('#9A3B2E', 0.75, 0.05);
  const deckMat = makeFlatMat(PALETTE.sandPier, 0.82, 0.02);
  const bridgeMat = makeFlatMat(PALETTE.bridgeYellow, 0.58, 0.08);
  const craneMat = makeFlatMat(PALETTE.craneOrange, 0.62, 0.12);
  const windowMat = makeFlatMat('#1E2A38', 0.25, 0.4);
  const whiteMat = makeFlatMat('#FFF5E2', 0.65, 0.05);
  const darkMat = makeFlatMat(PALETTE.darkSteel, 0.7, 0.25);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [
    hullMat,
    waterlineMat,
    deckMat,
    bridgeMat,
    craneMat,
    windowMat,
    whiteMat,
    darkMat,
  ];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Main hull shape (pointed bow toward +Z, flat stern toward -Z)
  const hullShape = new THREE.Shape();
  const halfB = B * 0.5;
  const halfL = L * 0.5;
  const bowStart = halfL * 0.45;

  hullShape.moveTo(-halfB * 0.88, -halfL);
  hullShape.lineTo(halfB * 0.88, -halfL);
  hullShape.lineTo(halfB, -halfL * 0.72);
  hullShape.lineTo(halfB, bowStart);
  hullShape.lineTo(0, halfL);
  hullShape.lineTo(-halfB, bowStart);
  hullShape.lineTo(-halfB, -halfL * 0.72);
  hullShape.closePath();

  const mainHullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: H * 0.72,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: 0.14,
      bevelSegments: 1,
    }),
  );
  mainHullGeo.rotateX(Math.PI / 2);
  // After rotateX(PI/2): shape Y becomes +Z (bow at +Z), extrude depth goes -Y
  const mainHull = new THREE.Mesh(mainHullGeo, hullMat);
  mainHull.position.y = H * 0.42;
  mainHull.castShadow = true;
  mainHull.receiveShadow = true;
  group.add(mainHull);

  // Lower keel / waterline band
  const lowerHullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: H * 0.42,
      bevelEnabled: false,
    }),
  );
  lowerHullGeo.rotateX(Math.PI / 2);
  lowerHullGeo.scale(0.95, 1.0, 0.96);
  const lowerHull = new THREE.Mesh(lowerHullGeo, waterlineMat);
  lowerHull.position.y = -H * 0.25;
  lowerHull.castShadow = true;
  group.add(lowerHull);

  // Deck surface
  const deckGeo = trackGeo(new THREE.BoxGeometry(B * 0.84, 0.18, L * 0.72));
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, H * 0.46, -L * 0.04);
  deck.receiveShadow = true;
  group.add(deck);

  // Bow forecastle
  const bowDeckGeo = trackGeo(new THREE.CylinderGeometry(0.15, B * 0.46, L * 0.22, 4));
  bowDeckGeo.rotateY(Math.PI / 4);
  bowDeckGeo.rotateX(Math.PI / 2);
  const bowCap = new THREE.Mesh(bowDeckGeo, hullMat);
  bowCap.scale.set(1.0, 0.32, 1.0);
  bowCap.position.set(0, H * 0.56, halfL * 0.68);
  bowCap.castShadow = true;
  group.add(bowCap);

  // Bridge superstructure (aft)
  const bridgeZ = -halfL * 0.58;
  const bridgeW = B * 0.78;
  const bridgeL = L * (shipClass === 'modern' ? 0.2 : 0.23);
  const bridgeH = H * (shipClass === 'modern' ? 1.45 : shipClass === 'standard' ? 1.2 : 0.95);

  const superBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW, bridgeH, bridgeL)),
    whiteMat,
  );
  superBase.position.set(0, H * 0.5 + bridgeH * 0.5, bridgeZ);
  superBase.castShadow = true;
  superBase.receiveShadow = true;
  group.add(superBase);

  // Yellow Captain's Bridge (#E3AE36)
  const wheelhouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW * 1.12, bridgeH * 0.42, bridgeL * 0.72)),
    bridgeMat,
  );
  wheelhouse.position.set(0, H * 0.5 + bridgeH + bridgeH * 0.18, bridgeZ + bridgeL * 0.08);
  wheelhouse.castShadow = true;
  group.add(wheelhouse);

  // Bridge windows
  const winBand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW * 1.15, bridgeH * 0.16, bridgeL * 0.44)),
    windowMat,
  );
  winBand.position.set(0, H * 0.5 + bridgeH + bridgeH * 0.22, bridgeZ + bridgeL * 0.24);
  group.add(winBand);

  // Funnel + orange stripe
  const funnel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.26, bridgeH * 0.55, bridgeL * 0.35)),
    darkMat,
  );
  funnel.position.set(0, H * 0.5 + bridgeH + bridgeH * 0.42, bridgeZ - bridgeL * 0.24);
  funnel.castShadow = true;
  group.add(funnel);

  const funnelStripe = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.28, bridgeH * 0.16, bridgeL * 0.37)),
    craneMat,
  );
  funnelStripe.position.set(0, H * 0.5 + bridgeH + bridgeH * 0.46, bridgeZ - bridgeL * 0.24);
  group.add(funnelStripe);

  // Radar mast
  const mast = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.13, bridgeH * 0.75, 5)),
    whiteMat,
  );
  mast.position.set(0, H * 0.5 + bridgeH + bridgeH * 0.72, bridgeZ + bridgeL * 0.1);
  group.add(mast);

  const radarBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.42, 0.12, 0.16)),
    craneMat,
  );
  radarBar.position.set(0, H * 0.5 + bridgeH + bridgeH * 1.02, bridgeZ + bridgeL * 0.1);
  group.add(radarBar);

  // Deck crane on old_freighter and standard
  if (shipClass !== 'modern') {
    const cranePost = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.16, 0.22, H * 1.2, 6)),
      craneMat,
    );
    cranePost.position.set(0, H * 0.5 + H * 0.6, L * 0.08);
    cranePost.castShadow = true;
    group.add(cranePost);

    const craneBoom = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 0.22, L * 0.24)),
      craneMat,
    );
    craneBoom.position.set(0, H * 1.65, L * 0.17);
    craneBoom.rotation.x = -0.25;
    craneBoom.castShadow = true;
    group.add(craneBoom);
  }

  // Cargo containers whose visibility scales with cargoRatio
  const cargoColors = [PALETTE.craneOrange, PALETTE.bridgeYellow, '#3AA6A8', '#D96B52', '#52809A'];
  const cargoMats = cargoColors.map((hex) => {
    const m = makeFlatMat(hex, 0.68, 0.08);
    materials.push(m);
    return m;
  });

  const cargoMeshes: THREE.Mesh[] = [];
  const cols = shipClass === 'modern' ? 3 : 2;
  const rows = shipClass === 'modern' ? 4 : shipClass === 'standard' ? 3 : 2;
  const layers = shipClass === 'modern' ? 2 : 1;

  const boxW = (B * 0.72) / cols - 0.16;
  const boxL = (L * 0.44) / rows - 0.18;
  const boxH = shipClass === 'modern' ? 1.15 : 0.95;
  const containerGeo = trackGeo(new THREE.BoxGeometry(boxW, boxH, boxL));

  const startZ = -L * 0.18;
  const endZ = L * 0.28;
  const stepZ = rows > 1 ? (endZ - startZ) / (rows - 1) : 0;

  let idx = 0;
  for (let layer = 0; layer < layers; layer++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const mesh = new THREE.Mesh(containerGeo, cargoMats[idx % cargoMats.length]);
        const x = (c - (cols - 1) / 2) * (boxW + 0.16);
        const z = startZ + r * stepZ;
        const y = H * 0.56 + boxH * 0.5 + layer * (boxH + 0.06);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        cargoMeshes.push(mesh);
        idx += 1;
      }
    }
  }

  // Port (red) and Starboard (green) navigation lights
  const portLight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)),
    makeFlatMat('#E74C3C', 0.3, 0.1),
  );
  portLight.position.set(bridgeW * 0.62, H * 0.5 + bridgeH + bridgeH * 0.25, bridgeZ + bridgeL * 0.25);
  group.add(portLight);

  const stbdLight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)),
    makeFlatMat('#2ECC71', 0.3, 0.1),
  );
  stbdLight.position.set(-bridgeW * 0.62, H * 0.5 + bridgeH + bridgeH * 0.25, bridgeZ + bridgeL * 0.25);
  group.add(stbdLight);

  const setCargoRatio = (ratio: number): void => {
    const clamped = Math.min(1, Math.max(0, ratio));
    const visibleCount = Math.round(clamped * cargoMeshes.length);
    for (let i = 0; i < cargoMeshes.length; i++) {
      cargoMeshes[i].visible = i < visibleCount;
    }
  };

  setCargoRatio(0.6);

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return { group, setCargoRatio, dispose };
}
