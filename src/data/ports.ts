export interface LatLon {
  lat: number;
  lon: number;
}

export interface PortDef {
  id: string;
  nameTr: string;
  nameEn: string;
  lat: number;
  lon: number;
  region: 'med' | 'europe' | 'americas' | 'africa' | 'middle_east' | 'asia' | 'oceania';
}

export const PORTS: readonly PortDef[] = [
  { id: 'istanbul', nameTr: 'İstanbul', nameEn: 'Istanbul', lat: 41.01, lon: 28.97, region: 'med' },
  { id: 'izmir', nameTr: 'İzmir', nameEn: 'Izmir', lat: 38.42, lon: 27.14, region: 'med' },
  { id: 'pire', nameTr: 'Pire', nameEn: 'Piraeus', lat: 37.94, lon: 23.64, region: 'med' },
  { id: 'cenova', nameTr: 'Cenova', nameEn: 'Genoa', lat: 44.41, lon: 8.93, region: 'med' },
  { id: 'rotterdam', nameTr: 'Rotterdam', nameEn: 'Rotterdam', lat: 51.92, lon: 4.48, region: 'europe' },
  { id: 'new_york', nameTr: 'New York', nameEn: 'New York', lat: 40.71, lon: -74.01, region: 'americas' },
  { id: 'santos', nameTr: 'Santos', nameEn: 'Santos', lat: -23.96, lon: -46.33, region: 'americas' },
  { id: 'cape_town', nameTr: 'Cape Town', nameEn: 'Cape Town', lat: -33.92, lon: 18.42, region: 'africa' },
  { id: 'dubai', nameTr: 'Dubai', nameEn: 'Dubai', lat: 25.27, lon: 55.29, region: 'middle_east' },
  { id: 'singapur', nameTr: 'Singapur', nameEn: 'Singapore', lat: 1.26, lon: 103.82, region: 'asia' },
  { id: 'sanghay', nameTr: 'Şanghay', nameEn: 'Shanghai', lat: 31.23, lon: 121.47, region: 'asia' },
  { id: 'sidney', nameTr: 'Sidney', nameEn: 'Sydney', lat: -33.86, lon: 151.21, region: 'oceania' },
] as const;

export const PORT_MAP: Record<string, PortDef> = Object.fromEntries(
  PORTS.map((p) => [p.id, p]),
);

// Maritime sea waypoints carefully placed in open water so routes never cross continents.
const SEA_NODES: Record<string, LatLon> = {
  // Ports
  ...Object.fromEntries(PORTS.map((p) => [p.id, { lat: p.lat, lon: p.lon }])),
  // Sea lanes
  wp_dardanelles: { lat: 40.0, lon: 26.0 },
  wp_aegean: { lat: 37.4, lon: 25.2 },
  wp_ionian: { lat: 36.4, lon: 18.0 },
  wp_sicily: { lat: 37.8, lon: 11.2 },
  wp_ligurian: { lat: 42.5, lon: 9.0 },
  wp_west_med: { lat: 37.0, lon: 1.5 },
  wp_gibraltar: { lat: 35.9, lon: -5.6 },
  wp_finisterre: { lat: 43.3, lon: -9.8 },
  wp_channel: { lat: 49.5, lon: -4.5 },
  wp_dover: { lat: 51.1, lon: 1.6 },
  wp_north_atlantic_e: { lat: 46.5, lon: -28.0 },
  wp_north_atlantic_w: { lat: 43.0, lon: -54.0 },
  wp_canary: { lat: 27.5, lon: -18.5 },
  wp_cape_verde: { lat: 14.5, lon: -26.0 },
  wp_mid_atlantic: { lat: 2.0, lon: -28.0 },
  wp_brazil_ne: { lat: -8.5, lon: -33.0 },
  wp_west_africa: { lat: 3.0, lon: -13.0 },
  wp_angola: { lat: -15.0, lon: 7.0 },
  wp_cape_south: { lat: -36.2, lon: 20.0 },
  wp_madagascar_s: { lat: -28.0, lon: 44.0 },
  wp_east_med: { lat: 33.5, lon: 29.5 },
  wp_suez_n: { lat: 31.3, lon: 32.3 },
  wp_red_sea: { lat: 20.5, lon: 38.5 },
  wp_aden: { lat: 12.2, lon: 45.0 },
  wp_arabian: { lat: 17.5, lon: 59.0 },
  wp_hormuz: { lat: 26.2, lon: 56.5 },
  wp_india_s: { lat: 5.5, lon: 79.5 },
  wp_malacca_w: { lat: 5.5, lon: 96.5 },
  wp_south_china: { lat: 12.0, lon: 112.5 },
  wp_taiwan_strait: { lat: 23.5, lon: 119.5 },
  wp_java_sea: { lat: -6.5, lon: 114.0 },
  wp_timor_sea: { lat: -11.5, lon: 132.0 },
  wp_coral_sea: { lat: -19.0, lon: 154.0 },
  wp_indian_mid: { lat: -18.0, lon: 78.0 },
  wp_australia_sw: { lat: -36.5, lon: 115.0 },
  wp_bass_strait: { lat: -39.5, lon: 146.5 },
};

