"""Build web/data/sea.json, the sea-lane network boat legs follow on the map (see web/js/sea.js).

Sources:
- the Eurostat/searoute maritime network ("marnet", densified) as shipped in the searoute-js npm package
  (https://github.com/johnx25bd/searoute, MIT; network from https://github.com/eurostat/searoute, EUPL)
- optional, Natural Earth land shapes (public domain): ne_10m_land.geojson and ne_10m_minor_islands.geojson from
  https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
Run:  pip install shapely numpy
      python3 tools/gen_sea.py marnet_densified.json [ne_10m_land.geojson ne_10m_minor_islands.geojson]
Output: {"n": [lat, lng, lat, lng, ...], "l": [[node, node, ...], ...]} with longitude -180 folded onto 180,
so lanes that cross the date line join up.

With the land shapes it also
- reroutes lanes that cut across land (the network is drawn for big ships at a few km per point, so it cuts
  corners off headlands and islands) around it, on a ~2 km grid, and
- adds shortcuts between lane points up to SHORT_MI apart where the straight line stays off land and the lanes
  would go over SAVES times as far (the lanes have nothing straight across the Caribbean, say).
"""
import heapq, json, math, sys

SHORT_MI, SAVES = 300, 1.3
CELL = 0.02          # grid step (degrees) for rerouting a lane around land
LAND_COST = 40       # a grid step on land costs this much more than one on water

src = json.load(open(sys.argv[1]))
idx, nodes, lines = {}, [], []
def node(lng, lat):
    lat, lng = round(lat, 3), round(lng, 3)
    if lng <= -180: lng = 180.0
    k = (lat, lng)
    if k not in idx:
        idx[k] = len(nodes) // 2; nodes.extend([lat, lng])
    return idx[k]
for f in src['features']:
    ids = []
    for lng, lat in f['geometry']['coordinates']:
        i = node(lng, lat)
        if not ids or ids[-1] != i: ids.append(i)
    if len(ids) > 1: lines.append(ids)

def miles(i, j):
    la1, lo1, la2, lo2 = map(math.radians, (nodes[2*i], nodes[2*i+1], nodes[2*j], nodes[2*j+1]))
    h = math.sin((la2-la1)/2)**2 + math.cos(la1)*math.cos(la2)*math.sin((lo2-lo1)/2)**2
    return 3958.8 * 2 * math.asin(math.sqrt(h))
