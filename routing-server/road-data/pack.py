#!/usr/bin/env python3
"""Turn ExtractRoads output into the small road tiles the app downloads.

usage: pack.py roads.txt OUT_DIR
Each tile covers 0.25 x 0.25 degrees and is a stream of varints (z = zigzag-signed):
  version
  nodeCount, then per node: dx, z(dy), cost/10        coordinates in 1e-6 deg from the tile corner
  edgeCount, then per edge: da, z(b-a), flags, length m, seconds, forwardCost*10, [reverseCost*10], points, [z(dx), z(dy)]...
      flags: bits 0-1 kind (0 other, 1 back road, 2 busy road, 3 highway we never ride), +4 reverse cost differs,
             +8 limit over 40 mph, +16 multi-lane, +32 limit not recorded, +64 main highway; cost 0 = not allowed
      points are in 1e-5 deg, each relative to the previous one, starting from node a
  turnCount, then per forbidden turn: at, from, to    node indexes (the neighbouring junctions)
An edge lives in the tile of its first node. index.json lists the tiles that exist.
"""
import json, math, os, sys
from collections import defaultdict

SIZE = 250000
BLOCKED = 1000000
src, out = sys.argv[1], sys.argv[2]

ids, xs, ys = {}, [], []
def nid(x, y):
    k = (x << 32) | y
    i = ids.get(k)
    if i is None:
        i = ids[k] = len(xs); xs.append(x); ys.append(y)
    return i

cost, rawR, E = {}, [], []
with open(src) as f:
    for line in f:
        p = line.split()
        if p[0] == 'E':
            g = [] if p[9] == '-' else [tuple(map(int, q.split(','))) for q in p[9].split(';')]
            E.append((nid(int(p[1]), int(p[2])), nid(int(p[3]), int(p[4])), float(p[5]), float(p[6]), int(p[7]), g, int(p[8])))
        elif p[0] == 'N': cost[(int(p[1]) << 32) | int(p[2])] = int(p[3])
        else: rawR.append(tuple(map(int, p[1:])))
cost = {ids[k]: v for k, v in cost.items() if k in ids}

def dist(x1, y1, x2, y2):
    m = math.cos(math.radians((y1 + y2) / 2e6 - 90))
    return math.hypot((x1 - x2) * m, y1 - y2) * 0.111195

def line_len(pts): return sum(dist(*pts[i], *pts[i + 1]) for i in range(len(pts) - 1))

adj = defaultdict(list)
for i, e in enumerate(E):
    adj[e[0]].append(i); adj[e[1]].append(i)

# Turn restrictions name the road points next to the junction; find which edges those are.
turns, vias = [], set()
def next_to(v, i):
    a, b, _, _, _, g, _ = E[i]
    if a == v: return g[0] if g else (xs[b], ys[b])
    return g[-1] if g else (xs[a], ys[a])
byvia = defaultdict(list)
for x, y, pos, fx, fy, tx, ty in rawR:
    v = ids.get((x << 32) | y)
    if v is not None: byvia[v].append((pos, (fx, fy), (tx, ty)))
for v, rs in byvia.items():
    at = {next_to(v, i): i for i in adj[v]}
    no, only = set(), defaultdict(set)
    for pos, f, t in rs:
        if f in at and t in at:
            if pos: only[at[f]].add(at[t])
            else: no.add((at[f], at[t]))
    for f, ok in only.items():
        no |= {(f, t) for t in adj[v] if t not in ok}
    for f, t in no:
        if f != t: turns.append((v, f, t)); vias.add(v)

# Merge chains of road pieces that only differ in small ways into one edge.
def shape(i, start):
    a, b, cf, cr, k, g, _ = E[i]
    return (b, cf, cr, k, g) if a == start else (a, cr, cf, k, g[::-1])
def through(v):
    if v in cost or v in vias or len(adj[v]) != 2: return False
    i, j = adj[v]
    if i == j: return False
    p, q = shape(i, v), shape(j, v)   # both seen leaving v
    # Same kind, same one-way direction, and not a mix of paved (cost < 15) and unpaved.
    return p[0] != q[0] and p[3] == q[3] and (p[1] > 0) == (q[2] > 0) and (p[2] > 0) == (q[1] > 0) \
        and (max(p[1], p[2]) < 15) == (max(q[1], q[2]) < 15)
merge = [False] * len(xs)
for v in range(len(xs)): merge[v] = through(v)

