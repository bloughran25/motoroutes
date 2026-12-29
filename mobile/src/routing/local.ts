import { Platform } from 'react-native';
import { LatLng, PlannedRoute, Waypoint } from '../types';
import { curviness, haversine, overlap } from './geo';

// On-device routing. The app downloads small tiles of road data published with the website
// (mobile/public/roads, built by routing-server/road-data/build.sh) and finds routes itself, so
// it doesn't depend on a routing server. Road costs come from our routing profile.
// Outside the covered area planLocal returns null and brouter.ts uses the server instead.

const TILE = 0.25; // degrees
const TURN_COST = 30; // metres-equivalent for a 90° turn, same as the profile
const MIN_COST = 0.7; // cheapest possible road, keeps the A* estimate honest
const REUSE_PENALTY = 6; // round trips: how much worse a road gets once it's been ridden
const BLOCKED = 1e6; // node cost of a locked gate etc.
const MIN_NETWORK = 200; // junctions
const MAX_SNAP_M = 3000; // a start further than this from any road is a mistake
const SIGNAL_S = 20, STOP_S = 7; // typical delay in seconds

/** Road network that grows as tiles are loaded. Half-edge h = 2*edge (a→b) or 2*edge+1 (b→a). */
class Graph {
  x: number[] = []; y: number[] = []; nodeCost: number[] = []; head: number[] = [];
  target: number[] = []; next: number[] = []; cost: number[] = []; heading: number[] = [];
  len: number[] = []; sec: number[] = []; kind: number[] = []; geom: number[][] = []; // geom = inner points, x,y pairs
  turns = new Map<number, [number, number][]>(); // junction → forbidden [from neighbour, to neighbour]
  private ids = new Map<number, number>();
  private main: Uint8Array | null = null;
  private loopy: Uint8Array | null = null;

  constructor(private ox: number, private oy: number) {}

  node(x: number, y: number, cost: number) {
    const key = (x - this.ox) * 1e7 + (y - this.oy);
    let i = this.ids.get(key);
    if (i === undefined) {
      i = this.x.length;
      this.ids.set(key, i);
      this.x.push(x); this.y.push(y); this.nodeCost.push(cost); this.head.push(-1);
    } else if (cost) this.nodeCost[i] = cost;
    return i;
  }

  edge(a: number, b: number, kind: number, len: number, sec: number, cf: number, cr: number, g: number[]) {
    const h = this.target.length;
    this.len.push(len); this.sec.push(sec); this.kind.push(kind); this.geom.push(g);
    const n = g.length;
    this.half(a, b, cf, n ? g[0] : this.x[b], n ? g[1] : this.y[b]);
    this.half(b, a, cr, n ? g[n - 2] : this.x[a], n ? g[n - 1] : this.y[a]);
    this.main = this.loopy = null;
    return h;
  }

  private half(from: number, to: number, cost: number, nx: number, ny: number) {
    const h = this.target.length;
    this.target.push(to); this.cost.push(cost); this.next.push(this.head[from]); this.head[from] = h;
    this.heading.push(Math.atan2(ny - this.y[from], (nx - this.x[from]) * this.shrink(this.y[from])));
  }

  /** East-west degrees are shorter than north-south ones. */
  shrink(y: number) { return Math.cos(((y / 1e6 - 90) * Math.PI) / 180); }
  dist(x1: number, y1: number, x2: number, y2: number) {
    return Math.hypot((x1 - x2) * this.shrink((y1 + y2) / 2), y1 - y2) * 0.111195;
  }
  at(i: number): LatLng { return { lat: this.y[i] / 1e6 - 90, lng: this.x[i] / 1e6 - 180 }; }

