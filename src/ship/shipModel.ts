import * as THREE from 'three/webgpu';
import { PALETTE } from '../data/balance';
import { SHIP_SPECS, type ShipClassId } from '../data/ships';

export interface ShipVisual {
  group: THREE.Group;
  setCargoRatio: (ratio: number) => void;
  dispose: () => void;
}

function makeFlatMat(hex: string, roughness = 0.68, metalness = 0.08): THREE.MeshStandardMaterial {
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
  // Generous freeboard so hull, waterline stripe, and deck always ride cleanly above waves
  const hullH = shipClass === 'modern' ? 2.55 : shipClass === 'standard' ? 2.2 : 1.95;
  const deckY = hullH * 0.86; // ~1.68m to 2.2m above y=0 waterline

  const hullMat = makeFlatMat(PALETTE.shipHull, 0.62, 0.14);
  const waterlineMat = makeFlatMat('#A6382C', 0.72, 0.06);
  const bootStripeMat = makeFlatMat('#F6F1E3', 0.55, 0.05);
  const deckMat = makeFlatMat(PALETTE.sandPier, 0.8, 0.02);
  const coamingMat = makeFlatMat('#355685', 0.65, 0.12);
  const bridgeMat = makeFlatMat(PALETTE.bridgeYellow, 0.55, 0.08);
  const craneMat = makeFlatMat(PALETTE.craneOrange, 0.58, 0.12);
  const windowMat = makeFlatMat('#182433', 0.2, 0.45);
  const whiteMat = makeFlatMat('#FFF5E2', 0.62, 0.05);
  const darkMat = makeFlatMat(PALETTE.darkSteel, 0.68, 0.25);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [
    hullMat,
    waterlineMat,
    bootStripeMat,
    deckMat,
    coamingMat,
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

  // Main hull footprint (bow at +Z, transom stern at -Z)
  const hullShape = new THREE.Shape();
  const halfB = B * 0.5;
  const halfL = L * 0.5;
  const bowStart = halfL * 0.44;

  hullShape.moveTo(-halfB * 0.84, -halfL);
  hullShape.lineTo(halfB * 0.84, -halfL);
  hullShape.lineTo(halfB, -halfL * 0.7);
  hullShape.lineTo(halfB, bowStart);
  hullShape.lineTo(halfB * 0.52, halfL * 0.78);
  hullShape.lineTo(0, halfL);
  hullShape.lineTo(-halfB * 0.52, halfL * 0.78);
  hullShape.lineTo(-halfB, bowStart);
  hullShape.lineTo(-halfB, -halfL * 0.7);
  hullShape.closePath();

  // 1. Red anti-fouling lower hull (-0.95m up to +0.25m)
  const lowerHullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.2,
      bevelEnabled: false,
    }),
  );
  lowerHullGeo.rotateX(Math.PI / 2);
  lowerHullGeo.scale(0.95, 1.0, 0.96);
  const lowerHull = new THREE.Mesh(lowerHullGeo, waterlineMat);
  lowerHull.position.y = 0.25;
  lowerHull.castShadow = true;
  group.add(lowerHull);

  // 2. Crisp white waterline boot-top stripe (+0.22m to +0.44m)
  const stripeGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.24,
      bevelEnabled: false,
    }),
  );
  stripeGeo.rotateX(Math.PI / 2);
  stripeGeo.scale(0.985, 1.0, 0.985);
  const stripe = new THREE.Mesh(stripeGeo, bootStripeMat);
  stripe.position.y = 0.44;
  group.add(stripe);

  // 3. Navy-blue main freeboard hull (+0.40m up to deckY)
  const mainHullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: deckY - 0.38,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 1,
    }),
  );
  mainHullGeo.rotateX(Math.PI / 2);
  const mainHull = new THREE.Mesh(mainHullGeo, hullMat);
  mainHull.position.y = deckY;
  mainHull.castShadow = true;
  mainHull.receiveShadow = true;
  group.add(mainHull);

  // 4. Warm sand deck & raised side gunwales (bulwarks)
  const deckGeo = trackGeo(new THREE.BoxGeometry(B * 0.86, 0.16, L * 0.74));
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, deckY + 0.08, -L * 0.04);
  deck.receiveShadow = true;
  group.add(deck);

  const railGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.36, L * 0.66));
  const leftRail = new THREE.Mesh(railGeo, whiteMat);
  leftRail.position.set(halfB * 0.94, deckY + 0.24, -L * 0.04);
  const rightRail = new THREE.Mesh(railGeo, whiteMat);
  rightRail.position.set(-halfB * 0.94, deckY + 0.24, -L * 0.04);
  group.add(leftRail, rightRail);

  // Raised bow forecastle deck + anchor windlass
  const bowGeo = trackGeo(new THREE.CylinderGeometry(0.22, B * 0.48, L * 0.24, 5));
  bowGeo.rotateY(Math.PI / 5);
  bowGeo.rotateX(Math.PI / 2);
  const bowCap = new THREE.Mesh(bowGeo, hullMat);
  bowCap.scale.set(1.0, 0.36, 1.0);
  bowCap.position.set(0, deckY + 0.42, halfL * 0.66);
  bowCap.castShadow = true;
  group.add(bowCap);

  const bowMast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.11, 2.2, 5)), whiteMat);
  bowMast.position.set(0, deckY + 1.5, halfL * 0.74);
  group.add(bowMast);

  // Cargo hatch coaming base
  const coaming = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.78, 0.42, L * 0.48)),
    coamingMat,
  );
  coaming.position.set(0, deckY + 0.3, L * 0.06);
  coaming.castShadow = true;
  coaming.receiveShadow = true;
  group.add(coaming);

  // 5. Aft Superstructure & Yellow Captain's Bridge (#E3AE36)
  const bridgeZ = -halfL * 0.58;
  const bridgeW = B * 0.8;
  const bridgeL = L * (shipClass === 'modern' ? 0.21 : 0.24);
  const bridgeH = hullH * (shipClass === 'modern' ? 1.55 : shipClass === 'standard' ? 1.25 : 1.05);

  const superBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW, bridgeH, bridgeL)),
    whiteMat,
  );
  superBase.position.set(0, deckY + bridgeH * 0.5, bridgeZ);
  superBase.castShadow = true;
  superBase.receiveShadow = true;
  group.add(superBase);

  // Cabin porthole bands on superstructure
  const cabinWin = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW * 1.02, 0.22, bridgeL * 0.72)),
    windowMat,
  );
  cabinWin.position.set(0, deckY + bridgeH * 0.65, bridgeZ + 0.08);
  group.add(cabinWin);

  // Bridge wheelhouse with side wings
  const wheelhouseY = deckY + bridgeH + bridgeH * 0.2;
  const wheelhouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW * 1.24, bridgeH * 0.4, bridgeL * 0.68)),
    bridgeMat,
  );
  wheelhouse.position.set(0, wheelhouseY, bridgeZ + bridgeL * 0.08);
  wheelhouse.castShadow = true;
  group.add(wheelhouse);

  const winBand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bridgeW * 1.26, bridgeH * 0.16, bridgeL * 0.42)),
    windowMat,
  );
  winBand.position.set(0, wheelhouseY + bridgeH * 0.04, bridgeZ + bridgeL * 0.23);
  group.add(winBand);

  // Orange lifeboats on port & starboard sides of superstructure
  const boatGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.42, 1.45));
  const portBoat = new THREE.Mesh(boatGeo, craneMat);
  portBoat.position.set(bridgeW * 0.58, deckY + bridgeH * 0.45, bridgeZ);
  const stbdBoat = new THREE.Mesh(boatGeo, craneMat);
  stbdBoat.position.set(-bridgeW * 0.58, deckY + bridgeH * 0.45, bridgeZ);
  group.add(portBoat, stbdBoat);

  // Funnel with warm orange band
  const funnel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.26, bridgeH * 0.58, bridgeL * 0.34)),
    darkMat,
  );
  funnel.position.set(0, deckY + bridgeH + bridgeH * 0.44, bridgeZ - bridgeL * 0.24);
  funnel.castShadow = true;
  group.add(funnel);

  const funnelStripe = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.28, bridgeH * 0.18, bridgeL * 0.36)),
    craneMat,
  );
  funnelStripe.position.set(0, deckY + bridgeH + bridgeH * 0.48, bridgeZ - bridgeL * 0.24);
  group.add(funnelStripe);

  // Radar mast
  const mast = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.13, bridgeH * 0.78, 5)),
    whiteMat,
  );
  mast.position.set(0, deckY + bridgeH + bridgeH * 0.72, bridgeZ + bridgeL * 0.1);
  group.add(mast);

  const radarBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(B * 0.44, 0.12, 0.16)),
    craneMat,
  );
  radarBar.position.set(0, deckY + bridgeH + bridgeH * 1.04, bridgeZ + bridgeL * 0.1);
  group.add(radarBar);

  // Deck crane on old_freighter and standard
  if (shipClass !== 'modern') {
    const cranePost = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.24, hullH * 1.15, 6)),
      craneMat,
    );
    cranePost.position.set(0, deckY + hullH * 0.62, L * 0.12);
    cranePost.castShadow = true;
    group.add(cranePost);

    const craneBoom = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.24, L * 0.26)),
      craneMat,
    );
    craneBoom.position.set(0, deckY + hullH * 1.18, L * 0.22);
    craneBoom.rotation.x = -0.22;
    craneBoom.castShadow = true;
    group.add(craneBoom);
  }

  // 6. Cargo containers on hatch coaming
  const cargoColors = [PALETTE.craneOrange, PALETTE.bridgeYellow, '#3AA6A8', '#C85A3F', '#3C758E'];
  const cargoMats = cargoColors.map((hex) => {
    const m = makeFlatMat(hex, 0.64, 0.08);
    materials.push(m);
    return m;
  });

  const cargoMeshes: THREE.Mesh[] = [];
  const cols = shipClass === 'modern' ? 3 : 2;
  const rows = shipClass === 'modern' ? 4 : shipClass === 'standard' ? 3 : 2;
  const layers = shipClass === 'modern' ? 2 : 1;

  const boxW = (B * 0.7) / cols - 0.14;
  const boxL = (L * 0.42) / rows - 0.16;
  const boxH = shipClass === 'modern' ? 1.15 : 0.96;
  const containerGeo = trackGeo(new THREE.BoxGeometry(boxW, boxH, boxL));

  const startZ = -L * 0.14;
  const endZ = L * 0.27;
  const stepZ = rows > 1 ? (endZ - startZ) / (rows - 1) : 0;

  let idx = 0;
  for (let layer = 0; layer < layers; layer++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const mesh = new THREE.Mesh(containerGeo, cargoMats[idx % cargoMats.length]);
        const x = (c - (cols - 1) / 2) * (boxW + 0.14);
        const z = startZ + r * stepZ;
        const y = deckY + 0.5 + boxH * 0.5 + layer * (boxH + 0.06);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        cargoMeshes.push(mesh);
        idx += 1;
      }
    }
  }

  // Port (red) & Starboard (green) navigation lights on bridge wings
  const portLight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)),
    makeFlatMat('#E74C3C', 0.25, 0.1),
  );
  portLight.position.set(bridgeW * 0.64, wheelhouseY + 0.12, bridgeZ + bridgeL * 0.22);
  group.add(portLight);

  const stbdLight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24)),
    makeFlatMat('#2ECC71', 0.25, 0.1),
  );
  stbdLight.position.set(-bridgeW * 0.64, wheelhouseY + 0.12, bridgeZ + bridgeL * 0.22);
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
