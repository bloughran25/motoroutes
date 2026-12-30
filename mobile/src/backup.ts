import { haversine } from './routing/geo';
import { getPlaces, getRides, getRoutes, MAX_PLACES, mergeSaved } from './storage';
import { RideLog, SavedPlace, SavedRoute } from './types';

// One file with everything saved on this device. `app` identifies it: keep it, or older backups stop loading.
const APP = 'motoroutes-backup';
const VERSION = 1;
type Backup = { app: typeof APP; version: number; savedAt: string; routes: SavedRoute[]; rides: RideLog[]; places: SavedPlace[] };
export type Counts = { routes: number; rides: number; places: number };

const some = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);
export const describe = (c: Counts) =>
  [...some(c.routes, 'saved route'), ...some(c.rides, 'ride log'), ...some(c.places, 'saved start')].join(', ').replace(/, ([^,]*)$/, ' and $1');

const count = (b: { routes: unknown[]; rides: unknown[]; places: unknown[] }): Counts => ({ routes: b.routes.length, rides: b.rides.length, places: b.places.length });

/** Hands the file to the phone's share sheet, or downloads it. */
export async function backUp(): Promise<{ counts: Counts; how: 'shared' | 'downloaded' } | 'empty' | 'cancelled'> {
  const [routes, rides, places] = await Promise.all([getRoutes(), getRides(), getPlaces()]);
  if (!routes.length && !rides.length && !places.length) return 'empty';
  const body: Backup = { app: APP, version: VERSION, savedAt: new Date().toISOString(), routes, rides, places };
  const file = new File([JSON.stringify(body)], `Bikers-Detour-backup-${new Date().toLocaleDateString('en-CA')}.json`, { type: 'application/json' });
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return { counts: count(body), how: 'shared' };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // Sharing isn't available after all: download instead.
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return { counts: count(body), how: 'downloaded' };
}

const num = (...v: unknown[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x));
const str = (...v: unknown[]) => v.every((x) => typeof x === 'string');
const spot = (p: any) => !!p && num(p.lat, p.lng);
const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter(Boolean) : []);
const isRoute = (r: any) => str(r.id, r.name, r.createdAt) && num(r.distanceM, r.timeS)
  && Array.isArray(r.coords) && r.coords.length > 1 && r.coords.every(spot) && Array.isArray(r.waypoints) && r.waypoints.every(spot);
const isRide = (r: any) => str(r.id, r.routeId, r.date) && num(r.durationMin, r.rating) && r.rating >= 0 && r.rating <= 5;
const isPlace = (p: any) => str(p.id, p.name) && spot(p);

export class NotABackup extends Error {}

/** Adds what's in a backup file to what's here. Never changes or removes anything already saved. */
export async function restore(text: string): Promise<{ added: Counts; noRoom: string[] }> {
  let b: any;
  try { b = JSON.parse(text); } catch { throw new NotABackup(); }
  if (b?.app !== APP) throw new NotABackup();
  const [routes, rides, places] = await Promise.all([getRoutes(), getRides(), getPlaces()]);
  const fresh = <T extends { id: string }>(items: T[], have: T[]) => {
    const ids = new Set(have.map((x) => x.id));
    return items.filter((x) => !ids.has(x.id) && ids.add(x.id));
  };
  const newRoutes = fresh<SavedRoute>(list(b.routes).filter(isRoute), routes);
  const known = new Set([...routes, ...newRoutes].map((r) => r.id));
  const newRides = fresh<RideLog>(list(b.rides).filter((r) => isRide(r) && known.has(r.routeId)), rides);
  const newPlaces: SavedPlace[] = [], noRoom: string[] = [];
  for (const p of fresh<SavedPlace>(list(b.places).filter(isPlace), places)) {
    const have = [...places, ...newPlaces];
    if (have.some((q) => haversine(p, q) < 30)) continue;
    if (have.length < MAX_PLACES) newPlaces.push(p); else noRoom.push(p.name);
  }
  await mergeSaved(newRoutes, newRides, newPlaces);
  return { added: count({ routes: newRoutes, rides: newRides, places: newPlaces }), noRoom };
}
