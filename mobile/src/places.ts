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

export const placeKey = (p: Place) => `${p.kind}${p.lat},${p.lng}`;

type Row = [lat: number, lng: number, name: string, walkMi?: number, loop?: number];
let data: Promise<Record<PlaceKind, Row[]>> | null = null;

// Built by routing-server/road-data/places.py; covers the same area as the road tiles.
function load() {
  data ??= fetch(new URL('places.json', document.baseURI).toString())
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((j) => j.kinds)
    .catch((e) => { data = null; throw e; });
  return data;
}

/** Places near a ride, in the order you'd reach them. */
export function placesAlong(coords: LatLng[], all: Record<PlaceKind, Row[]>): Place[] {
  let s = 90, w = 180, n = -90, e = -180;
  for (const c of coords) { s = Math.min(s, c.lat); n = Math.max(n, c.lat); w = Math.min(w, c.lng); e = Math.max(e, c.lng); }
  const pad = 0.014;
  const out: Place[] = [];
  for (const { kind, one, nearM } of PLACE_KINDS) {
    for (const [lat, lng, name, walkMi] of all[kind] ?? []) {
      if (lat < s - pad || lat > n + pad || lng < w - pad || lng > e + pad) continue;
      const k = Math.cos((lat * Math.PI) / 180) * 111195;
      let offM = Infinity, atM = 0, done = 0;
      for (let i = 1; i < coords.length; i++) {
        const a = coords[i - 1], b = coords[i], len = haversine(a, b);
        const ax = (a.lng - lng) * k, ay = (a.lat - lat) * 111195, dx = (b.lng - a.lng) * k, dy = (b.lat - a.lat) * 111195;
        const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < offM - 1) { offM = d; atM = done + t * len; }
        done += len;
      }
      if (offM <= nearM) out.push({ kind, lat, lng, name: !name ? one : name.startsWith('in ') ? `${one} ${name}` : name, walkMi, atM, offM });
    }
  }
  // Two spots with the same name (say, two views in one park) are listed once: the one nearest the route.
  const nearest = new Map<string, Place>();
  for (const p of out) {
    const key = p.kind + p.name, had = p.name === PLACE_KINDS.find((k) => k.kind === p.kind)!.one ? undefined : nearest.get(key);
    if (!had) nearest.set(nearest.has(key) ? placeKey(p) : key, p);
    else if (p.offM < had.offM) nearest.set(key, p);
  }
  return [...nearest.values()].sort((a, b) => a.atM - b.atM);
}

export function usePlaces(coords?: LatLng[]): Place[] {
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => {
    let current = true;
    setPlaces([]);
    if (coords?.length && Platform.OS === 'web') {
      // Places are an extra: if they don't load, the ride still works.
      load().then((all) => { if (current) setPlaces(placesAlong(coords, all)); }).catch(() => {});
    }
    return () => { current = false; };
  }, [coords]);
  return places;
}