const SEA_EDGES: readonly [string, string][] = [
  // Mediterranean & Aegean
  ['istanbul', 'wp_dardanelles'],
  ['wp_dardanelles', 'izmir'],
  ['wp_dardanelles', 'wp_aegean'],
  ['izmir', 'wp_aegean'],
  ['pire', 'wp_aegean'],
  ['wp_aegean', 'wp_ionian'],
  ['wp_aegean', 'wp_east_med'],
  ['wp_ionian', 'wp_sicily'],
  ['wp_ionian', 'wp_east_med'],
  ['wp_sicily', 'wp_ligurian'],
  ['wp_ligurian', 'cenova'],
  ['wp_sicily', 'wp_west_med'],
  ['wp_ligurian', 'wp_west_med'],
  ['wp_west_med', 'wp_gibraltar'],

  // Atlantic & Northern Europe
  ['wp_gibraltar', 'wp_finisterre'],
  ['wp_finisterre', 'wp_channel'],
  ['wp_channel', 'wp_dover'],
  ['wp_dover', 'rotterdam'],
  ['wp_channel', 'wp_north_atlantic_e'],
  ['wp_finisterre', 'wp_north_atlantic_e'],
  ['wp_gibraltar', 'wp_north_atlantic_e'],
  ['wp_north_atlantic_e', 'wp_north_atlantic_w'],
  ['wp_north_atlantic_w', 'new_york'],

  // South Atlantic & Americas
  ['wp_gibraltar', 'wp_canary'],
  ['wp_canary', 'wp_cape_verde'],
  ['wp_cape_verde', 'wp_mid_atlantic'],
  ['wp_mid_atlantic', 'wp_brazil_ne'],
  ['wp_brazil_ne', 'santos'],
  ['new_york', 'wp_cape_verde'],
  ['new_york', 'wp_brazil_ne'],
  ['wp_cape_verde', 'wp_west_africa'],
  ['wp_west_africa', 'wp_angola'],
  ['wp_angola', 'cape_town'],
  ['santos', 'cape_town'],

  // Suez, Middle East & Indian Ocean
  ['wp_east_med', 'wp_suez_n'],
  ['wp_suez_n', 'wp_red_sea'],
  ['wp_red_sea', 'wp_aden'],
  ['wp_aden', 'wp_arabian'],
  ['wp_arabian', 'wp_hormuz'],
  ['wp_hormuz', 'dubai'],
  ['wp_arabian', 'wp_india_s'],
  ['wp_aden', 'wp_madagascar_s'],
  ['cape_town', 'wp_cape_south'],
  ['wp_cape_south', 'wp_madagascar_s'],
  ['wp_cape_south', 'wp_indian_mid'],
  ['wp_madagascar_s', 'wp_arabian'],
  ['wp_madagascar_s', 'wp_indian_mid'],
  ['wp_indian_mid', 'wp_india_s'],
  ['wp_indian_mid', 'wp_australia_sw'],

  // Asia & Oceania
  ['wp_india_s', 'wp_malacca_w'],
  ['wp_malacca_w', 'singapur'],
  ['singapur', 'wp_south_china'],
  ['wp_south_china', 'wp_taiwan_strait'],
  ['wp_taiwan_strait', 'sanghay'],
  ['singapur', 'wp_java_sea'],
  ['wp_java_sea', 'wp_timor_sea'],
  ['wp_timor_sea', 'wp_coral_sea'],
  ['wp_coral_sea', 'sidney'],
  ['wp_australia_sw', 'wp_bass_strait'],
  ['wp_bass_strait', 'sidney'],
  ['wp_taiwan_strait', 'wp_coral_sea'],
];

