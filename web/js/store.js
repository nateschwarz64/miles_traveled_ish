// Data: talks to Supabase (or an in-memory copy for testing) and derives every stat from the raw rows.
import { household as householdOf, touches, onlyUs } from './access.js';
import { isDate, addDays, parseLL, groupBy, sum, uniq, hav, num, todayLocal, newId } from './util.js';

export const TABLES = ['people','homes','countries','places','airports','trips','legs','stays','stories','photos','wishes','packing','packing_checks'];
// tables added by later SQL updates: the app still loads before they exist, and says which update to run
export const OPTIONAL = { summits: 15, app_settings: 16, clips: 70 };
// the newest SQL update this version of the app needs (each update file records its number in app_settings)
export const NEEDS_UPDATE = 30;
export const KEY = { places: 'place', airports: 'code', countries: 'country', app_settings: 'key', routes: 'key' };
const keyOf = t => KEY[t] || 'id';

export const NOT_YOURS = "That's another part of the family's. You can look, but only they or an admin can change it.";
// ------------------------------------------------------------------ adapters
function supabaseAdapter(cfg) {
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  // a column the app knows about but the database doesn't yet means an SQL update hasn't been run
  const check = ({ data, error }) => { if (error) throw new Error(/row-level security/i.test(error.message) ? NOT_YOURS : /does not exist|could not find .* column|schema cache/i.test(error.message) ? `${error.message}. Run the newest update file in Supabase (SQL Editor), then reload.` : /violates not-null/i.test(error.message) ? `Couldn't save: ${error.message.replace(/ of relation "(\w+)"/, ' ($1)')}. That's a bug in the app, not your data; nothing after it was saved.` : error.message); return data; };
  // Supabase sends at most 1,000 rows per request however many are asked for, so keep asking until every row is in.
  // Sorted by key so pages never overlap or skip a row.
  const all = async (t, cols = '*') => {
    const out = [];
    for (;;) {
      const { data, error, count } = await sb.from(t).select(cols, { count: 'exact' }).order(keyOf(t)).range(out.length, out.length + 999);
      if (error) return { error };
      out.push(...data);
      if (!data.length || (count != null && out.length >= count)) return { data: out };
    }
  };
  return {
    kind: 'supabase',
    // a Supabase function (supabase/functions/): its answer, or its own words for what went wrong
    async ask(name, body) {
      const { data, error } = await sb.functions.invoke(name, { body }); if (!error) return data;
      const said = error.context && error.context.json ? await error.context.json().catch(() => null) : null;
      throw new Error((said && said.error) || (error.context && error.context.status === 404 ? "The Claude helper isn't turned on in Supabase yet." : "Couldn't reach the Claude helper. Check your connection."));
    },
    async email() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user.email : null; },
    async signIn(email) { check(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } })); },
    async signInPassword(email, password) { check(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async setPassword(password) { check(await sb.auth.updateUser({ password })); },
    onAuth(fn) { sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') fn(ev); }); },
    async loadAll() {
      const out = {};
      await Promise.all(TABLES.map(async t => { out[t] = check(await all(t)); }));
      out.missing = [];
      await Promise.all(Object.keys(OPTIONAL).map(async t => { const { data, error } = await all(t); if (error) { out[t] = []; out.missing.push(t); } else out[t] = data; }));
      return out;
    },
    async upsert(t, row) { return check(await sb.from(t).upsert(row).select().single()); },
    // cached road routes (see roads.js); kept out of TABLES so the app still loads before the table exists
    routes: {
      async list() { return check(await all('routes', 'key,geom')); },
      async put(row) { check(await sb.from('routes').upsert(row)); },
    },
    async upsertMany(t, rows) { if (rows.length) check(await sb.from(t).upsert(rows)); },
    async remove(t, id) { check(await sb.from(t).delete().eq(keyOf(t), id)); },
    async removeWhere(t, col, val) { check(await sb.from(t).delete().eq(col, val)); },
    async upload(path, blob) { check(await sb.storage.from('photos').upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })); return path; },
    async removeFile(path) { await sb.storage.from('photos').remove([path]); },
    async sign(paths) {
      const data = check(await sb.storage.from('photos').createSignedUrls(paths, 60 * 60 * 24 * 7));
      const m = {}; data.forEach(d => { if (d.signedUrl) m[d.path] = d.signedUrl; }); return m;
    },
  };
}
// In-memory copy (used by the test harness, and for a quick look before Supabase is set up)
function localAdapter(seed) {
  const db = JSON.parse(JSON.stringify(seed)); TABLES.concat(Object.keys(OPTIONAL)).forEach(t => db[t] = db[t] || []);
  const files = {};
  return {
    kind: 'local',
    async email() { return (db.people.find(p => p.email) || {}).email || 'demo@example.com'; },
    async signIn() {}, async signOut() {}, async setPassword() {}, onAuth() {},
    async loadAll() { return JSON.parse(JSON.stringify(Object.assign({}, db, { missing: seed.missing || [] }))); },
    routes: { async list() { return db.routes || []; }, async put(row) { (db.routes = (db.routes || []).filter(r => r.key !== row.key)).push(row); } },
    async upsert(t, row) {
      const k = keyOf(t); if (!row[k]) row[k] = newId();
      const i = db[t].findIndex(r => r[k] === row[k]);
      const merged = Object.assign(i >= 0 ? db[t][i] : {}, row);
      if (i < 0) db[t].push(merged);
      return JSON.parse(JSON.stringify(merged));
    },
    async upsertMany(t, rows) { for (const r of rows) await this.upsert(t, r); },
    async remove(t, id) { const k = keyOf(t); db[t] = db[t].filter(r => r[k] !== id); },
    async removeWhere(t, col, val) { db[t] = db[t].filter(r => r[col] !== val); },
    async upload(path, blob) { files[path] = URL.createObjectURL(blob); return path; },
    async removeFile(path) { delete files[path]; },
    async sign(paths) { const m = {}; paths.forEach(p => { if (files[p]) m[p] = files[p]; }); return m; },
  };
}
const cfg = window.TRAVEL_CONFIG || {};
export const db = window.TRAVEL_LOCAL ? localAdapter(window.TRAVEL_LOCAL) : cfg.supabaseUrl ? supabaseAdapter(cfg) : null;

