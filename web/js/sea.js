// Boat legs along sea lanes instead of straight across land. The network is the Eurostat/searoute maritime
// network (web/data/sea.json, built by tools/gen_sea.py): shipping lanes, straits and coastal passages, a few
// thousand points. A boat leg joins the network at the nearest lane to each end, follows the shortest way along
// it, and leaves it again at the other end. Short hops the network doesn't reach (an island ferry, a harbour
// tour) stay straight lines, which is what they look like anyway.
import { hav } from './util.js';

const MAX_DETOUR = 3;       // a sea route over 3x the straight line is the network going the wrong way round
const MAX_JOIN = 0.5;       // and if getting to the lanes is over half the trip, the lanes don't help

let net = null, loading = null;

// data: { n: [lat, lng, ...], l: [[node, ...], ...] }
export function buildNet(data) {
  const n = data.n.length / 2, pts = new Array(n), adj = Array.from({ length: n }, () => []), segs = [];
  for (let i = 0; i < n; i++) pts[i] = [data.n[2 * i], data.n[2 * i + 1]];
  data.l.forEach(line => {
    for (let i = 1; i < line.length; i++) {
      const u = line[i - 1], v = line[i], w = hav(pts[u], pts[v]);
      adj[u].push([v, w]); adj[v].push([u, w]); segs.push([u, v]);
    }
  });
  return { pts, adj, segs };
}
export function loadNet(url) {
  if (net) return Promise.resolve(net);
  if (!loading) loading = fetch(url).then(r => { if (!r.ok) throw new Error('sea lanes ' + r.status); return r.json(); })
    .then(d => (net = buildNet(d))).catch(e => { loading = null; throw e; });
  return loading;
}
export const setNet = d => { net = d.pts ? d : buildNet(d); };

// longitude of b moved by whole turns so it's on the same side of the date line as a
const near = (lng, ref) => lng + 360 * Math.round((ref - lng) / 360);

// the closest points on the lanes to p, nearest first, one per lane segment: [{ u, v, q: [lat, lng], d: miles }].
// More than one, because the nearest lane isn't always the one going the right way.
const CANDIDATES = 6;
const OFF_LANE = 2;         // a mile between a town and a lane counts double: it may well be over land
function snap(N, p) {
  const c = Math.cos(p[0] * Math.PI / 180), px = p[1] * c, py = p[0], top = [];
  for (const [u, v] of N.segs) {
    const A = N.pts[u], B = N.pts[v];
    const alng = near(A[1], p[1]), ax = alng * c, ay = A[0], bx = near(B[1], alng) * c, by = B[0];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    const ex = ax + t * dx - px, ey = ay + t * dy - py, d2 = ex * ex + ey * ey;
    if (top.length < CANDIDATES || d2 < top[top.length - 1].d2) {
      top.push({ u, v, d2, q: [ay + t * dy, (ax + t * dx) / c] }); top.sort((x, y) => x.d2 - y.d2);
      if (top.length > CANDIDATES) top.pop();
    }
  }
  top.forEach(x => { x.d = hav(p, x.q); });
  return top.sort((x, y) => x.d - y.d);
}
const sameSeg = (x, y) => (x.u === y.u && x.v === y.v) || (x.u === y.v && x.v === y.u);

// shortest way from a to b: a straight to a lane, along the lanes, then straight to b. [lat, lng] points, a and b
// left out. Nodes past the network's own: S (a), a's lane points, b's lane points, T (b).
function shortest(N, a, b, ca, cb) {
  const n = N.pts.length, S = n, A0 = n + 1, B0 = A0 + ca.length, T = B0 + cb.length, size = T + 1;
  const at = i => i < n ? N.pts[i] : i === S ? a : i === T ? b : i < B0 ? ca[i - A0].q : cb[i - B0].q;
  const into = new Map();   // lane node -> [[b's lane point, miles]]
  cb.forEach((x, k) => [x.u, x.v].forEach(e => { if (!into.has(e)) into.set(e, []); into.get(e).push([B0 + k, hav(N.pts[e], x.q)]); }));
  const next = i => {
    if (i === S) return ca.map((x, k) => [A0 + k, x.d * OFF_LANE]);
    if (i >= A0 && i < B0) {
      const x = ca[i - A0], out = [[x.u, hav(x.q, N.pts[x.u])], [x.v, hav(x.q, N.pts[x.v])]];
      cb.forEach((y, k) => { if (sameSeg(x, y)) out.push([B0 + k, hav(x.q, y.q)]); });
      return out;
    }
    if (i >= B0 && i < T) return [[T, cb[i - B0].d * OFF_LANE]];
    return into.has(i) ? N.adj[i].concat(into.get(i)) : N.adj[i];
  };
  const dist = new Float64Array(size).fill(Infinity), prev = new Int32Array(size).fill(-1);
  // a small binary heap of [dist, node]
  const heap = []; const push = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  dist[S] = 0; push(0, S);
  while (heap.length) {
    const [d, i] = pop(); if (d > dist[i]) continue; if (i === T) break;
    for (const [j, w] of next(i)) if (d + w < dist[j]) { dist[j] = d + w; prev[j] = i; push(d + w, j); }
  }
  if (prev[T] < 0) return null;
  const path = []; for (let i = prev[T]; i !== S; i = prev[i]) path.push(at(i));
  return { pts: path.reverse(), len: dist[T] };
}

// the points a boat leg from a to b follows, or null (keep it a straight line). Longitudes come out continuous,
// starting from a's, so a crossing of the date line doesn't jump across the map.
export function seaRoute(a, b, N = net) {
  if (!N) return null;
  const straight = hav(a, b); if (straight < 1) return null;
  const ca = snap(N, a), cb = snap(N, b); if (!ca.length || !cb.length) return null;
  if (ca[0].d + cb[0].d > MAX_JOIN * straight) return null;
  const r = shortest(N, a, b, ca, cb);
  if (!r || r.len > MAX_DETOUR * straight) return null;
  const pts = [a, ...r.pts, b], out = [a];
  for (let i = 1; i < pts.length; i++) out.push([pts[i][0], near(pts[i][1], out[i - 1][1])]);
  return out;
}
