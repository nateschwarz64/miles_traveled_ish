// Drives along real roads. Car and bus legs ask the free OSRM router for the most likely road route between
// their two ends, once, and keep it in the Supabase "routes" table (keyed by the rounded ends, so editing a
// leg's places fetches a fresh route and legs with the same ends share one). Until a route arrives, or when
// there is none (across water, a far-fetched detour, the router is down), the leg stays a straight line.
// Train legs do the same along railway lines, from the free BRouter server's "rail" profile; when it can't find
// one (a town off the rails, a trip too long for it) they follow the roads instead, which at least keeps them on land.
// Boat legs follow sea lanes (sea.js), worked out here in the browser, so they aren't kept in the table.
import { hav } from './util.js';
import { loadNet, seaRoute } from './sea.js';

const ROAD_MODES = new Set(['Car', 'Bus']);
const ROUTERS = ['https://router.project-osrm.org/route/v1/driving/', 'https://routing.openstreetmap.de/routed-car/route/v1/driving/'];
const RAIL = 'https://brouter.de/brouter';
const RAIL_MAX_MI = 350;        // BRouter gives up after a few seconds on long trips; those go by road shape instead
const GAP_MS = 1100;            // the public routers ask for no more than one request a second
const MAX_DETOUR = 3;           // a road route over 3x the straight line is probably the wrong way round a lake or sea

const routes = new Map();       // key -> [[lat, lng], ...] or null (no road route)
const lines = new Map();        // key -> Set of Leaflet polylines waiting for that route
const queue = [], queued = new Set();
let store = null, busy = false, changed = [];

export const isRoad = l => ROAD_MODES.has(l.mode);
// which kind of route a leg follows: 'road' (car, bus), 'rail' (train), or none (flights, boats, hikes, overland)
export const routeKind = l => ROAD_MODES.has(l.mode) ? 'road' : l.mode === 'Train' ? 'rail' : null;
const r4 = p => p[0].toFixed(4) + ',' + p[1].toFixed(4);
export const routeKey = (a, b, kind = 'road') => (kind === 'road' ? '' : kind + ':') + r4(a) + ';' + r4(b);
// the shape a leg's line takes: its route kind, or 'sea' for boats (which never change the leg's miles)
const shapeKind = l => routeKind(l) || (l.mode === 'Boat' ? 'sea' : null);
const SEA_URL = new URL('../data/sea.json', import.meta.url).href;