// ------------------------------------------------------------------ state
export const S = { D: null, X: null, me: null, focus: null, side: null, today: todayLocal() };

export async function load() {
  S.D = await db.loadAll();
  S.missing = S.D.missing || []; delete S.D.missing;
  S.dbVersion = Number(((S.D.app_settings || []).find(r => r.key === 'schema_version') || {}).value) || 0;
  Object.keys(OPTIONAL).forEach(t => S.D[t] = S.D[t] || []);
  derive();
}
function needTable(t) { if ((S.missing || []).includes(t)) throw new Error(!isAdmin() ? "This part isn't ready yet." : `Run update ${OPTIONAL[t]} in Supabase first (SQL Editor), then reload the app.`); }
// Before saving: a trip or a photo sent with only a few columns still says whose it is, because the database checks that on
// every save. Something a relative adds that's on no trip is tagged with them, or nobody could see it afterwards.
function claim(table, row) {
  const old = table === 'trips' ? S.X.trip[row.id] : table === 'photos' ? S.D.photos.find(p => p.id === row.id) : null;
  if (old) row = Object.assign(table === 'photos' ? { trip_id: old.trip_id } : {}, { people: old.people }, row);
  if (isAdmin() || !S.me) return row;
  if (table === 'trips' && !touches(row.people, S.X.household)) throw new Error('Put yourself or someone in your own family on the trip.');
  if (['legs', 'stays', 'summits', 'stories', 'photos'].includes(table) && !row.trip_id && !(old && old.trip_id) && !touches(row.people, S.X.household)) row = Object.assign({}, row, { people: (row.people || []).concat(S.me.id) });
  return row;
}
export async function save(table, row) {
  needTable(table);
  row = claim(table, row);
  const before = tripsOf(table, [row]);
  const saved = await db.upsert(table, ownList(table, row));
  const k = keyOf(table), list = S.D[table], i = list.findIndex(r => r[k] === saved[k]);
  if (i >= 0) list[i] = saved; else list.push(saved);
  derive();
  await syncTripDates(before.concat(tripsOf(table, [saved])));
  return saved;
}
export async function saveMany(table, rows) {
  needTable(table);
  rows = rows.map(r => claim(table, r));
  const before = tripsOf(table, rows);
  rows = rows.map(r => ownList(table, r));
  await db.upsertMany(table, rows);
  const k = keyOf(table);
  rows.forEach(row => { const i = S.D[table].findIndex(r => r[k] === row[k]); if (i >= 0) S.D[table][i] = Object.assign(S.D[table][i], row); else S.D[table].push(row); });
  derive();
  await syncTripDates(before.concat(tripsOf(table, rows)));
}
export async function remove(table, id) {
  const k = keyOf(table), before = tripsOf(table, S.D[table].filter(r => r[k] === id));
  await db.remove(table, id);
  S.D[table] = S.D[table].filter(r => r[k] !== id);
  derive();
  await syncTripDates(before);
}
// A trip's dates follow what's in it: the first and last day of its flights, drives, nights and summits.
// Typed dates only stand for a trip with nothing dated in it yet (like one you're planning).
const DATED = { legs: 1, stays: 1, summits: 1 };
function tripsOf(table, rows) {
  if (!DATED[table]) return [];
  const k = keyOf(table);
  return rows.flatMap(r => { const old = S.D[table].find(x => x[k] === r[k]); return [r.trip_id, old && old.trip_id]; }).filter(Boolean);
}
export function contentRange(id) {
  const X = S.X, ds = (X.legsByTrip.get(id) || []).flatMap(l => [l.date, l.end_date]).concat((X.staysByTrip.get(id) || []).flatMap(s => [s.arrive, s.leave]), (X.summitsByTrip.get(id) || []).filter(s => (s.status || 'Climbed') !== 'Want to climb').map(s => s.date)).filter(isDate).sort();
  return ds.length ? [ds[0], ds[ds.length - 1]] : null;
}
async function syncTripDates(ids) {
  // the trip's own dates only ever widen to fit what's in it; a start or end you set by hand is never pulled in
  const ups = uniq(ids).map(id => {
    const t = S.X.trip[id], r = contentRange(id); if (!t || !r) return null;
    const start = isDate(t.start_date) && t.start_date < r[0] ? t.start_date : r[0], end = isDate(t.end_date) && t.end_date > r[1] ? t.end_date : r[1];
    if (t.start_date === start && t.end_date === end) return null;
    const c = Object.assign({}, t, { start_date: start, end_date: end }); delete c.created_at; return c;
  }).filter(Boolean);
  if (!ups.length) return;
  await db.upsertMany('trips', ups);
  ups.forEach(u => Object.assign(S.X.trip[u.id], u));
  derive();
}
// What a flight or drive is called: your own name for it, else made from its places
const town = p => String(p || '?').split(',')[0];
export function legName(l) {
  if (!l) return '';
  if (l.name) return l.name;
  if (l.from_place && l.from_place === l.to_place) return `Around ${town(l.to_place)}`;
  return l.mode === 'Flight' || l.mode === 'Train' || l.mode === 'Hike' || l.mode === 'Overland' ? `${town(l.from_place)} → ${town(l.to_place)}` : `To ${town(l.to_place)}`;
}
export async function removeWhere(table, col, val) {
  await db.removeWhere(table, col, val);
  S.D[table] = S.D[table].filter(r => r[col] !== val);
  derive();
}