  /** Points of half-edge h in travel order, as x,y pairs including both ends. */
  points(h: number): number[] {
    const e = h >> 1, a = this.target[2 * e + 1], b = this.target[2 * e];
    const p = [this.x[a], this.y[a], ...this.geom[e], this.x[b], this.y[b]];
    if (!(h & 1)) return p;
    const r: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]);
    return r;
  }

  /**
   * Marks nodes on a sizeable connected road network, so we never start on an isolated scrap.
   * There can be several: searches in two far-apart places load two separate networks.
   */
  mainNetwork(): Uint8Array {
    if (this.main) return this.main;
    const group = new Int32Array(this.x.length).fill(-1);
    const sizes = new Map<number, number>();
    for (let s = 0; s < group.length; s++) {
      if (group[s] >= 0) continue;
      const stack = [s]; group[s] = s; let size = 0;
      while (stack.length) {
        const v = stack.pop()!; size++;
        if (this.nodeCost[v] >= BLOCKED) continue;
        for (let h = this.head[v]; h >= 0; h = this.next[h]) {
          const t = this.target[h];
          if (group[t] < 0 && (this.cost[h] || this.cost[h ^ 1])) { group[t] = s; stack.push(t); }
        }
      }
      sizes.set(s, size);
    }
    this.main = Uint8Array.from(group, (g) => (sizes.get(g)! >= MIN_NETWORK ? 1 : 0));
    return this.main;
  }

  /** Marks junctions you can ride through without turning back: strips dead ends until none are left. */
  throughRoads(): Uint8Array {
    if (this.loopy) return this.loopy;
    const main = this.mainNetwork(), deg = new Int32Array(this.x.length), keep = Uint8Array.from(main);
    const open = (h: number) => this.cost[h] || this.cost[h ^ 1];
    for (let h = 0; h < this.target.length; h++) if (open(h)) deg[this.target[h]]++;
    const ends: number[] = [];
    deg.forEach((d, v) => { if (d < 2) ends.push(v); });
    while (ends.length) {
      const v = ends.pop()!; keep[v] = 0;
      for (let h = this.head[v]; h >= 0; h = this.next[h]) {
        const t = this.target[h];
        if (open(h) && --deg[t] === 1) ends.push(t);
      }
    }
    return (this.loopy = keep);
  }

  /** A good place for a loop to turn: a junction on through back roads, as close to p as possible. */
  turnPoint(p: LatLng, maxM: number): number {
    const ok = this.throughRoads(), px = (p.lng + 180) * 1e6, py = (p.lat + 90) * 1e6;
    let best = maxM, bi = -1;
    for (let v = 0; v < this.x.length; v++) {
      if (!ok[v]) continue;
      const d = this.dist(this.x[v], this.y[v], px, py);
      if (d >= best) continue;
      let back = 0;
      for (let h = this.head[v]; h >= 0; h = this.next[h]) if (this.kind[h >> 1] === 1 && ok[this.target[h]]) back++;
      if (back >= 2) { best = d; bi = v; }
    }
    return bi;
  }

  /** Node at the closest spot on any road, splitting that road there if needed. */
  snap(p: LatLng): number {
    const main = this.mainNetwork(), px = (p.lng + 180) * 1e6, py = (p.lat + 90) * 1e6, k = this.shrink(py);
    let best = MAX_SNAP_M / 0.111195, be = -1, bi = 0, bx = 0, by = 0;
    for (let e = 0; e < this.len.length; e++) {
      const a = this.target[2 * e + 1], b = this.target[2 * e];
      if (!main[a] || !main[b] || !(this.cost[2 * e] || this.cost[2 * e + 1])) continue;
      const reach = best + this.len[e] / 0.111195; // can't be closer than this
      if (Math.abs(this.y[a] - py) > reach || Math.abs(this.x[a] - px) * k > reach) continue;
      const g = this.points(2 * e);
      for (let i = 0; i + 3 < g.length; i += 2) {
        const ax = g[i], ay = g[i + 1], dx = (g[i + 2] - ax) * k, dy = g[i + 3] - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, (((px - ax) * k) * dx + (py - ay) * dy) / l2)) : 0;
        const d = Math.hypot((px - ax) * k - t * dx, py - ay - t * dy);
        if (d < best) { best = d; be = e; bi = i; bx = Math.round(ax + (g[i + 2] - ax) * t); by = Math.round(ay + dy * t); }
      }
    }
    if (be < 0) throw new Error('No road found near that spot. Try a different start.');
    const a = this.target[2 * be + 1], b = this.target[2 * be];
    for (const n of [a, b]) if (this.dist(this.x[n], this.y[n], bx, by) < 15) return n;
    // Split the road at the closest spot.
    const g = this.points(2 * be), g1 = g.slice(2, bi + 2), g2 = g.slice(bi + 2, -2);
    const along = (q: number[]) => { let s = 0; for (let i = 0; i + 3 < q.length; i += 2) s += this.dist(q[i], q[i + 1], q[i + 2], q[i + 3]); return s; };
    const d1 = along([g[0], g[1], ...g1, bx, by]), f = d1 / (d1 + along([bx, by, ...g2, g[g.length - 2], g[g.length - 1]]));
    const m = this.node(bx, by, 0), L = this.len[be], T = this.sec[be], cf = this.cost[2 * be], cr = this.cost[2 * be + 1];
    this.cost[2 * be] = this.cost[2 * be + 1] = 0;
    this.edge(a, m, this.kind[be], L * f, T * f, cf, cr, g1);
    this.edge(m, b, this.kind[be], L * (1 - f), T * (1 - f), cf, cr, g2);
    for (const [v, far] of [[a, b], [b, a]]) {
      for (const t of this.turns.get(v) ?? []) { if (t[0] === far) t[0] = m; if (t[1] === far) t[1] = m; }
    }
    return m;
  }

  /** Cheapest path as half-edges (A* over half-edges, so turn restrictions and turn costs work). */
  path(from: number, to: number, used: Set<number>): number[] | null {
    if (from === to) return [];
    const N = this.target.length, g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const tx = this.x[to], ty = this.y[to];
    const heapH: number[] = [], heapF: number[] = [];
    const push = (h: number, f: number) => {
      let i = heapH.length; heapH.push(h); heapF.push(f);
      while (i) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapH[i] = heapH[p]; heapF[i] = heapF[p]; i = p; }
      heapH[i] = h; heapF[i] = f;
    };
    const pop = () => {
      const top = heapH[0], h = heapH.pop()!, f = heapF.pop()!, n = heapH.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1; if (c >= n) break;
          if (c + 1 < n && heapF[c + 1] < heapF[c]) c++;
          if (heapF[c] >= f) break;
          heapH[i] = heapH[c]; heapF[i] = heapF[c]; i = c;
        }
        heapH[i] = h; heapF[i] = f;
      }
      return top;
    };
    const relax = (h: number, base: number, via: number) => {
      const c = this.cost[h]; if (!c || done[h]) return;
      const d = base + this.len[h >> 1] * c * (used.has(h >> 1) ? REUSE_PENALTY : 1);
      if (d >= g[h]) return;
      g[h] = d; prev[h] = via;
      const t = this.target[h];
      push(h, d + MIN_COST * this.dist(this.x[t], this.y[t], tx, ty));
    };
    for (let h = this.head[from]; h >= 0; h = this.next[h]) relax(h, 0, -1);
    while (heapH.length) {
      const h = pop();
      if (done[h]) continue;
      done[h] = 1;
      const v = this.target[h];
      if (v === to) {
        const out: number[] = [];
        for (let q = h; q >= 0; q = prev[q]) out.push(q);
        return out.reverse();
      }
      if (this.nodeCost[v] >= BLOCKED) continue;
      const src = this.target[h ^ 1], bans = this.turns.get(v), back = this.heading[h ^ 1];
      for (let o = this.head[v]; o >= 0; o = this.next[o]) {
        if (o === (h ^ 1)) continue; // no U-turns
        if (bans && bans.some((b) => b[0] === src && b[1] === this.target[o])) continue;
        // `back` points the way we came, so going straight on means the angle between them is 180°.
        relax(o, g[h] + this.nodeCost[v] + TURN_COST * (1 + Math.cos(this.heading[o] - back)), h);
      }
    }
    return null;
  }
}

