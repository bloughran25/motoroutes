#!/usr/bin/env python3
"""Build mobile/public/places.json (waterfalls, views, historic sites and short hikes near rideable roads)
and mobile/public/food/ (casual, non-chain places to eat).

usage: python3 -m venv /tmp/v && /tmp/v/bin/pip install pyarrow numpy scipy shapely && /tmp/v/bin/python places.py
Run after build.sh (it reads the road tiles). Downloads about 1 GB from Overture Maps
(https://overturemaps.org), an open data set that includes OpenStreetMap, and keeps about 200 KB. Takes ~3 min.

Output: {"kinds": {kind: [[lat, lng, name, walkMiles?, loop?], ...]}}; name is "" when unknown.
food/{x}_{y}.json, one per 0.5 degree square like the road tiles: [[lat, lng, name, type], ...]; index.json lists them.
"""
import concurrent.futures as cf, json, math, os, re, shutil, sys
from collections import Counter, defaultdict
import numpy as np, pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as pafs, pyarrow.parquet as pq, shapely
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '../../mobile/public')
CACHE = sys.argv[1] if len(sys.argv) > 1 else None  # optional folder that keeps the downloads
W, S, E, N = -76, 40, -73, 45
MILE = 1609.34
KM_LNG = math.cos(math.radians(42.5))

fs = pafs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY') or None,
                       tls_ca_file_path=os.environ.get('SSL_CERT_FILE') or None)
ROOT = 'overturemaps-us-west-2/release'

def fetch(theme, typ, cols, keep=None):
    saved = CACHE and os.path.join(CACHE, typ + '.parquet')
    if saved and os.path.exists(saved): return pq.read_table(saved).to_pylist()
    release = max(x.path for x in fs.get_file_info(pafs.FileSelector(ROOT)))
    files = [x.path for x in fs.get_file_info(pafs.FileSelector(f'{release}/theme={theme}/type={typ}'))]
    def groups(path):
        md = pq.ParquetFile(fs.open_input_file(path)).metadata
        ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
        def hit(g):
            st = lambda c: md.row_group(g).column(ix['bbox.' + c]).statistics
            return st('xmin').min <= E and st('xmax').max >= W and st('ymin').min <= N and st('ymax').max >= S
        return [(path, g) for g in range(md.num_row_groups) if hit(g)]
    def read(x):
        t = pq.ParquetFile(fs.open_input_file(x[0])).read_row_group(x[1], columns=cols + ['bbox'])
        b = t['bbox'].combine_chunks()
        t = t.filter(pc.and_(pc.and_(pc.less(b.field('xmin'), E), pc.greater(b.field('xmax'), W)),
                             pc.and_(pc.less(b.field('ymin'), N), pc.greater(b.field('ymax'), S))))
        return t.filter(pc.is_in(t['class'], pa.array(keep))) if keep else t
    with cf.ThreadPoolExecutor(16) as ex: todo = [g for gs in ex.map(groups, files) for g in gs]
    with cf.ThreadPoolExecutor(8) as ex: t = pa.concat_tables(list(ex.map(read, todo)))
    if saved: pq.write_table(t, saved)
    return t.to_pylist()

def road_points():
    """Points every ~40 m along paved roads we route on (no freeways), from the road tiles."""
    out = []
    for name in json.load(open(f'{PUBLIC}/roads/index.json'))['tiles']:
        d = open(f'{PUBLIC}/roads/{name}.bin', 'rb').read(); i = 0
        def v():
            nonlocal i
            r = s = 0
            while True:
                b = d[i]; i += 1; r |= (b & 127) << s; s += 7
                if b < 128: return r
        def z():
            n = v(); return -(n + 1) // 2 if n & 1 else n // 2
        v(); x, y = (int(n) * 250000 for n in name.split('_')); P = []
        for _ in range(v()): x += z(); y += z(); v(); P.append((x, y))
        a = 0
        for _ in range(v()):
            a += v(); b = a + z(); fl = v(); v(); v(); cost = v() / 10
            if fl & 4: cost = max(cost, v() / 10)
            gx, gy = round(P[a][0] / 10), round(P[a][1] / 10); g = [P[a]]
            for _ in range(v()): gx += z(); gy += z(); g.append((gx * 10, gy * 10))
            # An edge's far end can be in the next tile; its index is still in this tile's node list.
            g.append(P[b])
            if fl & 3 == 3 or not 0 < cost < 15: continue
            for (x1, y1), (x2, y2) in zip(g, g[1:]):
                n = max(1, int(math.hypot((x2 - x1) * KM_LNG, y2 - y1) * 0.111 / 40))
                out += [(x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n) for k in range(n)]
    return np.array(out) / 1e6 - [180, 90]

