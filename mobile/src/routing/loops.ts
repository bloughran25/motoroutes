import { LatLng, PlannedRoute, Waypoint } from '../types';
import { cellKey, cellSet, destination, haversine, jaccard, resample } from './geo';
import { isLocal, localTurnPoint } from './local';
import { adaptiveTimeout, isServerBusy, planRoute } from './brouter';

export type LoopTarget = { kind: 'miles'; min: number; max: number } | { kind: 'minutes'; value: number };

export type LoopCandidate = PlannedRoute & { bearing: number; score: number };

const BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];
// Overlap counts only the return pass, so 0.1 means about 20% of the ride is on a road used twice.
const MAX_OVERLAP = 0.1;
// Roads wind ~1.35x vs straight lines.
const ROAD_FACTOR = 1.35;
// Perimeter of start→A→B→start with A,B at radius r, ±spread degrees: 2r + 2r·sin(spread).
const perimeterPerR = (spread: number) => 2 + 2 * Math.sin((spread * Math.PI) / 180);
const ASSUMED_MPH = 30; // back-road average, only for the first radius guess
// The public server answers in 1-2 s when quiet but 10-20 s when busy (see adaptiveTimeout).
// After this long, stop refining and show the best loops found so far.
const SEARCH_BUDGET_MS = 60000;

const SERVER_BUSY = 'The free route service is very busy right now. Please try again in a few minutes.';

function targetMeters(t: LoopTarget) {
  const miles = t.kind === 'miles' ? (t.min + t.max) / 2 : (t.value / 60) * ASSUMED_MPH;
  return miles * 1609.34;
}

function lengthError(r: PlannedRoute, t: LoopTarget) {
  return t.kind === 'miles' ? r.distanceM / targetMeters(t) : r.timeS / (t.value * 60);
}

const milesInRange = (r: PlannedRoute, t: { min: number; max: number }) =>
  r.distanceM >= t.min * 1609.34 && r.distanceM <= t.max * 1609.34;

/** Close enough that resizing the loop isn't worth another request. */
function lengthIsFine(r: PlannedRoute, t: LoopTarget) {
  return t.kind === 'miles' ? milesInRange(r, t) : Math.abs(lengthError(r, t) - 1) <= 0.15;
}

function score(r: PlannedRoute, t: LoopTarget) {
  const s = r.stats!;
  // Anywhere inside a mile range is equally good.
  const lenOff = t.kind === 'miles' && milesInRange(r, t) ? 0 : Math.abs(lengthError(r, t) - 1);
  return (
    1.0 * s.backRoadShare +
    1.0 * (1.6 - Math.min(s.avgCost, 2.6)) - // pleasantness from the routing profile
    1.5 * s.bigRoadShare +
    0.4 * Math.min(s.curvinessDegPerMi / 400, 1) -
    3 * s.overlap -
    1.2 * Math.max(0, lenOff - 0.1)
  );
}

/** Why a suggestion isn't what the rider asked for, or null if it's a true loop of about the right length. */
export function loopProblem(r: PlannedRoute, t: LoopTarget): 'backtracks' | 'length' | null {
  if (r.stats!.overlap > MAX_OVERLAP) return 'backtracks';
  const ok = t.kind === 'miles' ? milesInRange(r, t) : Math.abs(lengthError(r, t) - 1) <= 0.35;
  return ok ? null : 'length';
}

async function loopWaypoints(start: Waypoint, r: number, { b, spread }: Shape): Promise<Waypoint[]> {
  const [p, q] = [b - spread, b + spread].map((deg) => destination(start, r, deg));
  return [start, await localTurnPoint(start, p), await localTurnPoint(start, q)];
}

/** Run async tasks with limited concurrency (be polite to the public BRouter server). */
async function pool<T>(tasks: (() => Promise<T>)[], n: number, onError?: (e: unknown) => void): Promise<(T | null)[]> {
  const out: (T | null)[] = new Array(tasks.length).fill(null);
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < tasks.length) {
        const k = i++;
        try { out[k] = await tasks[k](); } catch (e) { out[k] = null; onError?.(e); }
      }
    }),
  );
  return out;
}

type Shape = { b: number; spread: number };