let graph: Graph | null = null;
let available: Promise<Set<string> | null> | null = null;
const loaded = new Map<string, Promise<void>>();

const roadsUrl = (file: string) => new URL(`roads/${file}`, (globalThis as any).document?.baseURI ?? 'http://localhost/').toString();
const tileOf = (p: LatLng) => [Math.floor((p.lng + 180) / TILE), Math.floor((p.lat + 90) / TILE)];

function tileList(): Promise<Set<string> | null> {
  if (Platform.OS !== 'web') return Promise.resolve(null);
  available ??= fetch(roadsUrl('index.json'))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((j) => {
      const names: string[] = j.tiles;
      const xy = names.map((n) => n.split('_').map(Number));
      graph = new Graph(Math.min(...xy.map((t) => t[0])) * TILE * 1e6, Math.min(...xy.map((t) => t[1])) * TILE * 1e6);
      return new Set(names);
    })
    .catch(() => { available = null; return null; });
  return available;
}

function addTile(gr: Graph, name: string, d: Uint8Array) {
  let i = 0;
  const v = () => { let r = 0, m = 1, b; do { b = d[i++]; r += (b & 127) * m; m *= 128; } while (b & 128); return r; };
  const z = () => { const n = v(); return n % 2 ? -(n + 1) / 2 : n / 2; };
  if (v() !== 1) throw new Error('Road data is newer than this app. Please reload the page.');
  let [x, y] = name.split('_').map((n) => Number(n) * TILE * 1e6);
  const ids: number[] = [];
  for (let n = v(); n > 0; n--) { x += z(); y += z(); ids.push(gr.node(x, y, v() * 10)); }
  let a = 0;
  for (let n = v(); n > 0; n--) {
    a += v();
    const b = a + z(), flags = v(), len = v(), sec = v(), cf = v() / 10, cr = flags & 4 ? v() / 10 : cf;
    const g: number[] = [];
    let gx = Math.round(gr.x[ids[a]] / 10), gy = Math.round(gr.y[ids[a]] / 10);
    for (let k = v(); k > 0; k--) { gx += z(); gy += z(); g.push(gx * 10, gy * 10); }
    gr.edge(ids[a], ids[b], flags & 3, len, sec, cf, cr, g);
  }
  for (let n = v(); n > 0; n--) {
    const at = ids[v()], from = ids[v()], to = ids[v()];
    const list = gr.turns.get(at);
    if (list) list.push([from, to]); else gr.turns.set(at, [[from, to]]);
  }
}