metres = lambda lnglat: np.asarray(lnglat, float).reshape(-1, 2) * [111195 * KM_LNG, 111195]
name_of = lambda r: ((r['names'] or {}).get('primary') or '').strip()
tags = lambda r: dict(r.get('source_tags') or [])
def centre(r):
    c = shapely.from_wkb(r['geometry']).centroid; return c.x, c.y

def spread_out(items, gap):
    """Drop places within `gap` metres of one already kept; named ones win."""
    items = sorted(items, key=lambda p: (not p[2], p[2]))
    if not items: return []
    tree, gone, keep = cKDTree(metres([(p[1], p[0]) for p in items])), set(), []
    for i, p in enumerate(items):
        if i in gone: continue
        keep.append(p); gone.update(tree.query_ball_point(metres((p[1], p[0]))[0], gap))
    return keep

def parks():
    """Function giving the name of the smallest named park around a spot, or ''."""
    rows = [r for r in fetch('base', 'land_use', ['id', 'names', 'subtype', 'class', 'source_tags', 'geometry'])
            if name_of(r) and r['class'] in ('park', 'nature_reserve', 'state_park', 'national_park', 'wilderness_area', 'forest', 'protected_landscape_seascape', 'recreation_ground')]
    shapes = [shapely.from_wkb(r['geometry']) for r in rows]; tree = shapely.STRtree(shapes)
    def at(x, y):
        hits = tree.query(shapely.Point(x, y), predicate='dwithin', distance=0.0008)
        return name_of(rows[min(hits, key=lambda i: shapes[i].area)]) if len(hits) else ''
    return at

CASUAL = {
    'diner': 'Diner', 'delicatessen': 'Deli', 'pizza_restaurant': 'Pizza', 'sandwich_shop': 'Sandwiches', 'burger_restaurant': 'Burgers',
    'bar_and_grill_restaurant': 'Bar & grill', 'barbecue_restaurant': 'BBQ', 'american_restaurant': 'American',
    'breakfast_and_brunch_restaurant': 'Breakfast & brunch', 'cafe': 'Cafe', 'pub': 'Pub', 'irish_pub': 'Pub', 'gastropub': 'Pub',
    'hot_dog_restaurant': 'Hot dogs', 'chicken_wings_restaurant': 'Wings', 'comfort_food_restaurant': 'Comfort food',
    'southern_american_restaurant': 'Southern', 'taco_restaurant': 'Tacos', 'mexican_restaurant': 'Mexican', 'texmex_restaurant': 'Tex-Mex',
}
CHAINS = re.compile(r"mcdonald|burger king|wendy'?s$|subway|dunkin|starbucks|domino'?s|pizza hut|papa john|little caesar|taco bell|chipotle|panera|applebee|chili'?s|tgi ?f|ihop|denny'?s|five guys|jersey mike|jimmy john|quiznos|blimpie|popeyes|kfc|arby|sonic drive|dairy queen|friendly'?s|olive garden|outback|ruby tuesday|cracker barrel|buffalo wild|hooters|7-?eleven|wawa|quick ?chek|sheetz|stewart'?s shop|cumberland farms|shake shack|white castle|cater|food service|\bllc\b|\binc\b|casino|hospital|school|airport", re.I)

