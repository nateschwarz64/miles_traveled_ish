// Satellite tiles for the trip replay (Esri's free World Imagery, plus its roads and place-name layers on top).
// The replay works out ahead of time which tiles its camera will look at and loads them before it plays (with a
// loading bar), so the map is sharp as it flies instead of blank or blurry. One shared cache, so the whole-life
// replay can load the next trip while this one plays. Loads go a few at a time, in the order they'll be seen,
// and only for what's about to be on screen (never a bulk download), to stay a polite user of the free tiles.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
export const LAYERS = [ESRI + 'World_Imagery/MapServer/tile/', ESRI + 'Reference/World_Transportation/MapServer/tile/', ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/'];
export const tileUrl = (base, z, x, y) => `${base}${z}/${y}/${x}`;
export const MAX_Z = 17;
// the replay draws up to this many tiles either side of the centre one: enough to fill a wide 4K screen
export const TILE_SPAN = 12;
// which zoom level of tiles to use: the one whose tiles come out about their own size (256 px) on screen. Map
// tiles get smaller the further from the equator, so this counts the latitude in, like a normal web map does
// (without it, England got tiles at twice the detail anyone can see, four times as many to load).
export const tileZoom = (scale, lat) => Math.min(MAX_Z, Math.max(0, Math.round(Math.log2(scale * 2 * Math.PI * Math.cos(Math.max(-85, Math.min(85, lat)) * Math.PI / 180) / 256))));
const CONCURRENT = 8, TIMEOUT = 15000, MAX_CACHE = 6000;

const cache = new Map();   // url -> { im, ok, fin, done }
export const tileEntry = url => cache.get(url);
// tiles that don't exist (Esri said no): they count as done, so a wait never hangs on one; a later look tries again
const gone = new Set();
// the tiles of the trip playing now: never dropped to make room, or the map would go blank where it was loaded
export const keepTiles = new Set();
// is this tile settled (in, missing, or given up on)? The replay waits on this before each part of a trip.
export const tileSettled = url => { const e = cache.get(url); return e ? e.fin : gone.has(url); };
export function loadTile(url) {
  let e = cache.get(url);
  if (e) { cache.delete(url); cache.set(url, e); return e.done; }   // most recently wanted goes last (kept longest)
  gone.delete(url);
  const im = new Image(); im.decoding = 'async';
  e = { im, ok: false, fin: false };
  e.done = new Promise(res => {
    const t = setTimeout(() => { e.fin = true; res(); }, TIMEOUT);
    // decode it now, off the drawing path: decoding a tile the first time it's drawn is what makes a frame hitch
    im.onload = () => { const ok = () => { e.ok = e.fin = true; clearTimeout(t); res(); }; im.decode ? im.decode().then(ok, ok) : ok(); };
    im.onerror = () => { e.fin = true; clearTimeout(t); cache.delete(url); gone.add(url); res(); };   // gone: a later look may try again
  });
  im.src = url; cache.set(url, e);
  if (cache.size > MAX_CACHE) for (const [k, v] of cache) { if (cache.size <= MAX_CACHE * .8) break; if (v.fin && !keepTiles.has(k)) cache.delete(k); }
  return e.done;
}

// the queue: a few at a time. A "front" job (the trip about to play) drops whatever was waiting (a look-ahead
// for a trip you skipped past), and look-ahead jobs wait behind it.
let queue = [], running = 0;
const pump = () => {
  while (running < CONCURRENT && queue.length) {
    const { url, job } = queue.shift(); running++;
    loadTile(url).then(() => { running--; job.tick(); pump(); });
  }
};
export function preloadTiles(urls, { front = false } = {}) {
  const job = { total: urls.length, done: 0, listeners: new Set() };
  job.tick = () => { job.done++; job.listeners.forEach(f => f(job)); };
  if (front) queue = [];
  urls.forEach(url => {
    const e = cache.get(url);
    if (e && e.fin) job.done++;
    else if (e) e.done.then(job.tick);   // already on its way
    else queue.push({ url, job });
  });
  pump();
  return job;
}

// which tiles fill a W x H screen centred on [lon, lat] with the globe drawn at `scale` px per radian
// (the orthographic globe close in looks just like the flat tile map). Null while too far out for tiles.
export function viewTiles(lon, lat, scale, W, H) {
  const zf = Math.log2(scale * 2 * Math.PI / 256);
  if (zf <= 5.5) return null;
  const z = tileZoom(scale, lat), n = 2 ** z, la = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  const fx = (lon + 180) / 360 * n, fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n;
  const px = Math.max(1, scale * 2 * Math.PI / n * Math.cos(la)), cx = Math.floor(fx), cy = Math.floor(fy);
  // with half a tile to spare at the edges (the globe stretches a little there), as far as the replay draws
  const x0 = Math.max(cx - TILE_SPAN, Math.floor(fx - W / 2 / px - .5)), x1 = Math.min(cx + TILE_SPAN, Math.floor(fx + W / 2 / px + .5));
  const y0 = Math.max(cy - TILE_SPAN, Math.floor(fy - H / 2 / px - .5), 0), y1 = Math.min(cy + TILE_SPAN, Math.floor(fy + H / 2 / px + .5), n - 1);
  const tiles = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push([((x % n) + n) % n, y]);
  return { z, tiles };
}
