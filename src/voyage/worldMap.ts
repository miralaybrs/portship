import { PORTS, computeSeaRoute, interpolateRoutePosition, type LatLon } from '../data/ports';
import type { ActiveVoyage, GameState } from '../core/gameState';
import { portName } from '../i18n/i18n';

const MAP_W = 1000;
const MAP_H = 480;

function project(p: LatLon): { x: number; y: number } {
  const x = ((p.lon + 180) / 360) * MAP_W;
  const y = ((85 - p.lat) / 150) * MAP_H;
  return { x, y };
}

// Stylized low-poly continent polygons for the warm-palette SVG world map
const CONTINENT_POLYS: readonly string[] = [
  // North America
  '72,88 180,68 275,92 315,152 268,205 224,225 186,216 156,192 122,158',
  // Greenland
  '345,38 410,32 426,74 375,92 342,68',
  // South America
  '258,238 320,248 392,298 372,366 324,432 292,428 286,356 266,294',
  // Europe
  '472,78 552,66 604,96 588,144 548,154 510,162 478,154 462,126',
  // Africa
  '462,174 544,174 598,214 630,246 604,334 558,392 522,382 504,296 456,244',
  // Asia
  '600,74 755,60 885,92 910,145 845,204 790,236 742,216 692,248 648,218 602,196 584,148',
  // SE Asia / Indonesia stylized
  '778,266 840,276 865,292 806,292 770,278',
  // Australia
  '816,326 894,322 936,368 914,412 848,404 808,368',
  // UK
  '478,108 494,104 498,126 480,128',
  // Japan
  '882,146 902,138 906,168 886,174',
];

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
      <polyline points="${pts.join(' ')}" fill="none" stroke="#FFF5E2" stroke-width="3.2" stroke-dasharray="8 6" opacity="0.92" />
    `;
    const curPos = project(interpolateRoutePosition(route, voyage.progress));
    shipMarker = `
      <g transform="translate(${curPos.x.toFixed(1)}, ${curPos.y.toFixed(1)})">
        <circle r="11" fill="#E3AE36" opacity="0.32" />
        <polygon points="0,-8 7,6 0,3 -7,6" fill="#E3AE36" stroke="#24406B" stroke-width="1.8" />
      </g>
    `;
  } else if (activeShip?.cargo) {
    const route = computeSeaRoute(activeShip.currentPortId, activeShip.cargo.destinationPortId);
    const pts = route.waypoints.map((w) => {
      const pr = project(w);
      return `${pr.x.toFixed(1)},${pr.y.toFixed(1)}`;
    });
    routePath = `
      <polyline points="${pts.join(' ')}" fill="none" stroke="#E3AE36" stroke-width="2.6" stroke-dasharray="6 5" opacity="0.85" />
    `;
  }

  const continentsSvg = CONTINENT_POLYS.map(
    (pts) =>
      `<polygon points="${pts}" fill="#A9C774" stroke="#E3CDA6" stroke-width="2.4" stroke-linejoin="round" />`,
  ).join('');

  const portsSvg = PORTS.map((p) => {
    const { x, y } = project(p);
    const isHere = !voyage && activeShip?.currentPortId === p.id;
    const isDest =
      voyage?.toPortId === p.id || activeShip?.cargo?.destinationPortId === p.id || selectedPortId === p.id;
    const visited = state.visitedPorts.includes(p.id);
    const fill = isHere ? '#E3AE36' : isDest ? '#D46A3D' : visited ? '#FFF5E2' : '#E3CDA6';
    const r = isHere || isDest ? 7 : 5;
    const label = portName(p.id, state.language);
    return `
      <g class="map-port-pin" data-port-id="${p.id}" style="cursor:pointer;">
        ${isHere ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" fill="#E3AE36" opacity="0.3" />` : ''}
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" stroke="#24406B" stroke-width="2" />
        <text x="${(x + 9).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="11" font-weight="700" fill="#FFF5E2" stroke="#18364A" stroke-width="2.8" paint-order="stroke">${label}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${MAP_W} ${MAP_H}" class="world-map-svg" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="seaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0F6F86" />
          <stop offset="50%" stop-color="#1E8799" />
          <stop offset="100%" stop-color="#0F6F86" />
        </linearGradient>
      </defs>
      <rect width="${MAP_W}" height="${MAP_H}" rx="12" fill="url(#seaGrad)" />
      <!-- Subtle latitude/longitude grid -->
      <g stroke="#3AA6A8" stroke-opacity="0.22" stroke-width="1">
        <line x1="0" y1="120" x2="${MAP_W}" y2="120" />
        <line x1="0" y1="240" x2="${MAP_W}" y2="240" />
        <line x1="0" y1="360" x2="${MAP_W}" y2="360" />
        <line x1="250" y1="0" x2="250" y2="${MAP_H}" />
        <line x1="500" y1="0" x2="500" y2="${MAP_H}" />
        <line x1="750" y1="0" x2="750" y2="${MAP_H}" />
      </g>
      ${continentsSvg}
      ${routePath}
      ${portsSvg}
      ${shipMarker}
    </svg>
  `;
}
