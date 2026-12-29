import { LatLng, PlannedRoute, RideShape, Waypoint } from '../types';
import { cellKey, cellSet, destination, haversine, jaccard, resample } from './geo';
import { addPins, isLocal, localTurnPoint, MAX_HIGHWAY_M } from './local';
import { adaptiveTimeout, isServerBusy, planRoute } from './brouter';
import { mapsParts } from './parts';

export type LoopTarget = { kind: 'miles'; min: number; max: number } | { kind: 'minutes'; value: number };

export type LoopCandidate = PlannedRoute & { bearing: number; score: number };

// Overlap counts only the return pass, so 0.1 means about 20% of the ride is on a road used twice.
const MAX_OVERLAP = 0.1;
// Roads wind ~1.35x vs straight lines.
const ROAD_FACTOR = 1.35;
// Perimeter of start→A→B→start with A,B at radius r, ±spread degrees: 2r + 2r·sin(spread).
const perimeterPerR = (spread: number) => 2 + 2 * Math.sin((spread * Math.PI) / 180);
const ASSUMED_MPH = 30; // back-road average, only for the first radius guess
// The public server answers in 1-2 s when quiet but 10-20 s when busy (see adaptiveTimeout).
// After this long, stop refining and show the best loops found so far.
const EXTRA_SEARCH_MS = 6000;
const SEARCH_BUDGET_MS = 60000;

const SERVER_BUSY = 'The free route service is very busy right now. Please try again in a few minutes.';

export function targetMeters(t: LoopTarget) {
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

function score(r: PlannedRoute, t: LoopTarget, shape: RideShape) {
  const s = r.stats!;
  const parts = r.pins ? mapsParts(r) : 1;
  // Anywhere inside a mile range is equally good.
  const lenOff = t.kind === 'miles' && milesInRange(r, t) ? 0 : Math.abs(lengthError(r, t) - 1);
  return (
    2.0 * (s.calmShare ?? 0.9) - // 40 mph or less, one lane each way
    0.15 * (parts - 1) +
    1.0 * s.backRoadShare +
    1.0 * (1.6 - Math.min(s.avgCost, 2.6)) - // pleasantness from the routing profile
    1.5 * s.bigRoadShare +
    0.4 * Math.min(s.curvinessDegPerMi / 400, 1) -
    (shape === 'outback' ? 1.5 : 3) * s.overlap - // out and back: the more little loops the better
    1.2 * Math.max(0, lenOff - 0.1)
  );
}

/** At least this much of a ride should be on roads of 40 mph or less with one lane each way. */
export const MIN_CALM = 0.9;

/** Why a suggestion isn't what the rider asked for, or null if it's a true, calm loop of about the right length. */
export function loopProblem(r: PlannedRoute, t: LoopTarget, shape: RideShape = 'loop'): 'backtracks' | 'length' | 'busy' | null {
  if (shape === 'loop' && r.stats!.overlap > MAX_OVERLAP) return 'backtracks';
  // On the device we can try plenty of loops, so hold out for a closer match.
  const slack = r.stats!.calmShare === undefined ? 0.35 : 0.2;
  const ok = t.kind === 'miles' ? milesInRange(r, t) : Math.abs(lengthError(r, t) - 1) <= slack;
  if (!ok) return 'length';
  // Around Indian Lake, Rt 28 and 30 are allowed, so they don't count against a ride (just its ranking).
  return (r.stats!.calmShare ?? 1) + (r.stats!.mainRoadShare ?? 0) < MIN_CALM ? 'busy' : null;
}

async function loopWaypoints(start: Waypoint, r: number, { b, spread }: Shape, shape: RideShape): Promise<Waypoint[]> {
  if (!spread) return [start, await localTurnPoint(start, destination(start, r, b), shape)];
  const [p, q] = [b - spread, b + spread].map((deg) => destination(start, r, deg));
  return [start, await localTurnPoint(start, p, shape), await localTurnPoint(start, q, shape)];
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
  start: Waypoint, target: LoopTarget, shape: RideShape, shapes: Shape[], deadline: number,
  onProgress?: (msg: string) => void, onError?: (e: unknown) => void,
): Promise<LoopCandidate[]> {
  const outOfTime = () => Date.now() > deadline;
  const first = await pool(
    shapes.map((sh) => async () => {
      const r = targetMeters(target) / (perimeterPerR(sh.spread) * ROAD_FACTOR);
      return { sh, r, route: await planRoute(await loopWaypoints(start, r, sh, shape), true, adaptiveTimeout, shape) };
    }),
    4,
    onError,
  );

  // Rescale radius for candidates that missed the target length.
  onProgress?.('Tuning loop lengths…');
  const tune = (from: typeof first) => pool(
    from.map((c) => async () => {
      if (!c) return null;
      const err = lengthError(c.route, target);
      if (lengthIsFine(c.route, target) || outOfTime()) return c;
      const r = c.r / Math.min(2, Math.max(0.5, err));
      try {
        const route = await planRoute(await loopWaypoints(start, r, c.sh, shape), true, adaptiveTimeout, shape);
        return Math.abs(lengthError(route, target) - 1) < Math.abs(err - 1) ? { sh: c.sh, r, route } : c;
      } catch {
        return c; // resized turn points unroutable (e.g. in a lake): keep the original
      }
    }),
    4,
  );

  let tuned = await tune(first);
  // On the device another round costs nothing and lands more loops at the right length.
  if (await isLocal(start)) tuned = await tune(tuned);

  const ranked = tuned
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ ...c.route, bearing: c.sh.b, score: score(c.route, target, shape) }))
    .sort((a, b) => b.score - a.score);

  if (shape === 'outback') return ranked; // spurs are the point

  // Remove dead-end spurs (turn point landed at the end of a road) on the best few.
  onProgress?.('Smoothing loops…');
  const fixed = await pool(
    ranked.slice(0, 5).map((c) => async () => {
      const wps = trimSpur(c);
      if (!wps || outOfTime()) return c;
      const route = await planRoute(wps, true, adaptiveTimeout);
      const s = score(route, target, shape);
      return s > c.score ? { ...route, bearing: c.bearing, score: s } : c;
    }),
    4,
  );
  return [...fixed.map((c, i) => c ?? ranked[i]), ...ranked.slice(5)];
}