chain_of, chains = [-1] * len(E), []
def walk(i, start):
    pts, wf, wr, L, sec, k, cur, v = [(xs[start], ys[start])], 0, 0, 0, 0, E[i][4], i, start
    c = len(chains)
    while True:
        chain_of[cur] = c
        b, cf, cr, _, g = shape(cur, v)
        seg = g + [(xs[b], ys[b])]
        d = line_len([pts[-1]] + seg)
        pts += seg; L += d; sec += d * 3.6 / E[cur][6]; wf += cf * d; wr += cr * d; v = b
        if not merge[v] or v == start: break
        x, y = adj[v]; nxt = y if x == cur else x
        if chain_of[nxt] >= 0: break
        cur = nxt
    chains.append((start, v, wf / L if L else 0, wr / L if L else 0, k, pts, L, sec))
for i, e in enumerate(E):
    if chain_of[i] < 0:
        if not merge[e[0]]: walk(i, e[0])
        elif not merge[e[1]]: walk(i, e[1])
for i, e in enumerate(E):
    if chain_of[i] < 0: walk(i, e[0])      # closed rings

def simplify(p, tol=6.0):
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2: continue
        ax, ay = p[a]; m = math.cos(math.radians(ay / 1e6 - 90)) * 0.111195; n = 0.111195
        bx, by = (p[b][0] - ax) * m, (p[b][1] - ay) * n
        l2 = bx * bx + by * by; best, bi = -1, -1
        for i in range(a + 1, b):
            x, y = (p[i][0] - ax) * m, (p[i][1] - ay) * n
            t = max(0, min(1, (x * bx + y * by) / l2)) if l2 else 0
            d = math.hypot(x - t * bx, y - t * by)
            if d > best: best, bi = d, i
        if best > tol: keep.add(bi); stack += [(a, bi), (bi, b)]
    return [p[i] for i in sorted(keep)]

def far(c, v): return chains[c][1] if chains[c][0] == v else chains[c][0]
tile = lambda v: (xs[v] // SIZE, ys[v] // SIZE)
tiles = defaultdict(lambda: ([], []))
for c in chains:
    if c[0] != c[1]: tiles[tile(c[0])][0].append(c)
for v, f, t in turns:
    f, t = chain_of[f], chain_of[t]
    if f != t: tiles[tile(v)][1].append((v, far(f, v), far(t, v)))

def varint(b, n):
    while n > 127: b.append(n & 127 | 128); n >>= 7
    b.append(n)
z = lambda n: n << 1 if n >= 0 else (-n << 1) - 1

os.makedirs(out, exist_ok=True)
names, total, ne = [], 0, 0
for (tx, ty), (es, ts) in sorted(tiles.items()):
    if not es: continue
    used = {v for c in es for v in c[:2]} | {v for t in ts for v in t}
    order = sorted(used, key=lambda v: (xs[v], ys[v])); idx = {v: i for i, v in enumerate(order)}
    b = bytearray(); varint(b, 3); varint(b, len(order))
    px, py = tx * SIZE, ty * SIZE
    for n, v in enumerate(order):
        varint(b, z(xs[v] - px)); varint(b, z(ys[v] - py)); px, py = xs[v], ys[v]
        varint(b, min(cost.get(v, 0), BLOCKED) // 10)
    es.sort(key=lambda c: (idx[c[0]], idx[c[1]])); varint(b, len(es)); pa = 0
    for a, e, cf, cr, k, pts, L, sec in es:
        ia = idx[a]; f, r = [0 if c == 0 else max(1, round(c * 10)) for c in (cf, cr)]
        varint(b, ia - pa); pa = ia; varint(b, z(idx[e] - ia)); varint(b, k | (4 if f != r else 0))
        varint(b, max(1, round(L))); varint(b, max(1, round(sec))); varint(b, f)
        if f != r: varint(b, r)
        g = simplify(pts)[1:-1]; varint(b, len(g)); qx, qy = round(xs[a] / 10), round(ys[a] / 10)
        for x, y in g:
            x, y = round(x / 10), round(y / 10); varint(b, z(x - qx)); varint(b, z(y - qy)); qx, qy = x, y
    varint(b, len(ts))
    for t in ts:
        for v in t: varint(b, idx[v])
    name = f'{tx}_{ty}'; names.append(name); total += len(b); ne += len(es)
    open(os.path.join(out, name + '.bin'), 'wb').write(b)
json.dump({'tiles': names}, open(os.path.join(out, 'index.json'), 'w'), separators=(',', ':'))
print(f'{len(names)} tiles, {ne} roads, {total / 1e6:.1f} MB, {len(turns)} forbidden turns')