def adjacency():
    adj = [[] for _ in range(len(nodes) // 2)]
    for ids in lines:
        for u, v in zip(ids, ids[1:]):
            w = miles(u, v); adj[u].append((v, w)); adj[v].append((u, w))
    return adj

# a few short lanes don't quite touch the rest (their ends are a little apart): tie each loose piece to the main
# network at its closest point when that's under ~20 miles, and drop the ones that are further off
adj = adjacency(); n = len(adj)
comp, pieces = [-1] * n, []
for i in range(n):
    if comp[i] >= 0: continue
    comp[i], st, members = len(pieces), [i], []
    while st:
        u = st.pop(); members.append(u)
        for v, _ in adj[u]:
            if comp[v] < 0: comp[v] = comp[i]; st.append(v)
    pieces.append(members)
main = max(range(len(pieces)), key=lambda k: len(pieces[k]))
keep, tied, dropped = set(pieces[main]), 0, 0
for k, members in enumerate(pieces):
    if k == main: continue
    d, i, j = min(((miles(i, j), i, j) for i in members for j in pieces[main]
                   if abs(nodes[2*i] - nodes[2*j]) < 1 and abs(nodes[2*i+1] - nodes[2*j+1]) < 1.5), default=(1e9, 0, 0))
    if d < 20: lines.append([i, j]); keep.update(members); tied += 1
    else: dropped += 1
lines = [ids for ids in lines if ids[0] in keep]
print('tied', tied, 'dropped', dropped, 'loose pieces')

if len(sys.argv) > 2:
    import numpy as np, shapely
    from shapely.geometry import shape, LineString, box
    from shapely.strtree import STRtree
    # land, cut into 1-degree squares so each test only looks at a small piece of coastline
    tiles = []
    for path in sys.argv[2:]:
        for f in json.load(open(path))['features']:
            g = shape(f['geometry'])
            for part in getattr(g, 'geoms', [g]):
                x0, y0, x1, y1 = part.bounds
                if x1 - x0 <= 1 and y1 - y0 <= 1: tiles.append(part); continue
                for gx in range(math.floor(x0), math.ceil(x1)):
                    for gy in range(math.floor(y0), math.ceil(y1)):
                        piece = part.intersection(box(gx, gy, gx + 1, gy + 1))
                        if not piece.is_empty: tiles.append(piece)
    tree = STRtree(tiles)
    print('land pieces', len(tiles))
    def on_land(a, b):  # degrees of the segment a-b ([lng, lat] each) that are over land
        seg = LineString([a, b])
        return sum(tiles[k].intersection(seg).length for k in tree.query(seg, predicate='intersects'))
    ll = lambda i: (nodes[2*i+1], nodes[2*i])

    # 1. lanes across land: find the way round on a grid around the lane, then keep only the corners
    def around(a, b):
        pad = 0.4
        x0, x1 = min(a[0], b[0]) - pad, max(a[0], b[0]) + pad
        y0, y1 = min(a[1], b[1]) - pad, max(a[1], b[1]) + pad
        W, H = int((x1 - x0) / CELL) + 1, int((y1 - y0) / CELL) + 1
        if W * H > 400_000: return None
        xs, ys = np.meshgrid(x0 + np.arange(W) * CELL, y0 + np.arange(H) * CELL)
        local = [tiles[k] for k in tree.query(box(x0, y0, x1, y1))]
        land = shapely.contains_xy(shapely.union_all(local), xs, ys) if local else np.zeros((H, W), bool)
        cell = lambda p: (min(H - 1, max(0, round((p[1] - y0) / CELL))), min(W - 1, max(0, round((p[0] - x0) / CELL))))
        s, t = cell(a), cell(b)
        land[s] = land[t] = False
        kx = math.cos(math.radians((y0 + y1) / 2))
        steps = [(dy, dx, math.hypot(dy, dx * kx)) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx]
        h = lambda c: math.hypot(c[0] - t[0], (c[1] - t[1]) * kx)
        best, prev, todo = {s: 0}, {}, [(h(s), s)]
        while todo:
            _, c = heapq.heappop(todo)
            if c == t: break
            g = best[c]
            for dy, dx, w in steps:
                q = (c[0] + dy, c[1] + dx)
                if not (0 <= q[0] < H and 0 <= q[1] < W): continue
                ng = g + w * (LAND_COST if land[q] else 1)
                if ng < best.get(q, 1e18): best[q] = ng; prev[q] = c; heapq.heappush(todo, (ng + h(q), q))
        if t not in prev: return None
        path, c = [], t
        while c != s: path.append(c); c = prev[c]
        pts = [a] + [(x0 + c[1] * CELL, y0 + c[0] * CELL) for c in reversed(path[1:])] + [b]
        # pull the string tight: from each corner, go straight to the furthest point that stays off land
        out, i = [a], 0
        while i < len(pts) - 1:
            j = i + 1
            while j + 1 < len(pts) and on_land(pts[i], pts[j + 1]) < 1e-4: j += 1
            out.append(pts[j]); i = j
        return out
    fixed = moved = 0
    for li, ids in enumerate(lines):
        new = [ids[0]]
        for u, v in zip(ids, ids[1:]):
            a, b = ll(u), ll(v)
            if abs(a[0] - b[0]) <= 180:
                before = on_land(a, b)
                if before > 0.02:
                    path = around(a, b)
                    if path and sum(on_land(p, q) for p, q in zip(path, path[1:])) < before / 2:
                        new += [node(x, y) for x, y in path[1:-1]]; fixed += 1
                    elif before > 1 and abs(a[0]) == 180 == abs(b[0]):
                        # a made-up lane along the date line across Siberia: cut it
                        lines.append(new); new = []; moved += 1
            new.append(v)
        lines[li] = new
    lines = [ids for ids in lines if len(ids) > 1]
    print('lanes rerouted around land', fixed, 'cut', moved)

    # 2. shortcuts across open water
    adj = adjacency(); n = len(adj)
    grid = {}
    for i in range(n): grid.setdefault((int(nodes[2*i] // 4), int(nodes[2*i+1] // 4)), []).append(i)
    added = []
    for i in range(n):
        gy, gx = int(nodes[2*i] // 4), int(nodes[2*i+1] // 4)
        near = {}
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-3, -2, -1, 0, 1, 2, 3):
                for j in grid.get((gy + dy, gx + dx), []):
                    if j > i:
                        d = miles(i, j)
                        if d <= SHORT_MI: near[j] = d
        if not near: continue
        # how far the lanes go from i, out to the furthest it could matter
        dist, todo, cap = {i: 0}, [(0, i)], SHORT_MI * SAVES
        while todo:
            d, u = heapq.heappop(todo)
            if d > dist.get(u, 1e18) or d > cap: continue
            for v, w in adj[u]:
                if d + w < dist.get(v, 1e18): dist[v] = d + w; heapq.heappush(todo, (d + w, v))
        for j, d in near.items():
            if dist.get(j, 1e18) > SAVES * d and on_land(ll(i), ll(j)) == 0: added.append([i, j])
    lines += added
    print('shortcuts', len(added))

used = sorted({i for ids in lines for i in ids}); renum = {o: k for k, o in enumerate(used)}
nodes = [v for o in used for v in (nodes[2*o], nodes[2*o+1])]
lines = [[renum[i] for i in ids] for ids in lines]
out = 'web/data/sea.json'
json.dump({'n': [int(v) if v == int(v) else round(v, 3) for v in nodes], 'l': lines}, open(out, 'w'), separators=(',', ':'))
print(out, len(nodes) // 2, 'nodes', len(lines), 'lines')