// signed photo URLs, fetched in batches for every <img data-path> on screen
const signed = {};
export async function hydrateImages(root = document) {
  const imgs = [...root.querySelectorAll('img[data-path]:not([src])')];
  const need = uniq(imgs.map(i => i.dataset.path).filter(p => !signed[p]));
  if (need.length) { try { Object.assign(signed, await db.sign(need)); } catch (e) { /* offline: leave blank */ } }
  imgs.forEach(i => { if (signed[i.dataset.path]) i.src = signed[i.dataset.path]; });
}
export const signedUrl = p => signed[p];

// ------------------------------------------------------------------ derived indexes
export function derive() {
  const D = S.D, X = { memo: {} };
  X.place = {}; D.places.forEach(p => X.place[p.place] = p);
  X.ll = {}; D.places.forEach(p => { const v = parseLL(p.latlong); if (v) X.ll[p.place] = v; });
  X.airport = {}; D.airports.forEach(a => X.airport[String(a.code).toUpperCase()] = a);
  X.trip = {}; D.trips.forEach(t => X.trip[t.id] = t);
  X.person = {}; D.people.forEach(p => X.person[p.id] = p);
  X.continent = {}; D.countries.forEach(c => X.continent[c.country] = c.continent);
  X.legsByTrip = groupBy(D.legs, l => l.trip_id || '');
  X.staysByTrip = groupBy(D.stays, s => s.trip_id || '');
  X.storiesByTrip = groupBy(D.stories, s => s.trip_id || '');
  X.photosByTrip = groupBy(D.photos, p => p.trip_id || '');
  X.summitsByTrip = groupBy(D.summits || [], s => s.trip_id || '');
  X.clipsByTrip = groupBy(D.clips || [], c => c.trip_id || '');
  X.countryOf = p => (X.place[p] || {}).country || '';
  X.stateOf = p => (X.place[p] || {}).state || '';
  X.allFamily = D.people.filter(p => p.kind === 'family');
  S.X = X;
  ['legs', 'stays', 'summits'].forEach(t => (D[t] || []).forEach(bindPeople));
  S.cache = {};
  const email = S.email && S.email.toLowerCase();
  S.me = D.people.find(p => p.email && p.email.toLowerCase() === email) || X.allFamily[0] || D.people[0] || null;
  X.household = S.me ? householdOf(D.people, S.me.id, S.today) : [];
  // two sides of the family: each person is on side 1, side 2, or both. The database only sends people their own side;
  // admins and anyone on both sides get everything and can switch what's shown.
  X.sideNames = Object.assign({ 1: 'Schwarz side', 2: 'Other side' }, sideNamesSaved(D));
  X.twoSides = D.people.some(p => p.side === '2' || p.side === 'both');
  const mine = sidesOf(S.me);
  if (!X.twoSides) S.side = 'all';
  else if (!seesAll()) S.side = mine[0];
  else if (!S.side || (S.side !== 'all' && !['1', '2'].includes(S.side))) S.side = mine.length > 1 ? 'all' : mine[0];
  X.onSide = pid => S.side === 'all' || sidesOf(X.person[pid]).includes(S.side);
  X.sideTrips = S.side === 'all' ? D.trips : D.trips.filter(t => { const w = tripWho(t.id); return !w.length || w.some(X.onSide); });
  const seen = new Set(X.sideTrips.flatMap(t => tripWho(t.id)));
  X.seen = pid => X.onSide(pid) || seen.has(pid);
  X.family = X.allFamily.filter(p => X.onSide(p.id));
  if (!X.family.length) X.family = X.allFamily;
  X.familyClusters = familyClusters(D, X.family, S.me);
  X.family = X.familyClusters.flatMap(c => c.people);
  if (!S.focus || !X.person[S.focus]) S.focus = S.me ? S.me.id : null;
}
// Family profiles grouped into households, using groups made of family people (Schwarz Family 6,
// Caleb's Family...). Each person goes in the smallest such group they're in, so Maddie lands with
// Maddie's Family, not the big family. A household sits right after the bigger family it grew out of,
// and the family with you in it comes first. Anyone in no family group goes at the end.
function familyClusters(D, fam, me) {
  const isFam = new Set(D.people.filter(p => p.kind === 'family').map(p => p.id)), shown = new Set(fam.map(p => p.id));
  const groups = D.people.filter(g => g.kind === 'group' && startedBy(g, S.today) && (g.members || []).filter(m => isFam.has(m)).length >= 2)
    .map(g => ({ g, fam: (g.members || []).filter(m => isFam.has(m)) }))
    .sort((a, b) => a.fam.length - b.fam.length || a.g.name.localeCompare(b.g.name));
  const home = {};
  for (const x of groups) x.fam.forEach(m => { if (!home[m]) home[m] = x; });
  const used = groups.filter(x => x.fam.some(m => home[m] === x));
  // the smallest bigger family group that shares someone with this one
  const parent = x => used.filter(y => y !== x && y.fam.length > x.fam.length && x.fam.some(m => y.fam.includes(m))).sort((a, b) => a.fam.length - b.fam.length)[0] || null;
  const kids = new Map(used.map(x => [x, []])), roots = [];
  for (const x of used) { const p = parent(x); if (p) kids.get(p).push(x); else roots.push(x); }
  const sideOf = x => { const sides = x.fam.map(m => (D.people.find(p => p.id === m) || {}).side || '1'); return sides.includes('1') ? 0 : sides.includes('2') ? 1 : 2; };
  const hasMe = x => !!me && (x.fam.includes(me.id) || kids.get(x).some(hasMe));
  roots.sort((a, b) => hasMe(b) - hasMe(a) || sideOf(a) - sideOf(b) || a.g.name.localeCompare(b.g.name));
  const order = [], walk = x => { order.push(x); kids.get(x).sort((a, b) => { const p = parent(a).fam; return p.findIndex(m => a.fam.includes(m)) - p.findIndex(m => b.fam.includes(m)); }).forEach(walk); };
  roots.forEach(walk);
  // in a household, whoever is also in the bigger family (Maddie in Maddie's Family) goes first
  const inParent = (x, m) => { const p = parent(x); return p && p.fam.includes(m) ? 1 : 0; };
  const byId = Object.fromEntries(fam.map(p => [p.id, p]));
  const out = order.map(x => ({ id: x.g.id, label: String(x.g.name).replace(/\s*\d+$/, ''), people: x.fam.filter(m => home[m] === x && shown.has(m)).sort((a, b) => inParent(x, b) - inParent(x, a)).map(m => byId[m]) }))
    .map(c => (me && c.people.some(p => p.id === me.id) ? { ...c, people: [byId[me.id], ...c.people.filter(p => p.id !== me.id)] } : c))
    .filter(c => c.people.length);
  const rest = fam.filter(p => !home[p.id]);
  if (rest.length) out.push({ id: '', label: out.length ? 'Others' : '', people: rest });
  return out;
}
export const sidesOf = p => !p ? ['1'] : p.side === 'both' ? ['1', '2'] : [p.side === '2' ? '2' : '1'];
function sideNamesSaved(D) { try { return JSON.parse(((D.app_settings || []).find(r => r.key === 'side_names') || {}).value || '{}'); } catch (e) { return {}; } }
// admins invite people and choose who's on which side. Until someone is marked admin, everyone is one.
export const isAdmin = () => !S.D.people.some(p => p.admin) || !!(S.me && S.me.admin);

