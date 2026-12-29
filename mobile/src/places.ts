import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { haversine } from './routing/geo';
import { LatLng, Place, PlaceKind } from './types';

/** `nearM`: how far off the ride (in a straight line) a place can be and still be listed. */
export const PLACE_KINDS: { kind: PlaceKind; icon: string; label: string; one: string; nearM: number }[] = [
  { kind: 'waterfall', icon: '💧', label: 'Waterfalls', one: 'Waterfall', nearM: 1000 },
  { kind: 'view', icon: '🔭', label: 'Views', one: 'View', nearM: 1000 },
  { kind: 'historic', icon: '🏛️', label: 'Historic', one: 'Historic site', nearM: 500 },
  { kind: 'hike', icon: '🥾', label: 'Short hikes', one: 'Hike', nearM: 400 },
];

export const FOOD_ICON = '🍽️';
export const placeKey = (p: Place) => `${p.kind}${p.lat},${p.lng}${p.name}`;

type Row = [lat: number, lng: number, name: string, walkMi?: number, loop?: number];
type FoodRow = [lat: number, lng: number, name: string, serves: string];
type PlaceData = Partial<Record<PlaceKind, Row[]>>;
let data: Promise<PlaceData> | null = null;

// These files are built by routing-server/road-data/places.py and cover the same area as the road tiles.
const getJson = (file: string) => fetch(new URL(file, document.baseURI).toString())
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));

export function loadPlaces(): Promise<PlaceData> {
  data ??= getJson('places.json').then((j) => j.kinds).catch((e) => { data = null; throw e; });
  return data!;
}

/** Where along a ride a spot is, and how far off. On a road ridden twice, the pass nearest `preferM` counts. */
function locate(coords: LatLng[], cum: number[], lat: number, lng: number, nearM: number, preferM?: number) {
  const k = Math.cos((lat * Math.PI) / 180) * 111195;
  let offM = Infinity;
  const passes: { d: number; at: number }[] = [];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const ax = (a.lng - lng) * k, ay = (a.lat - lat) * 111195, dx = (b.lng - a.lng) * k, dy = (b.lat - a.lat) * 111195;
    const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d > nearM) continue;
    passes.push({ d, at: cum[i - 1] + t * (cum[i] - cum[i - 1]) });
    offM = Math.min(offM, d);
  }
  if (!passes.length) return null;
  const close = passes.filter((p) => p.d <= offM + (preferM === undefined ? 1 : 60));
  const best = preferM === undefined ? close[0] : close.reduce((x, y) => (Math.abs(y.at - preferM) < Math.abs(x.at - preferM) ? y : x));
  return { offM, atM: best.at };
}

const alongM = (coords: LatLng[]) => {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
  return cum;
};

function around(coords: LatLng[], pad = 0.014) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const c of coords) { s = Math.min(s, c.lat); n = Math.max(n, c.lat); w = Math.min(w, c.lng); e = Math.max(e, c.lng); }
  return (lat: number, lng: number) => lat >= s - pad && lat <= n + pad && lng >= w - pad && lng <= e + pad;
}

/** Places near a ride, in the order you'd reach them. */
export function placesAlong(coords: LatLng[], all: PlaceData): Place[] {
  const inside = around(coords), cum = alongM(coords);
  const out: Place[] = [];
  for (const { kind, one, nearM } of PLACE_KINDS) {
    for (const [lat, lng, name, walkMi] of all[kind] ?? []) {
      const at = inside(lat, lng) && locate(coords, cum, lat, lng, nearM);
      if (at) out.push({ kind, lat, lng, name: !name ? one : name.startsWith('in ') ? `${one} ${name}` : name, walkMi, ...at });
    }
  }
  // Two spots with the same name (say, two views in one park) are listed once: the one nearest the route.
  const nearest = new Map<string, Place>();
  for (const p of out) {
    const unnamed = p.name === PLACE_KINDS.find((k) => k.kind === p.kind)!.one;
    const key = unnamed ? placeKey(p) : p.kind + p.name, had = nearest.get(key);
    if (!had || p.offM < had.offM) nearest.set(key, p);
  }
  return [...nearest.values()].sort((a, b) => a.atM - b.atM);
}

