import { PORTS, computeSeaRoute, interpolateRoutePosition, type LatLon } from '../data/ports';
import type { ActiveVoyage, GameState } from '../core/gameState';
import { portName } from '../i18n/i18n';

const MAP_W = 1000;
const MAP_H = 490;

function project(p: LatLon): { x: number; y: number } {
  const x = ((p.lon + 180) / 360) * MAP_W;
  const y = ((82 - p.lat) / 142) * MAP_H;
  return { x, y };
}

function geoPoly(coords: readonly [number, number][]): string {
  // coords are [lat, lon]
  return coords
    .map(([lat, lon]) => {
      const p = project({ lat, lon });
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');
}

// Accurate stylized coastlines in [lat, lon] so every port sits on its true real-world coast
const LANDMASSES_GEO: readonly (readonly [number, number][])[] = [
  // North & Central America
  [
    [70, -165], [71, -130], [66, -95], [60, -78], [52, -56], [45, -62], [41, -72],
    [35, -75], [25, -80], [29, -84], [29, -95], [21, -97], [21, -87], [15, -83],
    [9, -79], [8, -83], [16, -98], [23, -106], [32, -117], [40, -124], [49, -125],
    [59, -138], [60, -152], [65, -166],
  ],
  // Greenland
  [
    [82, -35], [76, -18], [68, -28], [60, -44], [65, -53], [75, -58], [81, -55],
  ],
  // Cuba / Caribbean hint
  [
    [23, -84], [22, -75], [20, -76], [21, -83],
  ],
  // South America
  [
    [11, -75], [10, -62], [5, -52], [0, -49], [-6, -35], [-15, -39], [-23, -43],
    [-25, -48], [-34, -53], [-42, -64], [-54, -68], [-55, -72], [-42, -74],
    [-18, -71], [-5, -81], [4, -77],
  ],
  // UK & Ireland
  [
    [58.5, -5], [57, -2], [53, 1.5], [50.5, -1], [50.5, -5.5], [54, -5],
  ],
  // Iceland
  [
    [66, -24], [66, -14], [63.5, -15], [63.5, -23],
  ],
  // Continental Europe + Scandinavia + Mediterranean peninsulas (Iberia, Italy, Greece)
  [
    [36.2, -5.6], [37, -9], [43, -9.2], [43.5, -2], [48.5, -4.5], [51, 2], [53, 5],
    [54, 9], [57, 10], [59, 5], [63, 7], [70, 20], [70, 31], [65, 36], [60, 28],
    [54, 19], [54, 24], [46, 32], [45, 38], [41.5, 41], [41.5, 29], [40.2, 26.2],
    [40.6, 23], [37.5, 24], [36.8, 22], [39, 20], [45.5, 13.5], [44.5, 12.5],
    [40.5, 18], [38, 15.6], [41.5, 12.5], [44.4, 8.9], [43.3, 5], [41.5, 2], [36.8, -2.5],
  ],
  // Africa
  [
    [35.8, -5.5], [37, 10], [32.5, 15], [31.5, 25], [31.2, 32.3], [27, 34],
    [15, 41], [11.5, 51], [2, 45], [-10, 40.5], [-25, 33], [-34.5, 20],
    [-33.8, 18.2], [-22, 14], [-6, 12], [4, 9.5], [5, -4], [10, -15], [16, -16.5],
    [28, -13], [34, -7],
  ],
  // Madagascar
  [
    [-12.5, 49.5], [-16, 50], [-25, 47], [-25, 44], [-16, 45],
  ],
  // Anatolia, Middle East, India, Russia, China, SE Asia
  [
    [41.2, 29], [42, 35], [41.5, 41.5], [47, 45], [56, 55], [68, 60], [72, 95],
    [72, 135], [66, 172], [58, 162], [52, 141], [43, 135], [39, 128], [35, 129],
    [39, 122], [36, 120.5], [31.2, 121.6], [23, 117], [21, 108], [13, 109.5],
    [9, 105], [13.5, 100.5], [2, 103.8], [6, 100], [16, 97], [22, 90], [16, 81],
    [8.2, 77.5], [21, 72], [25, 66], [25.5, 57], [29.5, 48.5], [24.5, 54.5],
    [22.5, 59.5], [13, 45], [15, 42.5], [29.5, 35], [31.5, 34.5], [36.8, 36],
    [36.5, 29], [38.4, 26.8], [40, 26.2],
  ],
  // Japan
  [
    [43, 145], [41, 141], [35.5, 140.5], [33, 131], [36, 136], [42, 141],
  ],
  // Sri Lanka
  [
    [9.5, 80], [6, 81], [6, 79.8],
  ],
  // Sumatra & Java (Indonesia)
  [
    [5.5, 95.5], [0, 101], [-5.8, 105.5], [-3, 102],
  ],
  [
    [-6.2, 106], [-8, 114.5], [-8.8, 114], [-7, 106.5],
  ],
  // Borneo
  [
    [6.5, 117], [1, 118.5], [-3.5, 115], [-2, 110], [2, 109.5],
  ],
  // Philippines
  [
    [18, 121], [14, 123], [7, 126], [8, 122.5], [15, 120],
  ],
  // Australia
  [
    [-12, 131], [-12, 136], [-16, 139], [-11, 142.5], [-20, 149], [-28, 153.5],
    [-34, 151.3], [-38, 147], [-38, 141], [-32, 132], [-34.5, 115], [-22, 114],
    [-16, 123],
  ],
  // New Zealand
  [
    [-35, 173], [-38, 178], [-46, 168], [-42, 171],
  ],
];

// Carefully tuned label placement so Mediterranean & European ports never collide
const PORT_LABEL_OFFSETS: Record<string, { dx: number; dy: number; anchor: 'start' | 'end' | 'middle' }> = {
  istanbul: { dx: 9, dy: -8, anchor: 'start' },
  izmir: { dx: 10, dy: 8, anchor: 'start' },
  pire: { dx: -9, dy: 11, anchor: 'end' },
  cenova: { dx: -8, dy: -7, anchor: 'end' },
  rotterdam: { dx: -8, dy: -8, anchor: 'end' },
  new_york: { dx: 9, dy: 4, anchor: 'start' },
  santos: { dx: 9, dy: 4, anchor: 'start' },
  cape_town: { dx: 9, dy: 4, anchor: 'start' },
  dubai: { dx: 9, dy: 4, anchor: 'start' },
  singapur: { dx: 9, dy: -6, anchor: 'start' },
  sanghay: { dx: 9, dy: 4, anchor: 'start' },
  sidney: { dx: 9, dy: 4, anchor: 'start' },
};

export function renderWorldMapSvg(state: GameState, selectedPortId?: string): string {
  const activeShip =
    state.ships.find((s) => s.id === state.activeShipId) ?? state.ships[0] ?? null;
  const voyage: ActiveVoyage | null = state.activeVoyage;

  let routePath = '';
  let shipMarker = '';

  if (voyage) {
    const route = computeSeaRoute(voyage.fromPortId, voyage.toPortId);
    const pts = route.waypoints.map((w) => {
      const pr = project(w);
      return `${pr.x.toFixed(1)},${pr.y.toFixed(1)}`;
    });
    routePath = `
      <polyline points="${pts.join(' ')}" fill="none" stroke="#E3AE36" stroke-width="5.5" opacity="0.26" stroke-linecap="round" stroke-linejoin="round" />
      <polyline points="${pts.join(' ')}" fill="none" stroke="#FFF5E2" stroke-width="2.6" stroke-dasharray="7 5" stroke-linecap="round" stroke-linejoin="round" />
    `;
    const curLatLon = interpolateRoutePosition(route, voyage.progress);
    const nextLatLon = interpolateRoutePosition(route, Math.min(1, voyage.progress + 0.02));
    const curPos = project(curLatLon);
    const nextPos = project(nextLatLon);
    const angleDeg = (Math.atan2(nextPos.y - curPos.y, nextPos.x - curPos.x) * 180) / Math.PI + 90;

    shipMarker = `
      <g transform="translate(${curPos.x.toFixed(1)}, ${curPos.y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})">
        <circle r="11" fill="#E3AE36" opacity="0.32" />
        <polygon points="0,-8 6.5,6 0,3 -6.5,6" fill="#E3AE36" stroke="#24406B" stroke-width="1.8" />
      </g>
    `;
  } else if (activeShip?.cargo) {
    const route = computeSeaRoute(activeShip.currentPortId, activeShip.cargo.destinationPortId);
    const pts = route.waypoints.map((w) => {
      const pr = project(w);
      return `${pr.x.toFixed(1)},${pr.y.toFixed(1)}`;
    });
    routePath = `
      <polyline points="${pts.join(' ')}" fill="none" stroke="#E3AE36" stroke-width="2.4" stroke-dasharray="6 5" opacity="0.9" />
    `;
  }

  // Coastal shallow turquoise halo + warm sand coastline + lush green interior
  const coastalHaloSvg = LANDMASSES_GEO.map(
    (coords) =>
      `<polygon points="${geoPoly(coords)}" fill="none" stroke="#3AA6A8" stroke-width="9" stroke-linejoin="round" opacity="0.42" />`,
  ).join('');

  const continentsSvg = LANDMASSES_GEO.map(
    (coords) =>
      `<polygon points="${geoPoly(coords)}" fill="url(#landGrad)" stroke="#E3CDA6" stroke-width="2.0" stroke-linejoin="round" />`,
  ).join('');

  const portsSvg = PORTS.map((p) => {
    const { x, y } = project(p);
    const isHere = !voyage && activeShip?.currentPortId === p.id;
    const isDest =
      voyage?.toPortId === p.id || activeShip?.cargo?.destinationPortId === p.id || selectedPortId === p.id;
    const visited = state.visitedPorts.includes(p.id);
    const fill = isHere ? '#E3AE36' : isDest ? '#D46A3D' : visited ? '#FFF5E2' : '#E3CDA6';
    const r = isHere || isDest ? 6.2 : 4.5;
    const label = portName(p.id, state.language);
    const off = PORT_LABEL_OFFSETS[p.id] ?? { dx: 8, dy: 4, anchor: 'start' };

    return `
      <g class="map-port-pin" data-port-id="${p.id}" style="cursor:pointer;">
        ${isHere ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="#E3AE36" opacity="0.32" />` : ''}
        ${isDest ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="#D46A3D" opacity="0.28" />` : ''}
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" stroke="#1E3454" stroke-width="1.8" />
        <text x="${(x + off.dx).toFixed(1)}" y="${(y + off.dy).toFixed(1)}" text-anchor="${off.anchor}" font-size="11" font-weight="700" fill="#FFF5E2" stroke="#123145" stroke-width="3.2" paint-order="stroke">${label}</text>
      </g>
    `;
  }).join('');

  // Graticule lines
  const latLines = [60, 30, 0, -30]
    .map((lat) => {
      const y = project({ lat, lon: 0 }).y.toFixed(1);
      return `<line x1="0" y1="${y}" x2="${MAP_W}" y2="${y}" ${lat === 0 ? 'stroke-dasharray="4 4" stroke-opacity="0.35"' : ''} />`;
    })
    .join('');
  const lonLines = [-120, -60, 0, 60, 120]
    .map((lon) => {
      const x = project({ lat: 0, lon }).x.toFixed(1);
      return `<line x1="${x}" y1="0" x2="${x}" y2="${MAP_H}" />`;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${MAP_W} ${MAP_H}" class="world-map-svg" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="oceanGrad" cx="50%" cy="46%" r="65%">
          <stop offset="0%" stop-color="#1D8A9C" />
          <stop offset="62%" stop-color="#117188" />
          <stop offset="100%" stop-color="#0B546B" />
        </radialGradient>
        <linearGradient id="landGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#B9D482" />
          <stop offset="100%" stop-color="#8EB35B" />
        </linearGradient>
      </defs>
      <rect width="${MAP_W}" height="${MAP_H}" rx="12" fill="url(#oceanGrad)" />
      <g stroke="#7FD0CE" stroke-opacity="0.18" stroke-width="1">
        ${latLines}
        ${lonLines}
      </g>
      ${coastalHaloSvg}
      ${continentsSvg}
      ${routePath}
      ${portsSvg}
      ${shipMarker}
      <!-- Nautical Compass Rose -->
      <g transform="translate(62, 424)" opacity="0.68">
        <circle r="24" fill="none" stroke="#F8DCB0" stroke-width="1.2" stroke-dasharray="3 3" />
        <polygon points="0,-20 4,-4 0,-8 -4,-4" fill="#E3AE36" />
        <polygon points="0,20 4,4 0,8 -4,4" fill="#FFF5E2" />
        <polygon points="20,0 4,4 8,0 4,-4" fill="#FFF5E2" />
        <polygon points="-20,0 -4,4 -8,0 -4,-4" fill="#FFF5E2" />
        <text x="0" y="-27" text-anchor="middle" font-size="9" font-weight="800" fill="#F8DCB0">N</text>
      </g>
    </svg>
  `;
}