/** Loads the tiles around these points. Null if any point is outside the covered area. */
async function graphAround(points: LatLng[]): Promise<Graph | null> {
  const tiles = await tileList();
  if (!tiles || !graph) return null;
  if (!points.every((p) => tiles.has(tileOf(p).join('_')))) return null;
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const lo = { lat: Math.min(...lats), lng: Math.min(...lngs) }, hi = { lat: Math.max(...lats), lng: Math.max(...lngs) };
  const pad = Math.max(0.06, 0.3 * Math.max(hi.lat - lo.lat, (hi.lng - lo.lng) * 0.75)); // room to route around things
  const [x0, y0] = tileOf({ lat: lo.lat - pad, lng: lo.lng - pad * 1.3 }), [x1, y1] = tileOf({ lat: hi.lat + pad, lng: hi.lng + pad * 1.3 });
  const gr = graph, jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const name = `${x}_${y}`;
    if (!tiles.has(name)) continue;
    if (!loaded.has(name)) {
      loaded.set(name, fetch(roadsUrl(`${name}.bin`))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((buf) => addTile(gr, name, new Uint8Array(buf)))
        .catch((e) => { loaded.delete(name); throw e; }));
    }
    jobs.push(loaded.get(name)!);
  }
  await Promise.all(jobs);
  return gr;
}

/** Moves a loop's turn point onto a nearby through road. Returns p unchanged if there's nothing better. */
export async function localTurnPoint(start: LatLng, p: LatLng): Promise<LatLng> {
  const gr = await graphAround([start, p]).catch(() => null);
  const v = gr ? gr.turnPoint(p, haversine(start, p) * 0.5) : -1;
  return v >= 0 ? gr!.at(v) : p;
}

/** True if routes from here are worked out on the device, so extra searching costs nobody anything. */
export const isLocal = async (p: LatLng) => !!(await tileList())?.has(tileOf(p).join('_'));

/** Route on the device. Null if outside the covered area (or the road data can't be loaded). */
export async function planLocal(waypoints: Waypoint[], roundTrip: boolean): Promise<PlannedRoute | null> {
  const stops = roundTrip ? [...waypoints, waypoints[0]] : waypoints;
  const gr = await graphAround(stops).catch(() => null);
  if (!gr) return null;
  await new Promise((r) => setTimeout(r, 0)); // let the screen update between routes
  const nodes = stops.map((p) => gr.snap(p)), used = new Set<number>(), route: number[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const leg = gr.path(nodes[i - 1], nodes[i], used);
    if (!leg) throw new Error("Couldn't find a way there by road.");
    route.push(...leg);
    if (roundTrip) leg.forEach((h) => used.add(h >> 1));
  }
  const coords: LatLng[] = [gr.at(nodes[0])];
  let distanceM = 0, timeS = 0, cost = 0, back = 0, big = 0;
  for (const h of route) {
    const e = h >> 1, p = gr.points(h), nc = gr.nodeCost[gr.target[h]];
    for (let i = 2; i < p.length; i += 2) coords.push({ lat: p[i + 1] / 1e6 - 90, lng: p[i] / 1e6 - 180 });
    distanceM += gr.len[e]; timeS += gr.sec[e] + (nc >= 200 ? SIGNAL_S : nc >= 30 ? STOP_S : 0);
    cost += gr.len[e] * gr.cost[h] + nc;
    if (gr.kind[e] === 1) back += gr.len[e]; else if (gr.kind[e] === 2) big += gr.len[e];
  }
  const total = Math.max(1, distanceM);
  return {
    waypoints, roundTrip, coords, distanceM, timeS,
    stats: {
      backRoadShare: back / total, bigRoadShare: big / total, avgCost: cost / total,
      curvinessDegPerMi: curviness(coords), overlap: overlap(coords),
    },
  };
}