/** Every few points of a ride: plenty for ranking, and much quicker. */
export const thin = (coords: LatLng[]) => coords.filter((_, i) => i % 6 === 0 || i === coords.length - 1);

/** How much more appealing the places along it make a ride (see `score` in loops.ts). */
export function placesBonus(places: Place[]): number {
  const worth: Partial<Record<PlaceKind, number>> = { waterfall: 1, view: 0.8, historic: 0.8, hike: 0.5 };
  // Each extra place adds a bit less than the one before.
  return 1.2 * Math.log(1 + places.reduce((sum, p) => sum + (worth[p.kind] ?? 0), 0));
}

const FOOD_NEAR_M = 800;
export const FOOD_WINDOW_MIN = 15;
const FOOD_TILE = 0.5;
let foodFiles: Promise<Set<string>> | null = null;
const foodLoaded = new Map<string, Promise<FoodRow[]>>();

/** Casual places to eat in the squares these points fall in. */
export async function loadFood(points: LatLng[]): Promise<FoodRow[]> {
  foodFiles ??= getJson('food/index.json').then((j: string[]) => new Set(j)).catch((e) => { foodFiles = null; throw e; });
  const files = await foodFiles;
  const names = new Set(points.map((p) => `${Math.floor((p.lng + 180) / FOOD_TILE)}_${Math.floor((p.lat + 90) / FOOD_TILE)}`));
  const rows = await Promise.all([...names].filter((n) => files.has(n)).map((n) => {
    if (!foodLoaded.has(n)) foodLoaded.set(n, getJson(`food/${n}.json`).catch((e) => { foodLoaded.delete(n); throw e; }));
    return foodLoaded.get(n)!;
  }));
  return rows.flat();
}

/** Points covering the area a ride of this length could reach. */
export function reach(start: LatLng, metres: number): LatLng[] {
  const d = Math.min(60000, metres / 2) / 111195, out: LatLng[] = [];
  const steps = Math.ceil((2 * d * 1.4) / FOOD_TILE) + 1;
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) out.push({ lat: start.lat - d + (2 * d * i) / steps, lng: start.lng + (-d + (2 * d * j) / steps) * 1.4 });
  return out;
}

/** Casual places near a ride, the ones you'd reach closest to `afterMin` minutes in first. */
export function foodAlong(ride: { coords: LatLng[]; timeS: number }, rows: FoodRow[], afterMin: number): Place[] {
  const inside = around(ride.coords, 0.011), cum = alongM(ride.coords), total = cum[cum.length - 1] || 1, rideMin = ride.timeS / 60;
  const out: Place[] = [];
  for (const [lat, lng, name, serves] of rows) {
    const at = inside(lat, lng) && locate(ride.coords, cum, lat, lng, FOOD_NEAR_M, (afterMin / rideMin) * total);
    if (at) out.push({ kind: 'food', lat, lng, name, serves, minutes: (at.atM / total) * rideMin, ...at });
  }
  const miss = (p: Place) => Math.abs(p.minutes! - afterMin) + p.offM / 100;
  return out.sort((a, b) => miss(a) - miss(b));
}

export function useFood(ride: { coords: LatLng[]; timeS: number } | null, afterMin: number | null): { places: Place[]; ready: boolean } {
  const [state, setState] = useState<{ places: Place[]; ready: boolean }>({ places: [], ready: false });
  const coords = ride?.coords, timeS = ride?.timeS;
  useEffect(() => {
    let current = true;
    setState({ places: [], ready: false });
    if (coords?.length && timeS && afterMin && Platform.OS === 'web') {
      loadFood(coords).then((rows) => { if (current) setState({ places: foodAlong({ coords, timeS }, rows, afterMin), ready: true }); }).catch(() => {});
    }
    return () => { current = false; };
  }, [coords, timeS, afterMin]);
  return state;
}

export function usePlaces(coords?: LatLng[]): Place[] {
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => {
    let current = true;
    setPlaces([]);
    if (coords?.length && Platform.OS === 'web') {
      // Places are an extra: if they don't load, the ride still works.
      loadPlaces().then((all) => { if (current) setPlaces(placesAlong(coords, all)); }).catch(() => {});
    }
    return () => { current = false; };
  }, [coords]);
  return places;
}
