import { LatLng, PlannedRoute, Waypoint } from '../types';
import { cellKey, cellSet, destination, haversine, jaccard, resample } from './geo';
import { planRoute } from './brouter';

export type LoopTarget = { kind: 'miles'; value: number } | { kind: 'minutes'; value: number };

export type LoopCandidate = PlannedRoute & { bearing: number; score: number };

const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];
const SPREAD = 60; // degrees either side of the loop's main bearing
// Perimeter of start→A→B→start with A,B at radius r, ±SPREAD: 2r + 2r·sin(SPREAD) ≈ 3.15r.
// Roads wind ~1.35x vs straight lines.
const ROAD_FACTOR = 1.35;
const PERIMETER_PER_R = 2 + 2 * Math.sin((SPREAD * Math.PI) / 180);
const ASSUMED_MPH = 30;
const LOOP_TIMEOUT_MS = 5000; // candidates are disposable; drop slow/unroutable ones // back-road average, only for the first radius guess

function targetMeters(t: LoopTarget) {
  const miles = t.kind === 'miles' ? t.value : (t.value / 60) * ASSUMED_MPH;
  return miles * 1609.34;
}

function lengthError(r: PlannedRoute, t: LoopTarget) {
  return t.kind === 'miles' ? r.distanceM / (t.value * 1609.34) : r.timeS / (t.value * 60);
}

function score(r: PlannedRoute, t: LoopTarget) {
  const s = r.stats!;
  const lenOff = Math.abs(lengthError(r, t) - 1);
  return (
    1.0 * s.backRoadShare +
    1.0 * (1.6 - Math.min(s.avgCost, 2.6)) - // pleasantness from the routing profile
    1.5 * s.bigRoadShare +
    0.4 * Math.min(s.curvinessDegPerMi / 400, 1) -
    1.5 * s.overlap -
    1.2 * Math.max(0, lenOff - 0.1)
  );
}

function loopWaypoints(start: Waypoint, r: number, b: number): Waypoint[] {
  return [start, destination(start, r, b - SPREAD), destination(start, r, b + SPREAD)];
}

/** Run async tasks with limited concurrency (be polite to the public BRouter server). */
async function pool<T>(tasks: (() => Promise<T>)[], n: number): Promise<(T | null)[]> {
  const out: (T | null)[] = new Array(tasks.length).fill(null);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < tasks.length) {
        const k = i++;
        try { out[k] = await tasks[k](); } catch { out[k] = null; }
      }
    }),
  );
  return out;
}

export async function suggestLoops(
  start: Waypoint,
  target: LoopTarget,
  onProgress?: (msg: string) => void,
  count = 3,
): Promise<LoopCandidate[]> {
  const r0 = targetMeters(target) / (PERIMETER_PER_R * ROAD_FACTOR);

  onProgress?.('Exploring 8 directions…');
  const first = await pool(
    BEARINGS.map((b) => async () => ({ b, r: r0, route: await planRoute(loopWaypoints(start, r0, b), true, LOOP_TIMEOUT_MS) })),
    4,
  );

  // Second pass: rescale radius for candidates that missed the target length by >15%.
  onProgress?.('Tuning loop lengths…');
  const tuned = await pool(
    first.map((c) => async () => {
      if (!c) return null;
      const err = lengthError(c.route, target);
      if (Math.abs(err - 1) <= 0.15) return c;
      const r = c.r / Math.min(2, Math.max(0.5, err));
      const route = await planRoute(loopWaypoints(start, r, c.b), true, LOOP_TIMEOUT_MS);
      return Math.abs(lengthError(route, target) - 1) < Math.abs(err - 1) ? { b: c.b, r, route } : c;
    }),
    4,
  );

  let ranked = tuned
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ ...c.route, bearing: c.b, score: score(c.route, target) }))
    .sort((a, b) => b.score - a.score);

  // Third pass: remove dead-end spurs (turn point landed at the end of a road) on the best few.
  onProgress?.('Smoothing loops…');
  const fixed = await pool(
    ranked.slice(0, 5).map((c) => async () => {
      const wps = trimSpur(c);
      if (!wps) return c;
      const route = await planRoute(wps, true, LOOP_TIMEOUT_MS);
      const s = score(route, target);
      return s > c.score ? { ...route, bearing: c.bearing, score: s } : c;
    }),
    4,
  );
  ranked = [...fixed.map((c, i) => c ?? ranked[i]), ...ranked.slice(5)].sort((a, b) => b.score - a.score);

  // Pick top-N that are meaningfully different from each other.
  const picked: { c: LoopCandidate; cells: Set<string> }[] = [];
  // Prefer real loops: drop heavy out-and-backs unless there's nothing else.
  const loopy = ranked.filter((c) => c.stats!.overlap <= 0.25);
  for (const c of loopy.length ? loopy : ranked) {
    const cells = cellSet(c.coords);
    if (picked.every((p) => jaccard(p.cells, cells) < 0.35)) picked.push({ c, cells });
    if (picked.length === count) break;
  }
  return picked.map((p) => p.c);
}

/**
 * Find the longest out-and-back spur and, if it ends at a turn point (not the start),
 * return waypoints with that turn point moved to the spur's base. Null if no spur.
 */
function trimSpur(r: PlannedRoute): Waypoint[] | null {
  const pts = resample(r.coords, 25);
  const firstSeen = new Map<string, number>();
  const repeat: boolean[] = pts.map((p, i) => {
    const k = cellKey(p);
    const s = firstSeen.get(k);
    if (s === undefined) { firstSeen.set(k, i); return false; }
    return i - s > 12;
  });
  // Longest run of consecutive repeated points = the return leg of the biggest spur.
  let best = { a: -1, b: -1 };
  for (let i = 0, a = -1; i <= pts.length; i++) {
    if (i < pts.length && repeat[i]) { if (a < 0) a = i; continue; }
    // Runs that reach the route's end are the shared home stem, not a spur.
    if (a >= 0 && i < pts.length - 2 && i - 1 - a > best.b - best.a) best = { a, b: i - 1 };
    a = -1;
  }
  if (best.a < 0 || best.b - best.a < 20) return null; // < ~500 m: ignore
  const tip = pts[best.a], base = pts[best.b];
  // Which waypoint is the spur tip near? Never move the start.
  let wi = -1, wd = Infinity;
  r.waypoints.forEach((w, i) => { const d = haversine(w, tip); if (d < wd) { wd = d; wi = i; } });
  if (wi <= 0 || wd > 3000) return null;
  return r.waypoints.map((w, i) => (i === wi ? { ...base } : w));
}

export const compass =(b: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
export type { LatLng };