export const seesAll = () => isAdmin() || !!(S.me && S.me.side === 'both');
// what someone who isn't an admin may change (access.js)
export const mayPerson = id => isAdmin() || S.X.household.includes(id);
export const mayTrip = id => isAdmin() || touches((S.X.trip[id] || {}).people, S.X.household);
export const mayRow = r => isAdmin() || (r.trip_id ? mayTrip(r.trip_id) : touches(r.people, S.X.household));
export const mayDropTrip = id => isAdmin() || onlyUs((S.X.trip[id] || {}).people, S.X.household);

export const legEnds = l => {
  const X = S.X;
  const a = (l.mode === 'Flight' && X.airport[l.from_airport] && parseLL(X.airport[l.from_airport].latlong)) || X.ll[l.from_place];
  const b = (l.mode === 'Flight' && X.airport[l.to_airport] && parseLL(X.airport[l.to_airport].latlong)) || X.ll[l.to_place];
  return [a, b];
};
export const isFlight = l => l.mode === 'Flight';
export const groundCountries = l => isFlight(l) ? [] : [S.X.countryOf(l.from_place), S.X.countryOf(l.to_place)].filter(Boolean);
// Put legs in travel order. Legs on the same day are chained: each one starts where the last one ended
// (or, for the first leg of a day, where the previous day ended), so the drive to the airport plays before the flight.
// A little loop around town (from = to) goes first while you're still in that place.
// miles of jumping in a day's legs: from where you were to the first leg, then between each leg and the next
function jumps(from, xs, stop = Infinity) {
  let m = 0, at = from;
  for (const x of xs) { if (at && x.e[0]) m += hav(at, x.e[0]); if (m >= stop) return m; if (x.e[1]) at = x.e[1]; }
  return m;
}
function leastJumping(from, xs) {
  let best = xs, bm = jumps(from, xs) - 1;
  const walk = (done, left) => {
    if (!left.length) { const m = jumps(from, done, bm); if (m < bm) { bm = m; best = done.slice(); } return; }
    if (jumps(from, done, bm) >= bm) return;
    left.forEach((x, i) => walk(done.concat([x]), left.slice(0, i).concat(left.slice(i + 1))));
  };
  walk([], xs);
  return best;
}
export function orderLegs(legs) {
  const byId = (a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
  const dated = legs.filter(l => isDate(l.date)), undated = legs.filter(l => !isDate(l.date)).sort(byId);
  const days = groupBy(dated, l => l.date), out = [];
  let cur = null;
  [...days.keys()].sort().forEach(d => {
    const today = days.get(d);
    // an order you set (↑↓ on the trip's route) wins over the guess
    if (today.length > 1 && today.every(l => l.seq != null)) { const o = today.slice().sort((a, b) => a.seq - b.seq); out.push(...o); const e = legEnds(o[o.length - 1])[1]; if (e) cur = e; return; }
    const rem = today.slice().sort(byId).map(l => ({ l, e: legEnds(l) }));
    if (!cur) { // first day: start with a leg that nothing else that day leads into
      const s = rem.find(x => x.e[0] && !rem.some(y => y !== x && y.e[1] && hav(y.e[1], x.e[0]) < 30 && !(y.e[0] && hav(y.e[0], y.e[1]) < 1)));
      cur = (s || rem[0]).e[0] || null;
    }
    const start = cur, guess = [];
    while (rem.length) {
      let best = 0, bs = Infinity;
      rem.forEach((x, i) => {
        const d0 = cur && x.e[0] ? hav(cur, x.e[0]) : 1e6, loop = x.e[0] && x.e[1] && hav(x.e[0], x.e[1]) < 1;
        const score = d0 < 30 ? (loop ? .5 : 1) + d0 / 10 : 5 + d0;
        if (score < bs) { bs = score; best = i; }
      });
      const x = rem.splice(best, 1)[0]; guess.push(x); if (x.e[1]) cur = x.e[1];
    }
    // The guess goes one step at a time, so a drive to the airport that starts a few miles farther away than
    // the airport itself ends up after the flight, and the map jumps back. When that leaves a jump, try every
    // order of the day (days have only a handful of legs) and keep the one with the least jumping.
    const best = guess.length > 1 && guess.length <= 7 && jumps(start, guess) > 5 ? leastJumping(start, guess) : guess;
    cur = start; best.forEach(x => { out.push(x.l); if (x.e[1]) cur = x.e[1]; });
  });
  return out.concat(undated);
}
export const tripMiles = id => sum(S.X.legsByTrip.get(id) || [], l => l.miles);
export const has = (row, pid) => (row.people || []).includes(pid);

// Who went is kept on the trip. A flight, drive, night or summit only keeps its own list when it differs
// (someone flew home early); an empty list means "same as the trip". Reading row.people always gives the
// real list; row.ownPeople is what's stored. Groups (like WR Team) are labels on the trip, never on rows.
const isGroupId = id => (S.X.person[id] || {}).kind === 'group';
export const tripWho = id => ((S.X.trip[id] || {}).people || []).filter(p => !isGroupId(p));
function bindPeople(r) {
  const d = Object.getOwnPropertyDescriptor(r, 'people');
  if (d && d.get) return;
  const own = (d && Array.isArray(d.value) ? d.value : []).slice();
  Object.defineProperty(r, 'ownPeople', { value: own, enumerable: false, configurable: true, writable: true });
  Object.defineProperty(r, 'people', { enumerable: false, configurable: true,
    get() { return r.ownPeople.length || !r.trip_id ? r.ownPeople : tripWho(r.trip_id); },
    set(v) { r.ownPeople = Array.isArray(v) ? v.slice() : []; } });
}
// before saving a row: drop group ids, and store nothing when the list is the trip's
function ownList(table, row) {
  if (!DATED[table] || !Object.getOwnPropertyDescriptor(row, 'people') || !Array.isArray(row.people)) return row;
  const out = Object.assign({}, row), list = uniq(row.people.filter(p => !isGroupId(p))), tw = tripWho(row.trip_id);
  out.people = tw.length && list.length === tw.length && list.every(p => tw.includes(p)) ? [] : list;
  return out;
}
// rows as plain data (for backups): each row's own list, as stored
export function plainData() {
  const out = {}; Object.keys(S.D).forEach(t => out[t] = DATED[t] ? S.D[t].map(r => Object.assign({}, r, { people: r.ownPeople || r.people || [] })) : S.D[t]);
  return out;
}

// ------------------------------------------------------------------ families through time
// A family group can have a start date (the wedding): before it, the group doesn't exist, so everyone still shows up
// with the family they grew up in. Kids join on their birthday.
const memo = (k, f) => S.X.memo[k] !== undefined ? S.X.memo[k] : (S.X.memo[k] = f());
const kindOf = id => (S.X.person[id] || {}).kind;
export const startedBy = (g, d) => !isDate(d) || !isDate(g.started) || g.started <= d;
export const familyGroups = () => memo('familyGroups', () => S.D.people.filter(g => g.kind === 'group').map(g => ({ g, m: (g.members || []).filter(x => S.X.person[x]) }))
  .filter(x => x.m.filter(m => kindOf(m) === 'family').length >= 2).sort((a, b) => a.m.length - b.m.length || a.g.name.localeCompare(b.g.name)));
// the first date anything of theirs was logged
const firstSeen = pid => memo('seen:' + pid, () => S.D.legs.filter(l => has(l, pid)).map(l => l.date).concat(S.D.stays.filter(s => has(s, pid)).map(s => s.arrive), S.D.homes.filter(h => h.person_id === pid).map(h => h.from_date)).filter(isDate).sort()[0] || '');
const household = pid => memo('house:' + pid, () => (familyGroups().find(x => isDate(x.g.started) && x.m.includes(pid)) || {}).g || null);
// When someone starts showing up: their birthday, else (nothing logged for them before their family began) the day it began,
// else the first thing logged once their homes are filled in. Otherwise nobody knows, so they're always there.
const hereFrom = pid => memo('here:' + pid, () => {
  const p = S.X.person[pid] || {}; if (isDate(p.birthday)) return p.birthday;
  const h = household(pid), seen = firstSeen(pid); if (h && !(seen && seen < h.started)) return h.started;
  return S.D.homes.some(x => x.person_id === pid) ? seen : '';
});
export const hereBy = (pid, d) => !isDate(d) || !hereFrom(pid) || hereFrom(pid) <= d;
export const membersAt = (gid, d) => { const g = S.X.person[gid] || {}; return startedBy(g, d) ? (g.members || []).filter(m => S.X.person[m] && hereBy(m, d)) : []; };
// the family someone belonged to on a day: the smallest one that existed then
export const familyOn = (pid, d) => (familyGroups().find(x => startedBy(x.g, d) && x.m.includes(pid) && membersAt(x.g.id, d).length >= 2) || {}).g || null;
// Where someone lived, oldest first. Nothing before they were born. With no homes saved, they lived with their family
// from its start (or from their birthday), as long as we know they were around by then.
export const homesLived = pid => memo('homes:' + pid, () => {
  const saved = id => S.D.homes.filter(h => h.person_id === id && isDate(h.from_date)).sort((a, b) => a.from_date < b.from_date ? -1 : 1);
  const from = (hs, d) => { if (!isDate(d)) return hs; const i = hs.filter(h => h.from_date <= d).length; return (i ? [{ ...hs[i - 1], from_date: d }] : []).concat(hs.slice(i)); };
  const born = (S.X.person[pid] || {}).birthday, own = saved(pid); if (own.length) return from(own, born);
  const h = household(pid), seen = firstSeen(pid); if (!h || !(isDate(born) || (seen && seen < h.started))) return [];
  const w = (h.members || []).find(m => m !== pid && saved(m).length); if (!w) return [];
  return from(saved(w), isDate(born) && born > h.started ? born : h.started).map(x => ({ place: x.place, from_date: x.from_date, person_id: pid, with: w }));
});
// Who → the groups that are all there on that day (biggest first) plus whoever is left over. When a family's grown kids
// brought their own whole families, those count as groups too; when all of them did, it's the whole family.
export function whoGroups(who, d) {
  const left = new Set(who), all = new Set(who), groups = []; let whole = '';
  S.D.people.filter(p => p.kind === 'group').map(p => ({ p, m: membersAt(p.id, d) })).filter(x => x.m.length >= 2).sort((a, b) => b.m.length - a.m.length)
    .forEach(x => { if (x.m.every(m => left.has(m))) { groups.push({ p: x.p, m: x.m }); x.m.forEach(m => left.delete(m)); } });
  groups.slice().forEach(x => {
    const theirs = familyGroups().filter(f => f.g !== x.p && startedBy(f.g, d) && isDate(f.g.started)).map(f => ({ p: f.g, m: membersAt(f.g.id, d) })).filter(f => f.m.length >= 2 && f.m.some(m => x.m.includes(m)));
    const came = theirs.filter(f => f.m.every(m => all.has(m)) && f.m.some(m => left.has(m)));
    if (came.length && came.length === theirs.length) whole = x.p.id; else came.forEach(f => groups.push(f));
    came.forEach(f => f.m.forEach(m => left.delete(m)));
  });
  return { groups: groups.map(x => x.p), rest: who.filter(id => left.has(id)), whole };
}
// weddings and births between two dates, for the people being shown: { d, kind: 'began' | 'born', id }
export function familyMoments(ids, after, upTo) {
  const within = d => isDate(d) && d > after && d <= upTo;
  return S.D.people.flatMap(p => p.kind === 'group' ? (within(p.started) && (p.members || []).filter(m => ids.includes(m)).length >= 2 ? [{ d: p.started, kind: 'began', id: p.id }] : [])
    : within(p.birthday) && ids.includes(p.id) ? [{ d: p.birthday, kind: 'born', id: p.id }] : []).sort((a, b) => a.d < b.d ? -1 : 1);
}

// Everything about one person's travel, cached until the data changes.
export function person(pid) {
  if (S.cache[pid]) return S.cache[pid];
  const D = S.D, X = S.X, today = S.today;
  const legs = D.legs.filter(l => has(l, pid));
  const stays = D.stays.filter(s => has(s, pid));
  const homes = homesLived(pid);
  const starts = stays.map(s => s.arrive).concat(legs.map(l => l.date)).concat(homes.map(h => h.from_date)).filter(isDate).sort();
  let start = starts[0] || today;
  if (homes.length && stays.length) start = [stays.map(s => s.arrive).sort()[0], legs.map(l => l.date).filter(isDate).sort()[0]].filter(Boolean).sort()[0] || start;
  const byDay = {};
  stays.filter(s => isDate(s.arrive) && isDate(s.leave)).forEach(s => { for (let d = s.arrive; d < s.leave && d <= today; d = addDays(d, 1)) byDay[d] = s; });
  const nights = [];
  let hi = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    while (hi + 1 < homes.length && homes[hi + 1].from_date <= d) hi++;
    const home = homes.length && homes[hi].from_date <= d ? homes[hi].place : '';
    const s = byDay[d];
    const place = s ? s.place : home;
    if (!place) continue;
    // an "In transit" stay (overnight layover, never left the airport) is away, but doesn't count for the country
    const transit = !!s && !!s.in_transit;
    nights.push({ d, place, home, away: !!s && s.place !== home, transit, trip: s ? s.trip_id || '' : '', country: transit ? '' : X.countryOf(place) });
  }
  const homeNow = homes.length ? homes[homes.length - 1].place : '';
  // with no home saved, home is where their first trip left from (not wherever they spent the most nights away)
  const firstOut = legs.filter(l => isDate(l.date)).sort((a, b) => a.date < b.date ? -1 : 1)[0];
  const homeCountry = X.countryOf(homeNow) || (firstOut && X.countryOf(firstOut.from_place)) || (nights.length ? mode(nights.map(n => n.country)) : 'United States');
  const tripIds = uniq(legs.map(l => l.trip_id).concat(stays.map(s => s.trip_id), (D.summits || []).filter(s => has(s, pid)).map(s => s.trip_id)).filter(Boolean));
  const trips = tripIds.map(id => X.trip[id]).filter(Boolean);
  const flights = legs.filter(isFlight);
  const miles = sum(legs, l => l.miles), flightMiles = sum(flights, l => l.miles);
  const nightCountries = uniq(nights.map(n => n.country).filter(Boolean));
  // a country counts as visited only if you slept there or drove/took a train in or out;
  // flight endpoints alone (layovers) are "airport only"
  const visited = uniq(nightCountries.concat(legs.flatMap(groundCountries)));
  const airportOnly = uniq(legs.filter(isFlight).flatMap(l => [X.countryOf(l.from_place), X.countryOf(l.to_place)]).filter(c => c && !visited.includes(c)));
  const states = uniq(nights.filter(n => n.country === 'United States').map(n => X.stateOf(n.place)).filter(Boolean));
  // calendar days abroad: every day from leaving to getting back on an international trip, plus days living abroad
  const abroadDays = new Set();
  const foreign = p => { const c = X.countryOf(p); return !!c && c !== homeCountry; };
  nights.forEach(n => { if (n.home && foreign(n.home)) abroadDays.add(n.d); });
  trips.forEach(t => {
    const tl = legs.filter(l => l.trip_id === t.id), ts = stays.filter(s => s.trip_id === t.id);
    if (!tl.some(l => foreign(l.from_place) || foreign(l.to_place)) && !ts.some(s => foreign(s.place))) return;
    const ds = [t.start_date, t.end_date].concat(tl.map(l => l.date), ts.flatMap(s => [s.arrive, s.leave])).filter(isDate).sort();
    for (let d = ds[0]; d && d <= ds[ds.length - 1] && d <= today; d = addDays(d, 1)) abroadDays.add(d);
  });
  // home airport = the airport you fly in and out of most
  const apCount = {};
  flights.forEach(l => [l.from_airport, l.to_airport].forEach(a => { if (a) apCount[a] = (apCount[a] || 0) + 1; }));
  const homeAirport = Object.keys(apCount).sort((a, b) => apCount[b] - apCount[a])[0] || '';
  const P = {
    id: pid, legs, stays, homes, nights, homeNow, homeCountry, trips, flights, miles, flightMiles, roadMiles: miles - flightMiles,
    daysAbroad: abroadDays.size, homeAirport, homeAirportFlights: flights.filter(l => l.from_airport === homeAirport || l.to_airport === homeAirport).length,
    visited, airportOnly, visitedAbroad: visited.filter(c => c !== homeCountry), sleptAbroad: nightCountries.filter(c => c !== homeCountry),
    nightsAbroad: nights.filter(n => n.country && n.country !== homeCountry).length,
    states, states50: states.filter(s => s !== 'District of Columbia'),
    continents: uniq(visited.map(c => X.continent[c]).filter(Boolean)),
  };
  const mine = new Set(tripIds);
  const lonely = D.trips.filter(t => !mine.has(t.id) && !(X.legsByTrip.get(t.id) || []).length && !(X.staysByTrip.get(t.id) || []).length && !(X.summitsByTrip.get(t.id) || []).length);
  const allMine = trips.concat(lonely);
  P.current = allMine.filter(t => isDate(t.start_date) && t.start_date <= today && (!isDate(t.end_date) || t.end_date >= today)).sort((a, b) => a.start_date < b.start_date ? 1 : -1)[0] || null;
  P.upcoming = allMine.filter(t => isDate(t.start_date) && t.start_date > today).sort((a, b) => a.start_date < b.start_date ? -1 : 1);
  P.allTrips = allMine;
  P.mine = id => mine.has(id);
  S.cache[pid] = P;
  return P;
}
function mode(arr) { const m = {}; let best = '', n = 0; arr.forEach(x => { if (!x) return; m[x] = (m[x] || 0) + 1; if (m[x] > n) { n = m[x]; best = x; } }); return best; }