def food(places, off_road):
    name_count = Counter(name_of(r).lower() for r in places if (r['basic_category'] or '') in ('restaurant', 'casual_eatery', 'cafe', 'fast_food_restaurant'))
    sure, maybe = [], []
    for r in places:
        kind, n = (r['taxonomy'] or {}).get('primary'), name_of(r)
        if not n or (kind not in CASUAL and kind != 'restaurant') or r['operating_status'] not in (None, 'open'): continue
        if (r['confidence'] or 0) < 0.8 or name_count[n.lower()] >= 12 or CHAINS.search(n): continue
        x, y = centre(r)
        if not (W < x < E and S < y < N) or off_road(x, y) > 120: continue
        (sure if kind in CASUAL else maybe).append((r['confidence'], [round(y, 5), round(x, 5), n, CASUAL.get(kind, 'Restaurant')]))
    # "Restaurant" with no type could be anything. Keep those only where there's little else within 5 km.
    t = cKDTree(metres([(p[1], p[0]) for _, p in sure]))
    sure += [(c, p) for c, p in maybe if len(t.query_ball_point(metres((p[1], p[0]))[0], 5000)) < 4]
    # At most 10 per ~1 km square, the surest first, so cities don't swamp the download.
    cells, tiles, seen = Counter(), defaultdict(list), set()
    for _, p in sorted(sure, key=lambda q: -q[0]):
        cell, same = (int(p[0] * 100), int(p[1] * 75)), (re.sub('[^a-z]', '', p[2].lower())[:10], round(p[0], 2), round(p[1], 2))
        if cells[cell] >= 10 or same in seen: continue
        cells[cell] += 1; seen.add(same)
        tiles[f'{int((p[1] + 180) * 2)}_{int((p[0] + 90) * 2)}'].append(p)
    shutil.rmtree(f'{PUBLIC}/food', ignore_errors=True); os.makedirs(f'{PUBLIC}/food')
    for k, v in tiles.items():
        with open(f'{PUBLIC}/food/{k}.json', 'w') as f: json.dump(sorted(v), f, separators=(',', ':'), ensure_ascii=False)
    with open(f'{PUBLIC}/food/index.json', 'w') as f: json.dump(sorted(tiles), f)
    print('food', sum(map(len, tiles.values())), 'in', len(tiles), 'files; largest', max(map(len, tiles.values())))