/** Route a batch of loop shapes, resize them toward the target length and trim dead-end spurs. */
async function buildCandidates(
  start: Waypoint, target: LoopTarget, shapes: Shape[], deadline: number,
  onProgress?: (msg: string) => void, onError?: (e: unknown) => void,
): Promise<LoopCandidate[]> {
  const outOfTime = () => Date.now() > deadline;
  const first = await pool(
    shapes.map((sh) => async () => {
      const r = targetMeters(target) / (perimeterPerR(sh.spread) * ROAD_FACTOR);
      return { sh, r, route: await planRoute(await loopWaypoints(start, r, sh), true, adaptiveTimeout) };
    }),
    4,
    onError,
  );

  // Rescale radius for candidates that missed the target length.
  onProgress?.('Tuning loop lengths…');
  const tuned = await pool(
    first.map((c) => async () => {
      if (!c) return null;
      const err = lengthError(c.route, target);
      if (lengthIsFine(c.route, target) || outOfTime()) return c;
      const r = c.r / Math.min(2, Math.max(0.5, err));
      try {
        const route = await planRoute(await loopWaypoints(start, r, c.sh), true, adaptiveTimeout);
        return Math.abs(lengthError(route, target) - 1) < Math.abs(err - 1) ? { sh: c.sh, r, route } : c;
      } catch {
        return c; // resized turn points unroutable (e.g. in a lake): keep the original
      }
    }),
    4,
  );

  const ranked = tuned
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ ...c.route, bearing: c.sh.b, score: score(c.route, target) }))
    .sort((a, b) => b.score - a.score);

  // Remove dead-end spurs (turn point landed at the end of a road) on the best few.
  onProgress?.('Smoothing loops…');
  const fixed = await pool(
    ranked.slice(0, 5).map((c) => async () => {
      const wps = trimSpur(c);
      if (!wps || outOfTime()) return c;
      const route = await planRoute(wps, true, adaptiveTimeout);
      const s = score(route, target);
      return s > c.score ? { ...route, bearing: c.bearing, score: s } : c;
    }),
    4,
  );
  return [...fixed.map((c, i) => c ?? ranked[i]), ...ranked.slice(5)];
}

/** Best-first, skipping loops that mostly use the same roads as one already picked. */
function pickDistinct(cands: LoopCandidate[], count: number): LoopCandidate[] {
  const picked: { c: LoopCandidate; cells: Set<string> }[] = [];
  for (const c of [...cands].sort((a, b) => b.score - a.score)) {
    if (picked.length === count) break;
    const cells = cellSet(c.coords);
    if (picked.every((p) => jaccard(p.cells, cells) < 0.35)) picked.push({ c, cells });
  }
  return picked.map((p) => p.c);
}

export async function suggestLoops(
  start: Waypoint,
  target: LoopTarget,
  onProgress?: (msg: string) => void,
  count = 3,
): Promise<LoopCandidate[]> {
  const isRealLoop = (c: LoopCandidate) => loopProblem(c, target) === null;

  const deadline = Date.now() + SEARCH_BUDGET_MS;
  let busy = false;
  const onError = (e: unknown) => { busy ||= isServerBusy(e); };

  onProgress?.((await isLocal(start)) ? 'Finding loops…' : 'Finding loops (can take a minute or two)…');
  let all = await buildCandidates(start, target, BEARINGS.map((b) => ({ b, spread: 60 })), deadline, onProgress, onError);
  let picked = pickDistinct(all.filter(isRealLoop), count);

  // Lakes and dead-end roads can spoil most directions. Only then, spend more requests on
  // the in-between directions with a narrower loop shape.
  if (picked.length < count && Date.now() < deadline) {
    onProgress?.('Looking for better loops…');
    all = all.concat(await buildCandidates(start, target, BEARINGS.map((b) => ({ b: b + 22.5, spread: 40 })), deadline, onProgress, onError));
    picked = pickDistinct(all.filter(isRealLoop), count);
  }
  if (picked.length) return picked;

  // Where roads are few there may be no loop that short, but a longer one close by. Looking
  // costs nothing when routes are worked out on the device.
  if (await isLocal(start)) {
    for (const k of [1.6, 2.5]) {
      const longer: LoopTarget = target.kind === 'miles'
        ? { ...target, min: target.min * k, max: target.max * k }
        : { ...target, value: target.value * k };
      all = all.concat(await buildCandidates(start, longer, BEARINGS.map((b) => ({ b, spread: 60 })), deadline, onProgress, onError));
    }
  }
  // Don't blame the roads (or offer a leftover out-and-back) when the server dropped most options.
  if (busy) throw new Error(SERVER_BUSY);

  // Nothing fits. Prefer a true loop of the wrong length, then a ride that doubles back.
  // Offer just one; the screen explains what's wrong with it (see loopProblem).
  const wrongLength = all.filter((c) => loopProblem(c, target) === 'length');
  if (!wrongLength.length) return pickDistinct(all, 1);
  const lengthGap = (c: LoopCandidate) => Math.abs(Math.log(lengthError(c, target)));
  return wrongLength.sort((a, b) => lengthGap(a) - lengthGap(b)).slice(0, 1);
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