/** Best-first, skipping loops that mostly use the same roads as one already picked. */
function pickDistinct(cands: LoopCandidate[], count: number): LoopCandidate[] {
  const picked: { c: LoopCandidate; cells: Set<string> }[] = [];
  const pool = [...cands].sort((a, b) => b.score - a.score).map((c) => ({ c, cells: cellSet(c.coords) }));
  // Quite different ones first; if that isn't enough, allow more shared road (say, one way out of town).
  for (const most of [0.35, 0.55]) {
    for (const x of pool) {
      if (picked.length === count) break;
      if (!picked.includes(x) && picked.every((p) => jaccard(p.cells, x.cells) < most)) picked.push(x);
    }
  }
  return picked.map((p) => p.c);
}

const noBonus = () => 0;

export async function suggestLoops(
  start: Waypoint,
  target: LoopTarget,
  onProgress?: (msg: string) => void,
  count = 6,
  /** Rides already saved: anything that mostly follows one of these is left out. */
  saved: LatLng[][] = [],
  shape: RideShape = 'loop',
  /** Extra appeal of a ride, e.g. for places to stop along it. Only affects ranking, never the road rules. */
  bonus: (r: PlannedRoute) => number = noBonus,
): Promise<{ loops: LoopCandidate[]; hidSaved: boolean }> {
  const favouring = bonus !== noBonus;
  const savedCells = saved.map(cellSet);
  let hidSaved = false;
  const fresh = (cands: LoopCandidate[]) => cands.filter((c) => {
    const cells = cellSet(c.coords);
    const known = savedCells.some((sv) => jaccard(sv, cells) >= 0.5);
    hidSaved ||= known;
    return !known;
  });
  const local = await isLocal(start);
  const deadline = Date.now() + SEARCH_BUDGET_MS;
  let busy = false;
  let lastError: unknown;
  const onError = (e: unknown) => { busy ||= !local && isServerBusy(e); lastError = e; };
  let all: LoopCandidate[] = [];
  const explore = async (t: LoopTarget, shapes: Shape[]) => {
    const found = fresh(await buildCandidates(start, t, shape, shapes, deadline, onProgress, onError));
    all = all.concat(found.map((c) => ({ ...c, score: c.score + bonus(c) })));
  };
  const around = (n: number, spread: number, offset = 0) =>
    Array.from({ length: n }, (_, i) => ({ b: offset + (i * 360) / n, spread }));
  // Take a few extra, work out how well Google Maps can follow each, then keep the best.
  const choose = (cands: LoopCandidate[]) =>
    pickDistinct(cands, local ? count + 6 : count)
      .map((c) => { const p = addPins(c); return { ...c, ...p, score: score(p, target, shape) + bonus(p) }; })
      // Google would take a highway here whatever stops we add.
      .filter((c) => (c.pinHighwayM ?? 0) <= MAX_HIGHWAY_M)
      .sort((a, b) => b.score - a.score)
      .slice(0, count);
  // Main highways are out, full stop: these are never offered, not even as a fallback.
  const allowed = () => all.filter((c) => (c.stats!.highwayM ?? 0) <= MAX_HIGHWAY_M);
  const good = () => allowed().filter((c) => loopProblem(c, target, shape) === null);
  const enough = () => pickDistinct(good(), count).length >= count;

  onProgress?.(local ? 'Finding loops…' : 'Finding loops (can take a minute or two)…');
  // On the device extra searching is free; on the shared server, only look further if we must.
  // Out and back: a single turnaround point (spread 0), or two near each other to go around something.
  const spreads = shape === 'loop' ? [60, 40] : [0, 20];
  await explore(target, around(local ? 16 : 8, spreads[0]));
  if ((!enough() || (local && shape === 'outback')) && Date.now() < deadline) {
    await explore(target, around(local ? 16 : 8, spreads[1], local ? 11.25 : 22.5));
  }
  if (local) {
    // Wider, narrower and in-between shapes until there are enough good ones (or it's taking too long).
    const giveUp = Date.now() + EXTRA_SEARCH_MS;
    const more = shape === 'loop'
      ? [[80, 0], [50, 5.6], [30, 5.6], [70, 16.9], [45, 0], [60, 11.25], [35, 16.9], [90, 11.25]]
      : [[0, 11.25], [30, 5.6], [10, 5.6], [0, 5.6], [0, 16.9]];
    // When something is being favoured, look a bit further even if there are enough, to have more to choose from.
    let extra = favouring ? 2 : 0;
    for (const [spread, offset] of more) {
      if ((enough() && extra-- <= 0) || Date.now() > giveUp) break;
      await explore(target, around(16, spread, offset));
    }
  }
  if (good().length) return { loops: choose(good()), hidSaved };
  // Don't blame the roads (or offer a leftover out-and-back) when the server dropped most options.
  if (busy) throw new Error(SERVER_BUSY);

  // Nothing fits. Best alternative first: right length but busier roads...
  const problem = (p: string) => allowed().filter((c) => loopProblem(c, target, shape) === p);
  if (problem('busy').length) {
    return { loops: choose(problem('busy')).sort((a, b) => b.stats!.calmShare! - a.stats!.calmShare!), hidSaved };
  }
  // ...then a true loop of another length. Where roads are few, a longer one may be close by.
  if (local && shape === 'loop') {
    for (const k of [1.6, 2.5]) {
      await explore(target.kind === 'miles' ? { ...target, min: target.min * k, max: target.max * k } : { ...target, value: target.value * k }, around(8, 60));
    }
  }
  if (!all.length && !hidSaved && lastError) throw lastError;
  const lengthGap = (c: LoopCandidate) => Math.abs(Math.log(lengthError(c, target)));
  const byGap = problem('length').sort((a, b) => lengthGap(a) - lengthGap(b));
  // The closest in length, plus any about as close; calmest first.
  const close = byGap.filter((c) => lengthGap(c) <= lengthGap(byGap[0]) + 0.12);
  if (close.length) {
    return { loops: choose(close).sort((a, b) => b.stats!.calmShare! - a.stats!.calmShare!).slice(0, 3), hidSaved };
  }
  return { loops: choose(pickDistinct(allowed(), 1)), hidSaved };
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