def main():
    BASE = ['id', 'names', 'subtype', 'class', 'source_tags', 'geometry']
    roads = cKDTree(metres(road_points()))
    off_road = lambda x, y: roads.query(metres((x, y))[0])[0]
    park_at, kinds = parks(), {}
    def label(n, x, y):
        p = park_at(x, y)
        return n if not p or p.lower() in n.lower() else f'{n}, {p}' if n else f'in {p}'
    def add(kind, rows, max_off, gap):
        out = []
        for r in rows:
            x, y = centre(r)
            if W < x < E and S < y < N and off_road(x, y) <= max_off: out.append([round(y, 5), round(x, 5), name_of(r)])
        out = spread_out(out, gap)
        # The same place listed twice under slightly different names.
        seen, kept = defaultdict(list), []
        for p in sorted(out, key=lambda p: len(p[2])):
            key = re.sub(r'^the |[^a-z]', '', p[2].lower())[:12]
            if key and any(np.hypot(*(metres((p[1], p[0])) - q)[0]) < 1000 for q in seen[key]): continue
            seen[key].append(metres((p[1], p[0]))); kept.append(p)
        if kind != 'historic':
            for p in kept: p[2] = label(p[2], p[1], p[0])
        kinds[kind] = kept

    shut = lambda r: tags(r).get('access') in ('no', 'private', 'customers')
    infra = fetch('base', 'infrastructure', BASE)
    add('waterfall', [r for r in fetch('base', 'water', BASE) if r['class'] == 'waterfall' and not shut(r)], 1000, 150)
    add('view', [r for r in infra if r['class'] == 'viewpoint' and not shut(r)], 1000, 200)

    # The raw "historic" lists are full of condos and shops, so go by name.
    good = re.compile(r"\b(historic (site|park)|historical (site|park)|battlefield|fort|furnace|iron ?works|(grist|saw|roller) ?mill|lighthouse|covered bridge|ruins|birthplace|schoolhouse|washington'?s headquarters|castle|homestead|mines?|great camp|canal (lock|museum|park))\b", re.I)
    bad = re.compile(r"apart|condo|town ?ho|residenc|llc|\binc\b|corp|realty|suites|hotel|motel|\binn\b|homes|senior|rental|associat|event|wedding|restaurant|pub\b|b&b|bed (and|&)|housing|college|project|tours?\b|plaza|store|shop|salon|grill|pizza|brew|winery|gym|fitness|dental|bounc|kitchen|cafe|landscap|construct|village at|haunt|escape|council|friends of|district|road$|street$|historical$", re.I)
    def historic(r):
        n, c = name_of(r), r['basic_category']
        if not n or bad.search(n) or r['operating_status'] == 'permanently_closed' or (r['confidence'] or 0) < 0.6: return False
        if re.search('society|associat', n, re.I) and not re.search('museum|house|mill', n, re.I): return False
        if (r['taxonomy'] or {}).get('primary') == 'history_museum': return r['confidence'] >= 0.75
        return c in ('historic_site', 'monument', 'lighthouse', 'castle') and bool(good.search(n))
    places = fetch('places', 'place', ['id', 'names', 'basic_category', 'taxonomy', 'confidence', 'operating_status', 'geometry'])
    bridges = [r for r in infra if name_of(r) and r['subtype'] == 'bridge' and (r['class'] == 'covered' or 'covered bridge' in name_of(r).lower())
               and re.search('covered|bridge', name_of(r), re.I)]
    add('historic', bridges + [r for r in places if historic(r)], 400, 120)

    food(places, off_road)

    # Short hikes: named trails you can walk in under 2 miles there and back (or around), from a place to park.
    park = cKDTree(metres([centre(r) for r in infra if r['class'] == 'parking' and not shut(r)]))
    walk = re.compile(r'trail|path|loop|hike|walk|nature|overlook|falls|summit|pond|lake', re.I)
    not_walk = re.compile(r'bike|cycl|\bski|snowmobile|street|avenue|\broad\b|\bdrive\b|campus|sidewalk|boardwalk|mtb|horse|bridle|atv|cart|golf|greenway|driveway|private|closed|long trail|appalachian|canal|towpath|aqueduct|\brail|sussex branch|highlands trail|connector|riverwalk|long path|universit|pedestrian|\btech\b|equestrian', re.I)
    def no_foot(r):
        for a in r['access_restrictions'] or []:
            w = a['when'] or {}
            if a['access_type'] == 'denied' and (not w.get('mode') or 'foot' in w['mode']) and not w.get('during'): return True
        return False
    trails = defaultdict(list)
    for r in fetch('transportation', 'segment', ['id', 'names', 'class', 'road_surface', 'access_restrictions', 'routes', 'connectors', 'geometry'],
                   ['path', 'footway', 'track', 'steps', 'bridleway']):
        n = name_of(r)
        if n and walk.search(n) and not not_walk.search(n) and not no_foot(r): trails[n].append(metres(shapely.get_coordinates(shapely.from_wkb(r['geometry']))))
    hikes = []
    for n, lines in trails.items():
        # Join pieces of the same trail whose ends meet (within 25 m).
        ends = cKDTree(np.array([p for l in lines for p in (l[0], l[-1])])); group = list(range(len(lines)))
        def root(i):
            while group[i] != i: i = group[i]
            return i
        for i, j in ends.query_pairs(25): group[root(i // 2)] = root(j // 2)
        parts = defaultdict(list)
        for i, l in enumerate(lines): parts[root(i)].append(l)
        spots = [(np.vstack(ls), sum(float(np.hypot(*np.diff(l, axis=0).T).sum()) for l in ls) / MILE) for ls in parts.values()]
        for ls in parts.values():
            total = sum(float(np.hypot(*np.diff(l, axis=0).T).sum()) for l in ls) / MILE
            tips = np.array([p for l in ls for p in (l[0], l[-1])]); t = cKDTree(tips)
            loop = all(len(t.query_ball_point(p, 25)) > 1 for p in tips)
            miles = total if loop else 2 * total
            if not 0.4 <= miles <= 2: continue
            pts = np.vstack(ls)
            # A piece of something longer? (The rest is mapped separately, just across a gap.)
            if sum(m for q, m in spots if np.hypot(*(q[:, None] - pts[::5][None]).reshape(-1, 2).T).min() < 300) > max(2, total): continue
            d = roads.query(pts)[0]; k = int(d.argmin())
            if d[k] > 200 or park.query(pts[k])[0] > 300: continue
            x, y = pts[k] / [111195 * KM_LNG, 111195]
            if W < x < E and S < y < N: hikes.append([round(float(y), 5), round(float(x), 5), label(n, float(x), float(y)), round(miles, 1), int(loop)])
    kinds['hike'] = spread_out(hikes, 60)

    for k, v in kinds.items(): v.sort(); print(k, len(v), 'named', sum(1 for p in v if p[2]))
    with open(f'{PUBLIC}/places.json', 'w') as f: json.dump({'kinds': kinds}, f, separators=(',', ':'), ensure_ascii=False)
    print(os.path.getsize(f'{PUBLIC}/places.json') // 1024, 'KB')

main()