// Google's encoded polyline format, which is what OSRM sends back
export function decode(s, precision = 5) {
  const f = Math.pow(10, precision), out = [];
  let i = 0, lat = 0, lng = 0;
  while (i < s.length) {
    for (const k of [0, 1]) {
      let shift = 0, res = 0, b;
      do { b = s.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k) lng += d; else lat += d;
    }
    out.push([lat / f, lng / f]);
  }
  return out;
}
export function encode(pts, precision = 5) {
  const f = Math.pow(10, precision); let out = '', pl = 0, pg = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  pts.forEach(([la, lo]) => { const a = Math.round(la * f), b = Math.round(lo * f); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; });
  return out;
}
// Douglas-Peucker in degrees: ~0.0004 deg is about 40 m, plenty for a map and keeps long drives small
function simplify(pts, tol = 0.0004) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]], t2 = tol * tol;
  while (stack.length) {
    const [s, e] = stack.pop(); let best = 0, bi = -1;
    const [ay, ax] = pts[s], [by, bx] = pts[e], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = s + 1; i < e; i++) {
      const [py, px] = pts[i]; let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
      if (d > best) { best = d; bi = i; }
    }
    if (best > t2) { keep[bi] = 1; stack.push([s, bi], [bi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// load what's been fetched before. adapter: { list(), put(row) }; a missing table just means no cache yet
export async function initRoutes(adapter) {
  store = adapter;
  try { (await adapter.list()).forEach(r => routes.set(r.key, r.geom ? decode(r.geom) : null)); } catch (e) { store = null; }
}

// the points to draw for a leg: the road route if we have it, else the straight line (and ask for the route)
export function groundPoints(l, a, b) {
  const kind = shapeKind(l); if (!kind) return [a, b];
  const k = routeKey(a, b, kind);
  if (routes.has(k)) return routes.get(k) || [a, b];
  want(k, a, b, kind);
  return [a, b];
}
// draw a leg's ground line, and reshape it in place once its road route comes back
export function watchLine(l, a, b, poly) {
  const kind = shapeKind(l); if (!kind) return poly;
  const k = routeKey(a, b, kind);
  if (routes.has(k)) return poly;
  if (!lines.has(k)) lines.set(k, new Set());
  lines.get(k).add(poly);
  return poly;
}
// queue up routes for a set of legs (ends already found), e.g. everything on the map
export function prefetch(items) { items.forEach(([l, a, b]) => { const kind = shapeKind(l); if (a && b && kind) { const k = routeKey(a, b, kind); if (!routes.has(k)) want(k, a, b, kind); } }); }
export const pending = () => queue.length;
let listener = null, progress = null;
export const onRoutes = fn => { listener = fn; };
// fn({ left, saving }) after each lookup, so the map can say it's still working (and whether routes are being kept)
export const onProgress = fn => { progress = fn; };
const tell = () => { if (progress) try { progress({ left: queue.length + (busy ? 1 : 0), saving: !!store }); } catch (e) { /* map gone */ } };

function want(k, a, b, kind = 'road') {
  if (queued.has(k) || hav(a, b) < 0.3) return;
  if (kind === 'sea') return wantSea(k, a, b);
  queued.add(k); queue.push({ k, a, b, kind, tries: 0 });
  if (!busy) pump();
}
async function pump() {
  busy = true;
  while (queue.length) {
    const job = queue.shift(), { k, a, b, kind } = job;
    tell();
    let pts;
    try { pts = kind === 'rail' ? await fetchRail(a, b) : await fetchRoute(a, b); } catch (e) {
      // router busy or a blip: back of the line and try again a bit later; after 3 tries, wait for the next load
      if (++job.tries < 3) queue.push(job); else { queued.delete(k); lines.delete(k); }
      await new Promise(r => setTimeout(r, 4000)); continue;
    }
    routes.set(k, pts);
    if (store) store.put({ key: k, geom: pts ? encode(pts) : null }).catch(() => {});
    (lines.get(k) || []).forEach(p => { if (pts && p._map) p.setPts ? p.setPts(pts) : p.setLatLngs(pts); }); lines.delete(k);
    changed.push(k);
    if (listener && !queue.length) { const c = changed; changed = []; listener(c); }
    await new Promise(r => setTimeout(r, GAP_MS));
  }
  busy = false; tell();
  if (listener && changed.length) { const c = changed; changed = []; listener(c); }
}
// boats: no router to wait for, just the lanes file (fetched once, the first time a boat leg is drawn)
const seaJobs = [];
function wantSea(k, a, b) {
  queued.add(k); seaJobs.push({ k, a, b });
  loadNet(SEA_URL).then(() => {
    const done = seaJobs.splice(0);
    done.forEach(({ k, a, b }) => {
      const pts = seaRoute(a, b); routes.set(k, pts);
      (lines.get(k) || []).forEach(p => { if (pts && p._map) p.setPts ? p.setPts(pts) : p.setLatLngs(pts); }); lines.delete(k);
    });
    if (listener && done.length) listener(done.map(j => j.k));
  }).catch(() => { seaJobs.splice(0).forEach(j => { queued.delete(j.k); lines.delete(j.k); }); });
}
async function fetchRoute(a, b) {
  const q = `${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=polyline`;
  let last;
  for (const base of ROUTERS) {
    try {
      const res = await fetch(base + q);
      if (res.status === 429 || res.status >= 500) { last = new Error('router busy'); continue; }
      const j = await res.json();
      if (j.code !== 'Ok' || !j.routes || !j.routes.length) return null;   // NoRoute, NoSegment: no road between them
      const r = j.routes[0], straight = hav(a, b) * 1609.34;
      if (straight > 8000 && r.distance > straight * MAX_DETOUR) return null;
      const pts = simplify(decode(r.geometry));
      // pin the ends to the places themselves, so the line meets the dots
      return [a, ...pts, b];
    } catch (e) { last = e; }
  }
  throw last || new Error('no router');
}

// a train: along the railway if BRouter finds one, else along the roads (keeps it off the sea), else null
async function fetchRail(a, b) {
  if (hav(a, b) <= RAIL_MAX_MI) {
    const res = await fetch(`${RAIL}?lonlats=${a[1]},${a[0]}|${b[1]},${b[0]}&profile=rail&alternativeidx=0&format=geojson`);
    // 403 "retry later" / 429 / 5xx: the server is busy, so try again later
    if (res.status === 403 || res.status === 429 || res.status >= 500) throw new Error('rail router busy');
    if (res.ok) {
      const j = await res.json(), f = j.features && j.features[0], c = f && f.geometry && f.geometry.coordinates;
      const len = f ? Number(f.properties['track-length']) : 0, straight = hav(a, b) * 1609.34;
      if (c && c.length > 1 && !(straight > 8000 && len > straight * MAX_DETOUR)) return [a, ...simplify(c.map(p => [p[1], p[0]])), b];
    }
    // 400: no railway near one end, or it gave up: fall through to the roads
  }
  return fetchRoute(a, b);
}

// the road (or rail) distance in miles between two ends, once their route is known (null: not known yet or none)
export function routeMiles(a, b, kind = 'road') {
  const pts = routes.get(routeKey(a, b, kind)); if (!pts) return null;
  let m = 0; for (let i = 1; i < pts.length; i++) m += hav(pts[i - 1], pts[i]);
  return Math.round(m);
}
// walk along a polyline by distance: k in 0..1 -> [lat, lng]; used by the replay and flyover
export function along(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hav(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1] || 1;
  const at = k => {
    const d = Math.max(0, Math.min(1, k)) * total;
    let lo = 0, hi = cum.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1, t = (d - cum[lo]) / seg;
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  };
  // the points up to k, ending exactly at k (for drawing the line as it grows)
  at.upTo = k => {
    const d = Math.max(0, Math.min(1, k)) * total; const out = [];
    for (let i = 0; i < pts.length && cum[i] <= d; i++) out.push(pts[i]);
    out.push(at(k)); return out;
  };
  return at;
}