/** Haversine distance in nautical miles (1 nm = 1.852 km, Earth radius ≈ 3440.065 nm). */
export function haversineNm(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Build adjacency list once
const ADJ = new Map<string, { to: string; dist: number }[]>();
for (const [u, v] of SEA_EDGES) {
  const nu = SEA_NODES[u];
  const nv = SEA_NODES[v];
  if (!nu || !nv) continue;
  const d = haversineNm(nu, nv);
  if (!ADJ.has(u)) ADJ.set(u, []);
  if (!ADJ.has(v)) ADJ.set(v, []);
  ADJ.get(u)!.push({ to: v, dist: d });
  ADJ.get(v)!.push({ to: u, dist: d });
}

export interface SeaRoute {
  fromPortId: string;
  toPortId: string;
  waypoints: LatLon[];
  distanceNm: number;
  isNorthernRoute: boolean;
}

const routeCache = new Map<string, SeaRoute>();

export function computeSeaRoute(fromPortId: string, toPortId: string): SeaRoute {
  const key = `${fromPortId}->${toPortId}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  if (fromPortId === toPortId) {
    const p = SEA_NODES[fromPortId];
    return {
      fromPortId,
      toPortId,
      waypoints: [p],
      distanceNm: 0,
      isNorthernRoute: false,
    };
  }

  // Dijkstra
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const unvisited = new Set<string>(Object.keys(SEA_NODES));
  dist.set(fromPortId, 0);

  while (unvisited.size > 0) {
    let bestNode: string | null = null;
    let bestDist = Infinity;
    for (const node of unvisited) {
      const d = dist.get(node) ?? Infinity;
      if (d < bestDist) {
        bestDist = d;
        bestNode = node;
      }
    }
    if (!bestNode || bestDist === Infinity) break;
    if (bestNode === toPortId) break;
    unvisited.delete(bestNode);

    const neighbors = ADJ.get(bestNode) ?? [];
    for (const edge of neighbors) {
      if (!unvisited.has(edge.to)) continue;
      const alt = bestDist + edge.dist;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, bestNode);
      }
    }
  }

  const nodeIds: string[] = [];
  let cur: string | undefined = toPortId;
  while (cur) {
    nodeIds.unshift(cur);
    if (cur === fromPortId) break;
    cur = prev.get(cur);
  }

  const waypoints = nodeIds.map((id) => SEA_NODES[id]);
  let totalNm = 0;
  let maxLat = -90;
  for (let i = 0; i < waypoints.length; i++) {
    if (waypoints[i].lat > maxLat) maxLat = waypoints[i].lat;
    if (i > 0) totalNm += haversineNm(waypoints[i - 1], waypoints[i]);
  }

  // Northern route: reaches >= 42°N in the North Atlantic / North Sea corridor
  const isNorthernRoute =
    maxLat >= 45 ||
    nodeIds.includes('wp_north_atlantic_e') ||
    nodeIds.includes('wp_north_atlantic_w') ||
    nodeIds.includes('rotterdam');

  const route: SeaRoute = {
    fromPortId,
    toPortId,
    waypoints,
    distanceNm: Math.round(totalNm),
    isNorthernRoute,
  };
  routeCache.set(key, route);
  return route;
}

export function interpolateRoutePosition(route: SeaRoute, progress01: number): LatLon {
  const pts = route.waypoints;
  if (pts.length === 0) return { lat: 0, lon: 0 };
  if (pts.length === 1 || progress01 <= 0) return pts[0];
  if (progress01 >= 1) return pts[pts.length - 1];

  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversineNm(pts[i - 1], pts[i]);
    segLens.push(d);
    total += d;
  }

  let target = progress01 * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const t = segLens[i] > 0 ? target / segLens[i] : 0;
      return {
        lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * t,
        lon: pts[i].lon + (pts[i + 1].lon - pts[i].lon) * t,
      };
    }
    target -= segLens[i];
  }
  return pts[pts.length - 1];
}