// Year (or lifetime) slice of a person
export function yearSlice(P, year) {
  const inYear = d => year === 'All' || String(d || '').slice(0, 4) === String(year);
  const X = S.X;
  const nights = P.nights.filter(n => inYear(n.d));
  const legs = P.legs.filter(l => inYear(l.date));
  const count = key => { const m = {}; nights.forEach(n => { const k = key(n); if (k) m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  return {
    nights, legs, miles: sum(legs, l => l.miles), flights: legs.filter(isFlight),
    trips: year === 'All' ? P.trips : P.trips.filter(t => yearOfTrip(t) === String(year)),
    byCountry: count(n => n.country), byState: count(n => n.country === 'United States' ? X.stateOf(n.place) : ''), byPlace: count(n => n.place),
    abroad: nights.filter(n => n.country && n.country !== P.homeCountry).length,
    countries: uniq(nights.map(n => n.country).concat(legs.flatMap(groundCountries)).filter(Boolean)),
  };
}
export const yearOfTrip = t => String(t.start_date || '').slice(0, 4);

// Who someone traveled with: every other person on their legs
export function companions(pid) {
  const m = {};
  person(pid).legs.forEach(l => (l.people || []).filter(x => x !== pid).forEach(o => {
    const c = m[o] || (m[o] = { id: o, miles: 0, legs: 0, trips: new Set(), first: '', last: '', years: {} });
    c.miles += num(l.miles); c.legs++; if (l.trip_id) c.trips.add(l.trip_id);
    if (isDate(l.date)) { if (!c.first || l.date < c.first) c.first = l.date; if (!c.last || l.date > c.last) c.last = l.date; const y = l.date.slice(0, 4); c.years[y] = (c.years[y] || 0) + num(l.miles); }
  }));
  return Object.values(m).filter(c => S.X.person[c.id]).map(c => Object.assign(c, { trips: c.trips.size })).sort((a, b) => b.miles - a.miles);
}

// Hikes: a trip of type Hike, or one with a hike leg or a summit on it
export const isHikeTrip = t => !!t && (t.trip_type === 'Hike' || (S.X.legsByTrip.get(t.id) || []).some(l => l.mode === 'Hike') || (S.X.summitsByTrip.get(t.id) || []).length > 0);
// someone's summits: climbed ones (newest first), planned ones, and the wish list
export function summits(pid) {
  const mine = (S.D.summits || []).filter(s => has(s, pid));
  const by = st => mine.filter(s => (s.status || 'Climbed') === st);
  return { climbed: by('Climbed').sort((a, b) => String(b.date || '') < String(a.date || '') ? -1 : 1), planned: by('Planned').sort((a, b) => String(a.date || '9') < String(b.date || '9') ? -1 : 1), want: by('Want to climb') };
}
export { hav };
