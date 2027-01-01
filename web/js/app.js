// Miles Traveled — pages, forms and actions.
import { $, esc, num, fmt, fmt1, isDate, yearOf, niceDate, addDays, daysBetween, hav, parseLL, groupBy, sum, uniq, pct, newId, sumBy, toast,
  cachedJson, arc, arcLines, splitDateline, wrapLng, unwrapLine, lngWindow, simplify, onVisible, EARTH, MOON, LIGHT_MPS, CONTINENTS, MONTHS, TRIP_TYPES, SERIES, OTHER, ATLAS_ALIAS, CDN } from './util.js';
import { db, S, load, save, saveMany, remove, removeWhere, derive, hydrateImages, legEnds, orderLegs, isFlight, groundCountries, tripMiles, has, person, yearSlice, yearOfTrip, companions, isHikeTrip, summits, legName, contentRange, NEEDS_UPDATE, tripWho, plainData, sidesOf, isAdmin } from './store.js';
const SURE = [['Exact', 'Exact'], ['Estimated', 'Close'], ['Rough guess', 'Only roughly']]; // what's stored, what you read
import { seesAll, mayPerson, mayTrip, mayRow, mayDropTrip, NOT_YOURS } from './store.js';
import { checkTrip } from './check.js';
import { hereBy, membersAt, familyGroups, familyOn, homesLived, whoGroups, familyMoments } from './store.js';
import { parseMapsLink, photonHit, photonUrl } from './placelink.js';
import { HOWS, readDay, fillDates, planTrip, matchOld, worse } from './triptable.js';
import { tripAsks, personAsks, interviewOrder, readHours } from './interview.js';
import { pickFacts, ageOn } from './facts.js';
import * as voice from './voice.js';
import { tripsFor, nameList, countWords } from './together.js';
import { FOURTEENERS, findFourteener, fourteenerOf } from './peaks.js';
import { odometer, countUp, globe, race, lineChart, fillStamps } from './fun.js';
import { initRoutes, groundPoints, watchLine, along, onProgress, onRoutes, routeMiles, routeKind, prefetch } from './roads.js';
import { LAYERS, tileUrl, tileZoom, tileEntry, tileSettled, keepTiles, loadTile, preloadTiles, viewTiles, TILE_SPAN } from './tiles.js';
// Drives and bus rides always count road miles (trains: rail miles) once their route is known, everywhere miles
// are added up. That beats a straight-line guess ('estimate') and miles typed by hand ('typed') alike. A typed or
// estimated number only stands while the route is still being looked up, or when there is no road between the ends
// (across a sea, a loop that starts and ends in the same town), so a typed "drove around 200 mi" loop keeps its miles.
let roadBusy = false;
const roadsOn = () => S.D && (db.kind !== 'local' || window.TRAVEL_TEST_ROADS);
// look up every drive, bus and train route we don't have yet (once each; the router is asked one a second)
function queueRoutes() { if (roadsOn()) prefetch(D().legs.map(l => { const [a, b] = legEnds(l); return [l, a, b]; })); }
async function applyRoadMiles() {
  if (roadBusy || !roadsOn() || S.dbVersion < 18) return;
  const ups = D().legs.filter(l => routeKind(l) && mayRow(l)).map(l => {
    const [a, b] = legEnds(l); const m = a && b ? routeMiles(a, b, routeKind(l)) : null;
    return m && (num(l.miles) !== m || l.miles_source !== 'road') ? { id: l.id, trip_id: l.trip_id, mode: l.mode, miles: m, miles_source: 'road' } : null;
  }).filter(Boolean);
  if (!ups.length) return;
  roadBusy = true;
  try { await saveMany('legs', ups); } catch (e) { /* try again next time */ } finally { roadBusy = false; }
  if (UI.page !== 'map') renderPage();
}
onRoutes(() => applyRoadMiles());
// while drives are still being matched to roads, say so on the map
onProgress(({ left, saving }) => {
  const wrap = $('#mapWrap') || document.body;
  let n = $('#roadNote'); if (!n || n.parentElement !== wrap) { if (n) n.remove(); n = document.createElement('div'); n.id = 'roadNote'; n.className = 'road-note' + (wrap === document.body ? ' floating' : ''); wrap.appendChild(n); }
  n.classList.toggle('hidden', !left);
  n.textContent = `Finding road miles for drives… ${fmt(left)} left${saving ? '' : ' (not saved yet: run update 11 in Supabase)'}`;
});

const UI = { page: 'home', tripYear: 'All', tripType: 'All', tripWho: 'mine', tripQuery: '', storyQuery: '', storyPerson: '', statsYear: 'All', statsAll: false, raceMetric: 'miles' };
const sheetStack = [];
let map = null, mapBase = {}, mapLayers = {}, replayState = null;
const D = () => S.D, X = () => S.X;
const F = () => person(S.focus);                       // the profile being viewed
const P0 = id => X().person[id] || { id, name: id, kind: 'person' };

// ------------------------------------------------------------------ boot
async function boot() {
  if (!db) return setupNeeded();
  S.email = await db.email();
  // reload only when the sign-in state really flips (Supabase also fires SIGNED_IN on every load)
  db.onAuth(ev => { if ((ev === 'SIGNED_OUT' && S.email) || (ev === 'SIGNED_IN' && !S.email)) location.reload(); });
  if (!S.email) return loginPage();
  try { S.side = localStorage.getItem('side'); } catch (e) {}
  try { await Promise.all([load(), initRoutes(db.routes)]); } catch (e) { $('#loading').innerHTML = `Could not load your data: ${esc(e.message)}<br><br><button class="btn" data-click="signOut">Sign out</button>`; return; }
  {
    if (db.kind === 'supabase' && !D().people.length) { $('#loading').innerHTML = `Signed in as ${esc(S.email)}, but this email isn't on the family list yet. Ask whoever set up the app to add you on the People page.<br><br><button class="btn" data-click="signOut">Sign out</button>`; return; }
  }
  $('#loading').style.display = 'none';
  document.body.classList.add('ready');
  setTimeout(() => { applyRoadMiles(); queueRoutes(); }, 3000);
  go(location.hash.slice(1) || 'home');
}
function setupNeeded() {
  $('#loading').innerHTML = `<div class="login"><div class="postcard"><h2>Almost there</h2><p>Open <b>config.js</b> and paste your Supabase URL and anon key. The README walks through it.</p></div></div>`;
}
function loginPage() {
  $('#loading').style.display = 'none';
  const el = $('#page-login'); el.classList.add('on');
  el.innerHTML = `<div class="login"><div style="font-size:54px">🌍</div><h1>Miles Traveled</h1><p class="muted">Your family's trips, stories and maps.</p>
    <form class="postcard" id="loginF"><label>Your email</label><input type="email" name="email" required placeholder="you@example.com" autocomplete="email">
    <label>Password</label><input type="password" name="password" autocomplete="current-password" placeholder="Leave blank to get an email link instead">
    <button class="btn" style="width:100%;margin-top:12px">Sign in</button><p class="small muted" id="loginMsg"></p></form></div>`;
  $('#loginF').onsubmit = async e => {
    e.preventDefault();
    const email = e.target.email.value.trim(), pw = e.target.password.value;
    try {
      if (pw) { await db.signInPassword(email, pw); location.reload(); return; }
      await db.signIn(email); $('#loginMsg').textContent = `Check ${email} for a link. Open it on this device.`;
    } catch (err) { $('#loginMsg').textContent = /rate limit/i.test(err.message) ? 'Too many sign-in emails this hour. Use a password, or try again later.' : /invalid login/i.test(err.message) ? 'That email and password don\'t match.' : err.message; }
  };
  document.querySelector('.tabbar').style.display = 'none'; $('#fab').style.display = 'none';
}

// ------------------------------------------------------------------ navigation
function go(page) {
  if (!['home', 'map', 'trips', 'stories', 'people', 'stats'].includes(page)) page = 'home';
  if (UI.page === 'map' && page !== 'map') { stopReplay(); if ($('#mapWrap').classList.contains('fullscreen')) toggleMapFullscreen(false); }
  UI.page = page; if (['stats', 'people', 'stories'].includes(page)) UI.youPage = page;
  history.replaceState(null, '', '#' + page);
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === 'page-' + page));
  const you = ['stats', 'people', 'stories'].includes(page);
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.page === page || (you && b.dataset.page === 'you')));
  renderWho();
  renderPage();
  window.scrollTo(0, 0);
}
function renderPage() {
  ({ home: renderHome, map: renderMap, trips: renderTrips, stories: renderStories, people: renderPeople, stats: renderStats })[UI.page]();
  // Stats, People and Stories live under one "Logbook" tab (data-page="you")
  if (['stats', 'people', 'stories'].includes(UI.page)) $('#page-' + UI.page).insertAdjacentHTML('afterbegin', `<div class="seg you-seg" style="margin-bottom:10px">${[['stats', 'Stats'], ['people', 'People'], ['stories', 'Stories']].map(([k, v]) => `<button class="${UI.page === k ? 'on' : ''}" data-click="go" data-arg="${k}">${v}</button>`).join('')}</div>`);
  after($('#page-' + UI.page));
}
function after(root) { hideLocked(root); hydrateImages(root); fillStamps(root); root.querySelectorAll('.bar > i[data-w]').forEach(i => onVisible(i, () => i.style.width = i.dataset.w + '%')); }
// Relatives look at their whole side of the family but change only their own household's trips and people (access.js).
// For each tap that changes something: may this person? Anything not listed is open to everyone.
const firstOf = a => String(a || '').split('|')[0], anAdmin = () => isAdmin();
const onTrip = a => !a || mayTrip(firstOf(a)), onPerson = a => mayPerson(a || S.focus), onRow = t => a => { const r = D()[t].find(x => x.id === firstOf(a)); return !r || mayRow(r); };
const onHome = a => { const h = D().homes.find(x => x.id === a); return !h || mayPerson(h.person_id); };
const MAY = {
  editTrip: onTrip, nextStop: onTrip, backHome: onTrip, travelOut: onTrip, fillGap: onTrip, joinLeg: onTrip, newLeg: onTrip, newStay: onTrip, newStory: onTrip, newSummit: onTrip, addPhotos: onTrip, dayPhotos: onTrip,
  dayLeg: onTrip, tableTrip: onTrip, tripRide: onTrip, insStop: onTrip, dayNight: onTrip, dayExtend: onTrip, slideDates: onTrip, deleteStop: a => { const r = D().stays.find(x => x.id === a.slice(a.lastIndexOf('|') + 1)); return !r || mayRow(r); }, slideNight: a => onTrip(a.slice(0, a.lastIndexOf('|'))), askTrip: onTrip, fixCheck: a => onTrip(JSON.parse(a)[0]), deleteTrip: a => mayDropTrip(a),
  editLeg: onRow('legs'), tdLeg: onRow('legs'), tdDelete: onRow('legs'), moveLeg: onRow('legs'), deleteLeg: onRow('legs'), editStay: onRow('stays'), deleteStay: onRow('stays'), editStory: onRow('stories'), deleteStory: onRow('stories'),
  editSummit: onRow('summits'), deleteSummit: onRow('summits'), deletePhoto: onRow('photos'), newVoice: a => onTrip(a), deleteClip: a => { const c = D().clips.find(x => x.id === a); return !c || onTrip(c.trip_id); },
  editPerson: a => mayPerson(a) && (!isGroup(a) || isAdmin()), facePhoto: a => mayPerson(a) && (!isGroup(a) || isAdmin()), newHome: onPerson, copyHomes: onPerson, editHome: onHome, deleteHome: onHome, addWish: () => mayPerson(S.focus),
  deleteWish: a => mayPerson((D().wishes.find(w => w.id === a) || {}).person_id), shareStays: anAdmin, talkedTo: anAdmin, interviews: anAdmin, interview: anAdmin,
  newGroup: anAdmin, addMember: anAdmin, deletePerson: anAdmin, saveSides: anAdmin, places: anAdmin, editPlace: anAdmin, mergePlace: anAdmin, ownTown: anAdmin, useOneTown: anAdmin, deletePlace: anAdmin, placeSpots: anAdmin,
  backupSheet: anAdmin, restoreBackup: anAdmin, importLegacy: anAdmin, packingSheet: anAdmin, newPackItem: anAdmin, deletePack: anAdmin,
};
const may = (action, arg) => !MAY[action] || MAY[action](arg);
// buttons someone can't use go away; a row they can't open for editing stays, as plain text
function hideLocked(root) {
  if (isAdmin()) return;
  root.querySelectorAll('[data-click]').forEach(el => {
    if (may(el.dataset.click, el.dataset.arg)) return;
    if (el.matches('button, a') || MAY[el.dataset.click] === anAdmin) el.remove(); else { el.removeAttribute('data-click'); el.classList.remove('tap'); }
  });
  root.querySelectorAll('.pop').forEach(p => { if (!p.querySelector('.item')) p.remove(); });
}
function refresh() { renderWho(); if (sheetStack.length) showSheet(); renderPage(); queueRoutes(); }
// The top bar shows only who you're viewing as. Tap it for the "View as" sheet: search, family side,
// and every family profile grouped by household.
function renderWho() {
  const fam = X().family, f = UI.page !== 'map' && S.focus && P0(S.focus);     // the map has its own names to tap
  $('#whoBar').innerHTML = f && (fam.length > 1 || X().twoSides) ? `<button class="who-pill" data-click="pickWho" aria-label="Viewing as ${esc(f.name)}. Switch person">${avatar(f, 28)}<span>${esc(String(f.name || '').split(' ')[0])}</span><svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 3.5l3 3 3-3"/></svg></button>` : '';
  hydrateImages($('#whoBar'));
}
function setSide(v) {
  S.side = v; try { localStorage.setItem('side', v); } catch (err) {}
  derive(); if (!X().onSide(S.focus)) S.focus = (S.me && X().onSide(S.me.id) ? S.me : X().family[0] || S.me).id;
  refresh();
}
function whoSheetHtml() {
  const cl = X().familyClusters || [{ label: '', people: X().family }], n = X().family.length;
  const sides = X().twoSides && seesAll() ? `<div class="who-sides">${[['all', 'Everyone'], ['1', X().sideNames[1]], ['2', X().sideNames[2]]].map(([k, v]) => `<button type="button" class="${S.side === k ? 'on' : ''}" data-click="whoSide" data-arg="${k}">${esc(v)}</button>`).join('')}</div>` : '';
  const btn = p => `<button type="button" class="who-face${p.id === S.focus ? ' on' : ''}" data-click="focus" data-arg="${esc(p.id)}" data-name="${esc(String(p.name || '').toLowerCase())}">${avatar(p, 44)}<span>${esc(String(p.name || '').split(' ')[0])}</span></button>`;
  return `<div class="who-sheet">
    ${n > 6 ? `<input id="whoQ" type="search" placeholder="Find someone" autocomplete="off">` : ''}
    ${sides}
    ${cl.map(c => `<div class="who-group">${c.label ? `<h4>${esc(c.label)}</h4>` : ''}<div class="who-grid">${c.people.map(btn).join('')}</div></div>`).join('')}
    <p class="small muted" id="whoNone" style="display:none">Nobody by that name.</p>
  </div>`;
}
function pickWho() {
  openSheet(() => `View as… (${X().family.length})`, whoSheetHtml, body => {
    const q = body.querySelector('#whoQ'); if (!q) return;
    q.oninput = () => {
      const t = q.value.trim().toLowerCase(); let any = false;
      body.querySelectorAll('.who-group').forEach(g => {
        let shown = 0; g.querySelectorAll('.who-face').forEach(b => { const on = !t || b.dataset.name.includes(t); b.style.display = on ? '' : 'none'; shown += on; });
        g.style.display = shown ? '' : 'none'; any = any || shown > 0;
      });
      body.querySelector('#whoNone').style.display = any ? 'none' : '';
    };
    q.onkeydown = e => { if (e.key === 'Enter') { const b = [...body.querySelectorAll('.who-face')].find(x => x.style.display !== 'none'); if (b) b.click(); } };
  });
}

// ------------------------------------------------------------------ sheets (modal stack with back)
function openSheet(title, html, onMount) { sheetStack.push({ title, html, onMount }); showSheet(); }
function showSheet() {
  const top = sheetStack[sheetStack.length - 1];
  if (!top) { $('#sheet').classList.add('hidden'); document.body.style.overflow = ''; return; }
  $('#sheetTitle').textContent = typeof top.title === 'function' ? top.title() : top.title;
  $('#sheetBody').innerHTML = typeof top.html === 'function' ? top.html() : top.html;
  $('#sheetBack').style.visibility = sheetStack.length > 1 ? 'visible' : 'hidden';
  $('#sheet').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  $('#sheet .sheet-card').scrollTop = 0;
  if (top.onMount) top.onMount($('#sheetBody'));
  after($('#sheetBody'));
}
function closeSheet() { sheetStack.pop(); showSheet(); }
function closeAll() { sheetStack.length = 0; showSheet(); }

// ------------------------------------------------------------------ render helpers
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function personColor(p) { if (p.color) return p.color; let h = 0; for (const c of String(p.id)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 45% 42%)`; }
function avatar(p, size = 28) {
  p = typeof p === 'string' ? P0(p) : p;
  const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px;background:${personColor(p)}`;
  if (p.photo) return `<span class="av" style="${st}" title="${esc(p.name)}"><img data-path="${esc(p.photo)}" alt="${esc(p.name)}"></span>`;
  return `<span class="av" style="${st}" title="${esc(p.name)}">${p.kind === 'group' ? '👥' : esc(initials(p.name))}</span>`;
}
const faces = (ids, size = 24, max = 6) => ids && ids.length ? `<span class="faces">${ids.slice(0, max).map(id => avatar(id, size)).join('')}${ids.length > max ? `<span class="av" style="width:${size}px;height:${size}px;background:var(--muted)">+${ids.length - max}</span>` : ''}</span>` : '';
const statCard = (v, label, id) => `<div class="stat"><b ${id ? `id="${id}"` : ''}>${v}</b><span>${esc(label)}</span></div>`;
const img = (path, cls = '', attrs = '') => `<img data-path="${esc(path)}" class="${cls}" loading="lazy" ${attrs}>`;
function bars(rows, { onClick, f = fmt, color } = {}) {
  if (!rows.length) return '<div class="empty">Nothing yet</div>';
  const max = Math.max(...rows.map(r => r[1]));
  return `<div class="list bars">${rows.map(r => `<div class="item ${onClick ? 'tap' : ''}" ${onClick ? `data-click="${esc(onClick)}" data-arg="${esc(r[0])}"` : ''}>
    <div class="t" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r[0])}</div>
    <div class="bar"><i data-w="${pct(r[1], max)}" ${color ? `style="background:${color}"` : ''}></i></div><div class="s mono" style="text-align:right;min-width:60px">${f(r[1], r)}</div></div>`).join('')}</div>`;
}
// every place a trip stops at (nights, and both ends of each leg), for trip search
const tripStopNames = id => uniq((X().staysByTrip.get(id) || []).map(s => s.place).concat((X().legsByTrip.get(id) || []).flatMap(l => [l.from_place, l.to_place])).filter(Boolean)).join(' ');
function tripPeople(id) { return uniq(tripWho(id).concat(((X().trip[id] || {}).groups || []), (X().legsByTrip.get(id) || []).concat(X().staysByTrip.get(id) || [], X().summitsByTrip.get(id) || []).flatMap(r => r.people || []))); }
function tripCard(t) {
  const miles = tripMiles(t.id), who = tripPeople(t.id).filter(p => P0(p).kind !== 'group');
  const cover = (X().photosByTrip.get(t.id) || [])[0];
  const est = t.date_confidence && t.date_confidence !== 'Exact' ? `<span class="chip gray">dates ${esc(t.date_confidence.toLowerCase())}</span>` : '';
  return `<div class="card tap row" data-click="trip" data-arg="${esc(t.id)}" style="align-items:stretch">
    ${cover ? `<div style="width:64px;flex:none">${img(cover.path, '', 'style="width:64px;height:64px;object-fit:cover;border-radius:8px"')}</div>` : ''}
    <div class="grow"><div class="row between" style="align-items:flex-start"><div class="grow"><div style="font-weight:700;font-family:var(--serif);font-size:16px">${esc(t.name)}</div>
      <div class="small muted">${esc(t.place || '')}${t.start_date ? ' · ' + niceDate(t.start_date) : ''}${tripDays(t) ? ' · ' + tripDays(t) + ' days' : ''}</div></div>
      <div style="text-align:right"><b class="mono">${fmt(miles)}</b><div class="tiny muted">miles</div></div></div>
    <div class="row wrap" style="margin-top:6px;gap:6px">${faces(who, 22)}${isPlanned(t) ? '<span class="chip warn">Planned</span>' : ''}${t.trip_type ? `<span class="chip gray">${esc(t.trip_type)}</span>` : ''}${(t.groups || []).filter(g => X().person[g]).map(g => `<span class="chip gray">👥 ${esc(P0(g).name)}</span>`).join('')}${(X().summitsByTrip.get(t.id) || []).length ? `<span class="chip">⛰ ${(X().summitsByTrip.get(t.id) || []).map(x => esc(x.peak)).join(', ')}</span>` : ''}${est}
      <span class="small muted">${esc(tripCountries(t.id).join(', '))}</span></div></div></div>`;
}
// a trip is planned when it starts in the future; anything else already happened
const isPlanned = t => isDate(t.start_date) && t.start_date > S.today;
const tripDays = t => isDate(t.start_date) && isDate(t.end_date) ? daysBetween(t.start_date, t.end_date) + 1 : 0;
function tripCountries(id) {
  const c = (X().staysByTrip.get(id) || []).map(s => X().countryOf(s.place)).concat((X().legsByTrip.get(id) || []).flatMap(groundCountries));
  return uniq(c.filter(x => x && x !== F().homeCountry));
}
function photoGrid(photos) { return photos.length ? `<div class="photos">${photos.map(p => img(p.path, '', `alt="${esc(p.caption || '')}" data-click="photo" data-arg="${esc(p.id)}"`)).join('')}</div>` : ''; }
function storyLL(s) {
  const stay = s.stay_id && D().stays.find(x => x.id === s.stay_id), leg = s.leg_id && D().legs.find(x => x.id === s.leg_id), trip = X().trip[s.trip_id];
  return X().ll[s.place] || (stay && X().ll[stay.place]) || (leg && X().ll[leg.to_place]) || (trip && X().ll[trip.place]) || null;
}
function storyCard(s, clip = true) {
  const t = X().trip[s.trip_id], leg = s.leg_id && D().legs.find(x => x.id === s.leg_id);
  const ph = D().photos.filter(p => p.story_id === s.id);
  const ll = storyLL(s);
  const where = [s.place, leg ? (leg.name || '') : '', t ? t.name : ''].filter(Boolean).join(' · ');
  return `<article class="postcard">
    <div class="stamp" ${ll ? `data-stamp="${ll.join(',')}"` : 'data-stamp=""'}></div>
    <div class="kicker">${niceDate(s.date) || 'Someday'}${where ? ' · ' + esc(where) : ''}</div>
    <h3 class="tap" data-click="story" data-arg="${esc(s.id)}">${esc(s.title || 'Untitled')}</h3>
    ${(s.people || []).length ? `<div class="row" style="gap:6px;margin:4px 0 8px">${faces(s.people, 26)}<span class="small muted">${esc(s.people.map(id => P0(id).name).join(', '))}</span></div>` : ''}
    <p class="story ${clip ? 'clip' : ''}">${esc(s.body)}</p>
    ${ph.length ? `<div class="polaroids">${ph.map(p => `<div class="polaroid" data-click="photo" data-arg="${esc(p.id)}">${img(p.path)}<div>${esc(p.caption || '')}</div></div>`).join('')}</div>` : ''}
    <div class="row between" style="clear:both"><div class="row wrap" style="gap:6px">${String(s.tags || '').split(',').filter(x => x.trim()).map(x => `<span class="chip gold">#${esc(x.trim())}</span>`).join('')}</div>
      <button class="icon small" data-click="editStory" data-arg="${esc(s.id)}" aria-label="Edit">✎</button></div></article>`;
}

// ------------------------------------------------------------------ HOME
function renderHome() {
  const el = $('#page-home'), P = F(), me = P0(S.focus), today = S.today;
  const laps = P.miles / EARTH, alerts = homeAlerts(P), otd = onThisDay(P), ms = milestones(P), hrs = nerd(P).hoursInAir;
  const recent = D().stories.filter(s => has(s, S.focus) || s.author === S.focus || (P.mine(s.trip_id))).sort((a, b) => String(b.date) < String(a.date) ? -1 : 1).slice(0, 2);
  const lastYear = String(Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 12 ? 1 : 0));
  el.innerHTML = `
    <div class="board">
      <canvas class="globe" id="homeGlobe"></canvas>
      <div class="lab">${esc(me.name)} · lifetime miles</div>
      <div class="flaps" id="odo"></div>
      <div class="sub">= <b id="lapCount">0</b> laps around Earth · ${P.miles >= MOON ? fmt1(P.miles / MOON) + '× to the Moon' : pct(P.miles, MOON) + '% to the Moon'}<br>${fmt(hrs)} hours in the air · ${P.visited.length} countries · ${P.states50.length}/50 states</div>
    </div>
    <button class="hero" data-click="imHere"><b>📍 I'm here</b><span>Log tonight's place from your location${P.current ? ' · ' + esc(P.current.name) : ''}</span></button>
    <div class="cta">
      <button data-click="replayMenu"><b>▶ Replay</b><span>Fast, or slowly with photos</span></button>
      <button data-click="wrapped" data-arg="${lastYear}"><b>✨ ${lastYear} Wrapped</b><span>Your year, one tap at a time</span></button>
    </div>
    ${P.current ? `<div class="section"><h2>On a trip right now</h2></div>${tripCard(P.current)}` : ''}
    ${P.upcoming.length ? `<div class="section"><h2>Coming up</h2></div>${P.upcoming.slice(0, 2).map(u => `<div class="card tap row between" data-click="trip" data-arg="${esc(u.id)}"><div><b>${esc(u.name)}</b><div class="small muted">${niceDate(u.start_date)} · ${esc(u.place || '')}</div></div><div style="text-align:right"><b class="mono" style="font-size:22px">${daysBetween(today, u.start_date)}</b><div class="tiny muted">days to go</div></div></div>`).join('')}` : ''}
    ${alerts.map(a => `<div class="card alert ${a.click ? 'tap' : ''}" ${a.click ? `data-click="${a.click}"` : ''}>${a.html}</div>`).join('')}
    <div class="section"><h2>On this day</h2><span class="kicker">${niceDate(today, false)}</span></div>
    ${otd.length ? otd.slice(0, 4).map(o => `<div class="postcard tap" ${o.trip ? `data-click="trip" data-arg="${esc(o.trip)}"` : ''}><div class="kicker">${o.yearsAgo} year${o.yearsAgo === 1 ? '' : 's'} ago · ${o.year}</div><h3>${esc(o.title)}</h3><div class="small">${esc(o.sub)}</div>${o.photos && o.photos.length ? `<div class="polaroids">${o.photos.map(p => `<div class="polaroid">${img(p.path)}</div>`).join('')}</div>` : ''}</div>`).join('') : `<div class="card empty">Nothing on ${niceDate(today, false)} in past years. Yet.</div>`}
    <div class="section"><h2>Next milestones</h2></div>
    <div class="card">${ms.map(m => `<div style="margin:6px 0 14px"><div class="row between small"><b>${esc(m.label)}</b><span class="muted mono">${esc(m.note)}</span></div><div class="bar" style="margin-top:5px"><i data-w="${m.pct}"></i></div></div>`).join('')}</div>
    ${recent.length ? `<div class="section"><h2>Latest stories</h2><a href="#" data-click="go" data-arg="stories" class="small">All stories</a></div>${recent.map(s => storyCard(s)).join('')}` : `<div class="section"><h2>Stories</h2></div><div class="card tap" data-click="newStory"><b>✎ Write your first travel story</b><div class="small muted">The bus that broke down, the meal you still think about, the person you met on a layover. Tie it to any trip, flight, drive or place.</div></div>`}
    <div class="section"><h2>Badges</h2><a href="#" data-click="go" data-arg="stats" class="small">${badges(P).filter(b => b.done).length} earned</a></div>
    <div class="badges">${badges(P).filter(b => b.done).slice(-6).reverse().map(badgeHtml).join('')}</div>`;
  odometer($('#odo'), P.miles);
  countUp($('#lapCount'), laps, { dec: 1, dur: 2200 });
  globe($('#homeGlobe'), { size: 150, laps, routes: routeLines(P.flights.slice(-60)) });
}
function routeLines(legs) { return legs.map(legEnds).filter(([a, b]) => a && b).map(([a, b]) => [[a[1], a[0]], [b[1], b[0]]]); }

function homeAlerts(P) {
  const out = [], today = S.today;
  if (db.kind !== 'local' && isAdmin() && S.dbVersion < NEEDS_UPDATE) out.push({ html: `<b>🛠 Run update ${S.dbVersion ? S.dbVersion + 1 : 'files'} in Supabase</b><div class="small">This version of the app needs ${S.dbVersion ? `updates ${S.dbVersion + 1} to ${NEEDS_UPDATE}` : `the update files up to ${NEEDS_UPDATE}`} (Supabase → SQL Editor, one at a time, in order). Until then, some saves won't work.</div>` });
  const lb = lastBackup();
  if (db.kind !== 'local' && (!lb || daysBetween(lb, today) > 30)) out.push({ html: `<b>💾 Time for a backup</b><div class="small">${lb ? 'Last one was ' + daysBetween(lb, today) + ' days ago' : 'No backup on this device yet'}. Tap to download your data.</div>`, click: 'exportJson' });
  return out;
}
function onThisDay(P) {
  const md = S.today.slice(5), y0 = Number(S.today.slice(0, 4)), out = [];
  P.trips.forEach(t => {
    if (!isDate(t.start_date) || (t.date_confidence && t.date_confidence !== 'Exact')) return;
    const end = isDate(t.end_date) ? t.end_date : t.start_date;
    for (let y = Number(t.start_date.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
      const d = y + '-' + md;
      if (y < y0 && d >= t.start_date && d <= end) {
        const night = P.nights.find(n => n.d === d);
        out.push({ year: y, yearsAgo: y0 - y, title: t.name, sub: night ? 'That night you slept in ' + night.place : '', trip: t.id, photos: (X().photosByTrip.get(t.id) || []).slice(0, 4) });
      }
    }
  });
  P.legs.forEach(l => {
    const y = Number(String(l.date).slice(0, 4));
    if (isDate(l.date) && l.date.slice(5) === md && y < y0 && !out.some(o => o.trip === l.trip_id && o.year === y))
      out.push({ year: y, yearsAgo: y0 - y, title: legName(l), sub: `${l.mode}${l.miles ? ' · ' + fmt(l.miles) + ' mi' : ''}`, trip: l.trip_id });
  });
  D().stories.forEach(s => { const y = Number(String(s.date).slice(0, 4)); if (isDate(s.date) && s.date.slice(5) === md && y < y0 && (has(s, S.focus) || P.mine(s.trip_id))) out.push({ year: y, yearsAgo: y0 - y, title: '✎ ' + (s.title || 'A story'), sub: String(s.body || '').slice(0, 140), trip: s.trip_id }); });
  return out.sort((a, b) => b.year - a.year);
}

// ------------------------------------------------------------------ milestones, badges, nerd stats
function milestones(P) {
  const c = P.visited.length, s = P.states50.length, m = P.miles;
  const nextOf = (v, steps) => steps.find(x => x > v) || v + 1;
  const laps = Math.floor(m / EARTH) + 1, nc = nextOf(c, [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 195]), nm = Math.ceil((m + 1) / 50000) * 50000;
  return [
    { label: `${laps}× around the Earth`, note: `${fmt(laps * EARTH - m)} mi to go`, pct: pct(m - (laps - 1) * EARTH, EARTH) },
    { label: `${fmt(nm)} miles`, note: `${fmt(nm - m)} mi to go`, pct: pct(m - (nm - 50000), 50000) },
    { label: `To the Moon`, note: m >= MOON ? 'made it!' : `${fmt(MOON - m)} mi to go`, pct: pct(m, MOON) },
    { label: `${nc} countries`, note: `${nc - c} to go`, pct: pct(c, nc) },
    { label: 'All 50 states', note: `${50 - s} to go`, pct: pct(s, 50) },
    { label: 'All 7 continents', note: P.continents.length >= 7 ? 'done!' : `missing ${CONTINENTS.filter(x => !P.continents.includes(x)).join(', ')}`, pct: pct(P.continents.length, 7) },
  ];
}
function badges(P) {
  const c = P.visited.length, longest = Math.max(0, ...P.flights.map(l => num(l.miles)));
  const perTrip = P.trips.map(t => tripCountries(t.id).length), n = nerd(P);
  const b = (e, nm, d, done, prog) => ({ e, n: nm, d, done: !!done, prog });
  const stories = D().stories.filter(s => s.author === P.id || has(s, P.id)).length;
  const tds = travelDays(P.legs).filter(realDay), maxH = Math.max(0, ...tds.map(t => t.hours)), maxL = Math.max(0, ...tds.map(t => t.legs.length));
  return [
    b('🧳', 'First trip', 'Took a trip', P.trips.length), b('🛂', 'Stamped', 'A night abroad', P.nightsAbroad > 0),
    b('🌍', '5 countries', '', c >= 5, `${c}/5`), b('🗺️', '10 countries', '', c >= 10, `${c}/10`), b('🧭', '25 countries', '', c >= 25, `${c}/25`), b('🏆', '50 countries', '', c >= 50, `${c}/50`),
    b('🌐', '3 continents', '', P.continents.length >= 3), b('🌏', '5 continents', '', P.continents.length >= 5), b('🐧', 'All 7', 'continents', P.continents.length >= 7),
    b('🇺🇸', '10 states', 'Slept in', P.states50.length >= 10, `${P.states50.length}/10`), b('🦅', '25 states', '', P.states50.length >= 25, `${P.states50.length}/25`), b('🗽', 'All 50', 'states', P.states50.length >= 50, `${P.states50.length}/50`),
    b('🌎', 'Around the world', '24,901 mi', P.miles >= EARTH), b('🔁', '10 laps', '249,010 mi', P.miles >= EARTH * 10),
    b('🌕', 'To the Moon', '238,900 mi', P.miles >= MOON), b('💫', 'Half a million', 'miles', P.miles >= 5e5, `${fmt(P.miles / 1000)}k`), b('🚀', 'Millionaire', '1,000,000 mi', P.miles >= 1e6),
    b('✈️', '50 flights', '', P.flights.length >= 50), b('🛫', '100 flights', '', P.flights.length >= 100), b('🛬', '250 flights', '', P.flights.length >= 250, `${P.flights.length}/250`),
    b('🕰️', 'Long haul', '5,000+ mile flight', longest >= 5000),
    b('🥱', 'Marathon travel day', '20+ hours door to door', maxH >= 20, `${fmt1(maxH)} h`), b('🔗', 'Connector', '4 flights or drives in one travel day', maxL >= 4, `${maxL}/4`), b('🌙', 'Slept in transit', 'A layover night or red-eye', tds.some(t => t.layNights) || P.legs.some(overnightLeg)), b('💺', 'Fancy', 'Flew first class', P.legs.some(l => l.class === 'First')),
    b('🧭', 'Equator', 'Crossed it', n.equator > 0), b('📅', 'Dateline', 'Crossed it', n.dateline > 0), b('🔤', 'Airport alphabet', '13 letters', n.letters.length >= 13, `${n.letters.length}/26`),
    b('🏠', 'Year abroad', '365 nights abroad', P.nightsAbroad >= 365), b('🧳', 'Expat', 'Lived abroad', P.homes.some(h => X().countryOf(h.place) && X().countryOf(h.place) !== 'United States')),
    b('🎒', 'Globetrotter', '5 countries, 1 trip', Math.max(0, ...perTrip) >= 5), b('🚗', 'Road warrior', '10,000 road mi', P.roadMiles >= 10000, `${fmt(P.roadMiles)}`),
    ...(() => { const k = climbed14(P.id).size; return [b('⛰️', 'First 14er', 'Stood on a Colorado 14er', k >= 1), b('🏔️', '10 fourteeners', '', k >= 10, `${k}/10`), b('🗻', 'All 58', 'Colorado 14ers', k >= 58, `${k}/58`)]; })(),
    b('✍️', 'Storyteller', '10 stories', stories >= 10, `${stories}/10`), b('📸', 'Shutterbug', '50 photos', D().photos.length >= 50, `${D().photos.length}/50`),
  ];
}
const badgeHtml = x => `<div class="badge ${x.done ? '' : 'locked'}"><div class="e">${x.e}</div><div class="n">${esc(x.n)}</div><div class="d">${esc(x.done ? x.d : (x.prog || x.d))}</div></div>`;

function nerd(P) {
  if (S.cache['nerd:' + P.id]) return S.cache['nerd:' + P.id];
  const homeLL = X().ll[P.homeNow] || X().ll[(P.homes[0] || {}).place];
  let tz = 0, equator = 0, dateline = 0, meridian = 0, hours = 0;
  P.legs.forEach(l => {
    const [a, b] = legEnds(l); if (!a || !b) return;
    let dl = Math.abs(a[1] - b[1]); if (dl > 180) { dl = 360 - dl; dateline++; } else if (Math.sign(a[1]) !== Math.sign(b[1]) && a[1] && b[1]) meridian++;
    if (isFlight(l)) { tz += dl / 15; hours += num(l.miles) / 500 + 0.5; }
    if (Math.sign(a[0]) !== Math.sign(b[0])) equator++;
  });
  const placesBeen = uniq(P.nights.map(n => n.place).concat(P.legs.flatMap(l => [l.from_place, l.to_place]))).filter(p => X().ll[p]);
  const by = f => placesBeen.slice().sort((a, b) => f(X().ll[b]) - f(X().ll[a]))[0];
  const far = homeLL ? placesBeen.map(p => [p, hav(homeLL, X().ll[p])]).sort((a, b) => b[1] - a[1])[0] : null;
  const letters = uniq(P.flights.flatMap(l => [l.from_airport, l.to_airport]).filter(Boolean).map(c => c[0].toUpperCase())).sort();
  const dow = sumBy(P.legs.filter(l => isDate(l.date)), l => ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][new Date(l.date + 'T12:00').getDay()], () => 1)[0];
  const month = sumBy(P.legs.filter(l => isDate(l.date)), l => MONTHS[Number(l.date.slice(5, 7)) - 1], () => 1)[0];
  const first = P.legs.map(l => l.date).filter(isDate).sort()[0];
  const awayN = P.nights.filter(n => n.away).length;
  const r = { hoursInAir: hours, tz, equator, dateline, meridian, north: by(v => v[0]), south: by(v => -v[0]), east: by(v => v[1]), west: by(v => -v[1]), far, letters, dow, month, first, awayPct: P.nights.length ? awayN / P.nights.length * 100 : 0, awayN, homeLL };
  S.cache['nerd:' + P.id] = r;
  return r;
}

// ------------------------------------------------------------------ TRIPS
// a group's button name, as the map's names list shows it: no trailing count, and one named like a side
// ("Schwarz family", the original six) says how many so it reads apart from the side's button
function groupLabel(g, n = (g.members || []).length) {
  const name = /#\d+$/.test(g.name) ? String(g.name) : String(g.name).replace(/[\s-]*\d*$/, '');
  const sides = X().twoSides ? ['1', '2'].map(k => String(X().sideNames[k]).replace(/\s+side$/i, '').toLowerCase()) : [];
  return name + (sides.some(l => l && name.toLowerCase().startsWith(l)) ? ` (${n})` : '');
}
// a group's trips: ones tagged with the group, or where everyone in it then (born and in the family by then) went
function groupWent(gid, t) {
  if ((t.groups || []).includes(gid) || ((X().trip[t.id] || {}).people || []).includes(gid)) return true;
  const m = membersAt(gid, t.start_date).filter(id => bornBy(id, t.start_date));
  if (m.length < 2) return false;
  const went = new Set(tripPeople(t.id));
  return m.every(id => went.has(id));
}
// the trip list with a heading wherever the year changes: the year, then that year's trips and miles
function tripsByYear(list) {
  const out = []; let k = 0;
  while (k < list.length) {
    const y = yearOfTrip(list[k]), run = [];
    while (k < list.length && yearOfTrip(list[k]) === y) run.push(list[k++]);
    out.push(`<div class="year-head"><h2>${esc(y || 'No date')}</h2><span class="small muted mono">${run.length} trip${run.length === 1 ? '' : 's'} · ${fmt(sum(run, t => tripMiles(t.id)))} mi</span></div>`, run.map(tripCard).join(''));
  }
  return out.join('');
}
function renderTrips() {
  const el = $('#page-trips'), P = F();
  // the groups this person is in (families and travel teams), smallest first, each a button after their name
  const myGroups = D().people.filter(g => g.kind === 'group' && (g.members || []).includes(S.focus) && (g.members || []).length > 1)
    .sort((a, b) => a.members.length - b.members.length || String(a.name).localeCompare(String(b.name)));
  if (UI.tripWho.startsWith('g:') && !myGroups.some(g => 'g:' + g.id === UI.tripWho)) UI.tripWho = 'mine';
  const list0 = UI.tripWho === 'family' ? X().sideTrips : UI.tripWho.startsWith('g:') ? X().sideTrips.filter(t => groupWent(UI.tripWho.slice(2), t)) : P.allTrips;
  const years = uniq(list0.map(yearOfTrip).filter(Boolean)).sort().reverse();
  // "Hikes" also catches trips with a hike leg or a summit, whatever their type
  const types = uniq(list0.map(t => t.trip_type).filter(x => x && x !== 'Hike').concat(list0.some(isHikeTrip) ? ['Hikes'] : []));
  const typeOk = t => UI.tripType === 'All' || (UI.tripType === 'Hikes' ? isHikeTrip(t) : t.trip_type === UI.tripType);
  const q = UI.tripQuery.toLowerCase();
  const list = list0.filter(t => (UI.tripYear === 'All' || yearOfTrip(t) === UI.tripYear) && typeOk(t)
    && (!q || [t.name, t.place, t.organization, tripCountries(t.id).join(' '), tripPeople(t.id).map(id => P0(id).name).join(' '), tripStopNames(t.id)].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => String(b.start_date || '') < String(a.start_date || '') ? -1 : 1);
  el.innerHTML = `<div class="row between"><h1>Trips</h1><div class="row" style="gap:8px"><button class="btn small gold" data-click="replayMenu">▶ Replay</button><button class="btn small" data-click="newTrip">+ New trip</button></div></div>
    <input type="search" id="tripSearch" placeholder="Search trips, places, countries, people" value="${esc(UI.tripQuery)}" style="margin:8px 0">
    ${mountainsCard()}
    ${X().family.length > 1 ? `<div class="seg" style="margin-bottom:6px">${[['mine', esc(P0(S.focus).name)]].concat(myGroups.map(g => ['g:' + g.id, '👥 ' + esc(groupLabel(g))]), [['family', X().twoSides && S.side !== 'all' ? 'Whole ' + X().sideNames[S.side] : 'Whole family']]).map(([k, v]) => `<button class="${UI.tripWho === k ? 'on' : ''}" data-click="tripWho" data-arg="${esc(k)}">${v}</button>`).join('')}</div>` : ''}
    <div class="seg" style="margin-bottom:6px">${['All'].concat(years).map(y => `<button class="${UI.tripYear === y ? 'on' : ''}" data-click="tripYear" data-arg="${y}">${y}</button>`).join('')}</div>
    ${types.length ? `<div class="seg" style="margin-bottom:10px">${['All'].concat(types).map(y => `<button class="${UI.tripType === y ? 'on' : ''}" data-click="tripType" data-arg="${esc(y)}">${esc(y === 'All' ? 'All types' : y)}</button>`).join('')}</div>` : ''}
    <div class="small muted mono" style="margin-bottom:8px">${list.length} trips · ${fmt(sum(list, t => tripMiles(t.id)))} miles</div>
    ${tripsByYear(list) || '<div class="empty">No trips match.</div>'}`;
  const s = $('#tripSearch');
  s.oninput = () => { UI.tripQuery = s.value; const pos = s.selectionStart; renderTrips(); after($('#page-trips')); const n = $('#tripSearch'); n.focus(); n.setSelectionRange(pos, pos); };
}

// how a leg looks on a map: flights blue dashes, drives orange, hikes a green dotted trail
const legStyle = (l, o = {}) => Object.assign({ color: isFlight(l) ? '#2a78d6' : l.mode === 'Hike' ? '#2f8f4e' : '#eb6834', dashArray: isFlight(l) ? '5 5' : l.mode === 'Hike' ? '2 6' : l.mode === 'Overland' ? '1 7' : null }, o, l.mode === 'Hike' ? { weight: (o.weight || 2.5) + .6, lineCap: 'round' } : {});
// a leg's line: flights arc, drives follow the road once their route is in (straight until then)
// Lines and pins on the big map are drawn on the world copy either side too, so a trip across the Pacific runs
// all the way across instead of stopping at the date line: wherever you pan, every copy of the world is complete.
// Bounds (for zooming to fit) count only the middle copy.
const WORLDS = [-360, 0, 360];
const worldLatLngs = pts => { const u = unwrapLine(pts); return WORLDS.map(o => u.map(p => [p[0], p[1] + o])); };
function worldLine(pts, style) {
  const line = L.polyline([], style);
  line.setPts = q => { line._mid = unwrapLine(q); return line.setLatLngs(WORLDS.map(o => line._mid.map(p => [p[0], p[1] + o]))); };
  line.getBounds = () => L.latLngBounds(line._mid.length ? line._mid : [[0, 0]]);
  return line.setPts(pts);
}
// a pin on every world copy, moved, restyled and fitted as one. make(ll) builds one copy
function worldPin(make, ll) {
  let mid = [ll[0], wrapLng(ll[1])];
  const pins = WORLDS.map(o => make([mid[0], mid[1] + o])), g = L.featureGroup(pins);
  g.getBounds = () => L.latLngBounds([mid, mid]); g.getLatLng = () => L.latLng(mid); g._mid = () => [mid];
  // p may run past ±180 (a plane partway across the date line): its copies sit on the matching copies of the line
  g.setLatLng = p => { mid = [p[0], p[1]]; pins.forEach((m, i) => m.setLatLng([p[0], p[1] + WORLDS[i]])); return g; };
  g.setIcon = ic => { pins.forEach(m => m.setIcon(ic)); return g; };
  g.setTooltipContent = c => { pins.forEach(m => m.setTooltipContent(c)); return g; };
  return g;
}
// every point a layer draws (its middle copy), for fitting the map to it. ends: only the two ends of each line
function layerPts(layer, out = [], ends = false) {
  if (layer._mid) { const m = typeof layer._mid === 'function' ? layer._mid() : layer._mid; out.push(...(ends && m.length > 2 ? [m[0], m[m.length - 1]] : m)); }
  else if (layer.eachLayer) layer.eachLayer(l => layerPts(l, out, ends));
  else if (layer.getLatLng) { const c = layer.getLatLng(); out.push([c.lat, c.lng]); }
  return out;
}
// Fit the big map to these places using as little of the world as it can: the edge goes in the widest stretch
// with no places (see lngWindow), and the zoom can stop between steps (zoomSnap), so everything fills the screen
// instead of half the world or two and a bit. `places` (where you slept, where legs start and end) decide the
// left and right edges; `pts` (also the curve of each flight) the top and bottom. Kept so 🌍 and full screen refit.
let mapFitPts = null, mapFitOpts = {};
function fitWorld(places, opts = {}, pts = places) {
  const ok = p => p && isFinite(p[0]) && isFinite(p[1]);
  places = (places || []).filter(ok); pts = (pts || []).filter(ok); if (!map || !places.length) return;
  mapFitPts = [places, pts]; mapFitOpts = opts;
  // (a hair west of the first place, more than lngWindow rounds by, so rounding never sends that place a whole world round to the far side)
  const start = lngWindow(places).start - .006, into = x => start + ((wrapLng(x) - start) % 360 + 360) % 360;
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  places.forEach(p => { const x = into(p[1]); w = Math.min(w, x); e = Math.max(e, x); });
  places.concat(pts).forEach(p => { s = Math.min(s, p[0]); n = Math.max(n, p[0]); });
  const b = L.latLngBounds([[Math.max(-80, s), w], [Math.min(84, n), e]]);
  if (e - w < .02 && n - s < .02) return map.setView(b.getCenter(), Math.min(12, opts.maxZoom || 12));
  // a frame later, so a replay's bar along the bottom is drawn by then and nothing is fitted in under it
  requestAnimationFrame(() => {
    // the names list sits along the bottom on a phone but down the left on a wider screen: keep clear of it on that side
    const who = $('#mapWho'), side = who && who.offsetHeight && who.classList.contains('side') && matchMedia('(min-width: 900px)').matches;
    const under = Math.max(0, ...['#replayBar', side ? '' : '#mapWho'].filter(Boolean).map(q => $(q)).filter(b => b && b.offsetHeight).map(b => b.offsetHeight + 16)), pad = 24, left = side ? who.offsetWidth + 20 : 0;
    map.fitBounds(b, Object.assign({ paddingTopLeft: [pad + left, pad], paddingBottomRight: [pad, pad + under], maxZoom: 12 }, opts));
  });
}
// (the photo map's pins aren't drawn on the side copies, so it fits its own way)
const refitMap = () => { if (!map) return; if (mapOpts.photos) return drawPhotoMap(true); if (mapFitPts) fitWorld(mapFitPts[0], mapFitOpts, mapFitPts[1]); };
const legLine = (l, a, b, style) => isFlight(l) ? worldLine(arc(a, b), style) : watchLine(l, a, b, worldLine(groundPoints(l, a, b), style));
function tripDetail(id) {
  if (!X().trip[id]) return toast('Trip not found', true);
  openSheet(() => (X().trip[id] || {}).name || 'Trip', () => tripHtml(id), body => {
    const box = body.querySelector('#tripMap'); if (!box) return;
    const m = L.map(box, { zoomControl: false, attributionControl: false, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(m);
    const g = L.featureGroup().addTo(m);
    (X().legsByTrip.get(id) || []).forEach(l => { const [a, b] = legEnds(l); if (a && b) legLine(l, a, b, legStyle(l, { weight: 2.5 })).addTo(g); });
    (X().summitsByTrip.get(id) || []).forEach(x => { const ll = summitLL(x); if (ll) worldPin(c => summitMarker(x, c), ll).addTo(g); });
    (X().staysByTrip.get(id) || []).forEach(s => { const ll = X().ll[s.place]; if (ll) worldPin(c => L.circleMarker(c, { radius: 5 + Math.min(10, Math.sqrt(daysBetween(s.arrive, s.leave)) * 2), color: '#c8402f', fillOpacity: .7 }).bindTooltip(s.place), ll).addTo(g); });
    tripPlaces(id).forEach((x, i) => { const ll = X().ll[x.place]; if (ll) worldPin(c => L.marker(c, { icon: L.divIcon({ className: 'num-pin', html: `<span>${i + 1}</span>`, iconSize: [20, 20] }) }).bindTooltip(x.place), ll).addTo(g); });
    if (g.getLayers().length) m.fitBounds(g.getBounds().pad(0.2)); else m.setView([30, 0], 1);
    setTimeout(() => m.invalidateSize(), 60);
  });
}
// ------------------------------------------------------------------ day by day
// A calendar of one trip: for every date, how you got around that day and where you slept that night.
// Tap a night to change where you slept (it splits and merges the stays for you); tap + Travel to add a drive or flight on that day.
// the little vehicle that moves along a leg in replays
const legEmoji = l => isFlight(l) ? '✈️' : ({ Car: '🚗', Train: '🚆', Boat: '⛴️', Bus: '🚌', Hike: '🥾' })[l.mode] || '🚗';
const legIcon = l => l.mode === 'Flight' ? '✈︎' : l.mode === 'Train' ? '🚆' : l.mode === 'Boat' ? '⛴' : l.mode === 'Hike' ? '🥾' : l.mode === 'Bus' ? '🚌' : l.mode === 'Overland' ? '🧭' : '🚗';
// an overnight leg (sleeper train, red-eye, night bus or boat) leaves one day and gets there the next:
// the night in between is an in-transit night at the place it left from, and replays ride straight through it
const overnightLeg = l => !!l && isDate(l.date) && isDate(l.end_date) && l.end_date > l.date;
const overnightText = 'Overnight: slept on the way (sleeper train, red-eye, night bus or boat), got there the next day';
async function overnightNight(l) { if (overnightLeg(l) && l.trip_id && l.from_place) await setNights(l.trip_id, l.date, 1, l.from_place, true); }
function tripRange(id) {
  const t = X().trip[id] || {}, legs = X().legsByTrip.get(id) || [], stays = X().staysByTrip.get(id) || [];
  const ds = [t.start_date, t.end_date].concat(legs.map(l => l.date), stays.flatMap(s => [s.arrive, s.leave])).filter(isDate).sort();
  return ds.length ? [ds[0], ds[ds.length - 1]] : null;
}
// The stay for one night: this trip's first, then anyone else's of yours from another trip.
function nightStay(id, d) {
  const mine = s => s.arrive <= d && d < s.leave;
  const ts = (X().staysByTrip.get(id) || []).filter(mine);
  return ts.find(s => has(s, S.focus)) || ts[0] || D().stays.find(s => mine(s) && has(s, S.focus)) || null;
}
function dayByDay(id) {
  if (!tripRange(id)) return toast('Give the trip a start and end date first (Edit).', true);
  openSheet(() => `${(X().trip[id] || {}).name || 'Trip'} · day by day`, () => dayHtml(id), () => {
    // come back to the same day after editing one
    const c = $('#sheet .sheet-card'); if (UI.dayScroll && UI.dayScroll.id === id) c.scrollTop = UI.dayScroll.y;
    // pick a date to jump straight to it, however long the trip is
    const j = $('#dayJump'); if (j) j.onchange = () => { const r = $('#day-' + j.value); UI.dayJump = j.value; if (r) { r.scrollIntoView({ block: 'start' }); r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); } };
  });
}
function dayHtml(id) {
  const t = X().trip[id]; if (!t) return '<div class="empty">This trip was deleted.</div>';
  const [a, b] = tripRange(id), legs = orderLegs(X().legsByTrip.get(id) || []), byDay = groupBy(legs.filter(l => isDate(l.date)), l => l.date);
  const undated = legs.filter(l => !isDate(l.date)), wk = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const legRow = l => `<div class="item tap" data-click="editLeg" data-arg="${esc(l.id)}"><div class="grow"><div class="t">${legIcon(l)} ${esc(legName(l))}</div>
    <div class="s">${l.miles ? fmt(l.miles) + ' mi' : 'no miles'}${overnightLeg(l) ? ` · 🌙 overnight, got there ${wk[new Date(l.end_date + 'T12:00:00').getDay()]} ${esc(niceDate(l.end_date, false))}` : ''}${l.date_confidence && l.date_confidence !== 'Exact' ? ' · ' + esc(l.date_confidence.toLowerCase()) + ' date' : ''}</div></div><span class="icon">✎</span></div>`;
  const rows = [];
  for (let d = a, n = 1; d <= b; d = addDays(d, 1), n++) {
    const st = nightStay(id, d), last = d === b, dl = byDay.get(d) || [];
    const other = st && st.trip_id !== id ? ` <span class="chip gray">${esc((X().trip[st.trip_id] || {}).name || 'other trip')}</span>` : '';
    const ride = dl.find(overnightLeg), arrived = legs.filter(l => overnightLeg(l) && l.end_date === d && isDate(l.date) && l.date < d);
    const night = ride && (!st || st.in_transit) ? `${legIcon(ride)} On the overnight ${esc(ride.mode === 'Flight' ? 'flight' : ride.mode === 'Car' ? 'drive' : ride.mode.toLowerCase())} to ${esc(String(ride.to_place || '').split(',')[0])} <span class="chip gray">in transit</span>${st ? '' : ' <span class="chip gray">tap to log it</span>'}`
      : st ? `🛏 ${esc(st.place)}${st.in_transit ? ' <span class="chip gray">in transit</span>' : ''}${st.confidence && st.confidence !== 'Exact' ? ` <span class="chip gray">${esc(st.confidence.toLowerCase())}</span>` : ''}${other}`
      : last ? '<span class="muted">🏠 Home (last day)</span>' : '<span class="muted">🛏 Not logged — tap to set</span>';
    const wd = wk[new Date(d + 'T12:00:00').getDay()];
    rows.push(`<div class="day-row" id="day-${d}"><div class="day-h"><b>${wd}, ${niceDate(d, false)}</b><span class="tiny muted">Day ${n}</span></div>
      <div class="card list">${arrived.map(l => `<div class="item tap" data-click="editLeg" data-arg="${esc(l.id)}"><div class="grow"><div class="t">🌅 Got to ${esc(String(l.to_place || '').split(',')[0])}</div><div class="s">${legIcon(l)} overnight from ${esc(String(l.from_place || '').split(',')[0])}</div></div><span class="icon">✎</span></div>`).join('')}${dl.map(legRow).join('')}
        <div class="item tap day-night" data-click="dayNight" data-arg="${esc(id + '|' + d)}"><div class="grow">${night}</div><span class="icon">✎</span></div></div>
      ${dayPhotos(id, d).length ? `<div class="day-photos">${dayPhotos(id, d).map(ph => `<span data-click="photo" data-arg="${esc(ph.id)}" title="${esc(ph.place || '')}">${img(ph.path)}</span>`).join('')}</div>` : ''}
      <div class="row wrap" style="gap:6px"><button class="btn small ghost day-add" data-click="dayLeg" data-arg="${esc(id + '|' + d)}">+ Travel on ${niceDate(d, false)}</button><button class="btn small ghost day-add" data-click="dayPhotos" data-arg="${esc(id + '|' + d)}">+ Photos</button></div></div>`);
  }
  return `<p class="small muted">Tap a night to change where you slept. Tap a flight or drive to edit it, or add travel on any day. Changing a night splits or joins the stays for you.</p>
    <div class="row wrap" style="gap:8px;margin:8px 0"><button class="btn small ghost" data-click="dayExtend" data-arg="${esc(id + '|-1')}">+ Day before</button><button class="btn small ghost" data-click="dayExtend" data-arg="${esc(id + '|1')}">+ Day after</button><button class="btn small ghost" data-click="slideDates" data-arg="${esc(id)}">↔ Slide the dates</button></div>
    <div class="day-jump"><label for="dayJump" class="small">Go to</label><input id="dayJump" type="date" min="${a}" max="${b}" value="${UI.dayJump && UI.dayJump >= a && UI.dayJump <= b ? UI.dayJump : ''}"></div>
    ${rows.join('')}
    ${undated.length ? `<div class="section"><h3>No date yet</h3></div><div class="card list">${undated.map(legRow).join('')}</div>` : ''}`;
}
// a trip's photos from one day, and where you were that day (the night's place, else where the day's travel ended)
const dayPhotos = (id, d) => (X().photosByTrip.get(id) || []).filter(p => p.date === d);
function dayPlace(id, d) {
  const dl = orderLegs((X().legsByTrip.get(id) || []).filter(l => l.date === d)), st = nightStay(id, d);
  return (st && st.trip_id === id && st.place) || (dl.length && dl[dl.length - 1].to_place) || dayStart(id, d) || null;
}
// Where you were at the start of a day: the end of that day's last leg so far, else where you slept the night before.
function dayStart(id, d) {
  const dl = orderLegs((X().legsByTrip.get(id) || []).filter(l => l.date === d));
  if (dl.length && dl[dl.length - 1].to_place) return dl[dl.length - 1].to_place;
  const prev = nightStay(id, addDays(d, -1)); if (prev) return prev.place;
  const home = F().nights.find(n => n.d === addDays(d, -1)); return home ? home.place : '';
}
const keepDayScroll = id => { UI.dayScroll = { id, y: $('#sheet .sheet-card').scrollTop }; };
// a flight, drive or bus ride on any day of the trip, with the ride back if there was one
function tripRide(id) {
  const [a] = tripRange(id) || [];
  legForm({ trip: id, title: 'A ride on one day', prefill: { mode: 'Bus', date: a || '', from_place: a ? dayStart(id, a) : '' } });
}
function dayLeg(arg) {
  const i = arg.lastIndexOf('|'), id = arg.slice(0, i), d = arg.slice(i + 1); keepDayScroll(id);
  legForm({ trip: id, title: `Travel on ${niceDate(d)}`, prefill: { mode: 'Car', date: d, from_place: dayStart(id, d) } });
}
function dayNight(arg) {
  const i = arg.lastIndexOf('|'), id = arg.slice(0, i), d = arg.slice(i + 1), st = nightStay(id, d); keepDayScroll(id);
  const guess = st ? st.place : ((X().legsByTrip.get(id) || []).filter(l => l.date === d).map(l => l.to_place).filter(Boolean).pop() || '');
  openSheet(`Night of ${niceDate(d)}`, `${datalists()}<form id="nightF">
    ${field({ k: 'place', label: 'Where you slept', value: guess, list: 'placesList', hint: placeHint })}
    ${field({ k: 'transit', label: '', type: 'check', text: 'Slept on the way (plane, train or airport)', value: !!(st && st.in_transit) })}
    <p class="tiny muted">You stay here every night until the next day you travel somewhere else. Stays on either side in the same place are joined into one.</p>
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${st ? `<button type="button" class="btn danger" id="nightClear">Not on the trip this night</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#nightF');
    const go = place => submit(async () => {
      if (place != null) { place = await placeFor(place); if (!place) throw new Error('Pick a place.'); }
      // a layover is one night; clearing a night clears just that one; otherwise run until the next travel somewhere else
      const n = place == null || f.querySelector('[name=transit]').checked ? 1 : nightsUntilNext(id, d, place);
      await setNights(id, d, n, place, f.querySelector('[name=transit]').checked);
      toast('Saved'); closeSheet(); refresh();
    });
    f.onsubmit = e => { e.preventDefault(); go(f.querySelector('[name=place]').value.trim()); };
    const c = body.querySelector('#nightClear'); if (c) c.onclick = () => go(null);
  });
}
// How many nights a stay at `place` from day d runs by default: until the next day you travel on and end up
// somewhere else (a day trip out and back doesn't count), or a night already logged somewhere else, or the trip's end.
function nightsUntilNext(id, d, place, toTripEnd = true) {
  const ends = [];
  const days = groupBy(orderLegs(X().legsByTrip.get(id) || []).filter(l => isDate(l.date) && l.date > d), l => l.date);
  [...days.keys()].sort().some(day => { const dl = days.get(day), end = dl[dl.length - 1].to_place; if (end && !samePlace(end, place)) { ends.push(day); return true; } return false; });
  (X().staysByTrip.get(id) || []).filter(st => st.arrive > d && has(st, S.focus) && !samePlace(st.place, place)).forEach(st => ends.push(st.arrive));
  const r = tripRange(id); if (toTripEnd && r && r[1] > d) ends.push(r[1]);
  const end = ends.sort()[0];
  return end ? Math.max(1, Math.min(90, daysBetween(d, end))) : 1;
}
// Make nights d .. d+n-1 be `place` (or nobody's stay when place is null): trims or splits the stays that overlap,
// then joins the new nights onto a matching stay right before or after.
async function setNights(id, d, n, place, transit) {
  const end = addDays(d, n), cover = nightStay(id, d);
  let people = cover && cover.people && cover.people.length ? cover.people.slice() : tripPeople(id).filter(p => P0(p).kind !== 'group');
  const sameAsTrip = !cover || !(cover.ownPeople || []).length;
  // filling in someone else's trip doesn't put you on it
  if (!people.includes(S.focus) && (!people.length || tripWho(id).includes(S.focus))) people.push(S.focus);
  const share = s => (s.people || []).some(p => people.includes(p));
  const hit = D().stays.filter(s => s.arrive < end && d < s.leave && share(s));
  const ups = new Map(), dels = new Set();
  const copy = s => { const c = Object.assign({}, s, { people: (s.ownPeople || []).slice() }); delete c.created_at; return c; };
  hit.forEach(s => {
    const left = s.arrive < d, right = s.leave > end;
    if (left) ups.set(s.id, Object.assign(copy(s), { leave: d }));
    if (right) { const r = Object.assign(copy(s), { arrive: end }); if (left) r.id = newId(); ups.set(r.id, r); }
    if (!left && !right) dels.add(s.id);
  });
  if (place) {
    const key = s => [s.place, s.trip_id || '', !!s.in_transit, (s.ownPeople || s.people || []).slice().sort().join(',')].join('|');
    let rec = { id: newId(), trip_id: id, place, arrive: d, leave: end, people: sameAsTrip && tripWho(id).includes(S.focus) ? [] : people, confidence: 'Exact', in_transit: !!transit };
    const pool = D().stays.filter(s => !dels.has(s.id)).map(s => ups.get(s.id) || s).concat([...ups.values()].filter(u => !D().stays.some(s => s.id === u.id)));
    const prev = pool.find(s => s.leave === d && key(s) === key(rec)), next = pool.find(s => s.arrive === end && key(s) === key(rec));
    if (prev) { rec = Object.assign(copy(prev), { leave: end }); }
    if (next) { rec.leave = next.leave; if (next.id !== rec.id) { dels.add(next.id); ups.delete(next.id); } }
    ups.set(rec.id, rec);
  }
  for (const x of dels) if (D().stays.some(s => s.id === x)) await remove('stays', x);
  if (ups.size) await saveMany('stays', [...ups.values()]);
}
function dayExtend(arg) {
  const i = arg.lastIndexOf('|'), id = arg.slice(0, i), k = +arg.slice(i + 1), t = X().trip[id], [a, b] = tripRange(id); keepDayScroll(id);
  submit(async () => {
    const rec = Object.assign({}, t); delete rec.created_at;
    if (k < 0) rec.start_date = addDays(a, -1); else rec.end_date = addDays(b, 1);
    if (!isDate(rec.end_date)) rec.end_date = b; if (!isDate(rec.start_date)) rec.start_date = a;
    await save('trips', rec); refresh();
  });
}
// ------------------------------------------------------------------ slide dates
// Change a trip's dates by dragging instead of typing them (Nate: "slide dates on the trip instead of trying to
// guess from a date field"). The trip is a strip of days: each place's nights are a bar, each travel day a handle
// sitting where one bar meets the next. Drag a handle and that day's flights and drives move, the nights before
// it grow or shrink and the nights after it do the opposite. Drag the trip bar on top to move the whole trip.
// Works with a mouse or a finger; the dates under the strip can still be typed when they're known exactly.
const SLIDE_W = 34, SLIDE_PAD = 7;
const rowCopy = r => { const c = Object.assign({}, r, { people: (r.ownPeople || []).slice() }); delete c.created_at; return c; };
function slideModel(id) {
  const t = X().trip[id] || {}, r = tripRange(id); if (!r) return null;
  const tds = travelDays(X().legsByTrip.get(id) || []).sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  const stays = (X().staysByTrip.get(id) || []).filter(s => isDate(s.arrive) && isDate(s.leave)).sort((a, b) => a.arrive < b.arrive ? -1 : 1);
  return { id, t, tds, stays, range: r };
}
// The days a handle can move: not past the travel day before or after it, and no place's nights below none.
function slideLimits(m, which) {
  if (which === 'all') return [-3650, 3650];
  const td = m.tds[which], prev = m.tds[which - 1], next = m.tds[which + 1];
  let lo = prev ? daysBetween(td.start, prev.end) : -3650, hi = next ? daysBetween(td.end, next.start) : 3650;
  m.stays.forEach(s => {
    // a place keeps at least one night (delete it from the route to drop it)
    if (s.leave === td.start && !(s.arrive >= td.start)) lo = Math.max(lo, daysBetween(s.leave, s.arrive) + 1);
    if (s.arrive === td.end && !(s.leave <= td.end)) hi = Math.min(hi, daysBetween(s.arrive, s.leave) - 1);
  });
  return [Math.min(lo, 0), Math.max(hi, 0)];
}
// What moving travel day `which` (or 'all') by k days changes: new dates for legs, stays, summits and photos.
function slidePlan(m, which, k) {
  const sh = d => isDate(d) ? addDays(d, k) : d, legs = [], stays = [], sums = [], pics = [];
  let [a, b] = m.range;
  if (which === 'all') {
    (X().legsByTrip.get(m.id) || []).filter(l => isDate(l.date)).forEach(l => legs.push({ l, date: sh(l.date), end_date: sh(l.end_date) }));
    m.stays.forEach(s => stays.push({ s, arrive: sh(s.arrive), leave: sh(s.leave) }));
    (X().summitsByTrip.get(m.id) || []).filter(x => isDate(x.date)).forEach(x => sums.push({ x, date: sh(x.date) }));
    // a photo's camera time is real; only photos dated by hand move with the trip
    (X().photosByTrip.get(m.id) || []).filter(p => isDate(p.date) && !p.taken_at).forEach(p => pics.push({ p, date: sh(p.date) }));
    a = sh(a); b = sh(b);
  } else {
    const td = m.tds[which], d = td.start, e = td.end;
    td.legs.forEach(l => legs.push({ l, date: sh(l.date), end_date: sh(l.end_date) }));
    m.stays.forEach(s => {
      if (s.arrive >= d && s.leave <= e) stays.push({ s, arrive: sh(s.arrive), leave: sh(s.leave) }); // a layover night inside the day
      else if (s.leave === d) stays.push({ s, arrive: s.arrive, leave: sh(s.leave) });
      else if (s.arrive === e) stays.push({ s, arrive: sh(s.arrive), leave: s.leave });
    });
    // the first travel day sets when the trip starts, the last when it ends; anything outside stretches the trip
    const nd = sh(d), ne = sh(e);
    if (which === 0 && a === d) a = nd; if (which === m.tds.length - 1 && b === e) b = ne;
    if (nd < a) a = nd; if (ne > b) b = ne;
    stays.forEach(x => { if (x.leave > x.arrive) { if (x.arrive < a) a = x.arrive; if (x.leave > b) b = x.leave; } });
  }
  return { which, k, legs, stays, sums, pics, a, b };
}
async function slideSave(m, p) {
  if (!p.k) return;
  if (p.legs.length) await saveMany('legs', p.legs.map(x => Object.assign(rowCopy(x.l), { date: x.date, end_date: x.end_date || null })));
  for (const x of p.stays.filter(x => x.leave <= x.arrive)) await remove('stays', x.s.id);
  const keep = p.stays.filter(x => x.leave > x.arrive); if (keep.length) await saveMany('stays', keep.map(x => Object.assign(rowCopy(x.s), { arrive: x.arrive, leave: x.leave })));
  if (p.sums.length) await saveMany('summits', p.sums.map(x => Object.assign(rowCopy(x.x), { date: x.date })));
  for (const x of p.pics) await save('photos', { id: x.p.id, path: x.p.path, date: x.date });
  if (p.a !== m.t.start_date || p.b !== m.t.end_date) { const t = Object.assign({}, m.t, { start_date: p.a, end_date: p.b }); delete t.created_at; await save('trips', t); }
}
const slideWhat = (m, which) => which === 'all' ? 'The whole trip' : (() => { const td = m.tds[which]; return `${tdIcons(td)} ${town1(td.from)} → ${town1(td.to)}`; })();
const slideDay = d => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00:00').getDay()]} ${niceDate(d, false)}`;
function slideDates(id) {
  if (!slideModel(id)) return toast('Give the trip a start and end date first (Edit trip).', true);
  openSheet(() => `${(X().trip[id] || {}).name || 'Trip'} · slide the dates`, () => slideHtml(id), body => slideMount(id, body));
}
function slideHtml(id) {
  const m = slideModel(id); if (!m) return '<div class="empty">This trip has no dates.</div>';
  const [a, b] = m.range, s0 = addDays(a, -SLIDE_PAD), n = daysBetween(s0, addDays(b, SLIDE_PAD)) + 1;
  const ticks = []; for (let i = 0; i < n; i++) { const d = addDays(s0, i), dt = new Date(d + 'T12:00:00'), inTrip = d >= a && d <= b;
    ticks.push(`<div class="sl-day${inTrip ? ' in' : ''}${dt.getDay() === 0 || dt.getDay() === 6 ? ' wk' : ''}" style="left:${i * SLIDE_W}px">${dt.getDate() === 1 || i === 0 ? `<span class="sl-mon">${dt.toLocaleString('en', { month: 'short' })}</span>` : ''}<span class="sl-wd">${'SMTWTFS'[dt.getDay()]}</span><b>${dt.getDate()}</b></div>`); }
  // nights that overlap (someone stayed somewhere else) go on their own line
  const lanes = [], lane = s => { let i = lanes.findIndex(end => end <= s.arrive); if (i < 0) { i = lanes.length; lanes.push(''); } lanes[i] = s.leave; return i; };
  const bars = m.stays.map(s => `<div class="sl-stay${s.in_transit ? ' transit' : ''}" data-stay="${esc(s.id)}" data-click="slideNight" data-arg="${esc(id + '|' + s.arrive)}" style="top:${64 + lane(s) * 34}px" title="${esc(s.place)}"><span></span></div>`).join('');
  const hs = m.tds.map((td, i) => `<div class="sl-td" data-h="${i}" title="${esc(slideWhat(m, i))}">${tdIcons(td)}</div>`).join('');
  const h = 64 + Math.max(1, lanes.length) * 34 + 8;
  return `<p class="small muted">Drag a ✈︎/🚗 handle left or right to move that travel day; the nights on each side follow. Drag the gold bar to move the whole trip. Tap a handle or a night to open it.</p>
    <div class="sl-tip" id="slTip">&nbsp;</div>
    <div class="slide-wrap" id="slWrap"><div class="slide" id="slide" style="width:${n * SLIDE_W}px;height:${h}px" data-s0="${s0}">
      ${ticks.join('')}<div class="sl-trip" data-h="all">⟷ ${esc(m.t.name || 'Trip')}</div>${bars}${hs}</div></div>
    <div class="section"><h3>Or type a date</h3></div>
    <div class="card list">
      <div class="item"><div class="grow"><div class="t">The whole trip starts</div><div class="s">Everything moves with it</div></div><input type="date" class="sl-type" data-h="all" value="${a}"></div>
      ${m.tds.map((td, i) => `<div class="item"><div class="grow"><div class="t">${esc(slideWhat(m, i))}</div><div class="s">${td.legs.length > 1 ? `${td.legs.length} legs` : esc(legName(td.legs[0]))}</div></div><input type="date" class="sl-type" data-h="${i}" value="${td.start}"></div>`).join('')}
    </div>`;
}
function slideMount(id, body) {
  const m = slideModel(id), el = body.querySelector('#slide'), wrap = body.querySelector('#slWrap'), tip = body.querySelector('#slTip'); if (!m || !el) return;
  const s0 = el.dataset.s0, x = d => (daysBetween(s0, d) + 0.5) * SLIDE_W;
  const draw = p => {
    const st = new Map((p ? p.stays : []).map(y => [y.s.id, y])), lg = new Map((p ? p.legs : []).map(y => [y.l.id, y]));
    m.stays.forEach(s => { const b = el.querySelector(`[data-stay="${CSS.escape(s.id)}"]`), y = st.get(s.id), ar = y ? y.arrive : s.arrive, lv = y ? y.leave : s.leave, nn = daysBetween(ar, lv);
      b.style.left = x(ar) + 'px'; b.style.width = Math.max(0, x(lv) - x(ar)) + 'px'; b.style.display = nn > 0 ? '' : 'none'; b.classList.toggle('moved', !!y);
      b.firstChild.textContent = `${town1(s.place)} · ${nn}`; });
    m.tds.forEach((td, i) => { const hd = el.querySelector(`.sl-td[data-h="${i}"]`), l0 = lg.get(td.legs[0].id), z = td.legs[td.legs.length - 1], lz = lg.get(z.id);
      const d = l0 ? l0.date : td.start, e = lz ? (isDate(lz.end_date) && lz.end_date > lz.date ? lz.end_date : lz.date) : td.end;
      hd.style.left = (x(d) - 13) + 'px'; hd.style.width = (x(e) - x(d) + 26) + 'px'; hd.classList.toggle('moved', !!l0); });
    const tb = el.querySelector('.sl-trip'), a = p ? p.a : m.range[0], b = p ? p.b : m.range[1];
    tb.style.left = x(a) + 'px'; tb.style.width = Math.max(SLIDE_W, x(b) - x(a)) + 'px';
  };
  draw(null);
  if (UI.slideScroll && UI.slideScroll.id === id) wrap.scrollLeft = UI.slideScroll.x;
  else wrap.scrollLeft = Math.max(0, x(m.range[0]) - 2 * SLIDE_W);
  const say = (which, k) => {
    if (!k) return tip.textContent = slideWhat(m, which);
    const d = which === 'all' ? m.range[0] : m.tds[which].start;
    tip.textContent = `${slideWhat(m, which)}: ${slideDay(d)} → ${slideDay(addDays(d, k))} (${k > 0 ? '+' : ''}${k} day${Math.abs(k) === 1 ? '' : 's'})`;
  };
  const commit = (which, k) => submit(async () => {
    const p = slidePlan(m, which, k); await slideSave(m, p);
    UI.slideScroll = { id, x: wrap.scrollLeft };
    toast(`${slideWhat(m, which)} moved ${Math.abs(k)} day${Math.abs(k) === 1 ? '' : 's'} ${k > 0 ? 'later' : 'earlier'}`); refresh();
  });
  el.querySelectorAll('[data-h]').forEach(hd => {
    const which = hd.dataset.h === 'all' ? 'all' : +hd.dataset.h;
    let start = null, k = 0;
    hd.addEventListener('pointerdown', e => { if (e.button > 0) return; start = e.clientX; k = 0; hd.setPointerCapture(e.pointerId); hd.classList.add('drag'); say(which, 0); e.preventDefault(); });
    hd.addEventListener('pointermove', e => {
      if (start == null) return;
      const [lo, hi] = slideLimits(m, which), nk = Math.max(lo, Math.min(hi, Math.round((e.clientX - start) / SLIDE_W)));
      if (nk !== k) { k = nk; draw(k ? slidePlan(m, which, k) : null); say(which, k); }
    });
    const end = e => {
      if (start == null) return; const moved = Math.abs(e.clientX - start) > 6; start = null; hd.classList.remove('drag');
      if (k) return commit(which, k);
      draw(null); tip.innerHTML = '&nbsp;';
      // a tap (no drag) opens the travel day
      if (!moved && e.type === 'pointerup' && which !== 'all') { UI.slideScroll = { id, x: wrap.scrollLeft }; travelDaySheet(m.tds[which].id); }
    };
    hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
  });
  body.querySelectorAll('.sl-type').forEach(inp => inp.onchange = () => {
    const which = inp.dataset.h === 'all' ? 'all' : +inp.dataset.h, from = which === 'all' ? m.range[0] : m.tds[which].start;
    if (!isDate(inp.value)) return;
    const k = daysBetween(from, inp.value), [lo, hi] = slideLimits(m, which);
    if (k < lo || k > hi) { inp.value = from; return toast(`That's past the travel day ${k < lo ? 'before' : 'after'} it. Move that one first, or drag on the strip to see how far it can go.`, true); }
    if (k) commit(which, k);
  });
}
function tripHtml(id) {
  const t = X().trip[id]; if (!t) return '<div class="empty">This trip was deleted.</div>';
  const legs = (X().legsByTrip.get(id) || []).slice().sort((a, b) => String(a.date) < String(b.date) ? -1 : 1);
  const stays = (X().staysByTrip.get(id) || []).slice().sort((a, b) => a.arrive < b.arrive ? -1 : 1);
  const stories = X().storiesByTrip.get(id) || [], photos = X().photosByTrip.get(id) || [];
  const miles = sum(legs, l => l.miles), nightsN = sum(stays, s => daysBetween(s.arrive, s.leave));
  const cost = sum(legs, l => l.cost) + sum(stays, s => s.cost) + num(t.other_cost);
  const who = tripPeople(id);
  const popRow = ([c, e, t]) => `<button type="button" class="item" data-click="${c}" data-arg="${esc(id)}"><span class="icon">${e}</span>${t}</button>`;
  const pack = D().packing.filter(p => p.trip_type === 'Any' || p.trip_type === (t.trip_type || ''));
  const checked = new Set(D().packing_checks.filter(c => c.trip_id === id).map(c => c.item_id));
  return `<div class="small muted">${esc(t.place || '')} · ${t.start_date ? niceDate(t.start_date) + ' – ' + niceDate(t.end_date) : 'No dates'}${t.date_confidence && t.date_confidence !== 'Exact' ? ' (' + esc(t.date_confidence) + ')' : ''}</div>
    <div class="row wrap" style="gap:6px;margin:8px 0">${isPlanned(t) ? '<span class="chip warn">Planned</span>' : ''}${t.trip_type ? `<span class="chip">${esc(t.trip_type)}</span>` : ''}${t.organization ? `<span class="chip gray">${esc(t.organization)}</span>` : ''}</div>
    ${who.length ? `<div class="row wrap" style="gap:8px;margin:8px 0">${who.map(p => `<span class="row tap" style="gap:5px" data-click="person" data-arg="${esc(p)}">${avatar(p, 28)}<span class="small">${esc(P0(p).name)}</span></span>`).join('')}</div>` : ''}
    <div id="tripMap" style="height:220px;border-radius:12px;margin:10px 0;border:1px solid var(--line)"></div>
    <div class="grid" style="margin:10px 0">${statCard(fmt(miles), 'miles')}${statCard(tripDays(t) || '–', 'days')}${statCard(fmt(nightsN), 'nights logged')}${statCard(tripCountries(id).length, 'countries')}
      ${cost ? statCard('$' + fmt(cost), `$${fmt1(miles ? cost / miles : 0)}/mile · $${fmt(nightsN ? cost / nightsN : 0)}/night`) : ''}</div>
    ${t.notes ? `<p class="small muted">${esc(t.notes)}</p>` : ''}
    ${tripPlacesHtml(id)}
    <div class="row wrap" style="gap:8px;margin:12px 0">
      <button class="btn gold" data-click="flyover" data-arg="${esc(id)}">▶ Replay this trip</button>
      <details class="pop" name="tripPop"><summary class="btn">＋ Add</summary><div class="card list">${[['nextStop', '🧳', 'Place'], ['tripRide', '🚌', 'A ride on one day'], ['addPhotos', '📷', 'Photos'], ['newStory', '✎', 'Story'], ['newSummit', '⛰', 'Summit'], ...(hasVoice() ? [['newVoice', '🎙', 'Voice']] : [])].map(popRow).join('')}</div></details>
      <details class="pop" name="tripPop"><summary class="btn ghost">More</summary><div class="card list">${[['editTrip', '✎', 'Edit trip'], ['slideDates', '↔', 'Slide the dates'], ['dayByDay', '📅', 'Day by day'], ['mapTrip', '🗺', 'Show on the big map'], ...(asksFor(id).length ? [['askTrip', '❓', "What's still missing"]] : []), ['deleteTrip', '🗑', 'Delete trip']].map(popRow).join('')}</div></details></div>
    ${clipsHtml(X().clipsByTrip.get(id))}
    ${stories.length ? `<div class="section"><h3>Stories</h3></div>${stories.map(s => storyCard(s)).join('')}` : ''}
    ${photos.length ? `<div class="section"><h3>Photos</h3></div>${photoGrid(photos)}` : ''}
    ${(X().summitsByTrip.get(id) || []).length ? `<div class="section"><h3>Summits (${(X().summitsByTrip.get(id) || []).length})</h3></div><div class="card list">${(X().summitsByTrip.get(id) || []).slice().sort((a, b) => String(a.date) < String(b.date) ? -1 : 1).map(summitRow).join('')}</div>` : ''}
    <div class="section"><h3>Route</h3><span class="small muted">${legs.length} flights, drives and hikes · ${fmt(nightsN)} nights${tripRange(id) ? ` · <a href="#" data-click="slideDates" data-arg="${esc(id)}">↔ Slide the dates</a>` : ''}</span></div>
    ${checkCard(id)}
    ${routeHtml(id)}
    ${(() => { const td = travelDays(X().legsByTrip.get(id) || []); return td.length ? `<div class="section"><h3>Travel days</h3><span class="kicker">${td.length}</span></div><div class="card list">${td.map(t => `<div class="item tap" data-click="travelDay" data-arg="${esc(t.id)}"><div class="grow"><div class="t">${tdIcons(t)} ${tdRoute(t)}</div><div class="s">${tdSub(t)}</div></div><b class="mono">${t.hours ? (t.est ? '~' : '') + fmt1(t.hours) + ' h' : ''}</b><span class="icon">›</span></div>`).join('')}</div>` : ''; })()}
    ${myTrip(id) && (checked.size || (isDate(t.start_date) && t.start_date >= S.today)) ? `<div class="section"><h3>Packing list</h3><span class="small muted">${checked.size}/${pack.length} · <a href="#" data-click="packingSheet">Change the list</a></span></div>
    <div class="card">${pack.map(p => `<label class="check"><input type="checkbox" data-change="pack" data-trip="${esc(id)}" data-item="${esc(p.id)}" ${checked.has(p.id) ? 'checked' : ''}> ${esc(p.item)} <span class="tiny muted">${esc(p.category || '')}</span></label>`).join('')}</div>` : ''}
`;
}

// ------------------------------------------------------------------ route (a trip as an ordered list of stops)
// A trip reads as stops in order: where it started, then each place you got to, how you got there, and how many
// nights you stayed. Going home is just the last stop. Gaps (a drive or flight that doesn't start where the last
// one ended) are flagged so they can be filled in.
const townOf = p => (X().place[p] || {}).parent || p;
const samePlace = (a, b) => !!a && !!b && (a === b || townOf(a) === townOf(b));
// one leg carries on from another when it starts where that one ended. When the two are only close (a drive to
// Denver International Airport, then a DEN flight saved as from Colorado Springs, within ~25 miles), the route
// suggests joining them and you decide (Nate: joining is manual, the app can suggest).
const NEAR_MI = 25;
const legsMeet = (p, l) => samePlace(p.to_place, l.from_place);
const legsNear = (p, l) => { const a = legEnds(p)[1], b = legEnds(l)[0]; return !!(a && b && hav(a, b) < NEAR_MI); };
function homeOn(d, pid = S.focus) { const hs = homesLived(pid).filter(h => !d || h.from_date <= d); return (hs[hs.length - 1] || {}).place || ''; }
// home for a trip: whoever you're viewing if they went, otherwise the first person on it with a home logged
// (filling in a trip for someone else used to start from a blank place and fail to save)
function tripHome(id, d) {
  const who = tripPeople(id).filter(p => !isGroup(p)), order = (who.includes(S.focus) ? [S.focus].concat(who) : who.concat(S.focus)).concat(S.me ? S.me.id : []);
  for (const p of order) { const h = homeOn(d, p); if (h) return h; }
  return '';
}
function tripStops(id) {
  const all = orderLegs(X().legsByTrip.get(id) || []), legs = all.filter(l => isDate(l.date)), undated = all.filter(l => !isDate(l.date));
  const stays = (X().staysByTrip.get(id) || []).slice().sort((a, b) => a.arrive < b.arrive ? -1 : 1), used = new Set();
  const start = legs.length ? legs[0].from_place : (stays[0] || {}).place, out = [{ kind: 'start', place: start, date: legs.length ? legs[0].date : (stays[0] || {}).arrive }];
  let cur = start;
  legs.forEach((l, i) => {
    const pl = legs[i - 1];
    if (cur && l.from_place && (pl ? !legsMeet(pl, l) : !samePlace(l.from_place, cur))) out.push({ kind: 'gap', from: cur, to: l.from_place, date: l.date, join: pl && legsNear(pl, l) ? l : null });
    const arr = l.end_date || l.date, fits = s => !used.has(s.id) && s.arrive >= l.date && s.arrive <= addDays(arr, 1);
    const st = stays.find(s => fits(s) && s.place === l.to_place) || stays.find(s => fits(s) && samePlace(s.place, l.to_place) && !legs.slice(i + 1).some(n => n.to_place === s.place && n.date <= s.arrive));
    if (st) used.add(st.id);
    out.push({ kind: 'stop', place: l.to_place, leg: l, stay: st, date: arr, sameDay: (legs[i - 1] || {}).date === l.date, nextSameDay: (legs[i + 1] || {}).date === l.date });
    cur = l.to_place;
  });
  // nights with no travel logged into them still show, in date order
  stays.filter(s => !used.has(s.id)).forEach(s => { const k = out.findIndex((x, i) => i && x.date && x.date > s.arrive); out.splice(k < 0 ? out.length : k, 0, { kind: 'stop', place: s.place, stay: s, date: s.arrive }); });
  return { stops: out, undated, last: out.filter(x => x.kind !== 'gap').pop() || {} };
}
// ------------------------------------------------------------------ places on a trip
// Every place a trip touches, in the order you got to it, with what happened there and anything that looks off:
// a spot saved "inside" a town it's far from, two places that the app counts as one town, or the same town saved twice.
const FAR_MI = 3;
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// another of your towns that is probably this one under a second spelling (Sevilla and Seville): close together and named alike
function twinTown(name) {
  const p = X().place[name], ll = X().ll[name]; if (!p || p.kind === 'spot' || !ll) return null;
  const a = fold(name.split(',')[0]);
  const t = D().places.find(q => q.place !== name && q.kind !== 'spot' && q.country === p.country && X().ll[q.place] && hav(ll, X().ll[q.place]) < 2 && fold(q.place.split(',')[0]).slice(0, 4) === a.slice(0, 4));
  return t ? t.place : null;
}
function tripPlaces(id) {
  const legs = orderLegs(X().legsByTrip.get(id) || []), stays = X().staysByTrip.get(id) || [], seen = new Map();
  const touch = (pl, d, how) => { if (!pl) return; if (!seen.has(pl)) seen.set(pl, { place: pl, first: d || '9999', nights: 0, nightDays: [], days: new Set() }); const x = seen.get(pl); if (d && d < x.first) x.first = d; if (how === 'pass' && d) x.days.add(d); };
  legs.forEach(l => { touch(l.from_place, l.date, 'pass'); touch(l.to_place, l.end_date || l.date, 'pass'); });
  stays.forEach(s => { touch(s.place, s.arrive); const x = seen.get(s.place), n = daysBetween(s.arrive, s.leave); if (!s.in_transit && n > 0) { x.nights += n; x.nightDays.push([s.arrive, s.leave]); } });
  const list = [...seen.values()].sort((a, b) => a.first < b.first ? -1 : a.first > b.first ? 1 : 0);
  list.forEach(x => {
    const p = X().place[x.place] || {}, ll = X().ll[x.place], up = p.kind === 'spot' && p.parent ? p.parent : null, pll = up && X().ll[up];
    x.flags = [];
    if (up && ll && pll && hav(ll, pll) > FAR_MI) x.flags.push({ kind: 'far', text: `Saved as a spot inside ${town1(up)}, but its pin is ${fmt(Math.round(hav(ll, pll)))} mi from ${town1(up)}'s pin. The app counts it as ${town1(up)}.` });
    const same = up ? list.filter(y => y !== x && townOf(y.place) === up && !(X().ll[y.place] && ll && hav(X().ll[y.place], ll) <= FAR_MI)) : [];
    if (same.length && !x.flags.length) x.flags.push({ kind: 'far', text: `Saved as a spot inside ${town1(up)}, like ${same.map(y => town1(y.place)).join(' and ')}. So the app thinks they're the same place.` });
    else if (same.length) x.flags[0].text += ` So it thinks ${town1(x.place)} and ${same.map(y => town1(y.place)).join(' and ')} are the same place.`;
    const tw = twinTown(x.place); if (tw) x.flags.push({ kind: 'twin', other: tw, text: `There's also "${tw}" saved, probably the same town.` });
    if (!ll) x.flags.push({ kind: 'nopin', text: 'No map spot yet.' });
  });
  return list;
}
function tripPlacesHtml(id) {
  const list = tripPlaces(id); if (!list.length) return '';
  const rng = ds => ds.map(([a, b]) => `${niceDate(a, false)}–${niceDate(b, false)}`).join(', ');
  const what = x => x.nights ? `🛏 ${x.nights} night${x.nights === 1 ? '' : 's'} · ${rng(x.nightDays)}` : x.days.size ? `passed through ${[...x.days].sort().map(d => niceDate(d, false)).join(' and ')}` : '';
  const btn = (x, f) => f.kind === 'far' ? `<button type="button" class="btn small" data-click="ownTown" data-arg="${esc(x.place)}">Make it its own town</button>`
    : f.kind === 'twin' ? `<button type="button" class="btn small" data-click="useOneTown" data-arg="${esc(JSON.stringify([x.place, f.other]))}">Use one</button>`
    : `<button type="button" class="btn small" data-click="editPlace" data-arg="${esc(x.place)}">Set its spot</button>`;
  const flagged = list.filter(x => x.flags.length).length, big = list.length > 10;
  const body = `<div class="card list trip-places">${list.map((x, i) => `<div class="item${x.flags.length ? ' flagged' : ''}"><span class="num-dot">${i + 1}</span><div class="grow tap" data-click="editPlace" data-arg="${esc(x.place)}"><div class="t">${esc(x.place)}${x.flags.length ? ' <span class="chip warn">check</span>' : ''}</div><div class="s">${esc(what(x))}</div>
      ${x.flags.map(f => `<div class="s warn-text">${esc(f.text)}</div>`).join('')}</div>${x.flags.length ? `<div class="row wrap" style="gap:6px;justify-content:flex-end">${uniq(x.flags.map(f => f.kind)).map(k => btn(x, x.flags.find(f => f.kind === k))).join('')}</div>` : '<span class="icon">›</span>'}</div>`).join('')}</div>`;
  // a long trip (dozens of places) keeps the list folded unless something needs checking
  const head = `Places on this trip <span class="kicker">${list.length}</span>${flagged ? ` <span class="chip warn">${flagged} to check</span>` : ''}`;
  return big ? `<details class="trip-places-fold"${flagged ? ' open' : ''}><summary class="section"><h3>${head}</h3><span class="small muted">tap one to fix its name or pin</span></summary>${body}</details>`
    : `<div class="section"><h3>${head}</h3><span class="small muted">tap one to fix its name or pin</span></div>${body}`;
}
// "Make it its own town": look the town up by the first part of the name (Conil, Cadiz) in the same country, let you
// pick which one, then move everything at the old spot there. A town you already have is used as it is.
async function ownTown(name) {
  const p = X().place[name] || {}, first = name.split(',')[0].trim(), country = p.country || '';
  let hits = null; try { const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=en&featureType=settlement&q=${encodeURIComponent(first + (country ? ', ' + country : ''))}`); hits = r.ok ? await r.json() : []; } catch (e) { hits = null; }
  if (hits === null) throw new Error(`Couldn't look up ${first} (are you offline?). Try again, or tap the place and use "Wrong place?".`);
  const cands = candsFrom(hits, first).filter(c => !c.parent && c.city && (!country || c.country === country));
  if (!cands.length) throw new Error(`Couldn't find a town called ${first}. Tap the place and use "Wrong place?" to move it to the right one.`);
  const pick = await pickPlace(first, cands.slice(0, 6)); if (!pick) return null;
  let to = pick.place;
  if (to === name) { { const q = Object.assign({}, p, { parent: null, kind: 'town', latlong: pick.latlong, city: pick.city }); delete q.created_at; await save('places', q); }; return to; }
  if (!X().place[to]) await save('places', { place: to, city: pick.city, state: pick.state, country: pick.country, latlong: pick.latlong, kind: 'town', parent: null });
  const n = placeUses(name); await mergePlace(name, to); toast(`Moved ${n} thing${n === 1 ? '' : 's'} to ${to}`);
  return to;
}
// "Use one": two places that are the same town; everything moves to the one you pick and the other goes
async function useOneTown(a, b) {
  const opt = pl => ({ place: pl, label: `${placeUses(pl)} thing${placeUses(pl) === 1 ? '' : 's'} use it` });
  const pick = await pickPlace(`${town1(a)} to keep`, [opt(a), opt(b)]); if (!pick) return null;
  const keep = pick.place, drop = keep === a ? b : a, n = placeUses(drop);
  await mergePlace(drop, keep); toast(`Moved ${n} thing${n === 1 ? '' : 's'} to ${keep}`);
  return keep;
}
// ------------------------------------------------------------------ trip check (see check.js)
// What it found, in words, with one button that fixes it
const firstNames = ids => { const n = ids.map(p => String(P0(p).name || '').split(' ')[0]); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; };
const checkNote = x => {
  const on = niceDate(x.date), at = p => esc(town1(p)), ride = l => l.mode === 'Flight' ? 'flight' : l.mode === 'Car' ? 'drive' : l.mode === 'Hike' ? 'hike' : l.mode.toLowerCase();
  if (x.kind === 'return') return { t: `No way back from ${at(x.from)}`, s: `${on}. The next ${ride(x.leg)} starts in ${at(x.to)}.`, b: '+ Add the way back' };
  if (x.kind === 'break') return { t: `Went on from ${at(x.from)}?`, s: `The ${ride(x.leg)} on ${on} still starts in ${at(x.to)}. Tap to keep ${esc(firstNames(x.who))} in ${at(x.from)} until then and leave from there, or add the way to ${at(x.to)}.`, b: `Stayed in ${at(x.from)}`, b2: '+ Add a way' };
  if (x.kind === 'night') return { t: `Slept in ${at(x.to)}, but the trip had got to ${at(x.from)}`, s: `Night of ${on}`, b: 'Change the night' };
  if (x.kind === 'blank') return { t: `${x.nights} night${x.nights === 1 ? '' : 's'} in ${at(x.from)} not logged for ${esc(firstNames(x.who))}`, s: `From ${on}. Until then the app puts ${x.who.length > 1 ? 'them' : esc(firstNames(x.who))} back home.`, b: `+ Add ${x.nights === 1 ? 'the night' : 'the nights'}` };
  return { t: `${esc(firstNames(x.who))} ${x.who.length > 1 ? 'are' : 'is'} also on ${esc(x.to)}`, s: `Both trips cover ${on}`, b: 'Open it' };
};
const town1 = p => String(p || '?').split(',')[0];
const checkKey = x => [x.kind, x.date, x.from, x.to].join('|');
const checkRows = (id, list) => list.map(x => { const n = checkNote(x), arg = esc(JSON.stringify([id, checkKey(x)])); return `<div class="item"><span class="icon">⚠</span><div class="grow"><div class="t">${n.t}</div><div class="s">${n.s}</div></div><div class="row wrap" style="gap:6px;justify-content:flex-end"><button class="btn small${n.b2 ? '' : ' ghost'}" data-click="fixCheck" data-arg="${arg}">${n.b}</button>${n.b2 ? `<button class="btn small ghost" data-click="fixCheck" data-arg="${esc(JSON.stringify([id, checkKey(x), 'add']))}">${n.b2}</button>` : ''}</div></div>`; }).join('');
// one gap makes several notes (the next leg starts elsewhere, and the nights there are missing or somewhere else):
// show only the gap, since fixing it fixes the rest
const checkList = id => { const all = checkTrip(id), gaps = new Set(all.filter(x => x.kind === 'break' && x.after).map(x => x.after.id)); return all.filter(x => !(['blank', 'night'].includes(x.kind) && x.after && gaps.has(x.after.id))); };
function checkCard(id) {
  const list = checkList(id); if (!list.length) return '';
  return `<div class="card list check-card"><div class="item"><div class="grow"><b>${list.length} thing${list.length === 1 ? '' : 's'} to check</b><div class="s">Fix ${list.length === 1 ? 'it' : 'these'} and the replays won't jump.</div></div></div>${checkRows(id, list)}</div>`;
}
// "Then went on from there": after leg l you stay where it got to until the next leg nx, which now leaves from
// there. The nights in between move there too, unless they're already logged somewhere else on purpose.
async function moveOn(id, l, nx) {
  const arr = isDate(l.end_date) && l.end_date > l.date ? l.end_date : l.date, old = p => samePlace(p, nx.from_place) || samePlace(p, l.from_place);
  let n = 0; if (isDate(arr) && isDate(nx.date)) while (addDays(arr, n) < nx.date) { const st = nightStay(id, addDays(arr, n)); if (st && (st.in_transit || !old(st.place))) break; n++; }
  if (!samePlace(nx.from_place, l.to_place)) await save('legs', Object.assign({ id: nx.id, trip_id: nx.trip_id, mode: nx.mode, from_place: l.to_place }, isFlight(nx) && nx.from_airport && !samePlace(apTown(nx, 'from') || nx.from_place, l.to_place) && apTown(nx, 'from') ? {} : {}));
  if (n) await setNights(id, arr, n, l.to_place, false);
}
function fixCheck(arg) {
  const [id, key, how] = JSON.parse(arg), x = checkTrip(id).find(y => checkKey(y) === key); if (!x) return refresh();
  const l = x.after;
  if (x.kind === 'break' && how !== 'add') return submit(async () => { await moveOn(id, l, x.leg); toast(`Stayed in ${town1(l.to_place)} until ${niceDate(x.leg.date)}`); refresh(); });
  if (x.kind === 'clash') return tripDetail(x.trip);
  if (x.kind === 'night') return dayNight(`${id}|${x.date}`);
  // there and back by car, bus or boat: the same way in reverse. Anything else opens the form, filled in.
  if (x.kind === 'return' && l.mode !== 'Flight' && samePlace(l.from_place, x.to)) return submit(async () => {
    await save('legs', { id: newId(), trip_id: id, mode: l.mode, date: x.date, from_place: l.to_place, to_place: x.to, miles: l.miles, miles_source: l.miles_source || null, people: (l.ownPeople || []).slice(), date_confidence: l.date_confidence || 'Exact' });
    toast(`Added the way back to ${town1(x.to)}`); refresh();
  });
  if (x.kind === 'return' || x.kind === 'break') return nextStop(id, { from: x.from, to: x.to, date: x.date, nights: 0, title: 'Fill the gap' });
  submit(async () => {
    const end = addDays(x.date, x.nights), stays = X().staysByTrip.get(id) || [];
    // someone else on the trip already has exactly these nights: add the others to them
    const theirs = stays.filter(s => s.arrive >= x.date && s.leave <= end && s.arrive < s.leave && s.people.some(p => has(l, p) && has(x.leg, p)));
    const everyone = ppl => tripWho(id).every(p => ppl.includes(p));
    if (theirs.length && sum(theirs, s => daysBetween(s.arrive, s.leave)) === x.nights) {
      await saveMany('stays', theirs.map(s => { const ppl = uniq(s.people.concat(x.who)), c = Object.assign({}, s, { people: everyone(ppl) ? [] : ppl }); delete c.created_at; return c; }));
    } else {
      // one night between two flights is a layover
      const lay = x.nights === 1 && isFlight(l) && isFlight(x.leg);
      await save('stays', { id: newId(), trip_id: id, place: x.from, arrive: x.date, leave: end, people: everyone(x.who) ? [] : x.who.slice(), confidence: l.date_confidence || 'Exact', in_transit: lay });
    }
    toast(`Added ${x.nights} night${x.nights === 1 ? '' : 's'} in ${town1(x.from)}`); refresh();
  });
}
// Before one trip plays: if the map is going to jump, say where, so it can be fixed while everyone's still talking
function playTrip(id) {
  const jumps = checkTrip(id).filter(x => ['return', 'break', 'night'].includes(x.kind));
  const go = () => { closeAll(); flyover(id); };
  if (!jumps.length) return go();
  openSheet('Before you play', () => {
    const left = checkTrip(id).filter(x => ['return', 'break', 'night'].includes(x.kind));
    return `<button class="btn gold" style="width:100%;margin-bottom:12px" data-click="playNow" data-arg="${esc(id)}">▶ Play ${left.length ? 'anyway' : 'it'}</button>
      ${left.length ? `<p class="small muted">The map will jump ${left.length === 1 ? 'once' : `${left.length} times`} on this trip.</p><div class="card list">${checkRows(id, left)}</div>` : '<p class="small muted">All fixed. The route connects from start to finish.</p>'}`;
  });
}
// 🗑 on a route stop: delete its nights right there, no form first (Nate: "all i want to do is delete the location
// night outside of the trip dates"). When it was the first or last thing in the trip, the trip's dates follow.
function deleteStop(arg) {
  const i = arg.lastIndexOf('|'), id = arg.slice(0, i), sid = arg.slice(i + 1), st = D().stays.find(s => s.id === sid); if (!st) return refresh();
  const n = daysBetween(st.arrive, st.leave);
  if (!confirm(`Delete ${n === 1 ? 'the night' : `the ${n} nights`} in ${town1(st.place)} from ${niceDate(st.arrive)}?`)) return;
  submit(async () => {
    const t = X().trip[id], legs = (X().legsByTrip.get(id) || []), rest = (X().staysByTrip.get(id) || []).filter(s => s.id !== sid);
    const ds = legs.flatMap(l => [l.date, l.end_date]).concat(rest.flatMap(s => [s.arrive, s.leave]), (X().summitsByTrip.get(id) || []).map(x => x.date)).filter(isDate).sort();
    await remove('stays', sid);
    if (t && ds.length) {
      const rec = Object.assign({}, t); delete rec.created_at;
      if (st.arrive <= ds[0] && isDate(t.start_date) && t.start_date < ds[0]) rec.start_date = ds[0];
      if (st.leave >= ds[ds.length - 1] && isDate(t.end_date) && t.end_date > ds[ds.length - 1]) rec.end_date = ds[ds.length - 1];
      if (rec.start_date !== t.start_date || rec.end_date !== t.end_date) { await save('trips', rec); toast(`Deleted. The trip now runs ${niceDate(rec.start_date)} – ${niceDate(rec.end_date)}`); return refresh(); }
    }
    toast('Deleted'); refresh();
  });
}
function routeHtml(id) {
  const { stops, undated, last } = tripStops(id), nights = s => s ? daysBetween(s.arrive, s.leave) : 0;
  const row = x => {
    if (x.kind === 'start') return x.place ? `<div class="stop start"><span class="dot">●</span><div class="grow"><b>${esc(x.place)}</b><div class="s">Start${x.date ? ' · ' + niceDate(x.date) : ''}</div></div></div>` : '';
    if (x.kind === 'gap' && x.join) return `<div class="stop gap"><span class="dot">🔗</span><div class="grow"><div class="s">The ${esc(x.join.mode === 'Flight' ? 'flight' : x.join.mode.toLowerCase() + ' ride')} leaves from ${esc(x.to)}, but you got to ${esc(x.from)}, nearby. Same travel day?</div></div><button class="btn small" data-click="joinLeg" data-arg="${esc(id + '|' + x.join.id + '|' + x.from)}">Join</button><button class="btn small ghost" data-click="fillGap" data-arg="${esc([id, x.from, x.to, x.date || ''].join('|'))}">+ Add</button></div>`;
    if (x.kind === 'gap') return `<div class="stop gap"><span class="dot">⚠</span><div class="grow"><div class="s">Nothing logged from ${esc(x.from)} to ${esc(x.to)}</div></div><button class="btn small ghost" data-click="fillGap" data-arg="${esc([id, x.from, x.to, x.date || ''].join('|'))}">+ Add</button></div>`;
    return hopRow(x) + stopRow(x);
  };
  const hopRow = x => {
    const l = x.leg; return `${l ? `<div class="hop"><span class="dot">${legIcon(l)}</span><div class="grow tap" data-click="editLeg" data-arg="${esc(l.id)}"><span class="small">${esc(l.mode === 'Flight' && l.from_airport ? `${l.from_airport} → ${l.to_airport || String(l.to_place || '?').split(',')[0]}` : l.mode)}${l.flight_no ? ' ' + esc(l.flight_no) : ''} · ${l.miles ? fmt(l.miles) + ' mi' : 'no miles'}${l.date_confidence && l.date_confidence !== 'Exact' ? ' · ' + esc(l.date_confidence.toLowerCase()) : ''}</span></div>
        ${x.sameDay ? `<button class="icon small" title="Earlier" data-click="moveLeg" data-arg="${esc(l.id)}|-1">↑</button>` : ''}${x.nextSameDay ? `<button class="icon small" title="Later" data-click="moveLeg" data-arg="${esc(l.id)}|1">↓</button>` : ''}</div>` : ''}`;
  };
  const stopRow = x => {
    const n = nights(x.stay); return `<div class="stop"><span class="dot">${n ? '🛏' : '○'}</span><div class="grow tap" data-click="dayNight" data-arg="${esc(id + '|' + (x.stay ? x.stay.arrive : x.date))}"><b>${esc(x.place || '?')}</b>
        <div class="s">${niceDate(x.stay ? x.stay.arrive : x.date) || 'no date'} · ${n ? `${n} night${n === 1 ? '' : 's'}` : 'passed through'}${x.stay && x.stay.in_transit ? ' · layover' : ''}${x.stay && x.stay.confidence && x.stay.confidence !== 'Exact' ? ' · ' + esc(x.stay.confidence.toLowerCase()) : ''}</div></div>${faces(((x.stay || x.leg || {}).ownPeople || []).filter(p => p !== S.focus), 20, 3)}${x.stay ? `<button class="icon small" title="Delete ${n === 1 ? 'this night' : 'these nights'}" data-click="deleteStop" data-arg="${esc(id + '|' + x.stay.id)}">🗑</button>` : ''}</div>`;
  };
  // each travel day gets its own box: every leg and connection to the next place, with the place you stayed after it
  const tds = travelDays(X().legsByTrip.get(id) || []), tdOf = new Map(); tds.forEach(t => t.legs.forEach(l => tdOf.set(l.id, t)));
  let html = '', open = null;
  const close = () => { if (open) { html += '</div>'; open = null; } };
  // between every two places: add a place there. It goes in on the day you left the one above, so no dates to know.
  const ins = i => { const nx = stops[i + 1], x = stops[i]; return nx && nx.kind === 'stop' && nx.leg && x.place ? `<div class="ins"><button class="btn small ghost" data-click="insStop" data-arg="${esc(id + '|' + nx.leg.id + '|' + x.place)}">＋ Add a place here</button></div>` : ''; };
  stops.forEach((x, i) => {
    const t = x.kind === 'stop' && x.leg && tdOf.get(x.leg.id);
    if (!t) { close(); html += row(x) + ins(i); return; }
    if (open !== t) { close(); open = t; html += `<div class="td-block"><div class="td-head tap" data-click="travelDay" data-arg="${esc(t.id)}"><span>🧳 <b>Travel day</b> · ${tdWhen(t)}</span><span class="s">${rides(t.legs)}${t.layNights ? ` · ${t.layNights} layover night${t.layNights === 1 ? '' : 's'}` : ''}${t.hours ? ` · ${t.est ? '~' : ''}${fmt1(t.hours)} h` : ''} ›</span></div>`; }
    html += hopRow(x);
    // right in the box: add a flight or drive before or after this travel day's legs
    if (x.leg.id === t.legs[t.legs.length - 1].id) { close(); html += stopRow(x) + ins(i); } else html += stopRow(x) + ins(i);
  });
  close();
  const home = tripHome(id, last.date);
  return `<div class="card route">${html || '<div class="empty">No stops yet. Add the first place you went.</div>'}
    <div class="row wrap" style="gap:8px;margin-top:10px">${stops.filter(x => x.kind === 'stop').length ? `<button class="btn small" data-click="nextStop" data-arg="${esc(id)}">＋ Another place</button>` : `<button class="btn small" data-click="travelOut" data-arg="${esc(id)}">🛫 Add travel out</button>`}${home && !samePlace(last.place, home) && stops.length > 1 ? `<button class="btn small" data-click="backHome" data-arg="${esc(id)}">🏠 Add travel back</button>` : ''}</div>
    <p class="tiny muted" style="margin:8px 0 0">Tap a stop to change its nights, or a ✈︎/🚗 line to edit that flight or drive. Or <a href="#" data-click="tableTrip" data-arg="${esc(id)}">✎ edit it as a table</a>, one row per place.</p></div>
    ${undated.length ? `<div class="section"><h3>No date yet</h3></div><div class="card list">${undated.map(l => `<div class="item tap" data-click="editLeg" data-arg="${esc(l.id)}"><div class="grow"><div class="t">${legIcon(l)} ${esc(legName(l))}</div></div><span class="icon">✎</span></div>`).join('')}</div>` : ''}`;
}
// A trip goes in one travel day at a time. A travel day is everything it took to get to the next place, back to
// back: each flight, drive, train or bus, with any layover in between (a connection, or a night or two in transit).
// It starts with travel out (home to the first place), then another place as many times as it takes, then travel back.
// The nights at each place fill themselves: they run up to the next travel day once you add it.
const MIXED = 'Mixed (drove, walked, whatever worked)';
const MODES = ['Car', 'Flight', 'Train', 'Bus', 'Boat', 'Hike', 'Overland'];
const hopHtml = (h = {}) => `<div class="hop-row">
  <div class="two"><div><label>How</label><select data-k="mode">${MODES.map(m => `<option value="${m}" ${m === (h.mode || 'Car') ? 'selected' : ''}>${m === 'Overland' ? MIXED : m}</option>`).join('')}</select></div>
    <div><label>To</label><input data-k="to" list="placesList" value="${esc(h.to || '')}" autocomplete="off" placeholder="Town or place"><div class="tiny muted" style="margin-top:3px"><a href="#" data-click="mapPick">📍 Pick it on the map</a></div></div></div>
  <div class="two ap"><div><label>From airport</label><input data-k="from_airport" list="airportsList" value="${esc(h.from_airport || '')}" placeholder="DEN" autocomplete="off"></div><div><label>To airport</label><input data-k="to_airport" list="airportsList" value="${esc(h.to_airport || '')}" placeholder="LHR" autocomplete="off"></div><div class="tiny muted aphint" style="grid-column:1/-1"></div></div>
  <label class="check"><input type="checkbox" data-k="overnight" ${h.overnight ? 'checked' : ''}> Overnight: got there the next day (red-eye, sleeper train, night bus or boat)</label>
  <div class="lay row" style="gap:8px;align-items:center"><span class="small">Did you stop here overnight?</span><select data-k="lay">${[[0, 'No'], [1, '1 night'], [2, '2 nights'], [3, '3 nights'], [4, '4 nights'], [5, '5 nights'], [6, '6 nights'], [7, '7 nights']].map(([v, t]) => `<option value="${v}" ${v === (h.lay || 0) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  <button type="button" class="btn small ghost rm" data-click="removeHop">Remove this</button></div>`;
function nextStop(id, prefill = {}) {
  const out = !!prefill.first, back = !!prefill.back;
  const { last } = tripStops(id), lastLeave = last.stay ? last.stay.leave : last.date;
  const date = back ? prefill.date || '' : prefill.date || lastLeave || (X().trip[id] || {}).start_date || S.today;
  const from = prefill.from || last.place || tripHome(id, date);
  const hops = prefill.hops || [{ mode: prefill.mode, to: prefill.to, from_airport: prefill.from_airport, to_airport: prefill.to_airport }];
  openSheet(prefill.title || 'Travel day', `${datalists()}<form id="stopF">
    <div class="two">${field({ k: 'from', label: 'Leaving from', value: from, list: 'placesList' })}${field({ k: 'date', label: back ? 'Date you came back' : 'Date you left', type: 'date', value: date || '' })}</div>
    <p class="tiny muted" style="margin:6px 0 0">${back ? 'Every flight or drive home, in order.' : 'Every flight, drive or train it took to get to the next place, in order. Each connecting flight gets its own.'}</p>
    <div id="hops">${hops.map(hopHtml).join('')}</div>
    <button type="button" class="btn small ghost" data-click="addHop" style="margin-top:8px">＋ Add another flight or drive</button>
    ${back ? '' : field({ k: 'pass', label: 'At the end', type: 'check', text: 'Just passed through, no night here', value: prefill.nights === 0 })}
    <p class="tiny muted">${back ? `You'll stay at ${esc(String(from).split(',')[0] || 'the last place')} every night up to the day you came back.` : "You'll stay at the last place until your next travel day. Coming home adds no nights."}</p>
    <div class="row wrap" style="gap:8px;margin-top:16px">${back ? '<button class="btn grow" name="go" value="done" type="submit">Save travel back</button>'
      : `<button class="btn grow ${out ? '' : 'ghost'}" name="go" value="back" type="submit">Next: travel back</button><button class="btn grow ${out ? 'ghost' : ''}" name="go" value="next" type="submit">Next: another place</button><button class="btn ghost grow" name="go" value="done" type="submit">Just save</button>`}</div></form>`, body => {
    const f = body.querySelector('#stopF'), g = n => f.querySelector(`[name="${n}"]`), box = body.querySelector('#hops');
    let go = out ? 'back' : back ? 'done' : 'next';
    f.querySelectorAll('button[name=go]').forEach(b => b.addEventListener('click', () => { go = b.value; }));
    const llOf = v => X().ll[v] || (pickedPlace(v) || {}).ll;
    const sync = () => {
      const rows = [...box.querySelectorAll('.hop-row')];
      rows.forEach((r, i) => {
        const q = k => r.querySelector(`[data-k="${k}"]`), prev = i ? rows[i - 1].querySelector('[data-k="to"]').value : g('from').value;
        const a = llOf(prev), b = llOf(q('to').value);
        const atSea = v => { const c = X().place[v] || picked[v]; return !!c && !c.country && !!c.latlong; };
        if (!r.dataset.picked && a && b) q('mode').value = atSea(prev) || atSea(q('to').value) ? 'Boat' : hav(a, b) > 500 ? 'Flight' : 'Car';
        const fl = q('mode').value === 'Flight';
        r.querySelector('.ap').style.display = fl ? '' : 'none';
        r.querySelector('.aphint').textContent = fl ? airportHint(q('from_airport').value, q('to_airport').value) : '';
        r.querySelector('.lay').style.display = i < rows.length - 1 ? '' : 'none';
        r.querySelector('.rm').style.display = rows.length > 1 ? '' : 'none';
      });
    };
    box.addEventListener('change', e => { if (e.target.dataset.k === 'mode') e.target.closest('.hop-row').dataset.picked = '1'; sync(); });
    box.addEventListener('input', e => { if (/airport/.test(e.target.dataset.k || '')) sync(); });
    g('from').addEventListener('change', sync);
    if (prefill.mode || prefill.hops) box.querySelectorAll('.hop-row').forEach(r => r.dataset.picked = '1');
    // a new leg carries on from the last one: same way of travelling, from the airport it landed at
    f.addHop = () => {
      const rows = box.querySelectorAll('.hop-row'), lr = rows[rows.length - 1], q = k => lr ? lr.querySelector(`[data-k="${k}"]`).value : '';
      box.insertAdjacentHTML('beforeend', hopHtml({ mode: q('mode') || 'Car', from_airport: q('mode') === 'Flight' ? q('to_airport') : '' }));
      const nr = box.lastElementChild; nr.dataset.picked = '1'; sync(); nr.querySelector('[data-k="to"]').focus();
    };
    f.removeHop = el => { el.closest('.hop-row').remove(); sync(); };
    sync();
    f.onsubmit = e => { e.preventDefault(); if (e.submitter && e.submitter.value) go = e.submitter.value; submit(async () => {
      const r = readForm(f);
      if (!r.from) throw new Error('Where did you leave from? Type a town, or pick it on the map.');
      if (!r.date) throw new Error(back ? 'Pick the date you came back.' : 'Pick the date you left.');
      if (back && prefill.after && r.date < prefill.after) throw new Error(`That's before you got there (${niceDate(prefill.after)}).`);
      const start = await placeFor(r.from);
      if (!start || !X().place[start]) throw new Error(`Couldn't find "${r.from}". Pick it from the list or on the map.`);
      // check every leg before saving any of them
      const legsIn = [];
      for (const row of box.querySelectorAll('.hop-row')) {
        const q = k => row.querySelector(`[data-k="${k}"]`), v = q('to').value.trim();
        if (!v) throw new Error(legsIn.length ? `Where did leg ${legsIn.length + 1} go? Fill it in or remove it.` : 'Where did you go?');
        const to = await placeFor(v);
        if (!to || !X().place[to]) throw new Error(`Couldn't find "${v}". Pick it from the list or on the map.`);
        const mode = q('mode').value;
        legsIn.push({ mode, to, overnight: q('overnight').checked, lay: Number(q('lay').value) || 0, fa: mode === 'Flight' ? airportCode(q('from_airport').value) : null, ta: mode === 'Flight' ? airportCode(q('to_airport').value) : null });
      }
      const home = tripHome(id, r.date);
      // the last place you stayed now runs right up to this travel day (or stops there, if you left earlier)
      const ls = tripStops(id).last.stay;
      // out and back to the same place on one trip (a boat out to sea and back, a day trip): the stay there is left as it is
      const roundTrip = legsIn.length > 1 && samePlace(legsIn[legsIn.length - 1].to, start) && !samePlace(start, home);
      if (ls && !roundTrip && samePlace(ls.place, start) && !samePlace(start, home)) {
        if (ls.leave < r.date) await setNights(id, ls.leave, daysBetween(ls.leave, r.date), ls.place, !!ls.in_transit);
        else if (ls.leave > r.date) { const a = ls.arrive > r.date ? ls.arrive : r.date; await setNights(id, a, daysBetween(a, ls.leave), null, false); }
      }
      let d = r.date, cur = start, arr = d;
      for (const [i, h] of legsIn.entries()) {
        for (const [c, pl] of [[h.fa, cur], [h.ta, h.to]]) if (c && !X().airport[c]) await save('airports', { code: c, name: c, place: pl, latlong: (X().place[pl] || {}).latlong || null });
        const ap = c => c && X().airport[c] && parseLL(X().airport[c].latlong), A = ap(h.fa) || X().ll[cur], B = ap(h.ta) || X().ll[h.to];
        // another leg on the same day goes after the ones already there
        const sameDay = orderLegs((X().legsByTrip.get(id) || []).filter(l => l.date === d)), seq = sameDay.length ? sameDay.length + 1 : null;
        arr = h.overnight ? addDays(d, 1) : d;
        const leg = { id: newId(), trip_id: id, mode: h.mode, date: d, ...(h.overnight ? { end_date: arr } : {}), from_place: cur, to_place: h.to, from_airport: h.fa, to_airport: h.ta, people: [], date_confidence: 'Exact',
          miles: A && B ? Math.round(hav(A, B) * (h.mode === 'Flight' ? 1 : 1.25)) : null, ...(S.dbVersion >= 18 ? { miles_source: 'estimate' } : {}), ...(seq && S.dbVersion >= 20 ? { seq } : {}) };
        if (seq && S.dbVersion >= 20) await saveMany('legs', sameDay.map((x, k) => ({ id: x.id, trip_id: x.trip_id, mode: x.mode, seq: k + 1 })));
        await save('legs', leg);
        await overnightNight(leg);
        // a long layover is nights in transit at the connection
        if (i < legsIn.length - 1 && h.lay) { await setNights(id, arr, h.lay, h.to, true); arr = addDays(arr, h.lay); }
        d = arr; cur = h.to;
      }
      const to = cur, backHome = samePlace(to, home);
      // nights at the new place: up to the next travel day already in the trip. Only "Just save" stretches them to
      // the trip's end; otherwise one night stands in until the next travel day fills in the rest.
      const n = r.pass || backHome || roundTrip ? 0 : nightsUntilNext(id, arr, to, go === 'done');
      if (n) await setNights(id, arr, n, to, false);
      toast(n ? `Added ${to.split(',')[0]}, ${n} night${n === 1 ? '' : 's'}` : `Added ${to.split(',')[0]}`); closeSheet(); refresh();
      if (go === 'next' && !backHome) nextStop(id, { from: to, date: n ? addDays(arr, n) : arr, title: 'Next place' });
      if (go === 'back' && !backHome) travelBack(id);
    }); };
  });
}
// travel out: from home to the trip's destination, on its start date
function travelOut(id) {
  const t = X().trip[id] || {};
  nextStop(id, { from: tripHome(id, t.start_date || S.today), date: t.start_date || null, to: t.place || '', first: true, title: 'Travel out' });
}
// travel back home from wherever the trip got to. Coming back from where you flew out to, it's the way out reversed,
// connections and all (DEN → ORD → LHR comes back LHR → ORD → DEN). It's on the trip's end date when it has one.
function travelBack(id) {
  const { stops, last } = tripStops(id), t = X().trip[id] || {}, after = last.date || null;
  const end = t.end_date && (!after || t.end_date >= after) ? t.end_date : '';
  const outLegs = []; for (const x of stops.slice(1)) { if (x.kind !== 'stop' || !x.leg) break; outLegs.push(x.leg); if (x.stay && !x.stay.in_transit) break; }
  const home = tripHome(id, after || end), firstPlace = (outLegs[outLegs.length - 1] || {}).to_place;
  const hops = outLegs.length && samePlace(firstPlace, last.place) && samePlace(outLegs[0].from_place, home)
    ? outLegs.slice().reverse().map(l => ({ mode: l.mode, to: l.from_place, from_airport: l.to_airport || '', to_airport: l.from_airport || '' }))
    : [{ mode: (outLegs[0] || {}).mode || 'Car', to: home }];
  hops[hops.length - 1].to = home;
  nextStop(id, { back: true, title: 'Travel back', from: last.place, date: end, after, nights: 0, hops });
}
// reorder flights and drives on the same day (the order is kept, so the app never has to guess it)
async function moveLeg(arg) {
  const [lid, dir] = arg.split('|'), l = D().legs.find(x => x.id === lid); if (!l) return;
  const day = orderLegs((X().legsByTrip.get(l.trip_id) || []).filter(x => x.date === l.date)), i = day.indexOf(l), j = i + Number(dir);
  if (j < 0 || j >= day.length) return;
  [day[i], day[j]] = [day[j], day[i]];
  await saveMany('legs', day.map((x, k) => ({ id: x.id, trip_id: x.trip_id, mode: x.mode, seq: k + 1 })));
  refresh();
}
// ------------------------------------------------------------------ forms
function field(f) {
  const v = f.value == null ? '' : f.value, id = 'f_' + f.k.replace(/\W/g, '_');
  let input;
  if (f.type === 'select') input = `<select id="${id}" name="${esc(f.k)}">${f.options.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}" name="${esc(f.k)}" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
  else if (f.type === 'check') input = `<label class="check"><input type="checkbox" id="${id}" name="${esc(f.k)}" ${v === true ? 'checked' : ''}> ${esc(f.text || '')}</label>`;
  else input = `<input id="${id}" name="${esc(f.k)}" type="${f.type || 'text'}" value="${esc(v)}" ${f.list ? `list="${f.list}"` : ''} placeholder="${esc(f.ph || '')}" autocomplete="off">`;
  // every place box offers the map, even when its hint says something else
  const hint = f.list === 'placesList' && !String(f.hint || '').includes('mapPick') ? [f.hint, '<a href="#" data-click="mapPick">📍 Pick it on the map</a>'].filter(Boolean).join(' ') : f.hint;
  return `<div><label for="${id}">${esc(f.label)}</label>${input}${hint ? `<div class="tiny muted" style="margin-top:3px">${hint}</div>` : ''}</div>`;
}
function readForm(root) {
  const out = {};
  root.querySelectorAll('[name]').forEach(el => {
    if (el.closest('[data-skip]') || el.name === 'people') return;
    out[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value.trim() || null;
  });
  const pp = root.querySelectorAll('input[name=people]');
  if (pp.length) out.people = [...pp].filter(i => i.checked).map(i => i.value);
  return out;
}
// tap faces to say who was there; type a new name to add someone
const isGroup = id => P0(id).kind === 'group';
const membersOf = id => (P0(id).members || []).filter(m => X().person[m]);
// for filling in who came: only a known birthday leaves someone off
const bornBy = (id, d) => !isDate(d) || !isDate(P0(id).birthday) || P0(id).birthday <= d;
const pickChip = (id, on) => `<label>${avatar(id, 24)}<input type="checkbox" name="people" value="${esc(id)}" ${on ? 'checked' : ''}>${esc(P0(id).name)}</label>`;
function peoplePicker(selected = []) {
  const ids = uniq(selected.concat(X().family.map(p => p.id)).concat(companions(S.focus).map(c => c.id))).filter(id => !isGroup(id)).slice(0, Math.max(16, selected.length));
  // groups: tapping one ticks everyone in it (each still counts as themselves), and tags the group too
  const groups = uniq(selected.filter(isGroup).concat(D().people.filter(p => p.kind === 'group' && (p.members || []).length).map(p => p.id)));
  return `<label>Who was there</label>${groups.length ? `<div class="pick groups" id="groupPick">${groups.map(id => `<label title="${esc(membersOf(id).map(m => P0(m).name).join(', '))}"><span class="av" style="width:24px;height:24px;font-size:12px">👥</span><input type="checkbox" name="people" value="${esc(id)}" data-group="${esc(id)}" ${selected.includes(id) ? 'checked' : ''}>${esc(P0(id).name)}</label>`).join('')}</div>` : ''}
    <div class="pick" id="peoplePick">${ids.map(id => pickChip(id, selected.includes(id))).join('')}</div>
    <div class="row" style="margin-top:6px" data-skip><input id="newPersonName" placeholder="Add someone else…" list="peopleList"><button type="button" class="btn small ghost" data-click="addPickPerson">Add</button></div>`;
}
async function addPickPerson() {
  const inp = $('#newPersonName'), name = inp.value.trim(); if (!name) return;
  let p = D().people.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!p) p = await save('people', { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '-' + newId().slice(0, 3), name, kind: 'person' });
  if (p.kind === 'group') { const g = $(`#groupPick input[value="${CSS.escape(p.id)}"]`); if (g) { g.checked = true; tickGroup(g); inp.value = ''; return; } }
  if (!$(`#peoplePick input[value="${CSS.escape(p.id)}"]`)) $('#peoplePick').insertAdjacentHTML('beforeend', `<label>${avatar(p, 24)}<input type="checkbox" name="people" value="${esc(p.id)}" checked>${esc(p.name)}</label>`);
  else $(`#peoplePick input[value="${CSS.escape(p.id)}"]`).checked = true;
  inp.value = ''; hydrateImages($('#peoplePick'));
}
// a group chip was tapped: tick or untick its members along with it (adding faces that aren't shown yet)
function tickGroup(el) {
  const box = el.closest('form') || document;
  const otherOn = new Set([...box.querySelectorAll('[data-group]:checked')].filter(g => g !== el).flatMap(g => membersOf(g.value)));
  // the date on this form (trip start, flight or drive day, first night); anyone born after it gets left off
  const d = ((box.querySelector && box.querySelector('[name=start_date],[name=date],[name=arrive]')) || {}).value;
  const later = el.checked ? membersOf(el.value).filter(m => !bornBy(m, d)) : [];
  if (later.length) toast(`Left off ${later.map(m => P0(m).name).join(', ')}: not born yet on ${niceDate(d)}.`);
  membersOf(el.value).filter(m => !later.includes(m)).forEach(m => {
    let cb = box.querySelector(`#peoplePick input[value="${CSS.escape(m)}"]`);
    if (!cb && el.checked) { box.querySelector('#peoplePick').insertAdjacentHTML('beforeend', pickChip(m, true)); cb = box.querySelector(`#peoplePick input[value="${CSS.escape(m)}"]`); hydrateImages(box.querySelector('#peoplePick')); }
    if (cb && (el.checked || (!otherOn.has(m) && m !== S.focus))) cb.checked = el.checked; // unticking a group never unticks you
  });
}
function datalists() {
  return `<datalist id="placesList">${D().places.map(p => `<option value="${esc(p.place)}">`).join('')}</datalist>
    <datalist id="airportsList">${D().airports.map(a => `<option value="${esc(a.code)}">${esc(a.name)}</option>`).join('')}</datalist>
    <datalist id="peopleList">${D().people.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`;
}
function tripOptions(blank = true) {
  // picking a trip for something (blank allowed) lists only trips you may change; the map's filter lists them all
  const sorted = D().trips.filter(t => !blank || mayTrip(t.id)).sort((a, b) => String(b.start_date || '') < String(a.start_date || '') ? -1 : 1);
  return (blank ? [['', '— none —']] : []).concat(sorted.map(t => [t.id, `${t.name} (${yearOfTrip(t) || '?'})`]));
}
// Type any town or spot: one of your places is used if it matches, otherwise it's looked up on the map
// (OpenStreetMap's free search) and added to your places for you. Returns the place's name.
async function placeFor(name) {
  name = String(name || '').trim(); if (!name) return name;
  if (X().place[name]) return name;
  if (picked[name]) return saveCand(picked[name]);
  const link = parseMapsLink(name);
  if (link) {
    const { options, find } = await fromLink(link);
    if (options) return options[0].cand ? saveCand(options[0].cand) : options[0].value;
    name = find;
  }
  if (SEA.test(name) && !D().places.some(p => p.place.toLowerCase() === name.toLowerCase()))
    throw new Error(`Out at sea? Type "${name}" again and pick 🌊 Out at sea from the list, then tap the water on the map.`);
  const parts = name.split(',').map(x => x.trim()).filter(Boolean), first = parts[0], qual = parts.slice(1).join(', ').toLowerCase();
  // one of your places, typed in full, or just its town ("Vail" for "Vail, Colorado"), unless the name is a country on its own
  const lc = name.toLowerCase(), mine = D().places.find(p => p.place.toLowerCase() === lc) || (!qual && knownCountry(first) ? null : D().places.find(p => p.place.toLowerCase().startsWith(lc + ',')));
  if (mine) return mine.place;
  const search = async extra => { try { const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=en${extra}`); return r.ok ? await r.json() : []; } catch (e) { return null; } };
  const known = c => knownCountry(c);
  // a country's name on its own (Grenada, Caribbean): the country itself, not a town somewhere else with that name
  const asCountry = known(first) && !qual ? known(first) : null;
  if (asCountry) {
    if (X().place[asCountry]) return asCountry;
    const j = await search(`&featureType=country&q=${encodeURIComponent(first)}`);
    if (j === null) throw new Error(`Couldn't look up "${name}" (are you offline?). Try again, or add it with + New place.`);
    const hit = (j || []).find(h => known(addressToPlace(h.address || {}).country) === asCountry);
    if (hit) { await save('places', { place: asCountry, city: null, state: null, country: asCountry, latlong: `${(+hit.lat).toFixed(5)}, ${(+hit.lon).toFixed(5)}` }); toast(`Added ${asCountry} to your places`); return asCountry; }
  }
  const [a1, a2] = await Promise.all([search(`&featureType=settlement&q=${encodeURIComponent(name)}`), search(`&q=${encodeURIComponent(name)}`)]);
  if (a1 === null && a2 === null) throw new Error(`Couldn't look up "${name}" (are you offline?). Try again, or add it with + New place.`);
  // every match that's a place in one of your countries, named the way your places are (Town, State / Town, Country)
  const cands = candsFrom((a1 || []).concat(a2 || []), first);
  // nothing by that spelling: ask the search that forgives typos, and always check with you before using its answer
  if (!cands.length) {
    const close = candsFrom(await photonSearch(name) || [], first), pick = close.length ? await pickPlace(name, close.slice(0, 6)) : null;
    if (pick) return saveCand(pick);
    throw new Error(`Couldn't find "${name}" in your countries. Try adding the state or country, like "Vail, Colorado", paste its Google Maps link, or use + New place.`);
  }
  // what you typed after the comma narrows it down (", Spain" or ", Mississippi")
  const qc = known(QUAL_ALIAS[qual] || qual), carib = /^(the )?caribbean|west indies$/.test(qual);
  const narrowed = qual ? cands.filter(c => c.label.toLowerCase().includes(qual) || [c.country, c.state].some(x => String(x || '').toLowerCase() === qual)
    || (qc && c.country === qc) || (carib && CARIBBEAN.includes(c.country))) : cands;
  const list = narrowed.length ? narrowed : cands;
  // nothing matched the words after the comma ("Caribbean"), but the name is a country: that's the one
  const ctry = !narrowed.length && known(first) ? cands.find(c => !c.city && c.country === known(first)) : null;
  const pick = ctry || (list.length === 1 ? list[0] : await pickPlace(name, list.slice(0, 6)));
  if (!pick) throw new Error(`Pick which "${first}" you meant, or add it with + New place.`);
  return saveCand(pick);
}
// one map-search hit, named the way your places are (Town, State / Town, Country); null if its country isn't on your list
function hitToCand(hit, first) {
  const g = addressToPlace(hit.address || {}), country = knownCountry(g.country); if (!country) return null;
  const latlong = `${(+hit.lat).toFixed(5)}, ${(+hit.lon).toFixed(5)}`;
  if (hit.addresstype === 'state' && country === 'United States' && g.state) return { hit, place: g.state, city: null, state: g.state, country, parent: null, label: hit.display_name, latlong };
  const town = ['city', 'town', 'village', 'hamlet', 'suburb', 'municipality'].includes(hit.addresstype);
  const city = hit.addresstype === 'country' ? null : town ? (g.city || hit.name) : (hit.name || g.city || first);
  const state = country === 'United States' ? g.state : null;
  const place = city ? [city, state || (country === 'United States' ? '' : country)].filter(Boolean).join(', ') : country;
  const parent = !town && g.city && city !== g.city ? [g.city, state || (country === 'United States' ? '' : country)].filter(Boolean).join(', ') : null;
  return { hit, place, city, state, country, parent, label: hit.display_name, latlong };
}
function candsFrom(hits, first) {
  const seen = new Set(), out = [];
  hits.forEach(h => { const c = hitToCand(h, first); if (!c || seen.has(c.place)) return; seen.add(c.place); out.push(c); });
  return out;
}
async function saveCand(c) {
  if (X().place[c.place]) return c.place;
  const rec = { place: c.place, city: c.city, state: c.state, country: c.country, latlong: c.latlong };
  if (c.parent && S.dbVersion >= 19 && X().place[c.parent]) Object.assign(rec, { parent: c.parent, kind: 'spot' });
  await save('places', rec);
  toast(`Added ${c.place} to your places`);
  return c.place;
}
// more than one place has that name: ask which, over whatever form is open
function pickPlace(name, list) {
  return new Promise(res => {
    const box = document.createElement('div'); box.className = 'pick-place';
    box.innerHTML = `<div class="card"><b>Which ${esc(name.split(',')[0])}?</b><div class="list" style="margin-top:8px">${list.map((c, i) => `<div class="item tap" data-i="${i}"><div class="grow"><div class="t">${esc(c.place)}</div><div class="s">${esc(c.label)}</div></div>›</div>`).join('')}</div><button class="btn small ghost" data-i="-1" style="margin-top:8px">None of these</button></div>`;
    box.onclick = e => { const t = e.target.closest('[data-i]'); if (!t && e.target !== box) return; box.remove(); res(t ? list[+t.dataset.i] || null : null); };
    document.body.appendChild(box);
  });
}
const placeHint = 'Start typing and pick from the list, paste a Google Maps link, or <a href="#" data-click="mapPick">📍 tap it on a map</a>.';
// ------------------------------------------------------------------ place boxes
// Every place box suggests as you type: your own places first, then matches from Photon, OpenStreetMap's as-you-type
// search (it forgives typos and half names). Nominatim, its exact lookup, doesn't allow as-you-type use, so it only
// runs when you save or press Find. Pasting a Google Maps link or coordinates fills in the place and its exact spot.
// "📍 Pick it on the map" lets you tap the exact spot. A new place is only added when the form is saved.
const picked = {}; // name → a place picked from the map search or the map, saved by placeFor
const pickedPlace = name => picked[name] && { ll: parseLL(picked[name].latlong) };
const nomCache = new Map();
async function nomSearch(q) {
  if (nomCache.has(q)) return nomCache.get(q);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&accept-language=en&q=${encodeURIComponent(q)}`);
    const j = r.ok ? await r.json() : []; nomCache.set(q, j); return j;
  } catch (e) { return null; }
}
const photonCache = new Map();
async function photonSearch(q, near) {
  const key = photonUrl(q, near); if (photonCache.has(key)) return photonCache.get(key);
  try {
    const r = await fetch(key); if (!r.ok) return null;
    const hits = ((await r.json()).features || []).map(photonHit).filter(Boolean); photonCache.set(key, hits); return hits;
  } catch (e) { return null; }
}
// what's at a spot, named the way your places are; null when the lookup didn't answer, no country when it's not on your list
async function whatsAt(lat, lon) {
  let j; try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=17&accept-language=en&lat=${lat}&lon=${lon}`); j = r.ok ? await r.json() : null; } catch (e) { j = null; }
  if (!j) return null;
  const g = addressToPlace(j.address || {}), country = knownCountry(g.country) || null, state = country === 'United States' ? g.state : null, tail = state || (country === 'United States' ? '' : country);
  const named = n => [n, tail].filter(Boolean).join(', ');
  return { sea: !(j.address || {}).country, latlong: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, city: g.city || null, state, country, named, town: g.city ? named(g.city) : country, spot: j.name && j.name !== g.city ? named(j.name) : null, label: j.display_name || '' };
}
// A pasted link: the places it could mean, best first (the name Google gives it, a place of yours right there, the town),
// or { find } when it only has a name to look up
async function fromLink(link) {
  if (link.route) throw new Error('That link is a whole route. Click one place in Google Maps and paste its link.');
  if (link.short && !link.name) throw new Error("Google's short links can't be opened from here. Open it, then copy the long address from the top of the browser.");
  if (!link.ll) { if (link.name) return { find: link.name }; throw new Error("There's no place in that link. Click the place in Google Maps first, then copy the address from the top of the browser."); }
  const at = await whatsAt(...link.ll);
  if (!at) throw new Error("Couldn't look that spot up (are you offline?). Try again.");
  if (!at.country) throw new Error("That spot isn't in a country on your list.");
  const same = (a, b) => foldText(a) === foldText(b), rec = (place, parent) => ({ place, city: at.city, state: at.state, country: at.country, latlong: at.latlong, parent });
  // Google writes a town or an address as "Vail, CO" or "12 Main St, Vail, CO 81657": keep the first part. A name can have its own commas.
  const bits = link.name.split(',').map(x => x.trim()).filter(Boolean), rest = foldText(bits.slice(1).join(' '));
  const isAddr = rest && [at.city, at.state, at.country].some(x => x && rest.includes(foldText(x))) || /\b([A-Z]{2}( \d{5})?|USA|UK)$/.test(link.name);
  const name = isAddr ? bits[0] : bits.join(' '), away = p => X().ll[p] ? hav(X().ll[p], link.ll) : Infinity;
  const options = [], add = (value, note, cand) => { if (value && !options.some(o => o.value === value)) options.push({ value, note, cand: X().place[value] ? null : cand }); };
  const here = D().places.map(p => p.place).filter(p => away(p) < .15).sort((a, b) => away(a) - away(b));
  here.filter(p => !name || same(p.split(',')[0], name)).forEach(p => add(p, 'one of your places'));
  if (name && !same(name, at.city)) {
    let v = [at.country, at.state].find(x => x && same(name, x)) || at.named(name);
    // the same name somewhere else (another Holiday Inn in the state) is a different place, so this one gets its town
    if (X().place[v] && away(v) > 5 && !same(name, at.country) && !same(name, at.state)) v = at.named(`${name} (${at.city || 'another one'})`);
    add(v, X().place[v] ? 'one of your places' : 'the exact spot from Google Maps', rec(v, at.city ? at.town : null));
  }
  add(at.town, X().place[at.town] ? 'one of your places' : 'the town', rec(at.town, null));
  here.forEach(p => add(p, 'one of your places, right there'));
  if (!name && at.spot) add(at.spot, 'what the map has at that spot', rec(at.spot, at.city ? at.town : null));
  return { options };
}
function localPlaces(q, n = 6) {
  const f = foldText(q); if (!f) return [];
  return D().places.map(p => { const nm = foldText(p.place), sc = nm.startsWith(f) ? 3 : nm.split(/[ ,]+/).some(w => w.startsWith(f)) ? 2 : nm.includes(f) ? 1 : 0; return { p, sc }; })
    .filter(x => x.sc).sort((a, b) => b.sc - a.sc || a.p.place.length - b.p.place.length).slice(0, n).map(x => x.p);
}
let dropFor = null, dropTimer = 0, dropSeq = 0, dropOn = -1;
function placeDrop() {
  let d = $('#placeDrop'); if (d) return d;
  d = document.createElement('div'); d.id = 'placeDrop'; d.className = 'place-drop hidden'; document.body.appendChild(d);
  d.addEventListener('mousedown', e => e.preventDefault()); // keep the box focused while tapping a suggestion
  d.addEventListener('click', e => { const t = e.target.closest('[data-i]'); if (t) choosePlace(t.dataset.i); });
  return d;
}
function hideDrop() { const d = $('#placeDrop'); if (d) d.classList.add('hidden'); dropFor = null; dropOn = -1; }
function showDrop(inp, items, note) {
  const d = placeDrop(); dropFor = inp; dropOn = -1; d._items = items;
  d.innerHTML = items.map((it, i) => `<div class="pd-item" data-i="${i}">${it.html}</div>`).join('') + (note ? `<div class="pd-note">${esc(note)}</div>` : '') + '<div class="pd-item pd-map" data-i="map">📍 Pick it on the map</div>';
  d.classList.remove('hidden'); placeDropAt();
}
function placeDropAt() {
  const d = $('#placeDrop'); if (!d || !dropFor) return;
  if (!dropFor.isConnected) return hideDrop();
  const r = dropFor.getBoundingClientRect(), w = Math.min(Math.max(r.width, 280), innerWidth - 16);
  Object.assign(d.style, { left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px', top: r.bottom + 2 + 'px', width: w + 'px', maxHeight: Math.max(160, innerHeight - r.bottom - 12) + 'px' });
}
function choosePlace(i) {
  const inp = dropFor; if (!inp) return;
  if (i === 'map') { hideDrop(); return mapPick(null, inp); }
  const it = (placeDrop()._items || [])[+i]; if (!it) return;
  if (it.sea) { hideDrop(); return mapPick(null, inp, { sea: true }); }
  if (it.cand) picked[it.value] = it.cand;
  setPlaceValue(inp, it.value); hideDrop();
}
function setPlaceValue(inp, v) {
  inp.value = v; inp._quiet = true;
  inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
}
function placeInput(inp) {
  clearTimeout(dropTimer);
  if (inp._quiet) { inp._quiet = false; return; }
  const link = parseMapsLink(inp.value); if (link) return linkInput(inp, link);
  const q = inp.value.trim(), mine = localPlaces(q).map(p => ({ value: p.place, html: `<b>${esc(p.place)}</b><small>one of your places</small>` }));
  if (SEA.test(q)) mine.unshift({ sea: true, html: '<b>🌊 Out at sea</b><small>tap the spot on the map; it won\'t count as a country</small>' });
  const look = q.length >= 3 && !X().place[q] && !picked[q];
  showDrop(inp, mine, look ? 'Searching the map…' : '');
  if (!look) return;
  const seq = ++dropSeq;
  dropTimer = setTimeout(async () => {
    const hits = await photonSearch(q, nearLL(inp)); if (seq !== dropSeq || dropFor !== inp) return;
    const more = candsFrom(hits || [], q.split(',')[0]).filter(c => !mine.some(m => m.value === c.place)).map(c => ({ value: c.place, cand: c, html: `<b>${esc(c.place)}</b><small>${esc(c.label)}</small>` }));
    showDrop(inp, mine.concat(more.slice(0, 6)), hits === null ? "No suggestions right now. Type the whole name and it's looked up when you save." : more.length || mine.length ? '' : 'Nothing found. Paste its Google Maps link, or pick it on the map.');
  }, 450);
}
async function linkInput(inp, link) {
  const seq = ++dropSeq, was = inp.value; showDrop(inp, [], 'Reading that link…');
  try {
    const { options, find } = await fromLink(link); if (seq !== dropSeq || inp.value !== was) return;
    if (find) { inp.value = find; return placeInput(inp); }
    options.filter(o => o.cand).forEach(o => { picked[o.value] = o.cand; });
    setPlaceValue(inp, options[0].value);
    if (document.activeElement === inp) showDrop(inp, options.map(o => ({ value: o.value, html: `<b>${esc(o.value)}</b><small>${esc(o.note)}</small>` })), options.length > 1 ? 'Filled in the first one. Tap another if you meant that.' : '');
  } catch (err) { if (seq === dropSeq && dropFor === inp) showDrop(inp, [], err.message); }
}
// where to look first: the trip's other places, else home
function nearLL(inp) {
  const f = inp.form, trip = f && f.elements.trip_id && X().trip[f.elements.trip_id.value];
  return [...(f || document).querySelectorAll('input[data-place],input[list="placesList"]')].filter(i => i !== inp).map(i => X().ll[i.value] || (pickedPlace(i.value) || {}).ll).find(Boolean)
    || (trip && X().ll[trip.place]) || X().ll[homeOn(S.today)] || X().ll[homeOn(S.today, S.me && S.me.id)];
}
const isPlaceBox = el => el && el.tagName === 'INPUT' && (el.getAttribute('list') === 'placesList' || el.dataset.place);
document.addEventListener('focusin', e => {
  const inp = e.target; if (!isPlaceBox(inp)) return;
  if (!inp.dataset.place) { inp.removeAttribute('list'); inp.dataset.place = '1'; inp.addEventListener('input', () => placeInput(inp)); }
  placeInput(inp);
});
document.addEventListener('focusout', e => { if (e.target === dropFor) setTimeout(() => { if (document.activeElement !== dropFor) hideDrop(); }, 150); });
document.addEventListener('keydown', e => {
  if (!dropFor || e.target !== dropFor) return;
  const items = [...placeDrop().querySelectorAll('.pd-item')];
  if (e.key === 'Escape') { hideDrop(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); dropOn = (dropOn + (e.key === 'ArrowDown' ? 1 : items.length - 1) + (dropOn < 0 && e.key === 'ArrowUp' ? 1 : 0)) % items.length; items.forEach((x, k) => x.classList.toggle('on', k === dropOn)); return; }
  if (e.key === 'Enter' && dropOn >= 0 && items[dropOn]) { e.preventDefault(); choosePlace(items[dropOn].dataset.i); }
});
document.addEventListener('scroll', e => { if (dropFor && e.target !== placeDrop()) placeDropAt(); }, true);
addEventListener('resize', () => placeDropAt());

// Tap the map to pick a place: the town it's in is named for you, or name the exact spot (a campground, a church).
// A "Map spot (lat, long)" box (data-spot on the link) gets the same map, and the tapped spot goes straight into it.
const spotLink = '<a href="#" data-click="mapPick" data-spot="1">📍 Pick it on the map</a>';
// Open water (international waters, a cruise at sea) is in no country: tapping it makes a place with no country,
// named for the nearest of your towns ("International waters off Cancún"), so it never counts as a country.
const SEA = /^(international waters?|open (sea|ocean|water)|high seas|(out )?at sea|out to sea|the (sea|ocean))\b/i;
function seaName(ll) {
  let best = null, d = 400;
  D().places.forEach(p => { const q = X().ll[p.place]; if (!q || !p.country || p.kind === 'spot') return; const k = hav(ll, q); if (k < d) { d = k; best = p.place; } });
  return best ? `International waters off ${best.split(',')[0]}` : 'International waters';
}
function mapPick(_, el, opt = {}) {
  const spotMode = !!(el && el.dataset && el.dataset.spot);
  const inp = el && el.tagName === 'INPUT' ? el : spotMode ? (el.closest('form') || document).querySelector('input[name="latlong"]')
    : el && (el.closest('div').parentElement || document).querySelector('input[data-place],input[list="placesList"]');
  if (!inp) return;
  const near = (spotMode && parseLL(inp.value)) || X().ll[inp.value] || (pickedPlace(inp.value) || {}).ll
    || nearLL(inp);
  const box = document.createElement('div'); box.className = 'map-pick';
  box.innerHTML = `<div class="mp-card"><div class="mp-top"><input id="mpSearch" placeholder="Search, or paste a Google Maps link…" autocomplete="off"><button type="button" class="btn small" id="mpGo">Find</button><button type="button" class="icon" id="mpClose" aria-label="Close">✕</button></div>
    <div id="mpResults" class="mp-results"></div><div id="mpMap" class="mp-map"></div>
    <div class="mp-bottom"><div class="tiny muted" id="mpWhere">${opt.sea ? 'Tap the water where the boat went.' : 'Tap the map where it is.'}</div>
      <div id="mpName" style="display:none"><label for="mpNameIn">Call it</label><input id="mpNameIn" autocomplete="off"><div id="mpChips" class="mp-chips"></div>
      <button type="button" class="btn" id="mpUse" style="width:100%;margin-top:10px">Use this place</button></div></div></div>`;
  document.body.appendChild(box);
  if (spotMode) { box.querySelector('label[for="mpNameIn"]').style.display = box.querySelector('#mpNameIn').style.display = box.querySelector('#mpChips').style.display = 'none'; box.querySelector('#mpUse').textContent = 'Use this spot'; }
  const m = L.map(box.querySelector('#mpMap'), { worldCopyJump: true }).setView(near || [30, 0], near ? 10 : 2);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  setTimeout(() => m.invalidateSize(), 50);
  let pin = null, cand = null, rseq = 0;
  const close = () => { m.remove(); box.remove(); };
  box.querySelector('#mpClose').onclick = close;
  const drop = async (lat, lon, zoom, opts) => {
    if (pin) pin.setLatLng([lat, lon]); else pin = L.circleMarker([lat, lon], { radius: 10, color: '#fff', weight: 3, fillColor: '#d9480f', fillOpacity: 1 }).addTo(m);
    if (zoom) m.setView([lat, lon], Math.max(m.getZoom(), zoom));
    const seq = ++rseq; box.querySelector('#mpWhere').textContent = 'Finding what\'s there…';
    const at = await whatsAt(lat, lon); if (seq !== rseq) return;
    if (spotMode) { cand = at || { latlong: `${lat.toFixed(5)}, ${lon.toFixed(5)}` }; box.querySelector('#mpWhere').textContent = (at && at.label) || cand.latlong; box.querySelector('#mpName').style.display = ''; return; }
    if (at && at.sea) {
      // out on the water: a place with no country
      const nm = seaName([lat, lon]); cand = { sea: true, latlong: at.latlong, city: null, state: null, country: null, town: nm };
      box.querySelector('#mpWhere').textContent = 'Out at sea, not in any country. It won\'t count as a country visited.';
      box.querySelector('#mpChips').innerHTML = uniq([nm, 'International waters']).map(c => `<button type="button" class="chip" data-v="${esc(c)}">${esc(c)}${X().place[c] ? ' ✓' : ''}</button>`).join('');
      box.querySelector('#mpNameIn').value = nm; box.querySelector('#mpName').style.display = ''; return;
    }
    if (!at || !at.country) { cand = null; box.querySelector('#mpWhere').textContent = at ? 'That spot isn\'t in a country on your list.' : 'Couldn\'t look that spot up (offline?). Try again.'; box.querySelector('#mpName').style.display = 'none'; return; }
    cand = at; box.querySelector('#mpWhere').textContent = at.label || at.town;
    const mine = (opts || []).map(o => o.value), town = mine[0] || at.town, chips = uniq(mine.concat([X().place[at.town] ? at.town : null, at.town, at.spot].filter(Boolean)));
    box.querySelector('#mpChips').innerHTML = chips.map(c => `<button type="button" class="chip" data-v="${esc(c)}">${esc(c)}${X().place[c] ? ' ✓' : ''}</button>`).join('');
    box.querySelector('#mpNameIn').value = town;
    box.querySelector('#mpName').style.display = '';
  };
  m.on('click', e => drop(e.latlng.lat, e.latlng.lng));
  box.querySelector('#mpChips').onclick = e => { const b = e.target.closest('[data-v]'); if (b) box.querySelector('#mpNameIn').value = b.dataset.v; };
  const find = async () => {
    const q = box.querySelector('#mpSearch').value.trim(); if (!q) return;
    const out = box.querySelector('#mpResults'), link = parseMapsLink(q); out.innerHTML = '<div class="pd-note">Searching…</div>';
    if (link) {
      try { const { options, find: name } = await fromLink(link); out.innerHTML = ''; if (options) return drop(...link.ll, 15, options); box.querySelector('#mpSearch').value = name; return find(); }
      catch (err) { out.innerHTML = `<div class="pd-note">${esc(err.message)}</div>`; return; }
    }
    let hits = await nomSearch(q); if (!hits || !hits.length) hits = await photonSearch(q, near) || hits;
    out.innerHTML = (hits || []).slice(0, 6).map((h, i) => `<div class="pd-item" data-i="${i}"><small>${esc(h.display_name)}</small></div>`).join('') || `<div class="pd-note">${hits === null ? "Couldn't reach the map search." : 'Nothing found.'}</div>`;
    out.onclick = e => { const t = e.target.closest('[data-i]'); if (!t) return; const h = hits[+t.dataset.i]; out.innerHTML = ''; drop(+h.lat, +h.lon, h.addresstype === 'country' ? 5 : 13); };
  };
  box.querySelector('#mpGo').onclick = find;
  box.querySelector('#mpSearch').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); find(); } };
  box.querySelector('#mpUse').onclick = () => {
    if (spotMode) {
      if (!cand) return;
      fillTown(inp.form, cand); close(); inp.value = cand.latlong; inp.dispatchEvent(new Event('change', { bubbles: true })); return;
    }
    const name = box.querySelector('#mpNameIn').value.trim(); if (!cand || !name) return;
    // a place you already have is used as it is; a new name gets its own pin here, inside its town if you have that town
    if (!X().place[name]) picked[name] = { place: name, city: cand.city, state: cand.state, country: cand.country, latlong: cand.latlong, parent: name !== cand.town && !cand.sea ? cand.town : null };
    close(); setPlaceValue(inp, name); inp.focus(); hideDrop();
  };
  if (!near) box.querySelector('#mpSearch').focus();
  if (opt.sea && near) m.setView(near, 9);
}
// a new place's town, state and country fill in from the spot when they're still empty
function fillTown(f, at) {
  const set = (k, v) => { const x = f && f.querySelector(`[name="${k}"]`); if (x && v && !x.value) x.value = v; };
  set('city', at.city); set('state', at.state); if (at.country && f && f.country && [...f.country.options].some(o => o.value === at.country)) set('country', at.country);
}
// a Google Maps link pasted into a "Map spot (lat, long)" box turns into its coordinates
document.addEventListener('input', async e => {
  const inp = e.target; if (inp.name !== 'latlong') return;
  const link = parseMapsLink(inp.value); if (!link || (link.ll && parseLL(inp.value))) return;
  if (!link.ll) { toast(link.short ? "Google's short links can't be opened from here. Open it, then copy the long address from the top of the browser." : "There's no exact spot in that link. Click the place in Google Maps first.", true); return; }
  inp.value = `${link.ll[0].toFixed(5)}, ${link.ll[1].toFixed(5)}`; inp.dispatchEvent(new Event('change', { bubbles: true }));
  const at = await whatsAt(...link.ll); if (at) fillTown(inp.form, at);
});
// one save at a time: a double tap on Save used to add the same trip twice
let saving = false;
async function submit(fn) {
  if (saving) return; saving = true;
  try { await fn(); } catch (err) { toast(err.message, true); } finally { saving = false; }
}
function overlapCheck(rec) {
  const clash = D().stays.find(s => s.id !== rec.id && (s.people || []).some(p => (rec.people || []).includes(p)) && s.arrive < rec.leave && rec.arrive < s.leave);
  if (clash) throw new Error(`That overlaps the ${clash.place} stay (${niceDate(clash.arrive)} – ${niceDate(clash.leave)}). Someone can only sleep in one place a night.`);
}

const myTrip = id => !!S.me && tripPeople(id).includes(S.me.id);
function tripForm(id, prefill) {
  const t = id ? X().trip[id] : Object.assign({}, prefill || {}), isNew = !id;
  const mine = isNew || myTrip(id) || !!num(t.other_cost); // cost is only for trips of your own
  const orgs = uniq(D().trips.map(x => x.organization).filter(Boolean));
  openSheet(isNew ? 'New trip' : 'Edit trip', `${datalists()}<datalist id="orgList">${orgs.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
    <form id="tripF">${field({ k: 'name', label: 'Trip name', value: t.name, ph: 'Spring break in Morocco' })}
    ${field({ k: 'place', label: 'Where did you go?', value: t.place, list: 'placesList', hint: isNew ? `The main place this trip was to. It names the trip and sets its pin on the map. ${placeHint}` : placeHint })}
    <div class="two">${field({ k: 'start_date', label: 'Start', type: 'date', value: t.start_date })}${field({ k: 'end_date', label: 'End', type: 'date', value: t.end_date })}</div>
    ${!isNew && contentRange(id) ? '<p class="tiny muted" style="margin:3px 0 0">These follow the trip\'s flights, drives, nights and summits. Change them here and everything in the trip moves to fit, or <a href="#" data-click="slideDates" data-arg="' + esc(id) + '">↔ slide the dates on the trip</a> instead.</p>' : ''}
    <div class="two">${field({ k: 'date_confidence', label: 'How sure are you of the dates?', type: 'select', options: SURE, value: t.date_confidence || 'Exact' })}${field({ k: 'trip_type', label: 'What was it for?', type: 'select', options: [''].concat(TRIP_TYPES), value: t.trip_type })}</div>
    ${!isNew ? `${peoplePicker(tripPeople(id))}<p class="small muted" style="margin:4px 0 0">Everyone ticked here is on every flight, drive, night and summit of this trip, unless one of those says otherwise.</p>` : ''}
    ${isNew ? `${peoplePicker(t.people || [S.focus])}<p class="small muted" style="margin:4px 0 0">Only tick who actually went. A trip can be anyone's, it doesn't need ${esc(P0(S.focus).name)}.</p>
      <p class="small muted">Next you'll add your travel out (how you got there), then your travel back. The nights in between fill themselves.</p>` : ''}
    <details class="more-details"><summary class="small muted">More details (group or program${mine ? ', cost' : ''}, notes)</summary>
    ${field({ k: 'organization', label: 'Was it with a group or program?', value: t.organization, list: 'orgList' })}
    ${mine ? field({ k: 'other_cost', label: 'Roughly what did the trip cost? ($)', type: 'number', value: t.other_cost, hint: 'Leave out anything already typed on a flight or a stay.' }) : ''}
    ${field({ k: 'notes', label: 'Notes', type: 'textarea', value: t.notes })}</details>
    <button class="btn" style="width:100%;margin-top:16px">${isNew ? 'Save trip' : 'Save changes'}</button></form>`, body => {
    body.querySelector('#tripF').onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(e.target), who = rec.people || [S.focus];
      // who went lives on the trip; groups (WR Team, Family…) are the trip's labels
      rec.people = who.filter(p => !isGroup(p)); rec.groups = who.filter(isGroup);
      if (!rec.people.length) throw new Error('Tick at least one person who went.');
      rec.place = await placeFor(rec.place) || null;
      if (!rec.name) throw new Error('Give the trip a name.');
      if (rec.start_date && rec.end_date && rec.end_date < rec.start_date) throw new Error('The end is before the start.');
      if (isNew) {
        rec.id = newId();
        const legs = []; for (const r of body.querySelectorAll('#legRows .leg-row')) { const l = await legFromRow(r, rec.id, who); if (l) legs.push(l); }
        const rows = [...body.querySelectorAll('#stayRows .leg-row')].map(r => readRow(r)).filter(s => s.place);
        for (const s of rows) s.place = await placeFor(s.place);
        const stays = rows.map(s => { if (!s.arrive || !s.leave || s.leave <= s.arrive) throw new Error(`Check the dates for ${s.place}.`); const st = { id: newId(), trip_id: rec.id, place: s.place, arrive: s.arrive, leave: s.leave, cost: s.cost ? Number(s.cost) : null, people: [], confidence: 'Exact' }; overlapCheck(Object.assign({}, st, { people: rec.people })); return st; });
        legs.forEach(l => l.people = []);
        await save('trips', rec); if (legs.length) await saveMany('legs', legs); if (stays.length) await saveMany('stays', stays);
        toast('Trip saved'); closeAll(); refresh(); tripDetail(rec.id); travelOut(rec.id);
      } else {
        const before = new Set(tripPeople(id).filter(p => !isGroup(p))), now = new Set(rec.people), add = [...now].filter(p => !before.has(p)), drop = [...before].filter(p => !now.has(p));
        rec.id = id; await save('trips', rec);
        const moved = isDate(rec.start_date) && isDate(rec.end_date) ? await fitTripContent(id, rec.start_date, rec.end_date) : 0;
        // rows that follow the trip change by themselves; the few with their own list (someone left early) get the same change
        if (add.length || drop.length) for (const t of ['legs', 'stays', 'summits']) {
          const rows = ((t === 'legs' ? X().legsByTrip : t === 'stays' ? X().staysByTrip : X().summitsByTrip).get(id) || []).filter(r => (r.ownPeople || []).length);
          // whole rows: an upsert with only some columns is checked as a new row first, and a night with no place fails
          if (rows.length) await saveMany(t, rows.map(r => { const o = Object.assign({}, r, { people: uniq(r.ownPeople.filter(p => !drop.includes(p)).concat(add)) }); delete o.created_at; return o; }));
        }
        toast(moved ? `Saved. ${moved} thing${moved === 1 ? '' : 's'} in the trip moved to fit the new dates` : 'Saved'); closeSheet(); refresh();
      }
    }); };
  });
}
// New trip dates: move what's in the trip so it fits them. Each date keeps its place from the nearer end
// (things near the start move with the start, things near the end move with the end), then anything still
// outside is pulled inside. A night squeezed to nothing is removed. Returns how many things moved.
async function fitTripContent(id, a, b) {
  const r = contentRange(id); if (!r || (r[0] >= a && r[1] <= b)) return 0;
  const [oa, ob] = r, clamp = d => d < a ? a : d > b ? b : d;
  const map = d => { if (!isDate(d)) return d; const fromEnd = ob !== oa && daysBetween(d, ob) < daysBetween(oa, d); return clamp(fromEnd ? addDays(b, daysBetween(ob, d)) : addDays(a, daysBetween(oa, d))); };
  const legs = (X().legsByTrip.get(id) || []).map(l => ({ l, d: map(l.date), e: map(l.end_date) })).filter(x => x.d !== x.l.date || x.e !== x.l.end_date);
  const stays = (X().staysByTrip.get(id) || []).map(st => ({ st, ar: map(st.arrive), lv: map(st.leave) })).filter(x => x.ar !== x.st.arrive || x.lv !== x.st.leave);
  const sums = (X().summitsByTrip.get(id) || []).map(x => ({ x, d: map(x.date) })).filter(y => y.d !== y.x.date);
  const pics = (X().photosByTrip.get(id) || []).map(ph => ({ ph, d: map(ph.date) })).filter(y => y.d !== y.ph.date);
  if (legs.length) await saveMany('legs', legs.map(x => ({ id: x.l.id, trip_id: id, mode: x.l.mode, date: x.d, end_date: x.e || null })));
  const gone = stays.filter(x => x.lv <= x.ar), keep = stays.filter(x => x.lv > x.ar);
  for (const x of gone) await remove('stays', x.st.id);
  if (keep.length) await saveMany('stays', keep.map(x => ({ id: x.st.id, trip_id: id, place: x.st.place, arrive: x.ar, leave: x.lv })));
  if (sums.length) await saveMany('summits', sums.map(y => ({ id: y.x.id, trip_id: id, peak: y.x.peak, date: y.d })));
  for (const y of pics) await save('photos', { id: y.ph.id, path: y.ph.path, date: y.d });
  return legs.length + stays.length + sums.length;
}
function readRow(r) { const o = {}; r.querySelectorAll('[data-k]').forEach(el => o[el.dataset.k] = el.value.trim()); return o; }
const legRowHtml = () => `<div class="leg-row"><select data-k="mode"><option>Flight</option><option>Car</option><option>Train</option><option>Bus</option><option>Boat</option><option>Hike</option></select>
  <input type="date" data-k="date"><input data-k="from" list="airportsList" placeholder="From: airport code or place"><input data-k="to" list="airportsList" placeholder="To"><input type="number" data-k="miles" placeholder="Miles (auto)"><button type="button" class="btn small ghost" data-click="removeRow">Remove</button></div>`;
const stayRowHtml = () => `<div class="leg-row"><input data-k="place" list="placesList" placeholder="Place" style="grid-column:1/-1"><input type="date" data-k="arrive" title="First night"><input type="date" data-k="leave" title="Morning you left"><input type="number" data-k="cost" placeholder="Cost ($)"><button type="button" class="btn small ghost" data-click="removeRow">Remove</button></div>`;
// what you typed in an airport box: its code (CUN), or its name or town (Cancun, Cancún International). Returns
// { code, a } for a known airport, { code, isNew } for a code that isn't on the list yet, or { error } when it can't tell.
const foldText = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
function findAirport(text) {
  const t = String(text || '').trim(); if (!t) return { code: null };
  const up = t.toUpperCase(), ap = X().airport;
  if (ap[up]) return { code: up, a: ap[up] };
  const head = up.split(/[\s·:,()–—-]+/)[0]; if (head && head !== up && ap[head]) return { code: head, a: ap[head] };
  const q = foldText(t), hits = [];
  if (q.length >= 3) for (const a of D().airports) {
    if (!a.name || a.name === a.code) continue;
    const name = foldText(a.name), place = foldText(a.place), city = place.split(',')[0];
    const score = city === q || name === q ? 3 : name.startsWith(q) || city.startsWith(q) ? 2 : name.includes(q) || place.includes(q) ? 1 : 0;
    if (score) hits.push({ a, score });
  }
  if (hits.length) {
    const top = Math.max(...hits.map(h => h.score)), best = hits.filter(h => h.score === top);
    const pick = best.length === 1 ? best[0] : null;
    if (pick) return { code: String(pick.a.code).toUpperCase(), a: pick.a };
    return { error: `Which airport is "${t}"? ${best.slice(0, 5).map(h => `${h.a.code} (${h.a.name})`).join(', ')}${best.length > 5 ? '…' : ''}. Type its code.` };
  }
  if (/^[A-Z0-9]{3,4}$/.test(up)) return { code: up, isNew: true };
  return { error: `Couldn't find an airport called "${t}". Type its 3-letter code (like CUN).` };
}
function airportHint(...vals) {
  return vals.map(v => { const t = String(v || '').trim(); if (!t) return ''; const r = findAirport(t);
    return r.error ? (t.length >= 3 ? r.error : '') : r.isNew ? `${r.code} is new and will be added to your airports.` : r.code !== t.toUpperCase() ? `${t} → ${r.code}, ${r.a.name}` : '';
  }).filter(Boolean).join(' ');
}
const airportCode = v => { const r = findAirport(v); if (r.error) throw new Error(r.error); return r.code; };
// the airport list holds thousands of airports; an airport's town joins your places the first time you fly there
async function airportPlace(code) {
  const a = X().airport[code]; if (!a || !a.place || X().place[a.place]) return;
  const parts = a.place.split(',').map(x => x.trim()), city = parts[0], rest = parts.slice(1).join(', ');
  const country = knownCountry(rest) || (rest ? 'United States' : null);
  await save('places', { place: a.place, city, state: country === 'United States' ? rest : null, country, latlong: a.latlong || null });
}
function endpoint(v, mode) {
  const code = X().place[v] ? '' : findAirport(v).code, a = code && X().airport[code];
  if (mode === 'Flight' && a) return { code, place: a.place, ll: parseLL(a.latlong) || X().ll[a.place] };
  if (X().place[v]) return { code: '', place: v, ll: X().ll[v] };
  return null;
}
async function legFromRow(r, tripId, who) {
  const o = readRow(r); if (!o.from && !o.to) return null;
  if (!endpoint(o.from, o.mode)) o.from = await placeFor(o.from);
  if (!endpoint(o.to, o.mode)) o.to = await placeFor(o.to);
  const a = endpoint(o.from, o.mode), b = endpoint(o.to, o.mode);
  if (!a || !b) throw new Error(`${o.from} → ${o.to}: use an airport code from your list or one of your places.`);
  for (const e of [a, b]) if (e.code) await airportPlace(e.code);
  const auto = Math.round(hav(a.ll, b.ll) * (o.mode === 'Flight' ? 1 : 1.25));
  return { id: newId(), trip_id: tripId, mode: o.mode, date: o.date || null, from_place: a.place, to_place: b.place, from_airport: a.code || null, to_airport: b.code || null,
    miles: o.miles ? Number(o.miles) : auto, people: who, date_confidence: o.date ? 'Exact' : null, ...(S.dbVersion >= 18 ? { miles_source: o.miles ? 'typed' : 'estimate' } : {}) };
}

// the day a new flight, stay, story or summit starts on: today if it falls inside the trip, else the trip's first day
function tripDay(trip) { const t = X().trip[trip]; if (!t || !isDate(t.start_date)) return S.today; const end = isDate(t.end_date) ? t.end_date : t.start_date; return S.today >= t.start_date && S.today <= end ? S.today : t.start_date; }
function legForm({ id, trip, prefill, title, onSaved } = {}) {
  const l = id ? D().legs.find(x => x.id === id) : Object.assign({ mode: 'Flight', trip_id: trip || (F().current || {}).id || '', date: tripDay(trip || (F().current || {}).id), people: trip ? tripPeople(trip).filter(p => P0(p).kind !== 'group') : [S.focus] }, prefill || {});
  if (!l.people || !l.people.length) l.people = [S.focus];
  openSheet(id ? 'Edit flight or drive' : (title || 'New flight or drive'), `${datalists()}<form id="legF">
    <div class="two">${field({ k: 'mode', label: 'How', type: 'select', options: ['Flight', 'Car', 'Train', 'Bus', 'Boat', 'Hike', ['Overland', MIXED]], value: l.mode })}${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(), value: l.trip_id })}</div>
    <div id="flightBits"><button type="button" class="btn small ghost" style="margin-top:10px" data-click="scanPass">📷 Scan a boarding pass</button>
      <div class="two">${field({ k: 'from_airport', label: 'From airport', value: l.from_airport, list: 'airportsList', ph: 'DEN' })}${field({ k: 'to_airport', label: 'To airport', value: l.to_airport, list: 'airportsList', ph: 'LGW' })}</div><div class="tiny muted" id="apHint"></div></div>
    <div class="two">${field({ k: 'from_place', label: 'From place', value: l.from_place, list: 'placesList' })}${field({ k: 'to_place', label: 'To place', value: l.to_place, list: 'placesList', hint: placeHint })}</div>
    <div class="two">${field({ k: 'date', label: 'Date', type: 'date', value: l.date })}${field({ k: 'miles', label: 'Miles', type: 'number', value: l.miles, hint: '<span id="milesHint"></span>' })}</div>
    ${field({ k: 'overnight', label: '', type: 'check', text: overnightText, value: overnightLeg(l) })}
    ${id ? '' : `<div data-skip id="apDrives">${field({ k: 'drive_to', label: '', type: 'check', text: '🚗 Drove to the airport first (adds the drive from "From place")', value: false })}${field({ k: 'drive_from', label: '', type: 'check', text: '🚗 Drove from the airport after (adds the drive to "To place")', value: false })}</div>`}
    ${id ? '' : `<div data-skip id="onBits">${field({ k: 'moveon', label: '', type: 'check', text: 'Stayed there until the next travel, and left from there (moves those nights for you)', value: true })}</div>`}
    ${id ? '' : `<div data-skip>${field({ k: 'back', label: '', type: 'check', text: 'Came back the same way', value: !!l.back })}
      <div id="backBits" style="display:${l.back ? '' : 'none'}">${field({ k: 'back_date', label: 'Came back on', type: 'date', value: l.back_date || (isDate(l.date) ? addDays(l.date, 1) : '') })}
      <div class="tiny muted">Adds the ride back too, and the nights there in between.</div></div></div>`}
    ${peoplePicker(l.people)}
    <details class="more-details"><summary class="small muted">More details (name, flight number, class, cost, notes)</summary>
    <div class="two">${field({ k: 'name', label: 'Name (optional)', value: l.name, ph: id ? legName(Object.assign({}, l, { name: null })) : 'Filled in from the places' })}${field({ k: 'flight_no', label: 'Flight number', value: l.flight_no, ph: 'UA 123' })}</div>
    <div class="two">${field({ k: 'class', label: 'Class', type: 'select', options: ['', 'Economy', 'Premium', 'Business', 'First'], value: l.class })}${field({ k: 'cost', label: 'Cost ($)', type: 'number', value: l.cost })}</div>
    ${field({ k: 'date_confidence', label: 'How sure are you of the date?', type: 'select', options: SURE, value: l.date_confidence || 'Exact' })}
    ${field({ k: 'notes', label: 'Notes', type: 'textarea', value: l.notes })}</details>
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${id ? `<button type="button" class="btn danger" data-click="deleteLeg" data-arg="${esc(id)}">Delete</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#legF'), g = n => f.querySelector(`[name="${n}"]`);
    const sync = () => {
      const mode = g('mode').value, fa = findAirport(g('from_airport').value).code || '', ta = findAirport(g('to_airport').value).code || '';
      body.querySelector('#flightBits').style.display = mode === 'Flight' ? '' : 'none';
      const ad = body.querySelector('#apDrives'); if (ad) ad.style.display = mode === 'Flight' ? '' : 'none';
      if (mode === 'Flight') {
        [['from', fa], ['to', ta]].forEach(([side, c]) => { const a = X().airport[c]; if (a && !g(side + '_place').value) g(side + '_place').value = a.place || ''; });
        body.querySelector('#apHint').textContent = airportHint(g('from_airport').value, g('to_airport').value);
      }
      const ap = c => X().airport[c] && parseLL(X().airport[c].latlong);
      const a = (mode === 'Flight' && ap(fa)) || X().ll[g('from_place').value], b = (mode === 'Flight' && ap(ta)) || X().ll[g('to_place').value];
      const est = a && b ? Math.round(hav(a, b) * (mode === 'Flight' ? 1 : 1.25)) : 0;
      const kind = routeKind({ mode }), road = kind && a && b ? routeMiles(a, b, kind) : null;
      if (kind && a && b && road == null) prefetch([[{ mode }, a, b]]);
      if (road) g('miles').value = road;
      g('miles').readOnly = !!road;
      body.querySelector('#milesHint').innerHTML = road ? `${kind === 'rail' ? 'Rail' : 'Road'} miles, from the route on the map` : kind && a && b ? `Estimate for now. Swapped for ${kind === 'rail' ? 'rail' : 'road'} miles once the route is found.` : est ? `Estimate ${fmt(est)} mi · <a href="#" id="useEst">use it</a>` : '';
      const u = body.querySelector('#useEst'); if (u) u.onclick = e => { e.preventDefault(); g('miles').value = est; };
      if (est && !g('miles').value && !id) g('miles').value = est;
      roadNow = road;
    };
    let typedMiles = l.miles_source === 'typed', roadNow = null;
    g('miles').addEventListener('input', () => { typedMiles = !!g('miles').value; });
    if (!id) {
      // a new ride starts where you were that morning, until you type something else
      let autoFrom = g('from_place').value;
      const fillFrom = () => { const tid = g('trip_id').value, d = g('date').value; if (!tid || !isDate(d) || g('from_place').value !== autoFrom) return; const p = dayStart(tid, d); if (p) g('from_place').value = autoFrom = p; };
      g('date').addEventListener('change', fillFrom); g('trip_id').addEventListener('change', fillFrom);
      const bk = g('back'), bd = g('back_date');
      bk.addEventListener('change', () => { body.querySelector('#backBits').style.display = bk.checked ? '' : 'none'; body.querySelector('#onBits').style.display = bk.checked ? 'none' : ''; if (bk.checked && isDate(g('date').value) && (!bd.value || bd.value < g('date').value)) bd.value = addDays(g('date').value, 1); });
      g('date').addEventListener('change', () => { if (isDate(g('date').value) && (!bd.value || bd.value < g('date').value)) bd.value = addDays(g('date').value, 1); });
    }
    f.addEventListener('input', sync); f.addEventListener('change', sync); sync();
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f), back = !id && g('back').checked ? g('back_date').value : null, goOn = !id && !back && g('moveon').checked;
      // the leg that used to carry on from where this one leaves, before this one goes in
      const cont = goOn && rec.trip_id && isDate(rec.date) ? orderLegs((X().legsByTrip.get(rec.trip_id) || []).filter(x => isDate(x.date) && x.date >= rec.date)).find(x => samePlace(x.from_place, rec.from_place) && (x.date > rec.date || !samePlace(x.to_place, rec.from_place))) : null;
      const driveTo = !id && rec.mode === 'Flight' && g('drive_to').checked, driveFrom = !id && rec.mode === 'Flight' && g('drive_from').checked;
      if (back != null && (!isDate(rec.date) || !isDate(back) || back < rec.date)) throw new Error('Pick the day you came back (the same day or later).');
      if (rec.mode === 'Flight') { rec.from_airport = airportCode(rec.from_airport); rec.to_airport = airportCode(rec.to_airport); }
      if (S.dbVersion >= 18) rec.miles_source = typedMiles && rec.miles ? 'typed' : (l.miles_source === 'road' && num(rec.miles) === num(l.miles) ? 'road' : 'estimate');
      if (roadNow && routeKind(rec)) { rec.miles = roadNow; if (S.dbVersion >= 18) rec.miles_source = 'road'; }
      for (const side of ['from', 'to']) { const c = String(rec[side + '_airport'] || '').toUpperCase(), a = X().airport[c]; if (rec.mode === 'Flight' && a && a.place === rec[side + '_place']) await airportPlace(c); }
      rec.from_place = await placeFor(rec.from_place); rec.to_place = await placeFor(rec.to_place);
      if (!rec.from_place || !rec.to_place) throw new Error('Pick where it started and ended.');
      if (!rec.miles) { const a = X().ll[rec.from_place], b = X().ll[rec.to_place]; if (a && b) rec.miles = Math.round(hav(a, b) * (rec.mode === 'Flight' ? 1 : 1.25)); }
      if (rec.mode !== 'Flight') { rec.from_airport = null; rec.to_airport = null; }
      for (const side of ['from', 'to']) {
        const code = rec[side + '_airport'] = rec[side + '_airport'] ? rec[side + '_airport'].toUpperCase() : null;
        if (code && !X().airport[code]) await save('airports', { code, name: code, place: rec[side + '_place'], latlong: (X().place[rec[side + '_place']] || {}).latlong || null });
      }
      if (!rec.date) rec.date_confidence = null; else if (!rec.date_confidence) rec.date_confidence = 'Exact';
      // overnight: arrives the next day (a longer one you set before keeps its own end date), and that night is in transit
      const was = overnightLeg(l) && l.date === rec.date;
      rec.end_date = rec.overnight && isDate(rec.date) ? (was ? l.end_date : addDays(rec.date, 1)) : null;
      delete rec.overnight;
      // the drive to the airport and from it: the flight then runs airport town to airport town
      const town = c => (X().airport[c] || {}).place || '', drives = [];
      const car = (from, to, date) => { const a = X().ll[from], b = X().ll[to]; return { id: newId(), trip_id: rec.trip_id, mode: 'Car', date, from_place: from, to_place: to, people: rec.people, date_confidence: rec.date_confidence, miles: a && b ? Math.round(hav(a, b) * 1.25) : null, ...(S.dbVersion >= 18 ? { miles_source: 'estimate' } : {}) }; };
      if (driveTo) { const t0 = town(rec.from_airport); if (!t0) throw new Error('Pick the airport you flew from, so the drive knows where it went.'); if (!samePlace(t0, rec.from_place)) { drives.push(car(rec.from_place, t0, rec.date)); rec.from_place = t0; } }
      if (driveFrom) { const t1 = town(rec.to_airport); if (!t1) throw new Error('Pick the airport you landed at, so the drive knows where it started.'); if (!samePlace(t1, rec.to_place)) { drives.push(car(t1, rec.to_place, rec.end_date || rec.date)); rec.to_place = t1; } }
      rec.id = id || newId();
      await save('legs', rec);
      for (const d of drives) await save('legs', d);
      if (cont && cont.id !== rec.id) { const fresh = D().legs.find(x => x.id === cont.id); if (fresh) await moveOn(rec.trip_id, drives.length && driveFrom ? drives[drives.length - 1] : rec, fresh); }
      if (rec.end_date && !was) await overnightNight(Object.assign({}, l, rec));
      if (back) {
        // the same ride the other way, and the nights at the far end in between
        const ret = Object.assign({}, rec, { id: newId(), date: back, end_date: null, from_place: rec.to_place, to_place: rec.from_place, from_airport: rec.to_airport, to_airport: rec.from_airport, name: null, flight_no: null, cost: null });
        await save('legs', ret);
        for (const d of drives) await save('legs', Object.assign({}, d, { id: newId(), date: back, from_place: d.to_place, to_place: d.from_place }));
        if (rec.trip_id && back > rec.date) await setNights(rec.trip_id, rec.date, daysBetween(rec.date, back), rec.to_place, false);
      }
      if (onSaved) onSaved(rec);
      toast('Saved'); closeSheet(); refresh();
    }); };
  });
}

function stayForm({ id, trip, prefill } = {}) {
  const s = id ? D().stays.find(x => x.id === id) : Object.assign({ trip_id: trip || (F().current || {}).id || '', arrive: tripDay(trip || (F().current || {}).id), leave: addDays(tripDay(trip || (F().current || {}).id), 1), people: trip ? tripPeople(trip).filter(p => P0(p).kind !== 'group') : [S.focus] }, prefill || {});
  openSheet(id ? 'Edit stay' : 'Where you slept', `${datalists()}<form id="stayF">
    ${field({ k: 'place', label: 'Place', value: s.place, list: 'placesList', hint: placeHint })}
    <div class="two">${field({ k: 'arrive', label: 'First night', type: 'date', value: s.arrive })}${field({ k: 'leave', label: 'Morning you left', type: 'date', value: s.leave })}</div>
    ${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(), value: s.trip_id })}
    ${field({ k: 'in_transit', label: '', type: 'check', text: 'Slept on the way (plane, train or airport)', value: !!s.in_transit })}
    ${peoplePicker(s.people && s.people.length ? s.people : [S.focus])}
    <details class="more-details"><summary class="small muted">More details (how sure, cost, notes)</summary>
    <div class="two">${field({ k: 'confidence', label: 'How sure are you of the dates?', type: 'select', options: SURE, value: s.confidence || 'Exact' })}${field({ k: 'cost', label: 'Cost ($)', type: 'number', value: s.cost })}</div>
    ${field({ k: 'notes', label: 'Notes', type: 'textarea', value: s.notes })}</details>
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${id ? `<button type="button" class="btn danger" data-click="deleteStay" data-arg="${esc(id)}">Delete</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#stayF');
    f.querySelector('[name=arrive]').addEventListener('change', e => { const lv = f.querySelector('[name=leave]'); if (!lv.value || lv.value <= e.target.value) lv.value = addDays(e.target.value, 1); });
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f); rec.place = await placeFor(rec.place);
      if (!rec.place) throw new Error('Pick a place.');
      if (!rec.leave || rec.leave <= rec.arrive) throw new Error('"Morning you left" must be after the first night.');
      rec.id = id || newId(); overlapCheck(rec);
      await save('stays', rec); toast('Saved'); closeSheet(); refresh();
    }); };
  });
}

async function reverseGeocode(lat, lon) {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=en&lat=${lat}&lon=${lon}`);
  const j = await r.json(); return addressToPlace(j.address || {});
}
// the map search names some countries differently from your countries list
const COUNTRY_ALIAS = { 'United States of America': 'United States', 'USA': 'United States', 'South Korea': 'Korea, South', 'North Korea': 'Korea, North',
  'Myanmar': 'Myanmar (Burma)', 'Burma': 'Myanmar (Burma)', 'Czech Republic': 'Czechia', 'United States Virgin Islands': 'Virgin Islands (U.S.)',
  'U.S. Virgin Islands': 'Virgin Islands (U.S.)', 'US Virgin Islands': 'Virgin Islands (U.S.)', 'Bosnia and Herzegovina': 'Bosnia-Herzegovina',
  'Cabo Verde': 'Cape Verde', 'Democratic Republic of the Congo': 'Congo, Democratic Republic of', 'Republic of the Congo': 'Congo, Republic of the',
  'Congo-Brazzaville': 'Congo, Republic of the', 'Timor-Leste': 'East Timor', 'Hong Kong': 'China, Hong Kong', 'Macao': 'China, Macau', 'Macau': 'China, Macau',
  'Kiribati': 'Kiribati (Gilbert)', 'Federated States of Micronesia': 'Micronesia, Federated States', 'Micronesia': 'Micronesia, Federated States',
  'Saint Vincent and the Grenadines': 'St Vincent and Grenadines', 'Palestinian Territories': 'West Bank / Gaza', 'Palestine': 'West Bank / Gaza',
  'Holy See': 'Vatican City', 'The Bahamas': 'Bahamas', 'The Gambia': 'Gambia', 'Curaçao': 'Curacao', 'Réunion': 'Reunion', 'Ivory Coast': "Côte d'Ivoire",
  'Türkiye': 'Turkey', 'Sahrawi Arab Democratic Republic': 'Western Sahara', 'Wallis and Futuna': 'Wallis and Futuna Islands',
  'Svalbard and Jan Mayen': 'Svalbard', 'Saint Helena, Ascension and Tristan da Cunha': 'Saint Helena', 'Brunei Darussalam': 'Brunei', 'Lao PDR': 'Laos',
  'Swaziland': 'Eswatini', 'Macedonia': 'North Macedonia', 'Russian Federation': 'Russia', 'Viet Nam': 'Vietnam', 'UK': 'United Kingdom' };
// what you might type after a comma for one of those
const QUAL_ALIAS = { usvi: 'Virgin Islands (U.S.)', 'us virgin islands': 'Virgin Islands (U.S.)', 'virgin islands': 'Virgin Islands (U.S.)', bvi: 'British Virgin Islands',
  usa: 'United States', us: 'United States', uk: 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom' };
const CARIBBEAN = ['Anguilla', 'Antigua and Barbuda', 'Aruba', 'Bahamas', 'Barbados', 'Bermuda', 'British Virgin Islands', 'Cayman Islands', 'Cuba', 'Curacao', 'Dominica',
  'Dominican Republic', 'Grenada', 'Guadeloupe', 'Haiti', 'Jamaica', 'Martinique', 'Montserrat', 'Puerto Rico', 'Saint Kitts and Nevis', 'Saint Lucia', 'Sint Maarten',
  'St Vincent and Grenadines', 'Trinidad and Tobago', 'Turks and Caicos Islands', 'Virgin Islands (U.S.)'];
const normCountry = c => String(c || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/\bsaint\b/g, 'st').replace(/\bthe\b/g, '').replace(/[^a-z]/g, '');
// one of your countries, however the name was written
function knownCountry(c) {
  if (!c) return undefined; c = String(c).trim();
  const lc = (COUNTRY_ALIAS[c] || c).toLowerCase(), n = normCountry(COUNTRY_ALIAS[c] || c);
  const hit = D().countries.find(x => x.country.toLowerCase() === lc) || D().countries.find(x => normCountry(x.country) === n);
  return hit ? hit.country : undefined;
}
function addressToPlace(a) {
  let country = a.country || '';
  country = knownCountry(country) || COUNTRY_ALIAS[country] || country;
  // Puerto Rico, the US Virgin Islands, Guam and the like sometimes come back as a "state" of the United States: they count as their own place
  const terr = country === 'United States' && a.state && knownCountry(a.state);
  if (terr && terr !== 'United States') country = terr;
  return { city: a.city || a.town || a.village || a.municipality || a.county || '', state: country === 'United States' ? (a.state || '') : '', country };
}
function placeForm({ id, prefill, after: then } = {}) {
  const p = id ? X().place[id] : Object.assign({}, prefill || {});
  const countries = D().countries.map(c => c.country).sort();
  openSheet(id ? 'Edit place' : 'New place', `${datalists()}<form id="placeF">
    <div class="two">${field({ k: 'city', label: 'City or town', value: p.city })}${field({ k: 'state', label: 'US state', value: p.state })}</div>
    ${field({ k: 'country', label: 'Country', type: 'select', options: [['', '— none (out at sea) —']].concat(countries), value: p.country || '' })}
    ${field({ k: 'latlong', label: 'Map spot (lat, long)', value: p.latlong, ph: '38.83, -104.82, or a Google Maps link', hint: `${spotLink} · <a href="#" id="useHere">Use where I am now</a>` })}
    ${field({ k: 'parent', label: 'Inside a town? (optional)', value: p.parent, list: 'placesList', ph: 'For a spot like a church or a house: its town', hint: 'A spot keeps its own pin; its nights and stats count for the town.' })}
    ${id ? '' : field({ k: 'place', label: 'Name (optional)', value: p.place, ph: 'Leave blank for "City, State" or "City, Country"' })}
    <button class="btn" style="width:100%;margin-top:16px">Save place</button></form>
    ${id ? `<div class="card" style="margin-top:14px"><b>Wrong place?</b><p class="small muted" style="margin:4px 0 8px">${placeUses(id) ? `${placeUses(id)} thing${placeUses(id) === 1 ? '' : 's'} use this place. Type the right place and everything moves there, then this one is deleted.` : 'Nothing uses this place.'}</p>
      ${placeUses(id) ? `<div class="row" style="gap:6px"><input id="mergeTo" list="placesList" placeholder="The right place, like Grenada" class="grow"><button type="button" class="btn small" data-click="mergePlace" data-arg="${esc(id)}">Move</button></div>` : `<button type="button" class="btn small danger" data-click="deletePlace" data-arg="${esc(id)}">Delete this place</button>`}</div>` : ''}`, body => {
    const f = body.querySelector('#placeF');
    body.querySelector('#useHere').onclick = e => { e.preventDefault(); submit(async () => {
      const pos = await locate(); f.latlong.value = `${pos[0].toFixed(5)}, ${pos[1].toFixed(5)}`;
      const g = await reverseGeocode(pos[0], pos[1]);
      if (g.city && !f.city.value) f.city.value = g.city; if (g.state) f.state.value = g.state; if (countries.includes(g.country)) f.country.value = g.country;
    }); };
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f);
      if (S.dbVersion >= 19) { if (rec.parent) { rec.parent = await placeFor(rec.parent); if (!rec.parent) throw new Error('Pick the town it\'s in.'); rec.kind = 'spot'; } else rec.kind = 'town'; } else delete rec.parent;
      if (!rec.country && !rec.latlong) throw new Error('Pick a country. For a place out at sea, leave it on none and give it a map spot.');
      if (!rec.country) { rec.country = null; rec.city = rec.city || null; }
      if (rec.latlong && !parseLL(rec.latlong)) throw new Error('The map spot should look like 38.83, -104.82');
      if (rec.country !== 'United States') rec.state = null;
      rec.place = id || rec.place || [rec.city, rec.country === 'United States' ? rec.state : rec.country].filter(Boolean).join(', ') || seaName(parseLL(rec.latlong));
      if (!id && X().place[rec.place]) throw new Error(`"${rec.place}" already exists.`);
      await save('places', rec); toast('Place saved'); closeSheet();
      if (then) then(rec.place); else refresh();
    }); };
  });
}

function storyForm({ id, trip, prefill } = {}) {
  const s = id ? D().stories.find(x => x.id === id) : Object.assign({ date: tripDay(trip || (F().current || {}).id), trip_id: trip || (F().current || {}).id || '', people: [S.focus] }, prefill || {});
  const legOpts = t => [['', '— none —']].concat((X().legsByTrip.get(t) || []).map(l => [l.id, `${legName(l)} (${l.date || '?'})`]));
  const stayOpts = t => [['', '— none —']].concat((X().staysByTrip.get(t) || []).map(x => [x.id, `${x.place} (${x.arrive})`]));
  openSheet(id ? 'Edit story' : 'New story', `${datalists()}<form id="storyF">
    ${field({ k: 'title', label: 'Title', value: s.title, ph: 'The night the bus broke down' })}
    ${field({ k: 'body', label: 'The story', type: 'textarea', value: s.body, ph: 'What happened…' })}
    <div class="two">${field({ k: 'date', label: 'When', type: 'date', value: s.date })}${field({ k: 'place', label: 'Where', value: s.place, list: 'placesList' })}</div>
    ${peoplePicker(s.people || [])}
    <div class="two">${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(), value: s.trip_id })}<div id="legPick">${field({ k: 'leg_id', label: 'Flight or drive', type: 'select', options: legOpts(s.trip_id), value: s.leg_id })}</div></div>
    <div id="stayPick">${field({ k: 'stay_id', label: 'Stay', type: 'select', options: stayOpts(s.trip_id), value: s.stay_id })}</div>
    <label>Photos</label><input type="file" id="storyPhotos" accept="image/*" multiple data-skip>
    <details class="more-details" ${s.tags ? 'open' : ''}><summary class="small muted">More details (tags)</summary>${field({ k: 'tags', label: 'Tags', value: s.tags, ph: 'funny, food, ministry, lost' })}</details>
    <div class="row" style="margin-top:16px"><button class="btn grow">Save story</button>${id ? `<button type="button" class="btn danger" data-click="deleteStory" data-arg="${esc(id)}">Delete</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#storyF');
    f.trip_id.addEventListener('change', e => { body.querySelector('#legPick').innerHTML = field({ k: 'leg_id', label: 'Flight or drive', type: 'select', options: legOpts(e.target.value) }); body.querySelector('#stayPick').innerHTML = field({ k: 'stay_id', label: 'Stay', type: 'select', options: stayOpts(e.target.value) }); });
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f);
      if (!rec.body && !rec.title) throw new Error('Write something first.');
      rec.place = await placeFor(rec.place) || null;
      if (!rec.place && rec.stay_id) rec.place = (D().stays.find(x => x.id === rec.stay_id) || {}).place || null;
      rec.id = id || newId(); if (!id) rec.author = S.me ? S.me.id : null;
      await save('stories', rec);
      const files = body.querySelector('#storyPhotos').files;
      if (files.length) await uploadPhotos(files, { story_id: rec.id, trip_id: rec.trip_id, leg_id: rec.leg_id, stay_id: rec.stay_id, place: rec.place, date: rec.date, people: [] });
      toast('Story saved'); closeSheet(); refresh();
    }); };
  });
}

// photos
async function shrink(file, max = 1800) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read ' + file.name)); i.src = url; });
    const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
// when and where a photo was taken, from the camera's own notes in the file (read before it's shrunk, which drops them)
const EXIFR = 'https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.esm.mjs';
async function photoExif(file) {
  try {
    const ex = await import(EXIFR), lib = ex.default || ex;
    const [o, g] = await Promise.all([lib.parse(file).catch(() => null), lib.gps(file).catch(() => null)]);
    const t = o && (o.DateTimeOriginal || o.CreateDate), pad = n => String(n).padStart(2, '0');
    const taken = t instanceof Date && !isNaN(t) ? `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}` : null;
    const ll = g && isFinite(g.latitude) && isFinite(g.longitude) && (g.latitude || g.longitude) ? [g.latitude, g.longitude] : null;
    return { taken, ll };
  } catch (e) { return {}; }
}
// the nearest of your places to a spot, if one is within 25 km
function nearestPlace(ll) {
  let best = null, km = 25;
  D().places.forEach(p => { const q = X().ll[p.place]; if (!q) return; const k = hav(ll, q) * 1.609; if (k < km) { km = k; best = p.place; } });
  return best;
}
async function uploadPhotos(files, meta) {
  if (!onTrip(meta.trip_id)) throw new Error(NOT_YOURS);
  let n = 0;
  for (const file of files) {
    toast(`Uploading photo ${++n} of ${files.length}…`);
    const ex = await photoExif(file), blob = await shrink(file), pid = newId();
    const path = await db.upload(`photos/${meta.trip_id || 'misc'}/${pid}.jpg`, blob);
    const rec = Object.assign({ id: pid, path, date: meta.date || new Date(file.lastModified).toISOString().slice(0, 10) }, meta);
    if (ex.taken) rec.date = ex.taken.slice(0, 10);
    // the camera knows where it was: that beats the day's guess (which is where you slept, the end of the day)
    if (ex.ll) { const pl = nearestPlace(ex.ll); if (pl !== rec.place) { rec.place = pl; rec.stay_id = null; } }
    if (S.dbVersion >= 28) { rec.taken_at = ex.taken || null; rec.latlong = ex.ll ? `${ex.ll[0].toFixed(5)}, ${ex.ll[1].toFixed(5)}` : null; }
    await save('photos', rec);
  }
  toast(`${files.length} photo${files.length === 1 ? '' : 's'} added`);
}
function pickFiles(multiple, cb, accept = 'image/*') {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept; inp.multiple = multiple;
  inp.onchange = () => inp.files.length && submit(() => cb(inp.files)); inp.click();
}
// ---- Add a photo folder: hundreds of photos at once. Each photo's own date and GPS (from the camera) pick its trip,
// day and place; you look over the piles, move or leave out any, then they upload a few at a time.
// Photos already in the app (same camera time and spot) are left out, so a folder can be added again safely.
const IMP = { files: [] };
const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif|gif)$/i;
function photoFolder() { IMP.stage = 'pick'; openSheet('Add a photo folder', '<div id="impBox"></div>', impRender); }
function impPick(folder) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'image/*';
  if (folder) inp.webkitdirectory = true;
  inp.onchange = () => { const fs = [...inp.files].filter(f => PHOTO_EXT.test(f.name) || /^image\//.test(f.type)); if (fs.length) impRead(fs); else toast('No photos in that folder.', true); };
  inp.click();
}
async function impRead(files) {
  IMP.files.forEach(p => p.url && URL.revokeObjectURL(p.url));
  IMP.stage = 'reading'; IMP.done = 0; IMP.total = files.length; IMP.files = []; impRender();
  const have = new Set(D().photos.filter(p => p.taken_at).map(p => p.taken_at + '|' + (p.latlong || ''))), seen = new Set();
  let i = 0;
  const work = async () => { while (i < files.length) { const f = files[i++], ex = await photoExif(f);
    // WhatsApp strips the camera's notes, and a date it does leave is when the file was saved: the name's date is the real one
    const nd = nameDate(f.name), taken = (/-WA\d/i.test(f.name) && nd) || ex.taken || nd || null;
    const latlong = ex.ll ? `${ex.ll[0].toFixed(5)}, ${ex.ll[1].toFixed(5)}` : null, k = taken ? taken + '|' + (latlong || '') : null;
    const ph = { file: f, name: f.webkitRelativePath || f.name, taken, date: taken ? taken.slice(0, 10) : null, ll: ex.ll || null, latlong, skip: false };
    // the same photo twice: matches one already in the app, or one in this folder with the same time, spot and size
    if (k && (have.has(k) || seen.has(k + '|' + f.size))) ph.dupe = true; else if (k) seen.add(k + '|' + f.size);
    IMP.files.push(ph); IMP.done++; if (IMP.done % 10 === 0) impRender(); } };
  await Promise.all([work(), work(), work(), work()]);
  IMP.files.sort((a, b) => String(a.taken || '~' + a.name) < String(b.taken || '~' + b.name) ? -1 : 1);
  IMP.files.forEach(ph => { ph.trip = impMatch(ph); ph.trip0 = ph.trip; });
  IMP.stage = 'review'; impRender();
}
// a date in the file name, like IMG-20190412-WA0003, IMG_20190412_153000, PXL_20190412_..., 2019-04-12 15.30.00
function nameDate(name) {
  const m = String(name).match(/(?:^|[^\d])((?:19|20)\d\d)-?(0[1-9]|1[0-2])-?(0[1-9]|[12]\d|3[01])(?:[ _.-]?([01]\d|2[0-3])[.:]?([0-5]\d))?/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] ? m[4] + ':' + m[5] : '12:00'}` : null;
}
const tripEnd = t => isDate(t.end_date) && t.end_date >= t.start_date ? t.end_date : t.start_date;
function tripSpots(id) {
  const t = X().trip[id] || {};
  return uniq((X().staysByTrip.get(id) || []).map(s => s.place).concat((X().legsByTrip.get(id) || []).flatMap(l => [l.from_place, l.to_place]), [t.place])).filter(p => X().ll[p]);
}
// which trip a photo belongs to: one that covers its day (or the day either side, for time zones), nearest to where
// it was taken if the camera knew; if none, 'home' (taken near home) or 'none'. Photos with no date: 'nodate'.
function impMatch(ph) {
  if (ph.dupe) return 'dupe';
  if (!ph.date) return 'nodate';
  const trips = F().allTrips.filter(t => isDate(t.start_date) && !isPlanned(t) && mayTrip(t.id));
  const km = id => { const s = tripSpots(id); return ph.ll && s.length ? Math.min(...s.map(p => hav(ph.ll, X().ll[p]) * 1.609)) : 500; };
  for (const slack of [0, 1]) {
    const c = trips.filter(t => t.start_date <= addDays(ph.date, slack) && tripEnd(t) >= addDays(ph.date, -slack))
      .map(t => ({ t, km: km(t.id), len: daysBetween(t.start_date, tripEnd(t)) }))
      .filter(x => slack === 0 || x.km < 300)
      .sort((a, b) => a.km - b.km || a.len - b.len);
    if (c.length) return c[0].t.id;
  }
  const home = X().ll[homeOn(ph.date)];
  return ph.ll && home && hav(ph.ll, home) * 1.609 < 60 ? 'home' : 'none';
}
const IMP_LABEL = { dupe: ['Already in the app', 'Same camera time and spot as a photo you added before, or a copy of another photo in this folder. Left out.'], nodate: ['No date in the file', 'The camera left no date, so these can\'t be sorted. Pick a trip for them or leave them out.'],
  home: ['Around home', 'Taken near home on a day with no trip. Added with no trip; they still show on their place.'], none: ['No trip on that day', 'Taken away from home on a day with no trip in the app. Added with no trip, or pick one.'] };
function impRender(body) {
  const box = (body || document).querySelector('#impBox'); if (!box) return;
  if (IMP.stage === 'pick') {
    box.innerHTML = `<p class="small">Pick the folder (or select all the photos in it). Each photo's date and GPS from the camera put it in the right trip, day and place. You check the piles before anything uploads.</p>
      <div class="row wrap" style="gap:8px"><button class="btn" id="impFolder">Pick a folder</button><button class="btn ghost" id="impFiles">Pick photos</button></div>
      <p class="tiny muted" style="margin-top:10px">Photos are shrunk to about 1800 px before upload and kept in your private photo storage. Photos already in the app are skipped, so it's safe to add the same folder twice.</p>`;
    box.querySelector('#impFolder').onclick = () => impPick(true); box.querySelector('#impFiles').onclick = () => impPick(false);
    return;
  }
  if (IMP.stage === 'reading' || IMP.stage === 'uploading') {
    const what = IMP.stage === 'reading' ? 'Reading dates and places' : 'Uploading';
    box.innerHTML = `<p><b>${what}… ${IMP.done} of ${IMP.total}</b></p><div class="bar"><i style="width:${pct(IMP.done, IMP.total)}%"></i></div>${IMP.stage === 'uploading' ? '<p class="tiny muted">Keep this page open until it finishes.</p>' : ''}`;
    return;
  }
  if (IMP.stage === 'finished') {
    box.innerHTML = `<p><b>${IMP.added} photo${IMP.added === 1 ? '' : 's'} added.</b></p>${IMP.failed.length ? `<p class="small">${IMP.failed.length} couldn't be read by this browser (often iPhone HEIC files outside Safari): ${esc(IMP.failed.slice(0, 8).join(', '))}${IMP.failed.length > 8 ? '…' : ''}. Try them again in Safari, or save them as JPEG.</p>` : ''}
      <button class="btn" id="impAgain">Add another folder</button>`;
    box.querySelector('#impAgain').onclick = () => { IMP.stage = 'pick'; impRender(); };
    return;
  }
  // review: one pile per trip, in date order, then the piles with no trip
  const piles = groupBy(IMP.files, ph => ph.trip0), opts = tripOptions(true);
  const order = [...piles.keys()].sort((a, b) => { const r = k => IMP_LABEL[k] ? 'z' + Object.keys(IMP_LABEL).indexOf(k) : (X().trip[k] || {}).start_date || ''; return r(a) < r(b) ? -1 : 1; });
  const thumb = (ph, i) => { if (!ph.url) ph.url = URL.createObjectURL(ph.file); return `<img src="${ph.url}" loading="lazy" data-i="${i}" title="${esc(ph.name)}${ph.taken ? ' · ' + esc(ph.taken.replace('T', ' ')) : ''}" class="${ph.skip ? 'off' : ''}">`; };
  const n = IMP.files.filter(ph => !ph.skip && ph.trip !== 'dupe').length;
  box.innerHTML = `<p class="small">${IMP.files.length} photos, ${(c => c === 1 ? '1 trip' : c + ' trips')(order.filter(k => !IMP_LABEL[k]).length)}. Change a pile's trip if it's wrong. Open a pile and tap a photo to leave it out.</p>
    ${order.map(k => { const list = piles.get(k), t = X().trip[k], lab = IMP_LABEL[k], cur = list[0].trip;
      const v0 = list.every(p => p.skip) ? 'skip' : X().trip[cur] ? cur : '';
      const sel = k === 'dupe' ? '' : `<select data-pile="${esc(k)}" style="margin-top:6px">${[['', k === 'home' ? 'Around home (no trip)' : 'No trip']].concat(opts.filter(o => o[0]), [['skip', 'Leave these out']]).map(([v, l]) => `<option value="${esc(v)}" ${v === v0 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const idx = list.map(ph => IMP.files.indexOf(ph));
      return `<div class="card imp-pile"><div class="row between"><b>${t ? esc(t.name) : lab[0]}</b><span class="small muted">${list.length} photo${list.length === 1 ? '' : 's'}</span></div>
        <div class="tiny muted">${t ? `${niceDate(t.start_date)} – ${niceDate(tripEnd(t))}` : lab[1]}</div>${sel}
        <details ${list.length <= 6 ? 'open' : ''}><summary class="small">${list.length <= 6 ? 'Photos' : 'See all'}</summary><div class="imp-thumbs">${list.map((ph, j) => thumb(ph, idx[j])).join('')}</div></details></div>`; }).join('')}
    <button class="btn" id="impGo" style="width:100%;margin-top:10px" ${n ? '' : 'disabled'}>Upload ${n} photo${n === 1 ? '' : 's'}</button>`;
  box.querySelectorAll('select[data-pile]').forEach(s => s.onchange = () => {
    piles.get(s.dataset.pile).forEach(ph => { if (s.value === 'skip') ph.skip = true; else { ph.skip = false; ph.trip = s.value || (X().trip[ph.trip0] ? 'none' : ph.trip0); } });
    impRender(); });
  box.querySelectorAll('.imp-thumbs img').forEach(im => im.onclick = () => { const ph = IMP.files[+im.dataset.i]; if (ph.trip === 'dupe') return; ph.skip = !ph.skip; im.classList.toggle('off', ph.skip); const m = IMP.files.filter(p => !p.skip && p.trip !== 'dupe').length; const b = box.querySelector('#impGo'); b.textContent = `Upload ${m} photo${m === 1 ? '' : 's'}`; b.disabled = !m; });
  box.querySelector('#impGo').onclick = () => submit(impUpload);
}
// the photo's record: its trip, the night's stay there (if the camera spot agrees), and the nearest of your places
function impRecord(ph, id, path) {
  const tid = X().trip[ph.trip] ? ph.trip : null;
  const stays = tid && ph.date ? (X().staysByTrip.get(tid) || []).filter(s => s.arrive <= ph.date && ph.date <= s.leave)
    .sort((a, b) => (a.leave === ph.date) - (b.leave === ph.date) || (ph.ll && X().ll[a.place] && X().ll[b.place] ? hav(ph.ll, X().ll[a.place]) - hav(ph.ll, X().ll[b.place]) : 0)) : [];
  const place = ph.ll ? nearestPlace(ph.ll) : stays[0] ? stays[0].place : null;
  const st = stays.find(s => s.place === place);
  const rec = { id, path, date: ph.date, trip_id: tid, stay_id: st ? st.id : null, place, people: [] };
  if (S.dbVersion >= 28) { rec.taken_at = ph.taken; rec.latlong = ph.latlong; }
  return rec;
}
async function impUpload() {
  const todo = IMP.files.filter(ph => !ph.skip && ph.trip !== 'dupe');
  IMP.stage = 'uploading'; IMP.done = 0; IMP.total = todo.length; IMP.added = 0; IMP.failed = []; impRender();
  let i = 0, batch = [];
  const flush = async () => { if (!batch.length) return; const rows = batch; batch = []; await saveMany('photos', rows); IMP.added += rows.length; };
  const work = async () => { while (i < todo.length) { const ph = todo[i++];
    try { const blob = await shrink(ph.file), id = newId(), path = await db.upload(`photos/${X().trip[ph.trip] ? ph.trip : 'misc'}/${id}.jpg`, blob);
      batch.push(impRecord(ph, id, path)); if (batch.length >= 20) await flush();
    } catch (err) { if (/read/i.test(err.message)) IMP.failed.push(ph.name); else throw err; }
    IMP.done++; impRender(); } };
  try { await Promise.all([work(), work(), work()]); } finally { await flush(); IMP.files.forEach(p => p.url && URL.revokeObjectURL(p.url)); IMP.files = []; IMP.stage = 'finished'; refresh(); }
}
// Who's in a photo: the people you pointed out, if any; otherwise whoever was on the trip that day
// (their night or travel that day, else the whole trip). Photos never need tagging one by one.
const isPersonId = id => X().person[id] && P0(id).kind !== 'group';
function photoDayWho(p) {
  if (!p.trip_id) return [];
  const d = p.date, legs = (X().legsByTrip.get(p.trip_id) || []).filter(l => l.date === d || l.id === p.leg_id);
  const stays = (X().staysByTrip.get(p.trip_id) || []).filter(st => st.id === p.stay_id || (isDate(d) && st.arrive <= d && d < st.leave));
  const who = uniq(legs.concat(stays).flatMap(r => r.people || [])).filter(isPersonId);
  return who.length ? who : tripWho(p.trip_id).filter(isPersonId);
}
const photoTags = p => (p.people || []).filter(isPersonId);
const photoWho = p => photoTags(p).length ? photoTags(p) : photoDayWho(p);
function photoViewer(id) {
  const p = D().photos.find(x => x.id === id); if (!p) return;
  const t = X().trip[p.trip_id];
  openSheet(p.caption || 'Photo', `${img(p.path, '', 'style="width:100%;border-radius:12px"')}<p class="small muted">${niceDate(p.date)}${t ? ' · ' + esc(t.name) : ''}${p.place ? ' · ' + esc(p.place) : ''}</p>
    ${photoWho(p).length ? `<div class="row" style="gap:6px;margin:4px 0 8px">${faces(photoWho(p), 26)}<span class="small muted">${photoTags(p).length ? 'In this photo: ' : 'There that day: '}${esc(photoWho(p).map(i => P0(i).name).join(', '))}</span></div>` : ''}
    ${!mayRow(p) ? '' : `<form id="capF">${datalists()}${field({ k: 'caption', label: 'Caption', value: p.caption })}<div class="two">${field({ k: 'place', label: 'Where', value: p.place, list: 'placesList' })}${field({ k: 'date', label: 'Day', type: 'date', value: p.date })}</div>${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(true), value: p.trip_id || '' })}
      <details style="margin-top:10px" ${photoTags(p).length ? 'open' : ''}><summary class="small">Point someone out <span class="muted">(optional)</span></summary>
        <div class="tiny muted" style="margin:4px 0">Leave these empty and the photo shows everyone who was there that day. Tick people only to say who's in this one.</div>
        <div class="pick" id="photoPick">${uniq(photoDayWho(p).concat(photoTags(p), tripWho(p.trip_id || '')).filter(isPersonId)).map(i => pickChip(i, photoTags(p).includes(i))).join('') || '<span class="tiny muted">No one is on this trip yet.</span>'}</div></details>
      <div class="row" style="margin-top:12px"><button class="btn grow">Save</button><button type="button" class="btn danger" data-click="deletePhoto" data-arg="${esc(id)}">Delete</button></div></form>`}`,
    body => mayRow(p) && (body.querySelector('#capF').onsubmit = e => { e.preventDefault(); submit(async () => { const f = e.target, place = f.place.value.trim() ? await placeFor(f.place.value.trim()) : '';
      if (f.place.value.trim() && !place) throw new Error('Pick a place from the list or on the map.');
      const tags = [...f.querySelectorAll('#photoPick input[name=people]:checked')].map(i => i.value);
      const trip_id = f.trip_id.value || null;
      await save('photos', { id, path: p.path, caption: f.caption.value.trim(), place: place || null, date: f.date.value || null, people: tags, trip_id, stay_id: trip_id === p.trip_id && place === p.place ? p.stay_id || null : null }); closeSheet(); refresh(); }); }));
}

// ------------------------------------------------------------------ I'm here
function locate() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Location isn\'t available on this device.'));
    navigator.geolocation.getCurrentPosition(p => res([p.coords.latitude, p.coords.longitude]), e => rej(new Error('Could not get your location: ' + e.message)), { enableHighAccuracy: true, timeout: 15000 });
  });
}
async function imHere() {
  let pos = null;
  try { toast('Finding you…'); pos = await locate(); } catch (e) { toast(e.message, true); }
  const near = pos ? D().places.filter(p => X().ll[p.place]).map(p => ({ p: p.place, km: hav(pos, X().ll[p.place]) * 1.609 })).sort((a, b) => a.km - b.km).slice(0, 5) : [];
  const best = near[0] && near[0].km < 25 ? near[0].p : '';
  const P = F(), tonight = P.nights.find(n => n.d === S.today && n.away);
  openSheet("I'm here", `${datalists()}<p class="small muted">${pos ? `You're at ${pos[0].toFixed(4)}, ${pos[1].toFixed(4)}.` : 'Pick where you are.'} ${tonight ? `Tonight is already logged in <b>${esc(tonight.place)}</b>; saving changes it.` : ''}</p>
    <form id="hereF">${field({ k: 'place', label: 'Tonight I\'m sleeping in', value: best, list: 'placesList' })}
    ${near.length ? `<div class="row wrap" style="gap:6px;margin-top:8px">${near.map(n => `<button type="button" class="btn small ghost" data-pick="${esc(n.p)}">${esc(n.p)} · ${fmt(n.km)} km</button>`).join('')}</div>` : ''}
    <div style="margin-top:8px"><a href="#" id="hereNew">${pos ? 'Not listed? Make a new place right here' : '+ New place'}</a></div>
    ${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(), value: (P.current || {}).id || '' })}
    ${peoplePicker(P.current ? tripPeople(P.current.id).filter(p => P0(p).kind !== 'group') : [S.focus])}
    <button class="btn" style="width:100%;margin-top:16px">Log tonight</button></form>`, body => {
    const f = body.querySelector('#hereF');
    body.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => f.place.value = b.dataset.pick);
    body.querySelector('#hereNew').onclick = e => { e.preventDefault(); submit(async () => {
      let pre = {};
      if (pos) { pre.latlong = `${pos[0].toFixed(5)}, ${pos[1].toFixed(5)}`; try { Object.assign(pre, await reverseGeocode(pos[0], pos[1])); } catch (err) { /* type it */ } }
      placeForm({ prefill: pre, after: name => { showSheet(); const i = $('#hereF [name=place]'); if (i) i.value = name; } });
    }); };
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f); if (!rec.place) throw new Error('Pick a place.'); rec.place = await placeFor(rec.place);
      const who = rec.people && rec.people.length ? rec.people : [S.focus], today = S.today, tomorrow = addDays(today, 1);
      // extend yesterday's stay in the same place, otherwise start a new one; trim anything already covering tonight
      for (const st of D().stays.filter(s => s.arrive <= today && today < s.leave && (s.people || []).some(p => who.includes(p)))) {
        if (st.place === rec.place) { toast('Tonight is already logged there'); closeAll(); return; }
        if (st.arrive === today) await remove('stays', st.id); else await save('stays', Object.assign({}, st, { leave: today }));
      }
      const y = D().stays.find(s => s.leave === today && s.place === rec.place && (s.people || []).some(p => who.includes(p)));
      if (y) await save('stays', Object.assign({}, y, { leave: tomorrow }));
      else await save('stays', { id: newId(), trip_id: rec.trip_id, place: rec.place, arrive: today, leave: tomorrow, people: who, confidence: 'Exact' });
      toast(`Logged tonight in ${rec.place}`); closeAll(); refresh();
    }); };
  });
}

// ------------------------------------------------------------------ boarding pass scan
function parseBCBP(s) {
  s = String(s || ''); if (!/^M[1-4]/.test(s) || s.length < 58) return null;
  const jd = parseInt(s.slice(44, 47), 10), cls = s.slice(47, 48);
  let date = '';
  if (jd > 0 && jd < 367) {
    // the pass doesn't carry a year: take the latest one that's no more than 30 days ahead
    const y = Number(S.today.slice(0, 4)), lim = addDays(S.today, 30);
    date = [y + 1, y, y - 1].map(yy => addDays(`${yy}-01-01`, jd - 1)).find(d => d <= lim) || '';
  }
  const clsMap = { F: 'First', A: 'First', P: 'First', J: 'Business', C: 'Business', D: 'Business', I: 'Business', Z: 'Business', W: 'Premium' };
  return { from: s.slice(30, 33).trim(), to: s.slice(33, 36).trim(), carrier: s.slice(36, 39).trim(), flight: s.slice(39, 44).trim().replace(/^0+/, ''), date, cls: clsMap[cls] || 'Economy' };
}
function scanPass() {
  let stop = () => {};
  const done = txt => {
    const r = parseBCBP(txt); if (!r) return toast("That doesn't look like a boarding pass barcode.", true);
    stop(); closeSheet();
    const f = $('#legF'); if (!f) return;
    const set = (n, v) => { const el = f.querySelector(`[name="${n}"]`); if (v && el) el.value = v; };
    set('mode', 'Flight'); set('from_airport', r.from); set('to_airport', r.to); set('date', r.date); set('class', r.cls); set('name', `${r.from} → ${r.to}`); set('flight_no', `${r.carrier} ${r.flight}`);
    f.dispatchEvent(new Event('change')); toast(`Scanned ${r.carrier}${r.flight} ${r.from} → ${r.to}`);
  };
  const legState = $('#legF') ? readForm($('#legF')) : null;
  openSheet('Scan boarding pass', `<p class="small muted">Point the camera at the barcode, or pick a photo or screenshot of it.</p><video class="scan" id="scanVid" playsinline muted></video>
    <input type="file" accept="image/*" id="scanFile" style="margin-top:10px"><label>Or paste the barcode text</label><input id="scanText" placeholder="M1DOE/JOHN …"><button class="btn small" id="scanUse" style="margin-top:8px">Use text</button>`, body => {
    const ZX = window.ZXing;
    const reader = ZX ? new ZX.BrowserMultiFormatReader(new Map([[ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.PDF_417, ZX.BarcodeFormat.AZTEC, ZX.BarcodeFormat.QR_CODE, ZX.BarcodeFormat.DATA_MATRIX]], [ZX.DecodeHintType.TRY_HARDER, true]])) : null;
    body.querySelector('#scanUse').onclick = () => done(body.querySelector('#scanText').value);
    body.querySelector('#scanFile').onchange = async e => { const file = e.target.files[0]; if (!file || !reader) return; const url = URL.createObjectURL(file); try { done((await reader.decodeFromImageUrl(url)).getText()); } catch (err) { toast('No barcode found in that image.', true); } };
    if (reader && navigator.mediaDevices) { try { reader.decodeFromVideoDevice(undefined, body.querySelector('#scanVid'), res => { if (res) done(res.getText()); }); stop = () => { try { reader.reset(); } catch (e) { /* */ } }; } catch (err) { toast('Camera not available', true); } }
    const top = sheetStack[sheetStack.length - 1]; const prev = sheetStack[sheetStack.length - 2];
    // keep what was typed in the leg form when we come back to it
    if (prev && legState) { const om = prev.onMount; prev.onMount = b => { om(b); const f = b.querySelector('#legF'); Object.entries(legState).forEach(([k, v]) => { if (f[k] && typeof v === 'string' && !f[k].value) f[k].value = v; }); prev.onMount = om; }; }
    $('#sheetClose').addEventListener('click', () => stop(), { once: true }); $('#sheetBack').addEventListener('click', () => stop(), { once: true });
    void top;
  });
}

// ------------------------------------------------------------------ MOUNTAINS
// Summits: a mountain you stood on (Climbed), one on a trip you've planned (Planned), or a wish (Want to climb).
// Colorado's 14ers come built in (peaks.js) with their height and spot; any other mountain is looked up on the map.
const peakIcon = kind => L.divIcon({ className: 'peak-pin ' + kind, html: '▲', iconSize: [18, 18], iconAnchor: [9, 12] });
const summitLL = x => parseLL(x.latlong) || (fourteenerOf(x) || {}).ll || null;
const summitKind = x => ({ Planned: 'planned', 'Want to climb': 'want' })[x.status] || 'done';
const summitMarker = (x, ll) => L.marker(ll, { icon: peakIcon(summitKind(x)) })
  .bindPopup(`<b>⛰ ${esc(x.peak)}</b>${x.elevation_ft ? `<br>${fmt(x.elevation_ft)} ft` : ''}<br>${x.status && x.status !== 'Climbed' ? esc(x.status) : niceDate(x.date) || 'climbed'}${x.trip_id && X().trip[x.trip_id] ? `<br>${esc(X().trip[x.trip_id].name)}` : ''}<br>${(x.people || []).filter(p => p !== S.focus).map(p => esc(P0(p).name)).join(', ')}<br><a href="#" data-click="editSummit" data-arg="${esc(x.id)}">Edit</a>`);
// the 14ers someone has climbed
function climbed14(pid) { return new Set(summits(pid).climbed.map(fourteenerOf).filter(Boolean).map(p => p.name)); }
function summitRow(x) {
  const f = fourteenerOf(x), others = (x.people || []).filter(p => p !== S.focus && !isGroup(p));
  return `<div class="item tap" data-click="editSummit" data-arg="${esc(x.id)}"><span style="font-size:20px;width:28px;text-align:center">⛰</span><div class="grow"><div class="t">${esc(x.peak)}${f ? ' <span class="chip">14er</span>' : ''}</div>
    <div class="s">${[x.elevation_ft || (f && f.ft) ? fmt(x.elevation_ft || f.ft) + ' ft' : '', x.status && x.status !== 'Climbed' ? x.status : niceDate(x.date) || 'date unknown', x.trip_id && X().trip[x.trip_id] ? X().trip[x.trip_id].name : ''].filter(Boolean).map(esc).join(' · ')}</div></div>${faces(others, 20, 4)}</div>`;
}
function mountainsCard() {
  const sm = summits(S.focus), k = climbed14(S.focus).size, top = sm.climbed.slice().sort((a, b) => num(b.elevation_ft || (fourteenerOf(b) || {}).ft) - num(a.elevation_ft || (fourteenerOf(a) || {}).ft))[0];
  return `<div class="card tap row between" data-click="mountains" style="margin-bottom:10px"><div><b>⛰ Mountains</b><div class="small muted">${sm.climbed.length ? `${sm.climbed.length} summit${sm.climbed.length === 1 ? '' : 's'} · ${k} of 58 Colorado 14ers${top ? ` · highest ${esc(top.peak)}` : ''}` : 'Log the peaks you\'ve climbed and the ones you want to'}${sm.planned.length ? ` · ${sm.planned.length} planned` : ''}</div></div><span class="icon">›</span></div>`;
}
function mountainsSheet() {
  openSheet(() => `${P0(S.focus).name}'s mountains`, () => {
    const sm = summits(S.focus), done = climbed14(S.focus), planned = new Set(sm.planned.concat(sm.want).map(fourteenerOf).filter(Boolean).map(p => p.name));
    const first = {}; sm.climbed.slice().reverse().forEach(x => { const f = fourteenerOf(x); if (f && !first[f.name]) first[f.name] = x; });
    const high = sm.climbed.map(x => ({ x, ft: num(x.elevation_ft || (fourteenerOf(x) || {}).ft) })).sort((a, b) => b.ft - a.ft)[0];
    const hikes = F().allTrips.filter(isHikeTrip).sort((a, b) => String(b.start_date || '') < String(a.start_date || '') ? -1 : 1);
    const upcoming = hikes.filter(isPlanned), past = hikes.filter(t => !upcoming.includes(t));
    const ranges = groupBy(FOURTEENERS, p => p.range);
    if (S.missing && S.missing.includes('summits')) return `<div class="card alert"><b>One step first</b><div class="small">Run update 15 in Supabase (SQL Editor), then reload. It adds the place where summits are kept.</div></div>`;
    return `<div class="grid" style="margin:4px 0 10px">${statCard(sm.climbed.length, 'summits')}${statCard(done.size + '/58', 'Colorado 14ers')}${statCard(high ? fmt(high.ft) + ' ft' : '–', high ? 'highest: ' + high.x.peak : 'highest point')}${statCard(fmt(sum(F().legs.filter(l => l.mode === 'Hike'), l => l.miles)), 'miles hiked')}</div>
      <div class="bar" style="margin:0 0 12px"><i style="width:${pct(done.size, 58)}%"></i></div>
      <div class="row wrap" style="gap:8px;margin-bottom:6px"><button class="btn small" data-click="newSummit">+ Summit</button><button class="btn small ghost" data-click="planHike">+ Plan a hiking trip</button></div>
      ${upcoming.length || sm.planned.length || sm.want.length ? `<div class="section"><h3>Coming up and someday</h3></div>${upcoming.map(tripCard).join('')}${sm.planned.length + sm.want.length ? `<div class="card list">${sm.planned.concat(sm.want).map(summitRow).join('')}</div>` : ''}` : ''}
      <div class="section"><h3>Summits (${sm.climbed.length})</h3></div>
      <div class="card list">${sm.climbed.map(summitRow).join('') || '<div class="empty">None logged yet. Tap a 14er below, or + Summit for any mountain.</div>'}</div>
      ${past.length ? `<div class="section"><h3>Hiking trips (${past.length})</h3></div>${past.map(tripCard).join('')}` : ''}
      <div class="section"><h3>Colorado 14ers</h3><span class="kicker">${done.size} of 58</span></div>
      <p class="tiny muted" style="margin:0 0 6px">Tap one you've climbed to log it, or ☆ to add it to your someday list.</p>
      ${[...ranges.keys()].map(r => `<details class="card" ${ranges.get(r).some(p => done.has(p.name)) ? 'open' : ''}><summary><b>${esc(r)}</b> <span class="muted small">${ranges.get(r).filter(p => done.has(p.name)).length}/${ranges.get(r).length}</span></summary><div class="list">${ranges.get(r).map(p => `<div class="item"><div class="grow tap" data-click="${first[p.name] ? 'editSummit' : 'newSummitPeak'}" data-arg="${esc(first[p.name] ? first[p.name].id : p.name)}"><div class="t">${done.has(p.name) ? '✅' : '⬜'} ${esc(p.name)}</div><div class="s">${fmt(p.ft)} ft${first[p.name] ? ' · ' + (niceDate(first[p.name].date) || 'climbed') : ''}</div></div>${!done.has(p.name) ? `<button class="icon" title="Want to climb" data-click="wantSummit" data-arg="${esc(p.name)}">${planned.has(p.name) ? '★' : '☆'}</button>` : ''}</div>`).join('')}</div></details>`).join('')}`;
  });
}
// Spots inside towns (a church, a friend's house) that still sit on their town's pin
function spotsToPlace() { return D().places.filter(p => p.kind === 'spot' && p.parent && (!p.latlong || p.latlong === (X().place[p.parent] || {}).latlong)); }
async function placeSpots() {
  const list = spotsToPlace(); let moved = 0, n = 0;
  for (const p of list) {
    toast(`Looking up spots… ${++n} of ${list.length}`);
    const town = X().ll[p.parent], name = p.place.split(',')[0];
    try {
      const vb = town ? `&viewbox=${town[1] - 1},${town[0] + 1},${town[1] + 1},${town[0] - 1}` : '';
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en${vb}&q=${encodeURIComponent(name + ', ' + p.parent)}`);
      let j = r.ok ? await r.json() : [];
      if (!j.length) { const r2 = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=en${vb}&q=${encodeURIComponent(name)}`); j = r2.ok ? await r2.json() : []; }
      // a hit more than 300 miles from the town is probably a different place with the same name
      if (j.length && (!town || hav(town, [+j[0].lat, +j[0].lon]) < 300)) { await save('places', Object.assign({}, p, { latlong: `${(+j[0].lat).toFixed(5)}, ${(+j[0].lon).toFixed(5)}` })); moved++; }
    } catch (e) { /* offline or busy: leave it */ }
    await new Promise(res => setTimeout(res, 1100));   // the free map search asks for one lookup a second
  }
  toast(`Moved ${moved} of ${list.length} spots to where they are. The rest stay on their town's pin; you can move them in ☰ Menu → Things to fix.`); refresh();
}
// find a mountain that isn't a 14er on the map (OpenStreetMap's free search), with its height when it has one
async function lookupPeak(name) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&extratags=1&accept-language=en&q=${encodeURIComponent(name)}`);
    const j = r.ok ? await r.json() : []; if (!j.length) return null;
    const ele = parseFloat((j[0].extratags || {}).ele);
    return { latlong: `${(+j[0].lat).toFixed(5)}, ${(+j[0].lon).toFixed(5)}`, ft: ele ? Math.round(ele * 3.28084) : null };
  } catch (e) { return null; }
}
function summitForm({ id, trip, prefill } = {}) {
  const x = id ? D().summits.find(r => r.id === id) : Object.assign({ status: 'Climbed', date: tripDay(trip), trip_id: trip || '', people: trip ? tripPeople(trip).filter(p => !isGroup(p)) : [S.focus] }, prefill || {});
  if (!x.people || !x.people.length) x.people = [S.focus];
  const known = uniq(FOURTEENERS.map(p => p.name).concat(D().summits.map(s => s.peak)));
  openSheet(id ? 'Edit summit' : 'Summit', `${datalists()}<datalist id="peakList">${known.map(n => `<option value="${esc(n)}">`).join('')}</datalist><form id="summitF">
    ${field({ k: 'peak', label: 'Mountain', value: x.peak, list: 'peakList', ph: 'Quandary Peak', hint: '<span id="peakHint">Any mountain. Colorado 14ers fill in their height and spot.</span>' })}
    <div class="two">${field({ k: 'status', label: 'This is', type: 'select', options: [['Climbed', 'Climbed it'], ['Planned', 'Planned (on a trip)'], ['Want to climb', 'Want to climb someday']], value: x.status || 'Climbed' })}${field({ k: 'date', label: 'Date', type: 'date', value: x.date })}</div>
    <div class="two">${field({ k: 'trip_id', label: 'Trip', type: 'select', options: tripOptions(), value: x.trip_id })}${field({ k: 'elevation_ft', label: 'Height (ft)', type: 'number', value: x.elevation_ft })}</div>
    ${peoplePicker(x.people)}
    ${field({ k: 'notes', label: 'Notes', type: 'textarea', value: x.notes, ph: 'Route, weather, how it went' })}
    <details style="margin-top:8px"><summary class="small muted">Map spot</summary>${field({ k: 'latlong', label: 'Lat, long (filled in for you)', value: x.latlong, ph: '39.3973, -106.1064', hint: spotLink })}</details>
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${id ? `<button type="button" class="btn danger" data-click="deleteSummit" data-arg="${esc(id)}">Delete</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#summitF'), g = n => f.querySelector(`[name="${n}"]`);
    const sync = () => { const p = findFourteener(g('peak').value); body.querySelector('#peakHint').textContent = p ? `${p.name}: ${fmt(p.ft)} ft, ${p.range}. One of Colorado's 14ers.` : 'Any mountain. Colorado 14ers fill in their height and spot.';
      const v = g('elevation_ft').value; if (p && (!v || FOURTEENERS.some(q => String(q.ft) === v))) g('elevation_ft').value = p.ft; };
    g('peak').addEventListener('input', sync); g('peak').addEventListener('change', sync); sync();
    g('status').addEventListener('change', () => { if (g('status').value === 'Want to climb') g('date').value = ''; });
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(f); if (!rec.peak) throw new Error('Which mountain?');
      const p = findFourteener(rec.peak);
      if (p) { rec.peak = p.name; rec.elevation_ft = rec.elevation_ft || p.ft; rec.latlong = rec.latlong || `${p.ll[0]}, ${p.ll[1]}`; rec.range = p.range; }
      if (rec.latlong && !parseLL(rec.latlong)) throw new Error('The map spot should look like 39.39, -106.10');
      if (!p && !rec.latlong) { const hit = await lookupPeak(rec.peak); if (hit) { rec.latlong = hit.latlong; rec.elevation_ft = rec.elevation_ft || hit.ft; } }
      if (rec.status === 'Want to climb') rec.date = rec.date || null;
      rec.id = id || newId();
      await save('summits', rec); toast(rec.status === 'Climbed' ? `⛰ ${rec.peak} logged` : 'Saved'); closeSheet(); refresh();
    }); };
  });
}

// ------------------------------------------------------------------ STORIES
function renderStories() {
  const el = $('#page-stories'), q = UI.storyQuery.toLowerCase();
  const list = D().stories.filter(s => (!UI.storyPerson || has(s, UI.storyPerson) || s.author === UI.storyPerson)
    && (!q || [s.title, s.body, s.place, s.tags, (X().trip[s.trip_id] || {}).name, (s.people || []).map(id => P0(id).name).join(' ')].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => String(b.date) < String(a.date) ? -1 : 1);
  const tellers = uniq(D().stories.flatMap(s => (s.people || []).concat(s.author || [])).filter(Boolean)).slice(0, 20);
  const byYear = groupBy(list, s => yearOf(s.date) || 'Someday');
  el.innerHTML = `<div class="row between"><h1>Stories</h1><button class="btn small" data-click="newStory">+ Story</button></div>
    <p class="small muted">Hang a story on any trip, flight, drive, stay or place, and tag who was there. It shows up on their profile too.</p>
    <input type="search" id="storySearch" placeholder="Search stories, people, tags" value="${esc(UI.storyQuery)}" style="margin:6px 0 8px">
    ${tellers.length ? `<div class="seg" style="margin-bottom:12px"><button class="${!UI.storyPerson ? 'on' : ''}" data-click="storyPerson" data-arg="">Everyone</button>${tellers.map(id => `<button class="${UI.storyPerson === id ? 'on' : ''}" data-click="storyPerson" data-arg="${esc(id)}">${avatar(id, 18)} ${esc(P0(id).name)}</button>`).join('')}</div>` : ''}
    ${[...byYear.entries()].map(([y, ss]) => `<div class="section"><h2>${esc(y)}</h2><span class="kicker">${ss.length} stor${ss.length === 1 ? 'y' : 'ies'}</span></div>${ss.map(s => storyCard(s)).join('')}`).join('') ||
      `<div class="postcard"><h3>No stories yet</h3><p class="story">Start with the one you tell at dinner. The craziest border crossing, the flight that got diverted, the kid who taught you a card game in Tangier…</p><button class="btn" data-click="newStory">Write the first one</button></div>`}`;
  const s = $('#storySearch');
  s.oninput = () => { UI.storyQuery = s.value; const pos = s.selectionStart; renderStories(); after($('#page-stories')); const n = $('#storySearch'); n.focus(); n.setSelectionRange(pos, pos); };
}
function storyDetail(id) { const s = D().stories.find(x => x.id === id); if (s) openSheet(s.title || 'Story', () => { const x = D().stories.find(y => y.id === id); return x ? storyCard(x, false) : ''; }); }

// ------------------------------------------------------------------ PEOPLE
function raceFrames(pid, metric) {
  const comps = companions(pid).filter(c => P0(c.id).kind !== 'group' || metric !== 'faces');
  if (!comps.length) return [];
  const legs = person(pid).legs.filter(l => isDate(l.date)), years = uniq(legs.map(l => l.date.slice(0, 4))).sort();
  const order = comps.map(c => c.id), colorOf = id => { const i = order.indexOf(id); return i < 7 ? SERIES[i] : OTHER; };
  const totals = {}, tripsSeen = {};
  return years.map(y => {
    legs.filter(l => l.date.slice(0, 4) === y).forEach(l => (l.people || []).filter(o => o !== pid && X().person[o]).forEach(o => {
      if (metric === 'trips') { const k = o + '|' + l.trip_id; if (l.trip_id && !tripsSeen[k]) { tripsSeen[k] = 1; totals[o] = (totals[o] || 0) + 1; } }
      else totals[o] = (totals[o] || 0) + (metric === 'legs' ? 1 : num(l.miles));
    }));
    return { label: y, rows: Object.entries(totals).map(([id, value]) => ({ id, name: P0(id).name, value, face: avatar(id, 30), color: colorOf(id) })) };
  });
}
function familyFrames(metric) {
  const fam = X().family; if (fam.length < 2) return [];
  const all = fam.flatMap(p => person(p.id).legs.filter(l => isDate(l.date)));
  const years = uniq(all.map(l => l.date.slice(0, 4))).sort(), totals = {};
  return years.map(y => {
    fam.forEach((p, i) => {
      const P = person(p.id);
      if (metric === 'countries') { const seen = new Set(P.nights.filter(n => n.d.slice(0, 4) <= y).map(n => n.country).concat(P.legs.filter(l => String(l.date) <= y + '-12-31').flatMap(groundCountries)).filter(Boolean)); totals[p.id] = seen.size; }
      else totals[p.id] = (totals[p.id] || 0) + sum(P.legs.filter(l => String(l.date).slice(0, 4) === y), l => l.miles);
    });
    return { label: y, rows: fam.map((p, i) => ({ id: p.id, name: p.name, value: totals[p.id] || 0, face: avatar(p, 30), color: i < 7 ? SERIES[i] : OTHER })) };
  });
}
const sideLabel = p => p.side === 'both' ? 'Both sides' : X().sideNames[p.side === '2' ? '2' : '1'];
// admins name the two sides; a side shows up once anyone is put on side 2 or both
// what's still missing to finish each person: family need a login email, birthday, home ledger and photo;
// anyone in a group needs a birthday so a group added to an old trip leaves out people not born yet
function profileGaps() {
  const groupsOf = id => D().people.filter(g => g.kind === 'group' && (g.members || []).includes(id)).map(g => g.name);
  const rows = D().people.filter(p => p.kind !== 'group').map(p => {
    const fam = p.kind === 'family', gs = groupsOf(p.id), miss = [];
    if (fam && !p.email) miss.push('email');
    if ((fam || gs.length) && !isDate(p.birthday)) miss.push(gs.length && !fam ? 'birthday (in ' + gs.join(', ') + ')' : 'birthday');
    else if (isDate(p.birthday) && p.birthday.slice(5) === '01-01') miss.push('check birthday (Jan 1 looks like a stand-in)');
    if (fam && !homesLived(p.id).length) miss.push('home ledger');
    if (fam && !p.photo) miss.push('photo');
    return { p, miss };
  }).filter(r => r.miss.length);
  // a group whose members are all on the other side probably belongs on that side too
  D().people.filter(g => g.kind === 'group' && (g.members || []).length).forEach(g => {
    const sides = uniq((g.members || []).map(m => P0(m).side || '1').filter(s => s !== 'both'));
    if (sides.length === 1 && sides[0] !== (g.side || '1') && g.side !== 'both') rows.push({ p: g, miss: ['side (its people are on ' + X().sideNames[sides[0]] + ')'] });
  });
  return rows.sort((a, b) => (b.p.kind === 'family') - (a.p.kind === 'family') || String(a.p.side || '1').localeCompare(String(b.p.side || '1')) || a.p.name.localeCompare(b.p.name));
}
function profileGapsCard() {
  const rows = profileGaps();
  return `<div class="section"><h3>Finish everyone's profile</h3><span class="kicker">${rows.length}</span></div>${rows.length ? `<details class="card"><summary><b>${rows.length} ${rows.length === 1 ? 'person needs' : 'people need'} something</b> <span class="muted small">(tap to see what)</span></summary><div class="list">${rows.map(({ p, miss }) => `<div class="item tap" data-click="editPerson" data-arg="${esc(p.id)}">${avatar(p, 28)}<div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${p.kind === 'family' ? 'Family' : p.kind === 'group' ? 'Group' : 'Companion'}${X().twoSides ? ' · ' + esc(sideLabel(p)) : ''} · needs ${esc(miss.join(', '))}</div></div>›</div>`).join('')}</div>
    <p class="tiny muted" style="margin:8px 0 0">Tap a name to fill it in. Add homes from the person's page (Home ledger). Birthdays matter for anyone in a group, so a group added to an old trip leaves out people who weren't born yet.</p></details>` : '<div class="card empty">Everyone is complete.</div>'}`;
}
function sidesCard() {
  if (S.dbVersion < 29) return '';
  return `<div class="section"><h3>Family sides</h3></div><div class="card"><form id="sidesF" class="two">${field({ k: 's1', label: 'Side 1', value: X().sideNames[1] })}${field({ k: 's2', label: 'Side 2', value: X().sideNames[2] })}</form>
    <div class="row" style="margin-top:8px"><button class="btn small" data-click="saveSides">Save names</button></div>
    <p class="tiny muted" style="margin:8px 0 0">Put each person on a side with Edit. Each side sees its own family and trips at first, and anyone can switch to Everyone at the top. A trip shows on a side when anyone on that side went.</p></div>`;
}
function renderPeople() {
  const el = $('#page-people'), me = P0(S.focus), comps = companions(S.focus);
  const fam = X().family, people = comps.filter(c => P0(c.id).kind !== 'group'), groups = comps.filter(c => P0(c.id).kind === 'group'), allGroups = D().people.filter(p => p.kind === 'group').sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = `<h1>People</h1>
    ${interviewCard()}
    <div class="section"><h2>Who ${esc(me.name)} travels with</h2></div>
    <div class="card"><div class="seg" style="margin-bottom:10px">${[['miles', 'Miles together'], ['trips', 'Trips together'], ['legs', 'Flights & drives']].map(([k, l]) => `<button class="${UI.raceMetric === k ? 'on' : ''}" data-click="raceMetric" data-arg="${k}">${l}</button>`).join('')}</div><div id="race"></div>
      <p class="tiny muted" style="margin:8px 0 0">Cumulative ${UI.raceMetric === 'miles' ? 'miles' : UI.raceMetric} with each person, year by year. Add faces by tapping someone below.</p></div>
    ${fam.length > 1 ? `<div class="section"><h2>Family leaderboard</h2></div><div class="card"><div class="seg" style="margin-bottom:10px"><button class="${UI.famMetric !== 'countries' ? 'on' : ''}" data-click="famMetric" data-arg="miles">Miles</button><button class="${UI.famMetric === 'countries' ? 'on' : ''}" data-click="famMetric" data-arg="countries">Countries</button></div><div id="famRace"></div></div>
      <div class="card"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr class="muted"><th style="text-align:left">Who</th><th>Miles</th><th>Countries</th><th>States</th><th>Continents</th><th>Nights away</th></tr></thead><tbody>
      ${fam.map(p => { const Q = person(p.id); return `<tr class="tap" data-click="person" data-arg="${esc(p.id)}" style="border-top:1px dashed var(--line)"><td style="padding:6px 0">${avatar(p, 26)} ${esc(p.name)}</td><td class="mono" style="text-align:center">${fmt(Q.miles)}</td><td class="mono" style="text-align:center">${Q.visited.length}</td><td class="mono" style="text-align:center">${Q.states50.length}</td><td class="mono" style="text-align:center">${Q.continents.length}</td><td class="mono" style="text-align:center">${fmt(Q.nights.filter(n => n.away).length)}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="section"><h2>Who's been where</h2></div><div class="card list">${uniq(fam.flatMap(p => person(p.id).visited)).sort().map(c => `<div class="item tap" data-click="country" data-arg="${esc(c)}"><div class="grow">${esc(c)}</div>${faces(fam.filter(p => person(p.id).visited.includes(c)).map(p => p.id), 22, 8)}</div>`).join('')}</div>` :
      `<div class="card"><b>👨‍👩‍👧 Family profiles</b><p class="small muted">Open ☰ Menu → People and groups, tap someone and mark them as family. They get their own map, stats and Wrapped, a login with their email, and you can race each other on miles and countries.</p></div>`}
    <div class="section"><h2>Travel companions</h2><span class="kicker">${people.length}</span></div>
    <div class="people-grid">${people.map(c => `<div class="person" data-click="person" data-arg="${esc(c.id)}">${avatar(c.id, 64)}<div class="n">${esc(P0(c.id).name)}</div><div class="s mono">${fmt(c.miles)} mi · ${c.trips} trip${c.trips === 1 ? '' : 's'}</div></div>`).join('') || '<div class="empty">Tag people on flights and drives to see them here.</div>'}</div>
    ${fam.filter(p => p.id !== S.focus).length ? '' : ''}`;
  race($('#race'), raceFrames(S.focus, UI.raceMetric), { unit: UI.raceMetric === 'miles' ? 'mi' : UI.raceMetric === 'trips' ? 'trips' : 'rides' });
  if (fam.length > 1) race($('#famRace'), familyFrames(UI.famMetric || 'miles'), { unit: UI.famMetric === 'countries' ? 'countries' : 'mi', top: fam.length });
}

// Everyone and every group, with Edit, opened from the ☰ menu
function peopleSheet() {
  openSheet('People and groups', () => {
    const groups = companions(S.focus).filter(c => P0(c.id).kind === 'group'), allGroups = D().people.filter(p => p.kind === 'group').sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="row" style="gap:8px;margin-bottom:4px"><button class="btn small" data-click="newPerson">+ Person</button><button class="btn small ghost" data-click="newGroup">+ Group</button></div>
    ${(() => { const all = D().people.filter(p => p.kind !== 'group' && X().seen(p.id)).sort((a, b) => (b.kind === 'family') - (a.kind === 'family') || a.name.localeCompare(b.name));
      return `<div class="section"><h3>Everyone</h3><span class="kicker">${all.length}</span></div><div class="card list">${all.map(p => `<div class="item tap" data-click="person" data-arg="${esc(p.id)}">${avatar(p, 32)}<div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${p.kind === 'family' ? 'Family' : 'Travel companion'}${X().twoSides ? ' · ' + esc(sideLabel(p)) : ''}${p.admin ? ' · admin' : ''}${p.email && isAdmin() ? ' · signs in as ' + esc(p.email) : ''}</div></div><button class="btn small ghost" data-click="editPerson" data-arg="${esc(p.id)}">Edit</button></div>`).join('')}</div>`; })()}
    ${allGroups.length ? `<div class="section"><h3>Groups</h3><span class="kicker">${allGroups.length}</span></div><div class="card list">${allGroups.map(g => { const c = groups.find(x => x.id === g.id) || { trips: 0, miles: 0 }, m = membersOf(g.id); return `<div class="item tap" data-click="person" data-arg="${esc(g.id)}">${avatar(g.id, 32)}<div class="grow"><div class="t">${esc(g.name)}</div><div class="s">${m.length ? esc(m.map(x => P0(x).name).join(', ')) : 'Tap to add who\'s in it'}${c.trips ? ` · ${c.trips} trips` : ''}</div></div>${c.miles ? `<b class="mono">${fmt(c.miles)} mi</b>` : ''}<button class="btn small ghost" data-click="editPerson" data-arg="${esc(g.id)}">Edit</button></div>`; }).join('')}</div>` : ''}
    ${isAdmin() ? sidesCard() : ''}
`;
  });
}
function personDetail(id) {
  openSheet(() => P0(id).name, () => personHtml(id), body => {
    const sp = body.querySelector('#yearsTogether'); if (!sp) return;
    const c = companions(S.focus).find(x => x.id === id); if (!c) return;
    const yrs = Object.keys(c.years).sort(); if (yrs.length < 2) return;
    let tot = 0; lineChart(sp, [{ name: 'Miles together', color: 'var(--s1)', points: yrs.map(y => [new Date(+y, 11, 31), tot += c.years[y]]) }], { height: 160, unit: ' mi' });
  });
}
function personHtml(id) {
  const p = X().person[id]; if (!p) return '<div class="empty">Removed.</div>';
  const isMe = id === S.focus, c = companions(S.focus).find(x => x.id === id);
  const legs = D().legs.filter(l => has(l, id) && has(l, S.focus));
  const trips = uniq(legs.map(l => l.trip_id).filter(Boolean)).map(t => X().trip[t]).filter(Boolean).sort((a, b) => String(b.start_date) < String(a.start_date) ? -1 : 1);
  const countries = uniq(legs.flatMap(groundCountries).concat(D().stays.filter(s => has(s, id) && has(s, S.focus)).map(s => X().countryOf(s.place))).filter(Boolean));
  const stories = D().stories.filter(s => has(s, id) || s.author === id), photos = D().photos.filter(ph => has(ph, id) || (ph.trip_id && trips.some(t => t.id === ph.trip_id))).slice(0, 12);
  const Q = p.kind === 'family' ? person(id) : null;
  const longest = legs.slice().sort((a, b) => num(b.miles) - num(a.miles))[0];
  return `<div class="row" style="gap:16px;align-items:center">${avatar(p, 92)}<div class="grow"><h2 style="margin:0">${esc(p.name)}</h2>
      <div class="small muted">${p.kind === 'family' ? 'Family' : p.kind === 'group' ? 'Group' + (isDate(p.started) ? ` · since ${niceDate(p.started)}` : '') : 'Travel companion'}${p.email && isAdmin() ? ' · ' + esc(p.email) : ''}</div>
      <div class="row wrap" style="gap:6px;margin-top:8px"><button class="btn small ghost" data-click="facePhoto" data-arg="${esc(id)}">📷 ${p.photo ? 'Change' : 'Add'} photo</button><button class="btn small ghost" data-click="editPerson" data-arg="${esc(id)}">Edit</button>
      ${p.kind === 'family' && id !== S.focus ? `<button class="btn small gold" data-click="focus" data-arg="${esc(id)}">View as ${esc(p.name)}</button>` : ''}</div></div></div>
    ${p.kind === 'group' ? `<div class="section"><h3>Who's in it</h3><button class="btn small ghost" data-click="editPerson" data-arg="${esc(id)}">Change</button></div>${membersOf(id).length ? `<div class="people-grid">${membersOf(id).map(m => `<div class="person" data-click="person" data-arg="${esc(m)}">${avatar(m, 56)}<div class="n">${esc(P0(m).name)}</div></div>`).join('')}</div>` : '<div class="empty">No one yet. Tap Change to pick who\'s in this group.</div>'}` : ''}
    ${Q ? `<div class="section"><h3>${esc(p.name)}'s travel</h3></div><div class="grid">${statCard(fmt(Q.miles), 'miles')}${statCard(Q.visited.length, 'countries')}${statCard(Q.states50.length + '/50', 'states')}${statCard(fmt1(Q.miles / EARTH) + '×', 'around the Earth')}</div>` : ''}
    ${!isMe && c ? `<div class="section"><h3>With ${esc(P0(S.focus).name)}</h3></div>
      <div class="grid">${statCard(fmt(c.miles), 'miles together')}${statCard(c.trips, 'trips together')}${statCard(c.legs, 'flights & drives')}${statCard(countries.length, 'countries together')}</div>
      <p class="small">First trip together ${niceDate(c.first) || '?'}; most recent ${niceDate(c.last) || '?'}.${longest ? ` Longest ride together: ${esc(legName(longest))}, ${fmt(longest.miles)} mi.` : ''}${countries.length ? ` Countries: ${esc(countries.join(', '))}.` : ''}</p>
      <div id="yearsTogether"></div>` : ''}
    ${clipsHtml(D().clips.filter(c => c.person_id === id), true)}
    ${stories.length ? `<div class="section"><h3>Stories</h3></div>${stories.map(s => storyCard(s)).join('')}` : ''}
    ${photos.length ? `<div class="section"><h3>Photos</h3></div>${photoGrid(photos)}` : ''}
    ${(() => { const sm = D().summits.filter(x => has(x, id) && (isMe || has(x, S.focus)) && (x.status || 'Climbed') === 'Climbed'); return sm.length ? `<div class="section"><h3>${isMe ? 'Summits' : 'Summits together'} (${sm.length})</h3></div><div class="card list">${sm.map(summitRow).join('')}</div>` : ''; })()}
    ${trips.length ? `<div class="section"><h3>Trips together (${trips.length})</h3></div>${trips.map(tripCard).join('')}` : ''}
    ${p.kind === 'family' && id !== S.focus && sharedStays(id).length ? `<div class="card"><b>Fill in ${esc(p.name)}'s nights</b><p class="small muted">${sharedStays(id).length} of ${esc(P0(S.focus).name)}'s stays are on trips you took together but don't list ${esc(p.name)} yet.</p><button class="btn small" data-click="shareStays" data-arg="${esc(id)}">Add ${esc(p.name)} to those stays</button></div>` : ''}
    ${p.kind !== 'group' ? homeLedger(id) : ''}`;
}
function sharedStays(id) {
  const trips = new Set(D().legs.filter(l => has(l, id) && l.trip_id).map(l => l.trip_id));
  return D().stays.filter(s => trips.has(s.trip_id) && has(s, S.focus) && !has(s, id));
}
// people a group probably has: whoever is on at least half of the rows tagged with it
function suggestMembers(gid) {
  const rows = D().trips.filter(t => (t.groups || []).includes(gid)).map(t => ({ people: tripWho(t.id) })); if (!rows.length) return [];
  const n = {}; rows.forEach(r => (r.people || []).forEach(x => { if (x !== gid && !isGroup(x)) n[x] = (n[x] || 0) + 1; }));
  return Object.keys(n).filter(x => n[x] >= rows.length / 2);
}
function personForm(id, kind) {
  const p = id ? X().person[id] : { kind: kind || 'person' };
  const mem = id && p.kind === 'group' ? ((p.members || []).length ? p.members : suggestMembers(id)) : [];
  const everyone = D().people.filter(x => x.kind !== 'group' && x.id !== id).sort((a, b) => (b.kind === 'family') - (a.kind === 'family') || a.name.localeCompare(b.name));
  const tagged = id && p.kind === 'group' ? D().trips.filter(t => (t.groups || []).includes(id)).length : 0;
  openSheet(id ? 'Edit ' + (p.kind === 'group' ? 'group' : 'person') : kind === 'group' ? 'New group' : 'New person', `<form id="personF">${field({ k: 'name', label: 'Name', value: p.name, ph: kind === 'group' ? 'Family, Roommates, Church team…' : '' })}
    ${!isAdmin() ? `<input type="hidden" name="kind" value="${esc(p.kind)}">` : field({ k: 'kind', label: 'This is', type: 'select', options: [['person', 'A travel companion'], ['family', 'Family'], ['group', 'A group of people (like Family or a team)']], value: p.kind })}
    <div data-show="group"><label>Who's in it</label><div class="pick" id="memberPick" data-skip>${everyone.map(x => `<label>${avatar(x.id, 24)}<input type="checkbox" name="members" value="${esc(x.id)}" ${mem.includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>
      <div class="row" style="margin-top:6px" data-skip><input id="newMemberName" placeholder="Add someone new…"><button type="button" class="btn small ghost" data-click="addMember">Add</button></div>
      ${'started' in (D().people[0] || {}) ? field({ k: 'started', label: 'Began on (optional)', type: 'date', value: p.started, hint: 'For a new family, the wedding day. Before it, replays show everyone with the family they grew up in. Kids join on their birthday.' }) : ''}
      <p class="tiny muted" style="margin:6px 0 0">On any flight, drive or stay, tap the group to tick everyone in it at once. Each person still counts on their own.</p>
      ${tagged ? `<label class="check" data-skip style="margin-top:8px"><input type="checkbox" id="tagPast"> Also add these people to the ${tagged} trips already labeled ${esc(p.name)}</label>` : ''}</div>
    ${isAdmin() ? `<div data-show="family">${field({ k: 'email', label: 'Email they sign in with', type: 'email', value: p.email, hint: 'Adding an email lets them sign in and see the app.' })}
      <label class="check" style="margin-top:8px"><input type="checkbox" name="admin" ${p.admin ? 'checked' : ''}> Admin: can invite people and choose their side</label></div>
      <div data-show="person family">${field({ k: 'side', label: 'Side of the family', type: 'select', options: [['1', X().sideNames[1]], ['2', X().sideNames[2]], ['both', 'Both sides']], value: id ? (p.side || '1') : (S.side === 'all' ? sidesOf(S.me)[0] : S.side) })}</div>` : ''}
    <div data-show="person family">${field({ k: 'birthday', label: 'Birthday', type: 'date', value: p.birthday })}</div>
    ${field({ k: 'notes', label: 'Notes', type: 'textarea', value: p.notes })}
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${id && id !== (S.me || {}).id && isAdmin() ? `<button type="button" class="btn danger" data-click="deletePerson" data-arg="${esc(id)}">Delete</button>` : ''}</div></form>`, body => {
    const f = body.querySelector('#personF'), kindSel = f.querySelector('[name=kind]');
    const show = () => f.querySelectorAll('[data-show]').forEach(d => d.style.display = d.dataset.show.split(' ').includes(kindSel.value) ? '' : 'none');
    kindSel.addEventListener('change', show); show();
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const rec = readForm(e.target); if (!rec.name) throw new Error('Add a name.');
      if (!isAdmin() && rec.kind === 'family' && p.kind !== 'family') throw new Error('Ask an admin to add family with a login.');
      if (rec.kind !== 'family') rec.email = rec.email || null;
      if (isAdmin()) { rec.admin = rec.kind === 'family' && !!f.querySelector('[name=admin]:checked'); if (rec.kind === 'group') delete rec.side; }
      else if (!id) rec.side = S.side === 'all' ? sidesOf(S.me)[0] : S.side;
      if (S.dbVersion < 29) { delete rec.side; delete rec.admin; }
      if (rec.kind === 'group') { rec.members = [...f.querySelectorAll('#memberPick input:checked')].map(i => i.value); rec.birthday = null; }
      else { if (p.kind === 'group') rec.members = []; delete rec.started; }
      rec.id = id || rec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '-' + newId().slice(0, 3);
      try { await save('people', rec); }
      catch (err) { if (/members/.test(err.message)) throw new Error('Run update 14 in Supabase first, then save the group again.'); throw err; }
      const past = f.querySelector('#tagPast');
      if (past && past.checked && rec.members.length) {
        const was = t => rec.members.filter(m => bornBy(m, t.start_date)), trips = D().trips.filter(t => (t.groups || []).includes(rec.id) && was(t).some(m => !tripWho(t.id).includes(m)));
        if (trips.length) await saveMany('trips', trips.map(t => { const c = Object.assign({}, t, { people: uniq((t.people || []).concat(was(t))) }); delete c.created_at; return c; }));
      }
      toast('Saved'); closeSheet(); refresh();
    }); };
  });
}

// ------------------------------------------------------------------ STATS
// listed as countries of their own, but nobody's first time abroad
const US_ISLANDS = ['Puerto Rico', 'Guam', 'Virgin Islands (U.S.)', 'American Samoa', 'Northern Mariana Islands'];
// Everything that could be worth a big card for someone; facts.js picks the best few
function factsFor(P) {
  const key = 'facts:' + P.id; if (S.cache[key]) return S.cache[key];
  const best = (a, f) => a.slice().sort((x, y) => f(y) - f(x))[0], town = p => String(p || '').split(',')[0], n = nerd(P), sure = t => t.date_confidence === 'Exact' || !t.date_confidence;
  const day = best(travelDays(P.legs).filter(realDay), t => t.hours), trips = P.trips.filter(t => !isPlanned(t)), many = best(trips.map(t => ({ t, c: tripCountries(t.id).length })), x => x.c), long = best(trips.filter(sure), tripDays);
  const year = sumBy(P.legs.filter(l => isDate(l.date) && l.date <= S.today), l => l.date.slice(0, 4), l => num(l.miles))[0], back = mostVisited(P, yearSlice(P, 'All')).byVisits[0];
  const high = best(summits(P.id).climbed.map(x => ({ x, ft: num(x.elevation_ft || (fourteenerOf(x) || {}).ft) })), x => x.ft), moving = P.nights.filter(x => x.transit).length;
  const out = P.nights.filter(x => x.country && x.country !== P.homeCountry && !(P.homeCountry === 'United States' && US_ISLANDS.includes(x.country))).sort((a, b) => a.d < b.d ? -1 : 1)[0], ot = out && X().trip[out.trip], age = out && ageOn((X().person[P.id] || {}).birthday, out.d);
  const f = [
    { k: 'laps', v: P.miles / EARTH, min: 1, big: fmt1(P.miles / EARTH) + '×', label: 'around the Earth', sub: `${fmt(P.miles)} miles in all` },
    n.far && { k: 'far', v: n.far[1], min: 2000, big: fmt(n.far[1]) + ' mi', label: 'farthest from home', sub: n.far[0], click: 'place', arg: n.far[0] },
    day && { k: 'day', v: day.hours, min: 12, big: (day.est ? '~' : '') + fmt1(day.hours) + ' h', label: 'longest travel day', sub: day.chain.join(' → '), click: 'travelDay', arg: day.id },
    many && { k: 'many', v: many.c, min: 3, big: many.c, label: 'countries in one trip', sub: many.t.name, click: 'trip', arg: many.t.id },
    long && { k: 'long', v: tripDays(long), min: 14, big: `${fmt(tripDays(long))} days`, label: 'longest trip', sub: long.name, click: 'trip', arg: long.id },
    year && { k: 'year', v: year[1], min: 8000, big: fmt(year[1]) + ' mi', label: `in ${year[0]}, the biggest year`, sub: `${fmt1(year[1] / EARTH)}× around the Earth in twelve months` },
    back && { k: 'back', v: back[1], min: 4, big: `${back[1]} times`, label: `back to ${town(back[0])}`, sub: back[2] ? `${fmt(back[2])} nights there in all` : 'Always just passing by', click: 'place', arg: back[0] },
    { k: 'abroad', v: P.nightsAbroad, min: 30, big: P.nightsAbroad >= 365 ? fmt1(P.nightsAbroad / 365.25) + ' years' : `${fmt(P.nightsAbroad)} nights`, label: `asleep outside ${P.homeCountry === 'United States' ? 'the US' : P.homeCountry}`, sub: `In ${P.visitedAbroad.length} countr${P.visitedAbroad.length === 1 ? 'y' : 'ies'}` },
    high && { k: 'high', v: high.ft, min: 9000, big: fmt(high.ft) + ' ft', label: 'highest point climbed', sub: `${high.x.peak}${isDate(high.x.date) ? ', ' + high.x.date.slice(0, 4) : ''}`, click: 'editSummit', arg: high.x.id },
    { k: 'moving', v: moving, min: 3, big: `${moving} nights`, label: 'slept on the way', sub: 'On a plane, a train, a boat or an airport floor' },
    { k: 'equator', v: n.equator, min: 2, big: `${n.equator} times`, label: 'across the equator', sub: n.dateline ? `And ${n.dateline} over the International Date Line` : '' },
    out && { k: 'first', first: true, big: age != null && (!ot || sure(ot)) ? `Age ${age}` : `${ot && !sure(ot) ? '~' : ''}${out.d.slice(0, 4)}`, label: 'first time abroad', sub: `${out.country}${ot ? ` · ${ot.name}` : ''}`, ...(ot ? { click: 'trip', arg: ot.id } : {}) },
  ].filter(Boolean);
  return S.cache[key] = f;
}
function factsHtml(P) {
  const peers = X().family.filter(p => p.id !== P.id).map(p => Object.fromEntries(factsFor(person(p.id)).map(f => [f.k, f.v])));
  const list = pickFacts(factsFor(P), peers);
  return list.length ? `<div class="facts">${list.map(f => `<div class="card${f.click ? ' tap' : ''}" ${f.click ? `data-click="${f.click}" data-arg="${esc(f.arg)}"` : ''}><b>${esc(f.big)}</b><div class="t">${esc(f.label)}</div><div class="s">${esc(f.sub)}</div>${f.top ? '<span class="chip gold">Most in the family</span>' : ''}</div>`).join('')}</div>` : '<div class="card empty">Add a few trips and the best facts show up here.</div>';
}
function renderStats() {
  if (!UI.statsAll && UI.statsYear === 'All') {
    const P = F();
    $('#page-stats').innerHTML = `<h1>${esc(P0(S.focus).name)}'s stats</h1>${factsHtml(P)}
      <div class="row wrap" style="gap:8px;margin-top:16px"><button class="btn" data-click="statsAll">All the numbers</button>${P.legs.some(l => String(l.date).startsWith(S.today.slice(0, 4))) ? `<button class="btn gold" data-click="wrapped" data-arg="${S.today.slice(0, 4)}">✨ Play ${S.today.slice(0, 4)} Wrapped</button>` : ''}</div>`;
    return;
  }
  const el = $('#page-stats'), P = F(), me = P0(S.focus);
  const years = uniq(P.nights.map(n => n.d.slice(0, 4)).concat(P.legs.map(l => yearOf(l.date)))).filter(Boolean).sort().reverse();
  const y = UI.statsYear, Y = yearSlice(P, y), n = nerd(P);
  const recs = records(P), cost = sum(P.legs, l => l.cost) + sum(P.stays, s => s.cost);
  el.innerHTML = `<div class="row between"><h1>${y === 'All' ? esc(me.name) + "'s numbers" : esc(y) + ' in review'}</h1><button class="btn small ghost" data-click="statsAll">‹ Just the highlights</button></div>
    <div class="seg" style="margin:8px 0 12px">${['All'].concat(years).map(v => `<button class="${y === v ? 'on' : ''}" data-click="statsYear" data-arg="${v}">${v === 'All' ? 'All time' : v}</button>`).join('')}</div>
    <div class="grid">${statCard(fmt(Y.miles), 'miles')}${statCard(Y.flights.length, 'flights')}${statCard(Y.trips.length, 'trips')}${statCard(Y.countries.length, y === 'All' && P.airportOnly.length ? `countries visited (+${P.airportOnly.length} airport only)` : 'countries visited')}${statCard(fmt(Y.abroad), 'nights abroad')}${statCard(Y.byState.length, 'US states slept in')}
      ${y === 'All' ? statCard(fmt1(P.daysAbroad / 7), `weeks abroad (${fmt1(P.daysAbroad / 365.25)} years)`) : ''}
      ${y === 'All' && P.homeAirport ? statCard(P.homeAirportFlights, `flights in/out of ${esc(P.homeAirport)}`) : ''}
      ${y === 'All' && cost ? statCard('$' + fmt(cost), 'logged costs') : ''}</div>
    ${y !== 'All' ? `<button class="btn gold" style="width:100%;margin-top:12px" data-click="wrapped" data-arg="${esc(y)}">✨ Play ${esc(y)} Wrapped</button>` : ''}
    ${y === 'All' ? `
    <div class="section"><h2>Miles over time</h2><span class="kicker">dashed lines = laps of Earth</span></div><div class="card"><div id="milesChart"></div></div>
    <div class="section"><h2>Countries collected</h2></div><div class="card"><div id="countryChart"></div></div>
    <div class="section"><h2>Passport</h2><span class="kicker">${P.visited.length} countries${P.airportOnly.length ? ` + ${P.airportOnly.length} airport only` : ''}</span></div><div class="card"><div class="passport">${passport(P)}</div></div>` : ''}
    <div class="section"><h2>Where you slept</h2><span class="kicker">each square is a night</span></div><div class="card" id="timelineCard">${timeline(P, y === 'All' ? S.today.slice(0, 4) : y)}</div>
    <div class="section"><h3>Nights away, by country</h3><span class="kicker">home not shown</span></div><div class="card">${bars(Y.byCountry.filter(r => r[0] !== P.homeCountry).slice(0, 20), { onClick: 'country', f: v => fmt(v) + ' n' })}</div>
    <div class="section"><h3>Nights away, by US state</h3></div><div class="card">${bars(Y.byState.filter(r => r[0] !== X().stateOf(P.homeNow)).slice(0, 20), { f: v => fmt(v) + ' n' })}</div>
    ${(() => { const mv = mostVisited(P, Y); return `<div class="section"><h2>Most visited places</h2><span class="kicker">home not shown</span></div>
    <div class="card"><h3>By visits</h3><p class="tiny muted" style="margin:0 0 6px">Each trip there counts once: a night's stay, or a drive, train, boat or hike that got you there. Flight layovers don't count.</p>${bars(mv.byVisits.slice(0, 15), { onClick: 'place', f: (v, r) => r[2] ? `${v}× · ${fmt(r[2])} n` : `${v}× · no nights` })}</div>
    <div class="card"><h3>By nights</h3>${bars(mv.byNights.slice(0, 15), { onClick: 'place', f: (v, r) => `${fmt(v)} n · ${r[2]}×`, color: 'var(--s2)' })}</div>`; })()}
    ${(() => { const h = hoursByMode(Y.legs); return h.rows.length ? `<div class="section"><h2>Hours on the move</h2><span class="kicker">${fmt(h.total)} h · ${fmt1(h.total / 24)} days</span></div>
    <div class="card">${bars(h.rows.map(r => [r.icon + ' ' + r.mode, r.hours, r]), { f: (v, r) => `${r[2].est ? '~' : ''}${fmt(v)} h` })}
      <p class="tiny muted" style="margin:8px 0 0">${h.rows.filter(r => r.est).length ? '~ = estimated from miles at typical speeds (plane 500 mph + 30 min taxiing, car 50, bus 35, train 40, boat 15, mixed 25, hiking 1.5). ' : ''}${h.timed ? `${h.timed} hike${h.timed === 1 ? ' uses' : 's use'} the logged time. ` : ''}${h.noMiles ? `${h.noMiles} with no miles left out.` : ''}</p></div>` : ''; })()}
    ${(() => { const td = travelDays(Y.legs).filter(realDay).sort((a, b) => b.hours - a.hours).slice(0, 10); return td.length ? `<div class="section"><h2>🏆 Longest travel days</h2><span class="kicker">door to door, ~hours</span></div>
    <div class="card list">${td.map((t, i) => `<div class="item tap" data-click="travelDay" data-arg="${esc(t.id)}"><span style="font-size:${i < 3 ? 22 : 15}px;min-width:28px;text-align:center">${['🥇', '🥈', '🥉'][i] || '#' + (i + 1)}</span><div class="grow"><div class="t">${tdIcons(t)} ${tdRoute(t)}</div><div class="s">${tdSub(t)}${t.trip_id && X().trip[t.trip_id] ? ' · ' + esc(X().trip[t.trip_id].name) : ''}</div></div><b class="mono">${t.est ? '~' : ''}${fmt1(t.hours)} h</b></div>`).join('')}
      <p class="tiny muted" style="margin:8px 0 0">A travel day is every flight and drive it took to get to the next place, back to back, through connections and layover nights. Hours are on the move (miles at typical speeds, like Hours on the move) plus ${CONNECT_H} h for each same-day connection; layover nights aren't counted as hours. A drive or boat trip over ${GROUND_DAY_H} h logged in one piece was probably several days, so it's left out.</p></div>` : ''; })()}
    ${y === 'All' ? `
    <div class="section"><h2>Nerd corner</h2><span class="kicker">🤓</span></div>
    <div class="nerd">
      ${nerdCard(fmt(n.hoursInAir) + ' h', 'in the air', `${fmt1(n.hoursInAir / 24)} days strapped to a seat (at 500 mph plus taxiing)`)}
      ${nerdCard(fmt(n.tz), 'time zones crossed', 'Every flight\'s longitude change ÷ 15°')}
      ${nerdCard(fmt1(P.miles / LIGHT_MPS) + ' s', 'at light speed', `Light would cover your ${fmt(P.miles)} miles in ${fmt1(P.miles / LIGHT_MPS)} seconds`)}
      ${n.far ? nerdCard(fmt(n.far[1]) + ' mi', 'farthest from home', `${esc(n.far[0])}. That's ${pct(n.far[1], 12450)}% of the way to the point on the exact opposite side of Earth.`) : ''}
      ${nerdCard(n.equator, 'equator crossings', `Plus ${n.dateline} over the International Date Line and ${n.meridian} over the prime meridian`)}
      ${nerdCard(fmt1(n.awayPct) + '%', 'of nights away', `${fmt(n.awayN)} of ${fmt(P.nights.length)} nights since ${yearOf(P.nights[0] && P.nights[0].d)}`)}
      ${nerdCard(fmt(P.flights.length ? P.flightMiles / P.flights.length : 0) + ' mi', 'average flight', `${P.flights.length} flights, ${fmt(P.flightMiles)} miles`)}
      ${n.dow ? nerdCard(esc(n.dow[0]), 'favorite travel day', `${n.dow[1]} flights and drives. Busiest month: ${n.month ? esc(n.month[0]) : '?'}`) : ''}
      ${nerdCard([n.north, n.south].map(x => esc((x || '').split(',')[0])).join(' ↕ '), 'northernmost ↕ southernmost', [n.east, n.west].map(x => esc((x || '').split(',')[0])).join(' ↔ ') + ' east to west')}
      <div class="card"><b>${n.letters.length}/26</b><div class="s">airport alphabet: first letters of airports used</div><div class="mono" style="margin-top:6px;letter-spacing:3px;font-size:15px">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(c => n.letters.includes(c) ? `<b style="display:inline;font-size:15px;color:var(--accent-2)">${c}</b>` : `<span style="opacity:.25">${c}</span>`).join('')}</div></div>
    </div>
    <div class="section"><h2>Badges</h2><span class="kicker">${badges(P).filter(b => b.done).length} of ${badges(P).length}</span></div><div class="badges">${badges(P).map(badgeHtml).join('')}</div>
    <div class="section"><h2>Continents</h2><span class="kicker">${P.continents.length}/7</span></div>
    <div class="card list">${CONTINENTS.map(c => { const k = P.visited.filter(v => X().continent[v] === c).length; return `<div class="item"><div class="grow">${P.continents.includes(c) ? '✅' : '⬜'} ${c}</div><div class="s mono">${k} countr${k === 1 ? 'y' : 'ies'}</div></div>`; }).join('')}</div>
    <div class="section"><h2>Records</h2></div><div class="card list">${recs.map(r => `<div class="item${r.td ? ' tap" data-click="travelDay" data-arg="' + esc(r.td) : ''}"><div class="grow"><div class="t">${esc(r.label)}</div><div class="s">${esc(r.sub)}</div></div><b class="mono">${esc(r.value)}</b></div>`).join('')}</div>
    <div class="section"><h2>Top lists</h2></div>${topLists(P)}
    <div class="section"><h2>Streaks and gaps</h2></div><div class="card list">${streaks(P).map(r => `<div class="item"><div class="grow"><div class="t">${esc(r.label)}</div><div class="s">${esc(r.sub || '')}</div></div><b class="mono">${esc(r.value)}</b></div>`).join('')}</div>
    <div class="section"><h3>Miles by trip type</h3></div><div class="card">${bars(sumBy(P.trips, t => t.trip_type || 'Other', t => tripMiles(t.id)), { f: v => fmt(v) + ' mi' })}</div>
    ${P.trips.some(t => t.organization) ? `<div class="section"><h3>Miles by organization</h3></div><div class="card">${bars(sumBy(P.trips.filter(t => t.organization), t => t.organization, t => tripMiles(t.id)), { f: v => fmt(v) + ' mi' })}</div>` : ''}
    <div class="section"><h2>Bucket list</h2><button class="btn small ghost" data-click="addWish">+ Country</button></div><div class="card">${bucketList(P)}</div>` : ''}`;
  if (y === 'All') {
    const legs = P.legs.filter(l => isDate(l.date)).sort((a, b) => a.date < b.date ? -1 : 1);
    let tot = 0; const pts = legs.map(l => [new Date(l.date + 'T12:00'), tot += num(l.miles)]);
    lineChart($('#milesChart'), [{ name: 'Miles', color: 'var(--s1)', points: pts }], { refs: [1, 2, 3, 4, 5, 10, 15, 20, 30, 40].map(k => ({ y: k * EARTH, label: `${k}× Earth` })), yFmt: v => v >= 1000 ? fmt(v / 1000) + 'k' : fmt(v), unit: ' mi' });
    const first = firstVisits(P); let c = 0;
    lineChart($('#countryChart'), [{ name: 'Countries', color: 'var(--s2)', points: first.map(([, d]) => [new Date(d + 'T12:00'), ++c]) }], { step: true, height: 180, unit: ' countries' });
  }
}
// Places you keep going back to (not any of your homes). A visit = one trip that slept there or got there by
// ground (car, bus, train, boat, hike); nights and legs with no trip count on their own. Flight arrivals alone are layovers.
function mostVisited(P, Y) {
  const homes = new Set(P.homes.map(h => h.place)), m = {};
  const get = p => m[p] || (m[p] = { visits: new Set(), nights: 0 });
  let prev = '', run = '';
  Y.nights.forEach(n => {
    if (!n.away || n.transit || homes.has(n.place)) { prev = ''; return; }
    const r = get(n.place); r.nights++;
    // a night with no trip: consecutive nights at the same place are one visit
    if (!n.trip && prev !== 'n:' + n.place) run = n.d;
    r.visits.add(n.trip ? 't:' + n.trip : 'n:' + run);
    prev = (n.trip ? 't:' : 'n:') + n.place;
  });
  Y.legs.filter(l => !isFlight(l) && l.to_place && !homes.has(l.to_place) && X().ll[l.to_place]).forEach(l => get(l.to_place).visits.add(l.trip_id ? 't:' + l.trip_id : 'd:' + (l.date || l.id)));
  const rows = Object.entries(m).map(([p, r]) => ({ p, v: r.visits.size, n: r.nights }));
  return {
    byVisits: rows.slice().sort((a, b) => b.v - a.v || b.n - a.n).map(r => [r.p, r.v, r.n]),
    byNights: rows.filter(r => r.n).sort((a, b) => b.n - a.n || b.v - a.v).map(r => [r.p, r.n, r.v]),
  };
}
// Hours spent getting places, by how you went. Hikes use the time in their notes ("6 h 24 m") when there is one;
// everything else is miles at a typical speed, so it's marked estimated.
const MODE_MPH = { Flight: 500, Car: 50, Bus: 35, Train: 40, Boat: 15, Overland: 25, Hike: 1.5 };
function hoursByMode(legs) {
  const m = {}; let timed = 0, noMiles = 0;
  legs.forEach(l => {
    const mode = MODE_MPH[l.mode] ? l.mode : 'Car', r = m[mode] || (m[mode] = { mode, hours: 0, est: false, icon: legIcon({ mode }) });
    const t = l.mode === 'Hike' && /(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\b(?:\s*(\d+)\s*m)?/i.exec(String(l.notes || ''));
    if (t) { r.hours += Number(t[1]) + (Number(t[2]) || 0) / 60; timed++; return; }
    const mi = num(l.miles); if (!mi) { noMiles++; return; }
    r.hours += mi / MODE_MPH[mode] + (mode === 'Flight' ? 0.5 : 0); r.est = true;
  });
  const names = { Flight: 'Plane', Car: 'Car', Bus: 'Bus', Train: 'Train', Boat: 'Boat', Overland: 'Mixed', Hike: 'On foot' };
  const rows = Object.values(m).filter(r => r.hours >= 0.05).map(r => Object.assign(r, { mode: names[r.mode] })).sort((a, b) => b.hours - a.hours);
  return { rows, total: sum(rows, r => r.hours), timed, noMiles };
}
// one flight or drive's hours: a hike's logged time, else its miles at typical speeds (+30 min taxiing for a flight)
function legHours(l) {
  const t = l.mode === 'Hike' && /(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\b(?:\s*(\d+)\s*m)?/i.exec(String(l.notes || ''));
  if (t) return Number(t[1]) + (Number(t[2]) || 0) / 60;
  const mi = num(l.miles), mode = MODE_MPH[l.mode] ? l.mode : 'Car';
  return mi ? mi / MODE_MPH[mode] + (mode === 'Flight' ? 0.5 : 0) : 0;
}
// Travel days: every flight, drive, train or bus it took to get to the next place, back to back. Legs on one trip
// join when the next one leaves from where the last one got to, the same day it got there, or after only
// layover (in-transit) nights there. Nothing is stored: they're worked out from the legs and nights already logged.
const CONNECT_H = 1.5, GROUND_DAY_H = 18;
// for awards: a drive or boat logged as one leg but too long for one day (a 3-day road trip home) isn't a travel day
const realDay = t => t.hours > 0 && (t.told || t.ground <= GROUND_DAY_H);
function travelDays(legs) {
  const out = [], arr = l => isDate(l.end_date) && l.end_date > l.date ? l.end_date : l.date;
  const transitNight = (tid, place, d) => (X().staysByTrip.get(tid) || []).some(s => s.in_transit && s.arrive <= d && d < s.leave && samePlace(s.place, place));
  groupBy(legs.filter(l => isDate(l.date)), l => l.trip_id || '').forEach((ls, tid) => {
    let cur = null;
    orderLegs(ls).forEach(l => {
      const p = cur && cur.legs[cur.legs.length - 1], a = p && arr(p), gap = p ? daysBetween(a, l.date) : -1;
      const joins = p && legsMeet(p, l) && gap >= 0 && gap <= 7 && (!gap || Array.from({ length: gap }, (_, k) => addDays(a, k)).every(d => transitNight(tid, p.to_place, d)));
      if (joins) { cur.legs.push(l); cur.layNights += gap; if (!gap) cur.connections++; }
      else out.push(cur = { trip_id: tid, legs: [l], layNights: 0, connections: 0 });
    });
  });
  return out.map(t => {
    const f = t.legs[0], z = t.legs[t.legs.length - 1], moving = sum(t.legs, legHours), said = t.legs.find(l => num(l.door_hours) > 0), told = said ? num(said.door_hours) : 0;
    return Object.assign(t, { told, id: f.id, from: f.from_place, to: z.to_place, start: f.date, end: arr(z), miles: sum(t.legs, l => num(l.miles)), moving,
      hours: told || moving + t.connections * CONNECT_H, ground: sum(t.legs.filter(l => !isFlight(l)), legHours), est: !told && t.legs.some(l => !(l.mode === 'Hike' && /\d\s*h/i.test(l.notes || ''))),
      chain: [f.from_place].concat(t.legs.map(l => l.to_place)).map(p => String(p || '?').split(',')[0]), codes: f.from_airport && t.legs.every(isFlight) ? [f.from_airport].concat(t.legs.map(l => l.to_airport)) : null });
  });
}
// one travel day, leg by leg: each flight or drive (tap to edit it), the connection or layover nights between,
// and the totals. Opened from a trip's travel days, the longest travel days and the records.
// The sheet follows the day by its legs, so it stays open on the same day after you add, edit or remove one.
let tdIds = new Set();
const tdFind = () => {
  const l0 = D().legs.find(l => tdIds.has(l.id)); if (!l0) return null;
  const t = travelDays(X().legsByTrip.get(l0.trip_id) || [l0]).filter(x => x.legs.some(l => tdIds.has(l.id))).sort((a, b) => b.legs.length - a.legs.length)[0];
  if (t) tdIds = new Set(t.legs.map(l => l.id)); return t;
};
function travelDaySheet(legId) {
  tdIds = new Set([legId]); if (!tdFind()) return;
  openSheet('Travel day', () => tdHtml(tdFind()), body => {
    const f = body.querySelector('#doorF'), t = tdFind(); if (f && t) f.onsubmit = e => { e.preventDefault(); submit(async () => { await saveDoor(t, body.querySelector('#doorH').value); toast('Saved'); closeSheet(); refresh(); }); };
  });
}
function tdHtml(t) {
  if (!t) return '<div class="empty">This travel day has no flights or drives left.</div>';
  const trip = X().trip[t.trip_id], short = p => esc(String(p || '?').split(',')[0]);
  const arr = l => isDate(l.end_date) && l.end_date > l.date ? l.end_date : l.date;
  const add = (l, where, text) => `<button class="btn small ghost td-add" data-click="tdLeg" data-arg="${esc(l.id + '|' + where)}">${text}</button>`;
  const rows = t.legs.map((l, i) => {
    const h = legHours(l), nx = t.legs[i + 1], gap = nx ? daysBetween(arr(l), nx.date) : 0;
    const what = isFlight(l) && l.from_airport ? `${esc(l.from_airport)} → ${esc(l.to_airport || '?')}` : `${short(l.from_place)} → ${short(l.to_place)}`;
    return `<div class="item tap" data-click="editLeg" data-arg="${esc(l.id)}"><span class="icon">${legIcon(l)}</span><div class="grow"><div class="t">${what}${l.flight_no ? ' · ' + esc(l.flight_no) : ''}</div>
        <div class="s">${esc(l.mode)} · ${niceDate(l.date)}${overnightLeg(l) ? ' → ' + niceDate(l.end_date) + ' (overnight)' : ''} · ${l.miles ? fmt(l.miles) + ' mi' : 'no miles'}${isFlight(l) && l.from_place ? ` · ${short(l.from_place)} → ${short(l.to_place)}` : ''}</div></div><b class="mono">${h ? '~' + fmt1(h) + ' h' : ''}</b><span class="icon">✎</span></div>
      ${nx ? `<div class="item" style="opacity:.75"><span class="icon">${gap ? '🛏' : '⏱'}</span><div class="grow"><div class="s">${gap ? `Layover in ${short(l.to_place)}: ${gap} night${gap === 1 ? '' : 's'}` : `Connection in ${short(l.to_place)} (~${CONNECT_H} h counted)`}</div></div>${add(l, 'after', '＋ Leg here')}</div>` : ''}`;
  }).join('');
  const f = t.legs[0], z = t.legs[t.legs.length - 1];
  return `<div class="card"><div class="kicker">${tdWhen(t)}</div><h2 style="margin:4px 0">${tdIcons(t)} ${tdRoute(t)}</h2>
      <div class="small muted">${short(t.from)} to ${short(t.to)}${trip ? ' · ' + esc(trip.name) : ''}</div>
      <div class="grid" style="margin-top:10px">${statCard((t.est ? '~' : '') + fmt1(t.hours), 'hours door to door')}${statCard(fmt(t.miles), 'miles')}${statCard(t.legs.length, 'flights and drives')}${statCard(t.layNights, 'layover nights')}</div></div>
    <div class="card list" style="margin-top:10px">${rows}</div>
    <div class="row wrap" style="gap:8px;margin-top:8px">${add(f, 'before', `＋ Leg before ${short(f.from_place)}`)}${add(z, 'after', `＋ Leg after ${short(z.to_place)}`)}</div>
    <p class="tiny muted">Tap a line to edit it, or add a flight, drive, train or bus before, between or after. Hours are on the move (miles at typical speeds) plus ${CONNECT_H} h for each same-day connection; layover nights aren't counted as hours.${t.told ? ' This day uses the time you were told instead.' : ''}</p>
    ${hasDoor() ? `<form id="doorF" class="card" style="margin-top:10px"><label for="doorH">Know the real time, door to door?</label><div class="row" style="gap:8px"><input id="doorH" class="grow" value="${t.told || ''}" placeholder="55 hours" autocomplete="off"><button class="btn small">Save</button></div><div class="tiny muted" style="margin-top:3px">It replaces the app's guess everywhere. Clear it to go back to the guess.</div></form>` : ''}
    ${trip ? `<button class="btn ghost" style="width:100%;margin-top:8px" data-click="trip" data-arg="${esc(trip.id)}">Open ${esc(trip.name)}</button>` : ''}
    <button class="btn danger" style="width:100%;margin-top:8px" data-click="tdDelete" data-arg="${esc(f.id)}">🗑 Delete this travel day</button>`;
}
// a new leg on a travel day: "before" ends where the first leg starts; "after" starts where that leg ended, the day
// it got there. Same trip, people and kind of travel as the leg beside it.
// deleting a travel day removes every flight or drive in it, and the layover nights in between
// (nights slept in transit inside the day). Where you stayed before and after is left alone.
async function tdDelete(legId) {
  tdIds = new Set([legId]); const t = tdFind(); if (!t) return;
  if (!t.legs.every(mayRow)) return toast(NOT_YOURS, true);
  const lay = (X().staysByTrip.get(t.trip_id) || []).filter(s => s.in_transit && s.arrive >= t.start && s.leave <= t.end && mayRow(s));
  const what = `${rides(t.legs)}${lay.length ? ` and ${lay.length} layover night stay${lay.length === 1 ? '' : 's'}` : ''}`;
  if (!confirm(`Delete this travel day (${tdWhen(t)}, ${String(t.chain.join(' → '))})? That removes ${what}. This can't be undone.`)) return;
  await submit(async () => {
    for (const l of t.legs) await remove('legs', l.id);
    for (const s of lay) await remove('stays', s.id);
    toast('Travel day deleted'); closeSheet(); refresh();
  });
}
// A place between two others on the route: on the way from the place above to the next one. Nights there come
// out of the place above (its last nights), so nothing after it moves. The next leg now starts here.
function insStop(arg) {
  const [id, nextId, ...rest] = arg.split('|'), from = rest.join('|'), nx = D().legs.find(l => l.id === nextId); if (!nx) return;
  const d = nx.date, short = p => esc(String(p || '?').split(',')[0]);
  let spare = 0; if (isDate(d)) while (spare < 60) { const st = nightStay(id, addDays(d, -spare - 1)); if (!st || st.in_transit || !samePlace(st.place, from)) break; spare++; }
  const STOP_NIGHTS = [[0, 'Just passed through'], ...Array.from({ length: spare }, (_, k) => [k + 1, `${k + 1} night${k ? 's' : ''} (the last of ${short(from)}'s)`])];
  openSheet('Add a place here', `${datalists()}<form id="insF">
    <p class="small muted" style="margin:0 0 8px">Between ${short(from)} and ${short(nx.to_place)}${isDate(d) ? `, on ${niceDate(d)}` : ''}.</p>
    ${field({ k: 'place', label: 'Where', value: '', list: 'placesList', hint: placeHint })}
    <div class="two">${field({ k: 'mode', label: `How you got there from ${short(from)}`, type: 'select', options: MODES.map(m => m === 'Overland' ? [m, MIXED] : m), value: nx.mode === 'Flight' ? 'Car' : nx.mode })}${field({ k: 'nights', label: 'Nights there', type: 'select', options: STOP_NIGHTS, value: 0 })}</div>
    <p class="tiny muted">The ${esc(nx.mode === 'Flight' ? 'flight' : 'leg')} to ${short(nx.to_place)} then leaves from here, on the same day as before. Nights here are taken from the end of your time in ${short(from)}. Change any of it later by tapping it.</p>
    <div class="row" style="margin-top:16px"><button class="btn grow">Add it</button></div></form>`, body => {
    const f = body.querySelector('#insF');
    f.onsubmit = e => { e.preventDefault(); submit(async () => {
      const r = readForm(f), place = await placeFor(r.place); if (!place) throw new Error('Where was it? Type a town, or pick it on the map.');
      const n = Math.min(Number(r.nights) || 0, spare), a = X().ll[from], b = X().ll[place], d0 = n ? addDays(d, -n) : d;
      const leg = { id: newId(), trip_id: id, mode: r.mode, date: isDate(d0) ? d0 : null, from_place: from, to_place: place, people: (nx.ownPeople || []).slice(), date_confidence: nx.date_confidence || (isDate(d) ? 'Exact' : null),
        miles: a && b ? Math.round(hav(a, b) * (r.mode === 'Flight' ? 1 : 1.25)) : null, ...(S.dbVersion >= 18 ? { miles_source: 'estimate' } : {}) };
      await save('legs', leg);
      const moved = { id: nx.id, trip_id: nx.trip_id, mode: nx.mode, from_place: place };
      if (!n && nx.seq != null && S.dbVersion >= 20) moved.seq = null;
      await save('legs', moved);
      if (n) await setNights(id, d0, n, place, false);
      toast(`Added ${place.split(',')[0]}${n ? `, ${n} night${n === 1 ? '' : 's'}` : ''}`); closeSheet(); refresh();
    }); };
  });
}
// the town a flight's airport is in (Denver for DEN), when the flight is saved from somewhere else
const apTown = (l, side) => { const a = isFlight(l) && X().airport[l[side + '_airport']]; return a && a.place && !samePlace(a.place, l[side + '_place']) ? a.place : ''; };
function tdLeg(arg) {
  const i = arg.lastIndexOf('|'), id = arg.slice(0, i), where = arg.slice(i + 1), l = D().legs.find(x => x.id === id); if (!l) return;
  const arr = isDate(l.end_date) && l.end_date > l.date ? l.end_date : l.date, before = where === 'before';
  const prefill = Object.assign({ mode: l.mode, trip_id: l.trip_id || '', people: (l.people || []).slice(), date_confidence: l.date_confidence || null },
    before ? { date: l.date, to_place: apTown(l, 'from') || l.from_place, to_airport: isFlight(l) ? l.from_airport : null, from_place: '' }
      : { date: arr, from_place: apTown(l, 'to') || l.to_place, from_airport: isFlight(l) ? l.to_airport : null, to_place: '' });
  legForm({ trip: l.trip_id, title: before ? 'Leg before this one' : 'Next leg', prefill, onSaved: rec => tdIds.add(rec.id) });
}
// the door-to-door time someone remembers is kept on the travel day's first leg
const hasDoor = () => 'door_hours' in (D().legs[0] || {});
async function saveDoor(t, text) {
  const h = readHours(text); if (Number.isNaN(h)) throw new Error('Type the time like "55 hours" or "9:30".');
  const rows = t.legs.filter((l, i) => i === 0 ? num(l.door_hours) !== num(h) : l.door_hours != null).map(l => ({ id: l.id, trip_id: l.trip_id, mode: l.mode, door_hours: l === t.legs[0] ? h : null }));
  if (rows.length) await saveMany('legs', rows);
}
// "2 flights and 1 drive" instead of "3 legs"
function rides(legs) {
  const names = { Flight: 'flight', Car: 'drive', Train: 'train', Bus: 'bus ride', Boat: 'boat ride', Hike: 'hike' }, n = {};
  legs.forEach(l => { const k = names[l.mode] || 'mixed ride'; n[k] = (n[k] || 0) + 1; });
  const out = Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${k}${c === 1 ? '' : 's'}`);
  return out.length < 2 ? out.join('') : out.slice(0, -1).join(', ') + ' and ' + out[out.length - 1];
}
const tdRoute = t => esc((t.codes && t.codes.every(Boolean) ? t.codes : t.chain).join(' → '));
const tdWhen = t => niceDate(t.start) + (t.end !== t.start ? ' – ' + niceDate(t.end) : '');
const tdIcons = t => uniq(t.legs.map(legIcon)).join('');
const tdSub = t => `${tdWhen(t)} · ${rides(t.legs)}${t.layNights ? ` · ${t.layNights} layover night${t.layNights === 1 ? '' : 's'}` : ''} · ${fmt(t.miles)} mi`;
const nerdCard = (big, label, sub) => `<div class="card"><b>${big}</b><div class="t" style="font-weight:600">${label}</div><div class="s">${sub}</div></div>`;
function firstVisits(P) {
  const m = {};
  P.nights.forEach(n => { if (n.country && (!m[n.country] || n.d < m[n.country])) m[n.country] = n.d; });
  P.legs.filter(l => isDate(l.date)).forEach(l => groundCountries(l).forEach(c => { if (c && (!m[c] || l.date < m[c])) m[c] = l.date; }));
  return Object.entries(m).sort((a, b) => a[1] < b[1] ? -1 : 1);
}
function passport(P) {
  const first = firstVisits(P), nights = {}; P.nights.forEach(n => nights[n.country] = (nights[n.country] || 0) + 1);
  const cols = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s7)', 'var(--s8)', 'var(--s6)'];
  const layover = P.airportOnly.map(c => `<div class="pstamp" data-click="country" data-arg="${esc(c)}" style="color:var(--muted);border-style:dashed;opacity:.6">${esc(c)}<small>airport only</small></div>`).join('');
  return first.map(([c, d], i) => `<div class="pstamp" data-click="country" data-arg="${esc(c)}" style="color:${cols[i % cols.length]}">${esc(c)}<small>${niceDate(d)} · ${fmt(nights[c] || 0)} n</small></div>`).join('') + layover;
}
function timeline(P, year) {
  const top = yearSlice(P, 'All').byCountry.map(r => r[0]).filter(c => c !== P.homeCountry).slice(0, 7);
  const color = c => !c ? 'var(--line)' : c === P.homeCountry ? 'var(--accent-soft)' : top.includes(c) ? SERIES[top.indexOf(c)] : OTHER;
  const byD = {}; P.nights.forEach(n => byD[n.d] = n);
  const used = new Set();
  let html = '<div class="cal">';
  for (let m = 1; m <= 12; m++) {
    html += `<span class="m">${MONTHS[m - 1]}</span>`;
    for (let d = 1; d <= 31; d++) {
      const ds = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, ok = new Date(ds + 'T00:00Z').toISOString().slice(0, 10) === ds, n = byD[ds];
      if (n && n.country && n.country !== P.homeCountry) used.add(top.includes(n.country) ? n.country : 'Other');
      html += ok ? `<i title="${ds}${n ? ': ' + esc(n.place) : ''}" style="background:${n ? color(n.country) : 'transparent'}"></i>` : '<i style="background:transparent"></i>';
    }
  }
  const yrs = uniq(P.nights.map(n => n.d.slice(0, 4))).reverse();
  return `<div class="row between" style="margin-bottom:8px"><b class="mono">${year}</b><select style="width:auto">${yrs.map(v => `<option ${v === String(year) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>${html}</div>
    <div class="legend"><span><i style="background:var(--accent-soft)"></i>${esc(P.homeCountry)} (home)</span>${top.filter(c => used.has(c)).map(c => `<span><i style="background:${color(c)}"></i>${esc(c)}</span>`).join('')}${used.has('Other') ? `<span><i style="background:${OTHER}"></i>Other</span>` : ''}</div>`;
}
function records(P) {
  const out = [], trips = P.trips.map(t => { const legs = X().legsByTrip.get(t.id) || []; return { t, miles: sum(legs, l => l.miles), flights: legs.filter(isFlight).length, countries: tripCountries(t.id).length, days: tripDays(t) }; });
  const best = (a, f) => a.slice().sort((x, y) => f(y) - f(x))[0];
  const m = best(trips, x => x.miles); if (m) out.push({ label: 'Most miles in one trip', sub: m.t.name, value: fmt(m.miles) + ' mi' });
  const d = best(trips.filter(x => x.t.date_confidence === 'Exact'), x => x.days); if (d) out.push({ label: 'Longest trip', sub: d.t.name, value: d.days + ' days' });
  const c = best(trips, x => x.countries); if (c) out.push({ label: 'Most countries in one trip', sub: c.t.name, value: c.countries });
  const mt = best(trips, x => x.flights); if (mt) out.push({ label: 'Most flights in one trip', sub: mt.t.name, value: mt.flights });
  const st = best(P.stays, s => daysBetween(s.arrive, s.leave)); if (st) out.push({ label: 'Longest stay in one place', sub: `${st.place} · ${(X().trip[st.trip_id] || {}).name || ''}`, value: daysBetween(st.arrive, st.leave) + ' nights' });
  const lf = best(P.flights, l => num(l.miles)); if (lf) out.push({ label: 'Longest flight', sub: `${lf.name} · ${niceDate(lf.date)}`, value: fmt(lf.miles) + ' mi' });
  const rd = best(P.legs.filter(l => !isFlight(l)), l => num(l.miles)); if (rd) out.push({ label: 'Longest drive', sub: `${rd.name || rd.to_place} · ${niceDate(rd.date)}`, value: fmt(rd.miles) + ' mi' });
  const tds = travelDays(P.legs).filter(realDay);
  const td = best(tds, t => t.hours); if (td && td.hours) out.push({ td: td.id, label: 'Longest travel day', sub: `${(td.codes && td.codes.every(Boolean) ? td.codes : td.chain).join(' → ')} · ${niceDate(td.start)}`, value: (td.est ? '~' : '') + fmt1(td.hours) + ' h' });
  const tl = best(tds, t => t.legs.length * 1000 + t.hours); if (tl && tl.legs.length > 1) out.push({ td: tl.id, label: 'Most flights and drives in one travel day', sub: `${(tl.codes && tl.codes.every(Boolean) ? tl.codes : tl.chain).join(' → ')} · ${niceDate(tl.start)}`, value: tl.legs.length });
  const tm = best(tds, t => t.miles); if (tm && tm.miles) out.push({ td: tm.id, label: 'Most miles in one travel day', sub: `${(tm.codes && tm.codes.every(Boolean) ? tm.codes : tm.chain).join(' → ')} · ${niceDate(tm.start)}`, value: fmt(tm.miles) + ' mi' });
  const fy = sumBy(P.flights.filter(l => isDate(l.date)), l => l.date.slice(0, 4), () => 1)[0]; if (fy) out.push({ label: 'Most flights in a year', sub: fy[0], value: fy[1] });
  const my = sumBy(P.legs.filter(l => isDate(l.date)), l => l.date.slice(0, 4), l => l.miles)[0]; if (my) out.push({ label: 'Most miles in a year', sub: my[0], value: fmt(my[1]) + ' mi' });
  const ap = sumBy(P.flights.flatMap(l => [l.from_airport, l.to_airport]).filter(Boolean).map(x => ({ x })), o => o.x, () => 1)[0]; if (ap) out.push({ label: 'Most-used airport', sub: (X().airport[ap[0]] || {}).name || '', value: `${ap[0]} · ${ap[1]}×` });
  return out;
}
function topLists(P) {
  const routes = sumBy(P.flights.filter(l => l.from_airport && l.to_airport).map(l => ({ r: [l.from_airport, l.to_airport].sort().join(' ↔ ') })), o => o.r, () => 1).slice(0, 8);
  const longF = P.flights.slice().sort((a, b) => num(b.miles) - num(a.miles)).slice(0, 8).map(l => [`${legName(l)} · ${yearOf(l.date)}`, num(l.miles)]);
  const longR = P.legs.filter(l => !isFlight(l)).sort((a, b) => num(b.miles) - num(a.miles)).slice(0, 8).map(l => [`${legName(l)} · ${yearOf(l.date)}`, num(l.miles)]);
  const bigT = P.trips.map(t => [t.name, tripMiles(t.id)]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const flightsY = sumBy(P.flights.filter(l => isDate(l.date)), l => l.date.slice(0, 4), () => 1).slice(0, 8);
  const fancy = P.flights.filter(l => l.class === 'First' || l.class === 'Business');
  const aps = sumBy(P.flights.flatMap(l => [l.from_airport, l.to_airport]).filter(Boolean).map(x => ({ x })), o => o.x, () => 1).slice(0, 10).map(([c, k]) => [`${c} · ${((X().airport[c] || {}).place || '').split(',')[0]}`, k]);
  return `<div class="card"><h3>Most common routes</h3>${bars(routes, { f: v => v + '×' })}</div>
    <div class="card"><h3>Longest flights</h3>${bars(longF, { f: v => fmt(v) + ' mi' })}</div>
    <div class="card"><h3>Longest drives</h3>${bars(longR, { f: v => fmt(v) + ' mi', color: 'var(--s2)' })}</div>
    <div class="card"><h3>Biggest trips</h3>${bars(bigT, { f: v => fmt(v) + ' mi' })}</div>
    <div class="card"><h3>Most flights in a year</h3>${bars(flightsY, { f: v => v + ' flights' })}</div>
    <div class="card"><h3>My airports</h3>${bars(aps, { f: v => v + '×' })}</div>
    ${fancy.length ? `<div class="card"><h3>💺 First class</h3><div class="list">${fancy.map(l => `<div class="item"><div class="grow">${esc(legName(l))} <span class="s">${niceDate(l.date)}</span></div><span class="chip gold">${esc(l.class)}</span></div>`).join('')}</div></div>` : ''}`;
}
function streaks(P) {
  let bh = 0, ba = 0, h = 0, a = 0, he = '', ae = '';
  P.nights.forEach(n => { if (n.away) { a++; h = 0; if (a > ba) { ba = a; ae = n.d; } } else { h++; a = 0; if (h > bh) { bh = h; he = n.d; } } });
  const last = [...P.nights].reverse().find(n => n.away);
  const dated = P.trips.filter(t => isDate(t.start_date)).map(t => t.start_date).sort();
  let gap = 0, gEnd = '';
  for (let i = 1; i < dated.length; i++) { const g = daysBetween(dated[i - 1], dated[i]); if (g > gap) { gap = g; gEnd = dated[i]; } }
  const y0 = dated.length ? Number(dated[0].slice(0, 4)) : Number(S.today.slice(0, 4)), yrs = Number(S.today.slice(0, 4)) - y0 + 1;
  return [
    { label: 'Days since your last night away', value: last ? fmt(daysBetween(last.d, S.today)) : '–', sub: last ? `${last.place} · ${niceDate(last.d)}` : '' },
    { label: 'Longest stretch at home', value: fmt(bh) + ' nights', sub: he ? 'ending ' + niceDate(he) : '' },
    { label: 'Longest stretch away', value: fmt(ba) + ' nights', sub: ae ? 'ending ' + niceDate(ae) : '' },
    { label: 'Longest gap between trips', value: fmt(gap) + ' days', sub: gEnd ? 'until ' + niceDate(gEnd) : '' },
    { label: 'Trips per year', value: fmt1(P.trips.length / Math.max(1, yrs)), sub: `${P.trips.length} trips since ${y0}` },
  ];
}
function bucketList(P) {
  const w = D().wishes.filter(x => x.person_id === S.focus);
  return w.length ? `<div class="list">${w.map(x => `<div class="item"><div class="grow"><div class="t">${P.visited.includes(x.country) ? '✅' : '⭐'} ${esc(x.country)}</div><div class="s">${P.visited.includes(x.country) ? 'Been there now!' : esc(x.status || 'Want to go')}</div></div><button class="icon" data-click="deleteWish" data-arg="${esc(x.id)}">✕</button></div>`).join('')}</div>`
    : '<div class="empty">Add places you want to go. They glow gold on the map.</div>';
}
function countryDetail(name) {
  const P = F(), nights = P.nights.filter(n => n.country === name), places = sumBy(nights, n => n.place, () => 1);
  const trips = uniq(nights.map(n => n.trip).concat(P.legs.filter(l => [X().countryOf(l.from_place), X().countryOf(l.to_place)].includes(name)).map(l => l.trip_id)).filter(Boolean)).map(id => X().trip[id]).filter(Boolean);
  const ps = new Set(D().places.filter(p => p.country === name).map(p => p.place));
  const stories = D().stories.filter(s => ps.has(s.place)), photos = D().photos.filter(p => ps.has(p.place));
  const who = X().family.filter(p => person(p.id).visited.includes(name));
  openSheet(name, `<div class="grid">${statCard(fmt(nights.length), 'nights')}${statCard(trips.length, 'trips')}${statCard(niceDate(nights[0] && nights[0].d) || '–', 'first night')}${statCard(niceDate(nights.length ? nights[nights.length - 1].d : '') || '–', 'last night')}</div>
    ${who.length > 1 ? `<p class="row" style="gap:6px">${faces(who.map(p => p.id), 26)} <span class="small muted">family who've been</span></p>` : ''}
    <div class="section"><h3>Places</h3></div><div class="card">${bars(places, { onClick: 'place', f: v => v + ' n' })}</div>
    ${stories.length ? `<div class="section"><h3>Stories</h3></div>${stories.map(s => storyCard(s)).join('')}` : ''}${photos.length ? `<div class="section"><h3>Photos</h3></div>${photoGrid(photos)}` : ''}
    <div class="section"><h3>Trips</h3></div>${trips.map(tripCard).join('') || '<div class="small muted">Passed through only</div>'}`);
}
// everything that points at a place, so it can be moved to another place before it's deleted
const PLACE_REFS = [['legs', 'from_place'], ['legs', 'to_place'], ['stays', 'place'], ['trips', 'place'], ['stories', 'place'], ['photos', 'place'], ['homes', 'place'], ['places', 'parent'], ['airports', 'place']];
const placeUses = name => PLACE_REFS.reduce((n, [t, c]) => n + (D()[t] || []).filter(r => r[c] === name).length, 0);
function placesSheet() {
  openSheet('Your places', () => {
    const q = (UI.placeQuery || '').toLowerCase(), all = D().places.filter(p => !q || p.place.toLowerCase().includes(q) || String(p.country || '').toLowerCase().includes(q)).sort((a, b) => a.place.localeCompare(b.place));
    return `<div class="row" style="gap:8px"><input id="placeQ" placeholder="Search places" value="${esc(UI.placeQuery || '')}" class="grow"><button class="btn small" data-click="newPlace">+ Place</button></div>
    <p class="tiny muted">Tap a place to fix its name, country or map spot, move everything at it to another place, or delete it. Places nothing uses say so.</p>
    <div class="card list">${all.slice(0, 300).map(p => { const n = placeUses(p.place); return `<div class="item tap" data-click="editPlace" data-arg="${esc(p.place)}"><div class="grow"><div class="t">${esc(p.place)}</div><div class="s">${esc([p.kind === 'spot' ? 'spot in ' + p.parent : '', p.country].filter(Boolean).join(' · '))}${n ? '' : ' · <b>not used</b>'}</div></div>›</div>`; }).join('') || '<div class="empty">No places match.</div>'}</div>
    ${all.length > 300 ? `<p class="tiny muted">Showing 300 of ${all.length}. Search to narrow it down.</p>` : ''}`;
  }, body => { const i = body.querySelector('#placeQ'); i.oninput = () => { UI.placeQuery = i.value; const pos = i.selectionStart; showSheet(); const j = $('#placeQ'); j.focus(); j.setSelectionRange(pos, pos); }; });
}
// move every flight, drive, night, story, photo and trip from one place to another, then drop the old one
async function mergePlace(from, to) {
  if (!X().place[to]) throw new Error(`"${to}" isn't one of your places.`);
  if (from === to) throw new Error('Pick a different place.');
  for (const [t, c] of PLACE_REFS) {
    const rows = (D()[t] || []).filter(r => r[c] === from); if (!rows.length) continue;
    await saveMany(t, rows.map(r => { const o = Object.assign({}, r, { [c]: to }); if (['legs', 'stays'].includes(t)) o.people = r.ownPeople || []; delete o.created_at; return o; }));
  }
  await remove('places', from);
}
function placeDetail(name) {
  const p = X().place[name] || { place: name }, P = F(), nights = P.nights.filter(n => n.place === name);
  const trips = uniq(nights.map(n => n.trip).filter(Boolean)).map(id => X().trip[id]).filter(Boolean);
  const stories = D().stories.filter(s => s.place === name), photos = D().photos.filter(ph => ph.place === name);
  openSheet(name, `<div class="small muted">${esc([p.city, p.state, p.country].filter(Boolean).join(', '))}</div>
    <div class="grid" style="margin:10px 0">${statCard(fmt(nights.length), 'nights')}${statCard(trips.length, 'trips')}${statCard(niceDate(nights[0] && nights[0].d) || '–', 'first night')}${statCard(niceDate(nights.length ? nights[nights.length - 1].d : '') || '–', 'last night')}</div>
    <div class="row wrap" style="gap:8px"><button class="btn small ghost" data-click="storyAtPlace" data-arg="${esc(name)}">+ Story here</button><button class="btn small ghost" data-click="photosAtPlace" data-arg="${esc(name)}">+ Photos</button><button class="btn small ghost" data-click="editPlace" data-arg="${esc(name)}">Edit place</button></div>
    ${stories.length ? `<div class="section"><h3>Stories</h3></div>${stories.map(s => storyCard(s)).join('')}` : ''}${photos.length ? `<div class="section"><h3>Photos</h3></div>${photoGrid(photos)}` : ''}
    ${trips.length ? `<div class="section"><h3>Trips</h3></div>${trips.map(tripCard).join('')}` : ''}`);
}

// ------------------------------------------------------------------ Wrapped
function wrapped(year) {
  const P = F(), me = P0(S.focus), Y = yearSlice(P, year);
  if (!Y.legs.length && !Y.nights.some(n => n.away)) return toast(`No travel logged for ${year} yet.`, true);
  const firsts = firstVisits(P).filter(([, d]) => d.slice(0, 4) === String(year)).map(([c]) => c);
  const top = Y.byPlace.filter(([p]) => p !== P.homeNow).slice(0, 5);
  const longest = Y.legs.slice().sort((a, b) => num(b.miles) - num(a.miles))[0];
  const comps = sumBy(Y.legs.flatMap(l => (l.people || []).filter(p => p !== S.focus && P0(p).kind !== 'group').map(p => ({ p, m: num(l.miles) }))), o => o.p, o => o.m).slice(0, 4);
  const story = D().stories.filter(s => yearOf(s.date) === String(year) && (has(s, S.focus) || P.mine(s.trip_id)))[0];
  const photo = D().photos.filter(p => yearOf(p.date) === String(year) && P.mine(p.trip_id));
  const away = Y.nights.filter(n => n.away).length;
  const slides = [
    { bg: '#1f2a44', html: `<div class="k">Miles Traveled presents</div><div class="big">${esc(year)}</div><p>${esc(me.name)}'s year in travel. Tap to continue.</p>` },
    { bg: '#2a78d6', html: `<div class="k">You traveled</div><div class="big" data-count="${Y.miles}">0</div><div class="mid">miles</div><p>That's ${fmt1(Y.miles / EARTH)} times around the Earth${Y.flights.length ? `, across ${Y.flights.length} flight${Y.flights.length === 1 ? '' : 's'}` : ''}.</p>` },
    { bg: '#c8402f', html: `<div class="k">You slept away from home</div><div class="big" data-count="${away}">0</div><div class="mid">nights</div><p>in ${Y.countries.length} countr${Y.countries.length === 1 ? 'y' : 'ies'}${Y.byState.length ? ` and ${Y.byState.length} US state${Y.byState.length === 1 ? '' : 's'}` : ''}.</p>` },
    firsts.length ? { bg: '#1baf7a', html: `<div class="k">Brand-new countries</div><div class="mid">${firsts.map(esc).join('<br>')}</div><p>First time ever. Welcome to the passport.</p>` } : null,
    top.length ? { bg: '#6250d6', html: `<div class="k">Your top places</div><div class="wlist">${top.map(([p, k], i) => `<div><span>${i + 1}</span>${esc(p.split(',')[0])} <small style="opacity:.7;font-weight:400">${k} n</small></div>`).join('')}</div>` } : null,
    longest ? { bg: '#eb6834', html: `<div class="k">Longest ${isFlight(longest) ? 'flight' : 'drive'}</div><div class="mid">${esc(legName(longest))}</div><div class="big" data-count="${num(longest.miles)}">0</div><p>miles on ${niceDate(longest.date)}.</p>` } : null,
    comps.length ? { bg: '#d55181', html: `<div class="k">Your travel crew</div><div class="wlist">${comps.map(([p, m]) => `<div>${avatar(p, 48)} ${esc(P0(p).name)} <small style="opacity:.75;font-weight:400">${fmt(m)} mi</small></div>`).join('')}</div>` } : null,
    story ? { bg: '#8a6a4f', html: `<div class="k">A story from ${esc(year)}</div><div class="mid">${esc(story.title || '')}</div><p style="font-family:var(--serif)">${esc(String(story.body || '').slice(0, 260))}${String(story.body || '').length > 260 ? '…' : ''}</p>` } : null,
    photo.length ? { bg: '#1b1d22', html: `<div class="k">Snapshots</div><div class="polaroids" style="justify-content:center">${photo.slice(0, 3).map(p => `<div class="polaroid">${img(p.path)}<div>${esc(p.caption || '')}</div></div>`).join('')}</div>` } : null,
    { bg: '#1f2a44', html: `<div class="k">Lifetime so far</div><div class="big">${fmt1(P.miles / EARTH)}×</div><div class="mid">around the Earth</div><p>${fmt(P.miles)} miles, ${P.visited.length} countries. See you in ${Number(year) + 1}. ✈︎</p>` },
  ].filter(Boolean);
  const box = $('#wrapped'); let i = 0, timer;
  const show = k => {
    i = Math.max(0, Math.min(slides.length - 1, k)); clearTimeout(timer);
    box.style.background = `radial-gradient(120% 90% at 20% 10%, ${slides[i].bg}, #0d1018)`;
    box.innerHTML = `<div class="bars">${slides.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'on' : ''}"><b></b></i>`).join('')}</div><button class="icon x" data-w="close">✕</button><div class="slide">${slides[i].html}</div>`;
    box.querySelectorAll('[data-count]').forEach(el => countUp(el, Number(el.dataset.count), { dur: 1600 }));
    hydrateImages(box);
    timer = setTimeout(() => i < slides.length - 1 ? show(i + 1) : null, 6000);
  };
  box.onclick = e => { if (e.target.closest('[data-w=close]')) { clearTimeout(timer); box.classList.add('hidden'); return; } show(e.clientX < innerWidth / 3 ? i - 1 : i + 1); };
  box.classList.remove('hidden'); show(0);
}

// Trip flyover: a globe whose camera follows each flight and drive with a little plane, zooming in for
// short hops, and a postcard for every place you slept. Ends on a summary card.
// With `life` (the whole-life replay) it plays one trip of many: the life controls stay on screen, pause and
// speed apply, and instead of the end buttons it shows the trip's totals for a moment and returns.
// the loading bar over the replay while its satellite tiles load. Before the trip starts it waits for the first
// ~1,800 tiles (or all of them, for a short trip), and then before each flight, drive or stay it waits again for
// that part's own tiles, so the bar only goes away once what's about to be on screen is really in (a very long
// trip pauses on the bar now and then instead of flying over a blank map). "Start now" stops the waiting for the
// rest of this trip. It only shows up if loading takes more than a moment.
const FLY_WAIT_MAX = 1800;
function flyLoad(box, urls, st, goal = urls.length) {
  let todo = urls.slice(0, goal).filter(u => !tileSettled(u));
  const need = todo.length;
  if (!need || st.noWait || st.stop) return Promise.resolve();
  return new Promise(res => {
    let el = null, gone = false;
    const finish = () => { if (gone) return; gone = true; clearTimeout(timer); clearInterval(check); if (el) el.remove(); res(); };
    const tick = () => {
      if (st.stop || st.noWait) return finish();
      todo = todo.filter(u => !tileSettled(u));
      if (!todo.length) return finish();
      if (el) { const pct = Math.round((need - todo.length) / need * 100); el.querySelector('i').style.width = pct + '%'; el.querySelector('span').textContent = `${pct}%`; }
    };
    const timer = setTimeout(() => {
      el = document.createElement('div'); el.className = 'fly-load';
      el.innerHTML = `<div>Loading the satellite map <span>0%</span></div><div class="bar"><i></i></div><button class="btn small ghost">Start now</button>`;
      el.querySelector('button').onclick = e => { e.stopPropagation(); st.noWait = true; finish(); };
      box.appendChild(el); tick();
    }, 400);
    const check = setInterval(tick, 150);
  });
}

// a trip's replay timeline: dated legs (in travel order) and stays, on the same day the leg before the stay it lands at
function flyEvents(id) {
  // legs with no date can't be placed in time (they'd jump to the very start), so the replay leaves them out,
  // like the day by day view lists them under "No date yet"
  const legs = orderLegs((X().legsByTrip.get(id) || []).filter(l => isDate(l.date))).map(l => ({ l, e: legEnds(l) })).filter(x => x.e[0] && x.e[1]);
  // the in-transit night of an overnight train or flight is ridden through, not shown as a stop back where it left
  // So is an in-transit night logged where a flight left from that same day (LAX → Tokyo red-eye logged as a night
  // "in transit" at Los Angeles): otherwise the replay lands in Tokyo, then flies back across the Pacific to LA.
  const rides = new Set(legs.filter(x => overnightLeg(x.l)).map(x => x.l.date));
  const leftFrom = s => legs.some(x => x.l.date === s.arrive && x.l.from_place === s.place);
  const stays = (X().staysByTrip.get(id) || []).filter(s => isDate(s.arrive) && X().ll[s.place] && !(s.in_transit && (rides.has(s.arrive) || leftFrom(s)) && daysBetween(s.arrive, s.leave) === 1)).sort((a, b) => a.arrive < b.arrive ? -1 : 1);
  const ev = legs.map(x => ({ kind: 'leg', d: x.l.date || '', ...x })).concat(stays.map(s => ({ kind: 'stay', d: s.arrive, s })))
    .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.kind === b.kind ? 0 : a.kind === 'leg' ? -1 : 1);
  return { legs, stays, ev };
}
const flyLonLat = ll => [ll[1], ll[0]];
const flyZoomFor = (a, b) => Math.max(1, Math.min(40, .9 / (d3.geoDistance(a, b) + .02)));
// drives under ~400 miles are followed up close
const flyFollow = x => !isFlight(x.l) && x.l.mode !== 'Boat' && num(x.l.miles) < 400 && hav(x.e[0], x.e[1]) > 1;
const flyReduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// one leg's path: where it starts and ends, the line to follow (road route or great circle) and how far in to zoom
function flyLeg(x, close, W, H, R) {
  const a = flyLonLat(x.e[0]), b = flyLonLat(x.e[1]), flight = isFlight(x.l), road = flight ? null : groundPoints(x.l, x.e[0], x.e[1]);
  const walk = road && road.length > 2 ? along(road) : null, gi = walk ? k => flyLonLat(walk(k)) : d3.geoInterpolate(a, b), z1 = flyZoomFor(a, b);
  const zf = close ? Math.max(z1, (Math.max(W, H) * 6371 / 45) / R) : z1;
  return { a, b, flight, road, walk, gi, zf, camAt: walk ? flySmooth(walk, road, Math.min(W, H) * .2 * 3958.8 / (R * zf)) : gi };
}
// the camera over a drive follows a smoothed road (a rolling average about a fifth of the screen wide), so it
// glides instead of jerking at every bend; the car still sits on the real road. Exactly on the road at both ends.
function flySmooth(walk, road, halfMi) {
  let total = 0; for (let i = 1; i < road.length; i++) total += hav(road[i - 1], road[i]);
  const N = 400, h = Math.round(halfMi / (total / N || 1)); if (h < 1) return k => flyLonLat(walk(k));
  const P = d3.range(N + 1).map(i => walk(i / N)), pre = [[0, 0]];
  P.forEach((p, i) => pre.push([pre[i][0] + p[0], pre[i][1] + p[1]]));
  const S = P.map((_, i) => { const w = Math.min(h, i, N - i), n = 2 * w + 1; return [(pre[i + w + 1][0] - pre[i - w][0]) / n, (pre[i + w + 1][1] - pre[i - w][1]) / n]; });
  return k => { const f = Math.max(0, Math.min(1, k)) * N, i = Math.min(N - 1, Math.floor(f)), t = f - i; return [S[i][1] + (S[i + 1][1] - S[i][1]) * t, S[i][0] + (S[i + 1][0] - S[i][0]) * t]; };
}
// one smooth camera move from (c0, zoom z0) to (c1, z1), like a map app's "fly to": it pulls back as it travels
// far and changes zoom evenly (not all at once), so the ground never rushes past. at(k) = [camera, zoom].
function flyMove(c0, z0, c1, z1, W, R) {
  const d = d3.geoDistance(c0, c1), gi = d > 1e-12 ? d3.geoInterpolate(c0, c1) : () => c1;
  const i = d3.interpolateZoom([0, 0, W / (R * z0)], [d, 0, W / (R * z1)]);
  return { at: k => { const p = i(k); return [gi(d > 1e-12 ? Math.max(0, Math.min(1, p[0] / d)) : 1), W / (R * p[2])]; }, ms: Math.max(600, Math.min(2600, i.duration * .7)) };
}
// every satellite tile the replay's camera will look at, in the order it looks at them: it runs the same camera
// moves as the replay (zoom in to each leg, follow it, pan to each stay, zoom out at the end) without drawing.
// Returns them all in order (`all`), and per step of the trip (`parts[i]` for ev[i]; the zoom out at the end goes
// with the last step), so the replay can wait for each part's tiles before it plays it.
function flyTiles(id, W, H) {
  const { legs, stays, ev } = flyEvents(id); if (!legs.length && !stays.length) return { all: [], parts: [] };
  const R = Math.min(W, H) * .42, reduce = flyReduce(), out = new Set(), lookAt = Math.min(W, H) / 4, parts = [];
  let part = new Set();
  // while it zooms in or out (a second or so) only the photo layer, at every other zoom level: the level between
  // borrows a blurrier tile from the one further out. Wherever the camera stops, everything, at its own zoom.
  const see = (c, zoom, passing) => {
    const v = viewTiles(c[0], c[1], R * zoom, W, H); if (!v || (passing && v.z % 2)) return;
    v.tiles.forEach(([x, y]) => (passing ? LAYERS.slice(0, 1) : LAYERS).forEach(base => { const u = tileUrl(base, v.z, x, y); out.add(u); part.add(u); }));
  };
  // following a leg: enough steps that the view never jumps more than a quarter screen
  const follow = (path, zoom) => {
    const len = Math.max(1, d3.geoLength({ type: 'LineString', coordinates: d3.range(0, 1.0001, .02).map(path) })) * R * zoom;
    d3.range(0, 1.0001, 1 / Math.min(3000, Math.max(8, Math.ceil(len / lookAt)))).forEach(k => see(path(k), zoom, false));
  };
  // a fly-to keeps the screen moving at an even pace, so evenly spaced steps see everything it passes over
  const move = mv => { d3.range(0, 1.0001, 1 / 160).forEach(k => { const [c, z] = mv.at(k); see(c, z, true); }); const [c, z] = mv.at(1); see(c, z, false); };
  let cam = flyLonLat((legs[0] || { e: [X().ll[stays[0].place]] }).e[0]), zoom = 1;
  const pts = [];
  for (const x of ev) {
    part = new Set();
    if (x.kind === 'leg') {
      const g = flyLeg(x, !reduce && flyFollow(x), W, H, R);
      if (!reduce) move(flyMove(cam, zoom, g.a, g.zf, W, R));
      zoom = g.zf; follow(g.camAt, zoom); cam = g.b;
      pts.push(g.a, g.b);
    } else {
      const c = flyLonLat(X().ll[x.s.place]);
      if (!reduce && d3.geoDistance(c, cam) > .001) move(flyMove(cam, zoom, c, zoom, W, R));
      else see(c, zoom, false);
      cam = c; pts.push(c);
    }
    parts.push(part);
  }
  // the zoom out to the whole trip at the end
  if (!reduce && pts.length) move(flyMove(cam, zoom, d3.geoCentroid({ type: 'MultiPoint', coordinates: pts }), 1, W, R));
  return { all: [...out], parts: parts.map(p => [...p]) };
}

async function flyover(id, life) {
  const t = X().trip[id]; if (!t) return;
  const { legs, stays, ev } = flyEvents(id);
  if (!legs.length && !stays.length) return life ? null : toast('Add flights, drives or stays to replay this trip.', true);
  stopClip(); const box = $('#wrapped'); box.classList.remove('hidden');
  box.style.background = 'radial-gradient(120% 90% at 20% 10%, #1f2a44, #0d1018)';
  box.classList.toggle('life', !!life);
  box.innerHTML = `<button class="icon x" data-w="close">✕</button><div class="fly-title">${life ? `<span>${esc(life.label())}</span>` : ''}<b>${esc(t.name)}</b><div class="fly-hud"><span id="flyDate">${t.start_date ? niceDate(t.start_date) : ''}</span><span><b id="flyMiles">0</b> mi</span></div>${(X().clipsByTrip.get(id) || []).length ? `<div class="fly-voices">${X().clipsByTrip.get(id).map(c => `<button class="btn small" data-click="playClip" data-arg="${esc(c.id)}">${clipLabel(c)}</button>`).join('')}</div>` : ''}</div>
    <canvas class="fly-canvas"></canvas><div class="fly-elev hidden"></div><div class="fly-card hidden"></div><div class="fly-photo hidden"></div><div class="fly-attr" style="display:none">Imagery © Esri, Maxar, Earthstar Geographics · Towns © OpenStreetMap</div>${life ? life.bar() : ''}`;
  const st = life ? life.cur : { stop: false }, ctl = life || { paused: false, speed: 1 };
  if (life) life.wire(box);
  else box.onclick = e => { if (e.target.closest('[data-w=close]')) { st.stop = true; box.classList.add('hidden'); box.onclick = null; } else if (e.target.closest('[data-w=again]')) { st.stop = true; flyover(id); } };
  let land = null, borders = null;
  try { const topo = await cachedJson(CDN.world110); land = topojson.feature(topo, topo.objects.land); borders = topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b); } catch (e) { /* draw without land */ }
  if (st.stop) return;
  const canvas = box.querySelector('canvas'), dpr = window.devicePixelRatio || 1, W = box.clientWidth, H = box.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const R = Math.min(W, H) * .42, proj = d3.geoOrthographic().translate([W / 2, H / 2]).clipAngle(90).precision(.3), path = d3.geoPath(proj, ctx);
  const lonlat = flyLonLat, done = [], dots = [];
  let cam = lonlat((legs[0] || { e: [X().ll[stays[0].place]] }).e[0]), zoom = 1, plane = null, miles = 0;
  // close in, the flat globe turns into a satellite map with roads and town names (Esri's free tiles). They're
  // loaded before the replay starts (see flyTiles); one that's missing anyway is fetched only at the zoom a leg
  // is followed at (not every level passed through while zooming), and meanwhile a blurrier tile from a level
  // further out stands in for it
  let tileZ = null;
  const getTile = (url, z) => { const e = tileEntry(url); if (e) return e.ok ? e.im : null; if (z === tileZ) loadTile(url); return null; };
  let tilesOn = false;
  const drawTiles = () => {
    const scale = R * zoom, zf = Math.log2(scale * 2 * Math.PI / 256), alpha = Math.max(0, Math.min(1, (zf - 5.5) / 1.5));
    tilesOn = alpha > 0; if (!tilesOn) return;
    const z = tileZoom(scale, cam[1]), n = 2 ** z, lat0 = Math.max(-85, Math.min(85, cam[1])) * Math.PI / 180;
    const cx = Math.floor((cam[0] + 180) / 360 * n), cy = Math.floor((1 - Math.log(Math.tan(lat0) + 1 / Math.cos(lat0)) / Math.PI) / 2 * n);
    const px = Math.max(1, scale * 2 * Math.PI / n * Math.cos(lat0)), sx = Math.min(TILE_SPAN, Math.ceil(W / 2 / px) + 1), sy = Math.min(TILE_SPAN, Math.ceil(H / 2 / px) + 1);
    const lon = x => x / n * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    // dark ground under the photos, so a tile that hasn't come in yet is a dark gap, not a bright yellow one
    ctx.save(); ctx.globalAlpha = alpha; ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = '#1d2621'; ctx.fill();
    LAYERS.forEach(base => { for (let dy = -sy; dy <= sy; dy++) for (let dx = -sx; dx <= sx; dx++) {
      const x = ((cx + dx) % n + n) % n, y = cy + dy; if (y < 0 || y >= n) continue;
      const nw = [lon(cx + dx), lat(y)], se = [lon(cx + dx + 1), lat(y + 1)];
      if (d3.geoDistance(nw, cam) > 1.4 || d3.geoDistance(se, cam) > 1.4) continue;
      const a = proj(nw), b = proj(se); if (!a || !b || b[0] < 0 || b[1] < 0 || a[0] > W || a[1] > H) continue;
      let im = getTile(tileUrl(base, z, x, y), z), sx = 0, sy = 0, sw = im ? im.naturalWidth || 256 : 0;
      for (let k = 1; !im && k <= 5 && z - k >= 0; k++) {
        const e = tileEntry(tileUrl(base, z - k, x >> k, y >> k)); if (!e || !e.ok) continue;
        im = e.im; sw = (im.naturalWidth || 256) / 2 ** k; sx = (x - ((x >> k) << k)) * sw; sy = (y - ((y >> k) << k)) * sw;
      }
      if (!im) continue;
      ctx.drawImage(im, sx, sy, sw, sw, a[0], a[1], b[0] - a[0] + .6, b[1] - a[1] + .6);
    } });
    ctx.restore();
  };
  // towns you pass on a drive: their names pop up as the car goes by
  const popped = [];
  const drawTowns = () => {
    const now = performance.now();
    popped.forEach(tw => { const age = (now - tw.t0) / 2600; if (age > 1 || d3.geoDistance(tw.c, cam) > 1.2) return; const p = proj(tw.c); if (!p) return;
      ctx.save(); ctx.globalAlpha = age < .15 ? age / .15 : age > .75 ? (1 - age) / .25 : 1;
      ctx.font = '600 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(13,16,24,.85)'; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(p[0], p[1], 3.5, 0, 7); ctx.fillStyle = '#f3d36b'; ctx.fill(); ctx.fillStyle = '#fff';
      ctx.strokeText(tw.name, p[0], p[1] - 6); ctx.fillText(tw.name, p[0], p[1] - 6); ctx.restore(); });
  };
  const draw = () => {
    proj.rotate([-cam[0], -cam[1]]).scale(R * zoom);
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = '#2b5aa8'; ctx.fill();
    // once the satellite map has fully faded in it covers the drawn globe, so skip drawing that (smoother frames)
    if (Math.log2(R * zoom * 2 * Math.PI / 256) < 7) {
      ctx.beginPath(); path(d3.geoGraticule10()); ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = .6; ctx.stroke();
      if (land) { ctx.beginPath(); path(land); ctx.fillStyle = '#f3d36b'; ctx.fill(); }
      if (borders) { ctx.beginPath(); path(borders); ctx.strokeStyle = 'rgba(120,90,20,.45)'; ctx.lineWidth = .6; ctx.stroke(); }
    }
    drawTiles();
    done.forEach(x => { ctx.beginPath(); path({ type: 'LineString', coordinates: x.pts }); ctx.setLineDash(x.flight ? [5, 4] : []); ctx.strokeStyle = x.flight ? '#ffffff' : '#c8402f'; ctx.lineWidth = 2.2; ctx.stroke(); });
    ctx.setLineDash([]);
    dots.forEach(c => { if (d3.geoDistance(c, cam) > Math.PI / 2) return; const p = proj(c); ctx.beginPath(); ctx.arc(p[0], p[1], 4.5, 0, 7); ctx.fillStyle = '#c8402f'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); });
    drawTowns();
    if (plane && d3.geoDistance(plane.at, cam) < Math.PI / 2) { const p = proj(plane.at); ctx.font = '22px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(plane.icon, p[0], p[1]); }
    attr.style.display = tilesOn ? '' : 'none';
  };
  // both clocks stand still while paused and run faster at 2× or 4× (the whole-life replay's controls)
  const anim = (ms, f) => new Promise(res => { let el = 0, last = performance.now(); const step = now => { if (st.stop) return res(); if (!ctl.paused) el += Math.max(0, now - last) * ctl.speed; last = now; const k = ms > 0 ? Math.min(1, el / ms) : 1; f(k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); draw(); if (k < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
  const wait = ms => new Promise(res => { let left = ms, last = performance.now(); const tick = () => { if (st.stop) return res(); const now = performance.now(); if (!ctl.paused) left -= (now - last) * ctl.speed; last = now; if (left <= 0) res(); else setTimeout(tick, 50); }; tick(); });
  const attr = box.querySelector('.fly-attr'), elevBox = box.querySelector('.fly-elev');
  const card = box.querySelector('.fly-card'), setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
  const hud = k => { setText($('#flyMiles'), fmt(miles)); if (k) setText($('#flyDate'), niceDate(k)); };
  const reduce = flyReduce();
  // photos: each one is shown once, at the stop it belongs to (its night, else its place on that day)
  const trip = (X().photosByTrip.get(id) || []).slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))), used = new Set();
  // a photo with a known spot goes where it was taken: partway along a drive or flight, at the start of a
  // day's travel (before you left), or at the stay it's nearest. legPhotos[legId] = [{ p, k }] with k in 0..1
  const legPhotos = {}, sameDay = (p, d) => !isDate(p.date) || !isDate(d) || p.date === d;
  trip.forEach(p => {
    const ll = parseLL(p.latlong); if (!ll) return;
    let best = null;
    legs.forEach(x => {
      if (!sameDay(p, x.l.date)) return;
      const pts = isFlight(x.l) ? d3.range(0, 1.0001, .02).map(d3.geoInterpolate(lonlat(x.e[0]), lonlat(x.e[1]))).map(c => [c[1], c[0]]) : groundPoints(x.l, x.e[0], x.e[1]);
      const at = along(pts); let bk = 0, bd = Infinity;
      for (let i = 0; i <= 60; i++) { const k = i / 60, d = hav(ll, at(k)); if (d < bd) { bd = d; bk = k; } }
      if (bd < 10 && (!best || bd < best.d)) best = { x, k: bk, d: bd };
      // taken near where this travel starts (the airport is often miles from town): before you left
      const d0 = Math.min(hav(ll, x.e[0]), X().ll[x.l.from_place] ? hav(ll, X().ll[x.l.from_place]) : Infinity);
      if (d0 < 30 && (!best || d0 < best.d)) best = { x, k: 0, d: d0 };
    });
    const stayD = Math.min(...stays.filter(s => !isDate(p.date) || (p.date >= s.arrive && p.date <= s.leave)).map(s => hav(ll, X().ll[s.place])), Infinity);
    // the end of a leg is where you stay: leave those to the stay, so they come after you arrive
    if (best && best.k < .97 && best.d < stayD) { (legPhotos[best.x.l.id] = legPhotos[best.x.l.id] || []).push({ p, k: best.k < .03 ? 0 : best.k }); used.add(p.id); }
  });
  Object.values(legPhotos).forEach(a => a.sort((m, n) => m.k - n.k));
  const nearStay = (p, s) => { const ll = parseLL(p.latlong); if (!ll) return null; const c = stays.filter(o => !isDate(p.date) || (p.date >= o.arrive && p.date <= o.leave)).sort((a, b) => hav(ll, X().ll[a.place]) - hav(ll, X().ll[b.place]))[0]; return c ? c.id === s.id : null; };
  const stopPhotos = s => { const out = trip.filter(p => !used.has(p.id) && nearStay(p, s) !== false && (nearStay(p, s) || p.stay_id === s.id || (p.place === s.place && (!isDate(p.date) || (p.date >= s.arrive && p.date <= s.leave))) || (!p.place && !p.stay_id && isDate(p.date) && p.date >= s.arrive && p.date < s.leave))); out.forEach(p => used.add(p.id)); return out; };
  const showStop = async (place, d, sub, phs, story) => {
    const head = `<div class="k">${niceDate(d)}</div><b>${esc(String(place || '').split(',')[0])}</b><div class="s">${esc(String(place || '').split(',').slice(1).join(',').trim())}${sub ? ' · ' + esc(sub) : ''}</div>${story ? `<p>${esc(story.title || String(story.body || '').slice(0, 90))}</p>` : ''}`;
    const show = phs.slice(0, 12);
    if (!show.length) { card.innerHTML = head; card.classList.remove('hidden'); return wait(reduce ? 0 : 1700 + (story ? 1200 : 0)); }
    card.classList.add('hidden');
    const name = String(place || '').split(',')[0], rest = String(place || '').split(',').slice(1).join(',').trim();
    await photoShow(show, ph => ({ title: name, sub: [rest, niceDate(ph.date || d) + (ph.taken_at ? ' · ' + ph.taken_at.slice(11, 16) : ''), sub].filter(Boolean).join(' · '), story: story ? story.title || String(story.body || '').slice(0, 140) : '' }));
  };
  // photos are the centrepiece: each one fills most of the screen over a dimmed map, whole (never cropped), with
  // where and when underneath, and gets a few seconds to itself. The next ones load while you look at this one.
  const photoBox = box.querySelector('.fly-photo');
  const photoShow = async (list, label) => {
    const pre = document.createElement('div'); pre.hidden = true; pre.innerHTML = list.map(ph => img(ph.path)).join(''); box.appendChild(pre); hydrateImages(pre);
    for (let i = 0; i < list.length && !st.stop; i++) {
      const ph = list[i], L = label(ph);
      photoBox.innerHTML = `<figure>${img(ph.path, '', 'loading="eager" decoding="async"')}<figcaption><b>${esc(L.title)}</b><span>${esc(L.sub)}</span>${ph.caption ? `<p>${esc(ph.caption)}</p>` : ''}${L.story && !i ? `<p class="story">${esc(L.story)}</p>` : ''}${list.length > 1 ? `<i>${i + 1} of ${list.length}</i>` : ''}</figcaption></figure>`;
      const im = photoBox.querySelector('img'); await hydrateImages(photoBox);
      // the clock starts once the photo is actually on screen (or after 4 s if it won't load)
      if (!im.complete) await Promise.race([new Promise(r => { im.onload = im.onerror = r; }), new Promise(r => setTimeout(r, 4000))]);
      photoBox.classList.remove('hidden'); photoBox.firstElementChild.classList.add('in');
      await wait(reduce ? 1200 : i ? 3800 : 4800);
    }
    photoBox.classList.add('hidden'); photoBox.innerHTML = ''; pre.remove();
  };
  // drives followed up close: look up their towns and (for mountain drives) the climb, ahead of time
  const follow = flyFollow, extras = {};
  const prep = x => {
    const pts = groundPoints(x.l, x.e[0], x.e[1]), at = along(pts.length > 1 ? pts : [x.e[0], x.e[1]]);
    const samp = d3.range(0, 1.0001, 1 / 40).map(at), out = { towns: [], elev: null };
    const towns = (async () => {
      const q = `[out:json][timeout:12];node(around:2500,${samp.map(p => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(',')})[place~"^(city|town|village)$"];out tags center 60;`;
      const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) }); if (!r.ok) return;
      const j = await r.json(); out.towns = (j.elements || []).filter(e => e.tags && e.tags.name).map(e => ({ name: e.tags.name, c: [e.lon, e.lat], ll: [e.lat, e.lon] }));
    })().catch(() => {});
    const elev = (async () => {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${samp.map(p => p[0].toFixed(4)).join(',')}&longitude=${samp.map(p => p[1].toFixed(4)).join(',')}`); if (!r.ok) return;
      const e = (await r.json()).elevation || []; if (e.length > 2 && Math.max(...e) - Math.min(...e) >= 450) out.elev = e.map(m => m * 3.28084);
    })().catch(() => {});
    out.ready = Promise.all([towns, elev]);
    return out;
  };
  if (!reduce) ev.filter(x => x.kind === 'leg' && follow(x)).forEach(x => { extras[x.l.id] = prep(x); });
  // load the satellite map for the whole trip first (a bar shows how far along it is), so it's sharp as it flies.
  // Between trips in the whole-life replay, a title card says which trip this is and how long since the last one
  // while it loads, and once this trip is loaded the next one starts loading behind it.
  const tiles = flyTiles(id, W, H);
  keepTiles.clear(); tiles.all.forEach(u => keepTiles.add(u));
  preloadTiles(tiles.all, { front: true });
  const loaded = flyLoad(box, tiles.all, st, Math.max(FLY_WAIT_MAX, (tiles.parts[0] || []).length));
  draw();
  if (life) { card.innerHTML = life.intro(); card.classList.remove('hidden'); await Promise.all([wait(reduce ? 800 : 3000), loaded]); card.classList.add('hidden'); }
  else await loaded;
  if (st.stop) return;
  // the next trip of the whole-life replay starts loading once this one's tiles are all in (never ahead of them)
  if (life && life.list[life.i + 1]) {
    const next = life.list[life.i + 1].t.id;
    (async () => { while (!st.stop && tiles.all.some(u => !tileSettled(u))) await wait(1000); if (!st.stop) preloadTiles(flyTiles(next, W, H).all); })();
  }
  const showElev = (e, k) => {
    if (!e) { elevBox.classList.add('hidden'); return; }
    const w = 180, h = 46, lo = Math.min(...e), hi = Math.max(...e), X0 = i => i / (e.length - 1) * w, Y = v => h - 4 - (v - lo) / (hi - lo || 1) * (h - 8);
    const i = Math.min(e.length - 1, Math.round(k * (e.length - 1)));
    elevBox.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="M0 ${h} ${e.map((v, j) => `L${X0(j).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ')} L${w} ${h} Z" fill="rgba(243,211,107,.25)" stroke="#f3d36b" stroke-width="1.5"/><circle cx="${X0(i)}" cy="${Y(e[i])}" r="3.5" fill="#fff"/></svg><span>${fmt(e[i])} ft</span>`;
    elevBox.classList.remove('hidden');
  };
  const showLegPhoto = (x, ph) => { card.classList.add('hidden'); return photoShow([ph], p => ({ title: legName(x.l), sub: niceDate(p.date || x.l.date) + (p.taken_at ? ' · ' + p.taken_at.slice(11, 16) : '') })); };
  for (const [i, x] of ev.entries()) {
    if (st.stop) return;
    await flyLoad(box, tiles.parts[i] || [], st);   // this part's map is in before it plays
    if (st.stop) return;
    if (x.kind === 'leg') {
      const xt = extras[x.l.id], close = !!xt, { a, b, flight, road, walk, gi, zf, camAt } = flyLeg(x, close, W, H, R);
      hud(x.l.date); card.classList.add('hidden');
      tileZ = tileZoom(R * zf, (a[1] + b[1]) / 2);
      if (!reduce) { const mv = flyMove(cam, zoom, a, zf, W, R); await anim(Math.max(close ? 1400 : 700, mv.ms), k => { [cam, zoom] = mv.at(k); }); }
      zoom = zf;
      if (xt) await Promise.race([xt.ready, wait(2500)]);
      const line = { flight, pts: [a] }; done.push(line); const m0 = miles;
      const ms = reduce ? 0 : close ? Math.max(4000, Math.min(14000, num(x.l.miles) * 90)) : Math.max(900, Math.min(3600, 500 + Math.sqrt(num(x.l.miles)) * 35));
      plane = { flight, at: a, icon: legEmoji(x.l) };
      const seen = new Set(), stopsOnLeg = (legPhotos[x.l.id] || []).slice();
      const step = k => { const c = gi(k); cam = camAt(k); plane.at = c; line.pts = walk ? walk.upTo(k).map(lonlat) : d3.range(0, k + 1e-9, Math.max(k / 40, .001)).map(gi).concat([c]); miles = m0 + num(x.l.miles) * k; hud();
        if (xt) { const here = [c[1], c[0]]; xt.towns.forEach(tw => { if (!seen.has(tw.name) && hav(here, tw.ll) < 2) { seen.add(tw.name); popped.push({ name: tw.name, c: tw.c, t0: performance.now() }); } }); if (xt.elev) showElev(xt.elev, k); } };
      // photos taken before you left come first, then each one where it was taken along the way
      while (stopsOnLeg.length && stopsOnLeg[0].k === 0 && !st.stop) await showLegPhoto(x, stopsOnLeg.shift().p);
      let k0 = 0;
      for (const sp of stopsOnLeg.concat([{ k: 1 }])) {
        if (st.stop) return;
        const k1 = sp.k, part = ms * (k1 - k0);
        if (part > 0) await anim(part, f => step(k0 + (k1 - k0) * f)); else step(k1);
        if (sp.p) { draw(); await showLegPhoto(x, sp.p); }
        k0 = k1;
      }
      line.pts = walk ? road.map(lonlat) : d3.range(0, 1.0001, .025).map(gi); miles = m0 + num(x.l.miles); cam = b; plane = null; hud(); draw();
      elevBox.classList.add('hidden');
      // got out somewhere without staying the night (a layover you left the airport for, a stop on a drive): show its photos
      const here = x.l.to_place, sleeps = stays.some(s => s.place === here && s.arrive <= x.l.date && x.l.date <= s.leave);
      const phs = here && !sleeps ? trip.filter(p => !used.has(p.id) && (p.leg_id === x.l.id || (p.place === here && p.date === x.l.date))) : [];
      if (phs.length) { phs.forEach(p => used.add(p.id)); if (!dots.some(d => d[0] === b[0] && d[1] === b[1])) dots.push(b); draw(); await showStop(here, x.l.date, 'stopped here', phs, null); }
    } else {
      const s = x.s, c = lonlat(X().ll[s.place]), n = daysBetween(s.arrive, s.leave);
      if (!dots.some(d => d[0] === c[0] && d[1] === c[1])) dots.push(c);
      if (!reduce && d3.geoDistance(c, cam) > .001) { const mv = flyMove(cam, zoom, c, zoom, W, R); await anim(mv.ms, k => { [cam, zoom] = mv.at(k); }); }
      hud(s.arrive); draw();
      const story = D().stories.find(r => r.stay_id === s.id) || D().stories.find(r => r.trip_id === id && r.place === s.place);
      const phs = stopPhotos(s);
      await showStop(s.place, s.arrive, `${n} night${n === 1 ? '' : 's'}${s.in_transit ? ' · in transit' : ''}`, phs, story);
    }
  }
  if (st.stop) return;
  plane = null;
  if (!reduce) { const b = done.flatMap(l => l.pts).concat(dots); if (b.length) { const ctr = d3.geoCentroid({ type: 'MultiPoint', coordinates: b }), mv = flyMove(cam, zoom, ctr, 1, W, R); await anim(Math.max(1200, mv.ms), k => { [cam, zoom] = mv.at(k); }); } }
  const nightsN = sum(stays, s => daysBetween(s.arrive, s.leave)), cs = tripCountries(id);
  const stats = `<div class="fly-stats"><div><b>${fmt(miles)}</b><span>miles</span></div><div><b>${fmt(nightsN)}</b><span>nights</span></div><div><b>${cs.length}</b><span>countr${cs.length === 1 ? 'y' : 'ies'}</span></div></div>`;
  if (life) { card.innerHTML = `<div class="k">The whole trip</div><b>${esc(t.name)}</b>${stats}`; card.classList.remove('hidden'); await wait(reduce ? 800 : 3500); return; }
  card.innerHTML = `<div class="k">The whole trip</div><b>${esc(t.name)}</b>${stats}<div class="row" style="gap:8px;justify-content:center;margin-top:10px"><button class="btn small gold" data-w="again">↻ Again</button><button class="btn small fly-done" data-w="close">Done</button></div>`;
  card.classList.remove('hidden'); card.classList.add('end');
}

// Replay my whole life, slowly: every trip in date order, each played exactly like "Replay this trip" (same pace,
// same photo stops), with a title card between trips. It can take hours, so it remembers where you left off,
// and the bar at the bottom jumps around: previous/next trip, a timeline you tap to land on any year, a trip list.
const LIFE_KEY = 'lifeReplay';
const lifeTrips = () => { const P = person(whoOn()[0]); return playable(D().trips.filter(t => P.mine(t.id))); };
// trips with something to play, oldest first
function playable(trips) {
  return trips.map(t => {
    const ds = (X().legsByTrip.get(t.id) || []).filter(l => isDate(l.date) && legEnds(l).every(Boolean)).map(l => l.date)
      .concat((X().staysByTrip.get(t.id) || []).filter(s => isDate(s.arrive) && X().ll[s.place]).flatMap(s => [s.arrive, s.leave].filter(isDate))).sort();
    return ds.length ? { t, d0: ds[0], d1: ds[ds.length - 1], photos: (X().photosByTrip.get(t.id) || []).length } : null;
  }).filter(Boolean).sort((a, b) => a.d0 < b.d0 ? -1 : a.d0 > b.d0 ? 1 : 0);
}
const lifeSaved = () => { try { return JSON.parse(localStorage.getItem(LIFE_KEY) || 'null') || {}; } catch (e) { return {}; } };
const lifeSave = o => { try { localStorage.setItem(LIFE_KEY, JSON.stringify({ ...lifeSaved(), ...o })); } catch (e) { /* private mode */ } };
function lifeTripSelect(list, at) {
  const years = uniq(list.map(x => x.d0.slice(0, 4)));
  return `<select class="life-pick">${years.map(y => `<optgroup label="${y}">${list.map((x, i) => x.d0.slice(0, 4) === y ? `<option value="${i}" ${i === at ? 'selected' : ''}>${esc(niceDate(x.d0, false))} · ${esc(x.t.name)}${x.photos ? ' · 📷 ' + x.photos : ''}</option>` : '').join('')}</optgroup>`).join('')}</select>`;
}
// the opening screen: pick up where you left off, start over, or start at any trip
// On the map with several names on, it plays their trips (together, or everyone's) and doesn't keep a place.
function lifeReplay() {
  const ids = whoOn(), group = ids.length > 1, apart = group && mapOpts.apart;
  const list = group ? playable(tripsOf(ids, apart)) : lifeTrips();
  if (!list.length) return toast(group && !apart ? 'No dated trips together to replay yet.' : 'Add some trips with dates to replay.', true);
  const saved = lifeSaved(), at = group ? -1 : list.findIndex(x => x.t.id === saved.trip), photos = sum(list, x => x.photos);
  const box = $('#wrapped'); box.classList.remove('hidden', 'life');
  box.style.background = 'radial-gradient(120% 90% at 20% 10%, #1f2a44, #0d1018)';
  box.innerHTML = `<button class="icon x" data-w="close">✕</button><div class="slide life-start"><div class="k">${esc(whoWords(ids))}, with photos</div><div class="mid">${group && !apart ? 'Every trip together' : 'Every trip'}, start to finish</div>
    <p>${list.length === 1 ? '1 trip' : `${fmt(list.length)} trips from ${yearOf(list[0].d0)} to ${yearOf(list[list.length - 1].d1)}`}, ${list.length === 1 ? 'played' : 'each one played'} like "Replay this trip"${photos ? `, with ${fmt(photos)} photo${photos === 1 ? '' : 's'} along the way` : ''}. It takes a while. Pause any time${group ? '' : ', and next time it picks up where you left off'}.</p>
    <div class="life-go">${at > 0 ? `<button class="btn gold" data-life="${at}">▶ Pick up at ${esc(list[at].t.name)} <span>${yearOf(list[at].d0)}</span></button>` : ''}
    <button class="btn ${at > 0 ? 'ghost' : 'gold'}" data-life="0">${at > 0 ? '↺ Start from the beginning' : '▶ Start from the beginning'}</button>
    <label>Or start at ${lifeTripSelect(list, Math.max(0, at))}</label><button class="btn ghost" data-life="pick">Start there</button></div></div>`;
  box.onclick = e => {
    if (e.target.closest('[data-w=close]')) { box.classList.add('hidden'); box.onclick = null; return; }
    const b = e.target.closest('[data-life]'); if (!b) return;
    playLife(list, b.dataset.life === 'pick' ? Number(box.querySelector('.life-pick').value) : Number(b.dataset.life), group);
  };
}
// show: a few trips picked for tonight, so it neither uses nor moves the place kept in the whole-life replay
async function playLife(list, start, show = false) {
  const box = $('#wrapped'), saved = lifeSaved();
  const life = { list, i: start, cur: null, paused: false, speed: [1, 2, 4].includes(saved.speed) ? saved.speed : 1, closed: false, jumped: false };
  const yr = d => Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) - 1) / 12;
  const y0 = Math.floor(yr(list[0].d0)), y1 = Math.floor(yr(list[list.length - 1].d0)) + 1;
  const pos = d => ((yr(d) - y0) / (y1 - y0) * 100).toFixed(2) + '%';
  life.jump = k => { life.i = Math.max(0, Math.min(list.length - 1, k)); life.jumped = true; life.paused = false; if (life.cur) life.cur.stop = true; };
  life.label = () => `Trip ${life.i + 1} of ${list.length} · ${yearOf(list[life.i].d0)}`;
  life.intro = () => {
    const x = list[life.i], prev = list[life.i - 1], gap = prev ? daysBetween(prev.d1, x.d0) : 0;
    const later = gap > 60 ? (gap >= 365 ? `${Math.round(gap / 365)} year${Math.round(gap / 365) === 1 ? '' : 's'} later` : `${Math.round(gap / 30)} months later`) : gap > 1 ? `${gap} days later` : '';
    return `<div class="k">${yearOf(x.d0)} · trip ${life.i + 1} of ${list.length}</div><b>${esc(x.t.name)}</b><div class="s">${niceDate(x.d0)}${x.d1 !== x.d0 ? ' to ' + niceDate(x.d1) : ''}${x.photos ? ` · 📷 ${x.photos}` : ''}</div>${later ? `<p>${later}</p>` : ''}`;
  };
  // the bar: ⏮ ⏸ ⏭, speed, the trip list, and a timeline of every trip (tap anywhere to jump to that time)
  life.bar = () => `<div class="life-bar"><div class="life-line" title="Tap to jump to that time">${list.map((x, i) => `<i style="left:${pos(x.d0)}" class="${i === life.i ? 'on' : i < life.i ? 'done' : ''}"></i>`).join('')}
      ${d3.range(y0, y1 + 1).filter(y => (y - y0) % Math.max(1, Math.ceil((y1 - y0) / 6)) === 0 || y === y1).map(y => `<span style="left:${pos(y + '-01-01')}">${y}</span>`).join('')}</div>
    <div class="life-ctl"><button data-l="prev" title="Previous trip (←)">⏮</button><button data-l="pause" title="Pause (space)">${life.paused ? '▶' : '⏸'}</button><button data-l="next" title="Next trip (→)">⏭</button><button data-l="speed" title="Speed">${life.speed}×</button>${lifeTripSelect(list, life.i)}</div></div>`;
  life.wire = el => {
    const sel = el.querySelector('.life-bar .life-pick'); sel.onchange = () => life.jump(Number(sel.value));
    el.onclick = e => {
      if (e.target.closest('[data-w=close]')) return close();
      const line = e.target.closest('.life-line');
      if (line) { const r = line.getBoundingClientRect(), y = y0 + (e.clientX - r.left) / r.width * (y1 - y0);
        let best = 0; list.forEach((x, i) => { if (Math.abs(yr(x.d0) - y) < Math.abs(yr(list[best].d0) - y)) best = i; }); return life.jump(best); }
      const b = e.target.closest('[data-l]'); if (!b) return;
      if (b.dataset.l === 'prev') life.jump(life.i - 1);
      if (b.dataset.l === 'next') life.jump(life.i + 1);
      if (b.dataset.l === 'pause') { life.paused = !life.paused; b.textContent = life.paused ? '▶' : '⏸'; el.classList.toggle('paused', life.paused); }
      if (b.dataset.l === 'speed') { life.speed = life.speed === 1 ? 2 : life.speed === 2 ? 4 : 1; b.textContent = life.speed + '×'; lifeSave({ speed: life.speed }); }
    };
  };
  const keys = e => {
    if (life.closed || e.target.closest && e.target.closest('select,input,textarea')) return;
    const k = { ' ': 'pause', ArrowLeft: 'prev', ArrowRight: 'next' }[e.key];
    if (e.key === 'Escape') return close();
    if (k) { e.preventDefault(); const b = box.querySelector(`[data-l=${k}]`); if (b) b.click(); }
  };
  const close = () => { life.closed = true; if (life.cur) life.cur.stop = true; document.removeEventListener('keydown', keys); box.classList.add('hidden'); box.classList.remove('life', 'paused'); box.onclick = null; };
  document.addEventListener('keydown', keys);
  while (!life.closed && life.i < list.length) {
    life.jumped = false; life.cur = { stop: false }; box.classList.remove('paused');
    if (!show) lifeSave({ trip: list[life.i].t.id });
    await flyover(list[life.i].t.id, life);
    if (life.closed) return;
    if (!life.jumped) life.i++;
  }
  document.removeEventListener('keydown', keys);
  if (!show) lifeSave({ trip: null });
  const P = show ? { miles: sum(list, x => tripMiles(x.t.id)), visited: uniq(list.flatMap(x => tripCountries(x.t.id))) } : person(viewId()), card = box.querySelector('.fly-card');
  if (card) { card.innerHTML = `<div class="k">${show ? 'The end' : "That's everything so far"}</div><b>${fmt(list.length)} trip${list.length === 1 ? '' : 's'}</b><div class="fly-stats"><div><b>${fmt(P.miles)}</b><span>miles</span></div><div><b>${P.visited.length}</b><span>countries</span></div></div><div class="row" style="gap:8px;justify-content:center;margin-top:10px"><button class="btn small fly-done" data-w="close">Done</button></div>`; card.classList.remove('hidden'); card.classList.add('end'); }
  box.onclick = e => { if (e.target.closest('[data-w=close]')) close(); };
}

// ------------------------------------------------------------------ REPLAY (one button, two speeds)
// Replay plays whoever is picked: one name, or the names turned on at the bottom of the map. Fast is the map
// time-lapse; slow plays each trip like "Replay this trip", with its photos. "Pick a date" is its own button on the map.
function replayMenu() {
  if (UI.page !== 'map') resetWho();
  const row = (click, icon, t, sub) => `<div class="item tap" data-click="${click}"><span style="font-size:28px;width:40px;text-align:center">${icon}</span><div class="grow"><div class="t" style="font-size:17px">${t}</div><div class="s">${sub}</div></div>›</div>`;
  // who and which trips are picked right here: the names (tap to change them), and with several names, Together or Everyone's trips
  const html = () => {
    const ids = whoOn(), n = ids.length, names = esc(whoWords(ids)), apart = n > 1 && mapOpts.apart, words = countWords(tripsOf(ids, apart).length, n, apart);
    const list = n > 1 ? playable(tripsOf(ids, apart)) : lifeTrips(), saved = lifeSaved(), at = n === 1 && list.find(x => x.t.id === saved.trip);
    const photos = sum(list, x => x.photos);
    return `${X().family.length > 1 ? `<div class="replay-who"><div class="who-chips">${ids.slice(0, 6).map(id => `<span class="who-chip" aria-pressed="true" style="--c:${personColor(P0(id))}">${avatar(id, 24)}${esc(firstName(id))}</span>`).join('')}${n > 6 ? `<span class="who-chip">+${n - 6}</span>` : ''}<button type="button" class="who-chip pick" data-rp-names>👥 Change names…</button></div>
      ${n > 1 ? `<div class="seg">${[['', 'Together'], ['1', "Everyone's trips"]].map(([v, l]) => `<button type="button" class="${apart === !!v ? 'on' : ''}" data-rp-apart="${v}">${l}</button>`).join('')}</div>` : ''}</div>` : ''}
      <div class="small muted" style="margin:0 0 10px">${words}</div><div class="list">
    ${row(n > 1 ? 'replayWho' : 'replay', '⚡', 'Fast', n > 1 ? `${names} moving on the map, ${apart ? 'all their trips, each in their own color' : 'only the trips they took together'}` : `${names}'s flights and drives, one after another, on the map`)}
    ${row('lifeReplay', '🐢', 'Slow, with photos', `Each trip played start to finish${photos ? `, with ${fmt(photos)} photo${photos === 1 ? '' : 's'}` : ''}${at ? `. You stopped at ${esc(at.t.name)}` : ''}`)}</div>
    <div class="row wrap small" style="gap:14px;margin-top:14px"><a href="#" data-click="pickShow">Pick a few trips to play</a>${n === 1 ? `<a href="#" data-click="whereWasI">${names} night by night</a>` : ''}</div>`;
  };
  openSheet(() => `Replay ${whoWords(whoOn())}`, html, body => {
    const names = body.querySelector('[data-rp-names]');
    if (names) names.onclick = () => pickNames({ title: 'Who to replay', ids: whoPickable(), on: whoOn, set: setWho, need1: true });
    body.querySelectorAll('[data-rp-apart]').forEach(b => b.onclick = () => { mapOpts.apart = !!b.dataset.rpApart; mapOpts.trip = ''; if (UI.page === 'map' && !replayState) renderMap(true); showSheet(); });
  });
}
// Tonight's show: filter by who was there and when, tick some trips, and they play back to back, oldest first
const showOpts = { anyone: false, year: '', photos: true, picked: new Set() };
function pickShow() {
  const o = showOpts, all = playable(X().sideTrips); if (!all.length) return toast('Add some trips with dates to replay.', true);
  const on = () => o.anyone ? [] : whoOn();
  if (!all.some(x => x.photos)) o.photos = false;
  const shown = () => tripsFor(all, on(), (x, id) => wasOn(x.t, id)).filter(x => (!o.year || x.d0.slice(0, 4) === o.year) && (!o.photos || x.photos)).reverse();
  const said = n => `${n ? fmt(n) : 'No'} trip${n === 1 ? '' : 's'}${o.photos ? ' with photos' : ''}${on().length ? ` ${esc(whoWords(on()))} ${['', 'was on', 'were both on'][on().length] || 'were all on'}` : ''}`;
  const sel = (k, first, opts) => `<select data-show-opt="${k}" aria-label="${esc(first)}"><option value="">${esc(first)}</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${o[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  openSheet('Trips, with photos', () => {
    const list = shown(), n = o.picked.size, every = list.length && list.every(x => o.picked.has(x.t.id));
    return `${X().family.length > 1 ? `<div class="who-chips"><button type="button" class="who-chip" data-anyone aria-pressed="${o.anyone}">Anyone</button>${whoChips(on())}</div>` : ''}<div class="show-filters">${sel('year', 'Any year', uniq(all.map(x => x.d0.slice(0, 4))).sort().reverse().map(y => [y, y]))}
      <label class="check"><input type="checkbox" data-show-opt="photos" ${o.photos ? 'checked' : ''}> Only trips with photos</label></div>
    <div class="row between small muted" style="margin:8px 0 2px"><span>${said(list.length)}</span>${list.length ? `<a href="#" data-click="showAll">${every ? 'Untick these' : 'Tick all of these'}</a>` : ''}</div>
    <div class="card list show-list">${list.map(x => `<div class="item"><label class="grow show-row"><input type="checkbox" data-show-trip="${esc(x.t.id)}" ${o.picked.has(x.t.id) ? 'checked' : ''}><span class="grow"><span class="t">${esc(x.t.name)}</span><br><span class="s">${niceDate(x.d0)}${x.photos ? ` · 📷 ${x.photos}` : ' · no photos'}</span></span></label><button class="btn small ghost" data-click="flyover" data-arg="${esc(x.t.id)}" title="Play just this trip">▶ Play</button></div>`).join('') || `<div class="empty">No trips match.${o.photos ? ' Try including trips without photos.' : ''}</div>`}</div>
    <div class="show-go"><button class="btn gold" data-click="playShow" ${n ? '' : 'disabled'}>${n ? `▶ Play ${n} trip${n === 1 ? '' : 's'} back to back` : 'Tick trips to play them back to back'}</button>${n ? '<button class="btn ghost" data-click="clearShow">Clear</button>' : ''}</div>`;
  }, body => {
    const again = () => { const c = $('#sheet .sheet-card'), y = c.scrollTop; showSheet(); c.scrollTop = y; };
    body.onchange = e => {
      const k = e.target.dataset.showOpt, id = e.target.dataset.showTrip;
      if (k) { o[k] = k === 'photos' ? e.target.checked : e.target.value; again(); }
      if (id) { e.target.checked ? o.picked.add(id) : o.picked.delete(id); again(); }
    };
    body.querySelectorAll('[data-who-set]').forEach(b => b.onclick = () => { o.anyone = false; setWho(b.dataset.whoSet.split(',')); again(); });
    body.querySelectorAll('[data-who-more]').forEach(b => b.onclick = () => { whoMore = !whoMore; again(); });
    body.querySelectorAll('[data-anyone]').forEach(b => b.onclick = () => { o.anyone = !o.anyone; again(); });
    // tapping a name while "Anyone" is on starts from just that person
    body.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { if (o.anyone) { o.anyone = false; setWho([b.dataset.who]); } else if (!toggleWho(b.dataset.who)) o.anyone = true; again(); });
    showAll = () => { const l = shown(), every = l.every(x => o.picked.has(x.t.id)); l.forEach(x => every ? o.picked.delete(x.t.id) : o.picked.add(x.t.id)); again(); };
    clearShow = () => { o.picked.clear(); again(); };
  });
}
let showAll = () => {}, clearShow = () => {};
function playShow() {
  const list = playable(X().sideTrips.filter(t => showOpts.picked.has(t.id))); if (!list.length) return;
  if (list.length === 1) return playTrip(list[0].t.id); closeAll();
  playLife(list, 0, true);
}
// Where someone slept on a date: the stay that covers it, else the home they had then, else nothing
function placeOn(pid, d) {
  const s = person(pid).stays.find(x => x.arrive <= d && d < x.leave);
  if (s) return { place: s.place, trip: s.trip_id, transit: !!s.in_transit };
  const h = homesLived(pid).filter(x => x.from_date <= d).pop();
  return h ? { place: h.place, home: true } : null;
}
// Everyone on any date, on one map: big names, that night's trips, and photos taken that day
let onDateLast = null; const onDateOff = new Set();   // names turned off in Pick a date (kept while the app is open)
function startOnDate(d) {
  leavePhotoMap();
  if (UI.page !== 'map') { go('map'); setTimeout(() => startOnDate(d), 300); return; }
  stopReplay(); replayScreen();
  Object.values(mapLayers).forEach(l => map.removeLayer(l)); mapLayers = {};
  const g = L.featureGroup().addTo(map), ids = uniq(X().family.map(p => p.id).concat(whoOn())), { col, dotIcon, label } = pillMaker();
  const st = replayState = { stop: false, pills: true };
  const bar = $('#replayBar'); bar.classList.remove('hidden'); bar.classList.add('wwi', 'on-date');
  const leap = y => new Date(y, 1, 29).getMonth() === 1;
  const move = (d, y, days) => { if (!y) return addDays(d, days); const t = Number(d.slice(0, 4)) + y; return `${t}${d.slice(4) === '-02-29' && !leap(t) ? '-02-28' : d.slice(4)}`; };
  const show = day => {
    if (st.stop) return;
    d = onDateLast = day > S.today ? S.today : day; g.clearLayers();
    const at = {}, unknown = [];
    ids.filter(id => !onDateOff.has(id) && hereBy(id, d)).forEach(id => { const w = placeOn(id, d), ll = w && X().ll[w.place]; if (!ll) return unknown.push(id); const k = w.place; (at[k] = at[k] || { ll, who: [], trips: new Set() }).who.push(id); if (w.trip && X().trip[w.trip]) at[k].trips.add(w.trip); });
    const spots = Object.entries(at).sort((a, b) => b[1].who.length - a[1].who.length);
    // one label each, on the copy of the world the map is about to show (the same sum fitWorld does)
    const from = spots.length ? lngWindow(spots.map(([, a]) => a.ll)).start - .006 : 0;
    spots.forEach(([, a]) => L.marker([a.ll[0], from + ((a.ll[1] - from) % 360 + 360) % 360], { icon: dotIcon(a.who, null, d) }).addTo(g));
    const pics = D().photos.filter(p => p.date === d && p.path && (!p.trip_id || X().sideTrips.some(t => t.id === p.trip_id))).slice(0, 5);
    // the date box is built once and kept: rebuilding it while someone types a year (each digit is a
    // valid date like 0001-12-25) threw the box away after the first digit
    const box = $('#odDate');
    $('#odNice').textContent = niceDate(d);
    if (document.activeElement !== box || box.value > d) box.value = d;
    $('#odBody').innerHTML = `<div class="od-list">${spots.map(([place, a]) => `<div><b>${label(a.who, d, true)}</b> ${esc(place)}${[...a.trips].map(t => ` · <a href="#" data-click="trip" data-arg="${esc(t)}">${esc(X().trip[t].name)}</a>`).join('')}</div>`).join('') || '<div>Nobody has a home or a stay logged for this date.</div>'}${unknown.length ? `<div class="s">No home or stay saved: ${unknown.map(id => `<a href="#" data-click="person" data-arg="${esc(id)}">${esc(String(P0(id).name).split(' ')[0])}</a>`).join(', ')}</div>` : ''}</div>
      ${pics.length ? `<div class="od-pics">${pics.map(p => img(p.path)).join('')}</div>` : ''}
      <div class="fam-chips od-who"><button type="button" class="fam-chip quick" data-od-pick style="--c:#8a93a6">👥 Pick names…</button>${ids.filter(id => hereBy(id, d)).map(id => `<button type="button" class="fam-chip${onDateOff.has(id) ? '' : ' on'}" data-od-who="${esc(id)}" aria-pressed="${!onDateOff.has(id)}" style="--c:${col(id)}">${esc(firstName(id))}</button>`).join('')}</div>
      <div class="wwi-bottom od-move"><button data-y="-1">« Year</button><button data-d="-1">‹ Day</button><button data-d="1">Day ›</button><button data-y="1">Year »</button><button data-xmas="1">🎄 Christmas</button></div>`;
    $('#odBody').querySelector('[data-od-pick]').onclick = () => pickNames({ title: 'Who to show on ' + niceDate(d), ids: ids.filter(id => hereBy(id, d)), on: () => ids.filter(id => !onDateOff.has(id) && hereBy(id, d)), set: on => { ids.filter(id => hereBy(id, d)).forEach(id => on.includes(id) ? onDateOff.delete(id) : onDateOff.add(id)); show(d); } });
    $('#odBody').querySelectorAll('[data-od-who]').forEach(b => b.onclick = () => { const id = b.dataset.odWho; onDateOff.has(id) ? onDateOff.delete(id) : onDateOff.add(id); show(d); });
    $('#odBody').querySelectorAll('.od-move button').forEach(b => b.onclick = () => show(b.dataset.xmas ? (`${d.slice(0, 4)}-12-25` > S.today ? `${d.slice(0, 4) - 1}-12-25` : `${d.slice(0, 4)}-12-25`) : move(d, Number(b.dataset.y || 0), Number(b.dataset.d || 0))));
    hydrateImages(bar);
    // keep everyone clear of the panel: it sits at the left on a wide screen and along the bottom on a phone
    const wide = innerWidth >= 900;
    if (spots.length) fitWorld(spots.map(([, a]) => a.ll), { maxZoom: 9, paddingTopLeft: [wide ? bar.offsetWidth + 30 : 30, 60], paddingBottomRight: [wide ? 260 : 110, wide ? 60 : bar.offsetHeight + 30] });
    spreadPills();
  };
  bar.innerHTML = `<div class="wwi-top"><div class="grow"><b id="odNice"></b></div><input type="date" id="odDate" min="1900-01-01" max="${S.today}" aria-label="Date"><button id="odStop">■</button></div><div id="odBody"></div>`;
  // while a year is half typed (0001, 0019, 0199) wait; jump once it is a real year, or on Enter or leaving the box
  const box = $('#odDate'); let wait = null;
  const pick = now => { clearTimeout(wait); const v = box.value; if (!isDate(v)) return; if (v.slice(0, 4) < '1900') { if (now) box.value = d; return; } if (v === d) return; if (now) show(v); else wait = setTimeout(() => show(v), 500); };
  box.oninput = () => pick(false);
  box.onchange = () => pick(false);
  box.onblur = () => pick(true);
  box.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); pick(true); } };
  $('#odStop').onclick = () => { stopReplay(); drawMap(); };
  mapLayers.replay = g;
  show(d || onDateLast || S.today);
}

// ------------------------------------------------------------------ WHO'S ON THE MAP
// Tap names on and off. One person shows their trips, more show the trips they were all on. It starts as whoever
// you're viewing, and "Trips, with photos" uses the same names. Turning people on here doesn't change the other pages.
let who = new Set(), whoFor = null, whoMore = false;
// first names, or the whole name where two people share a first name
const firstName = id => { const first = p => String(p.name || '').split(' ')[0], f = first(P0(id)); return D().people.some(p => p.id !== id && p.kind !== 'group' && first(p) === f) ? P0(id).name : f; };
const whoWords = ids => nameList(ids.map(firstName));
const resetWho = () => { who = new Set([S.focus]); whoFor = S.focus; };
function whoOn() {
  if (whoFor !== S.focus) resetWho();                            // someone else is being viewed now
  const ids = [...who].filter(id => X().person[id] && X().seen(id)); if (!ids.length) { resetWho(); return [S.focus]; }
  return ids.sort((a, b) => (b === S.focus) - (a === S.focus));
}
const viewId = () => UI.page === 'map' ? whoOn()[0] : S.focus;   // for what only makes sense for one person
const wasOn = (t, id) => person(id).mine(t.id) || tripWho(t.id).includes(id);
const tripsOf = (ids, apart) => tripsFor(D().trips, ids, wasOn, apart);
function setWho(ids) { whoOn(); who = new Set(ids); mapOpts.trip = ''; if (UI.page === 'map' && !replayState) renderMap(true); }
// false when that was the last one on (somebody always stays)
function toggleWho(id) { const on = new Set(whoOn()); if (on.has(id)) { if (on.size === 1) return false; on.delete(id); } else on.add(id); setWho([...on]); return true; }
// you first, then family by household. Behind "More": family groups, which turn on everyone in them, and everyone
// else who has been along, most trips first
function whoChips(on) {
  const fam = X().family.map(p => p.id).sort((a, b) => (b === S.focus) - (a === S.focus));
  const rest = D().people.filter(p => p.kind !== 'group' && !fam.includes(p.id) && X().seen(p.id)).map(p => ({ id: p.id, n: person(p.id).trips.length })).filter(x => x.n).sort((a, b) => b.n - a.n).map(x => x.id);
  const chip = id => `<button type="button" class="who-chip" data-who="${esc(id)}" aria-pressed="${on.includes(id)}" style="--c:${personColor(P0(id))}">${avatar(id, 24)}${esc(firstName(id))}</button>`;
  const groups = D().people.filter(p => p.kind === 'group').map(p => ({ p, m: membersAt(p.id, S.today).filter(m => X().seen(m)) })).filter(g => g.m.length > 1);
  const set = g => `<button type="button" class="who-chip" data-who-set="${esc(g.m.join(','))}" aria-pressed="${g.m.length === on.length && g.m.every(m => on.includes(m))}" title="${esc(g.m.map(firstName).join(', '))}">👥 ${esc(g.p.name)}</button>`;
  return fam.map(chip).join('') + (whoMore ? groups.map(set).join('') : '') + rest.filter(id => whoMore || on.includes(id)).map(chip).join('') + (rest.length + groups.length ? `<button type="button" class="who-chip" data-who-more>${whoMore ? 'Fewer' : 'More…'}</button>` : '');
}
// Picking names when there are lots of them: one tap for a family group, a whole household, everyone or just you,
// a search box, and faces to tap on and off. o: { title, ids: who can be picked, on: () => ids on, set: ids => ..., need1 }
function pickNames(o) {
  const fam = new Set(X().family.map(p => p.id)), can = new Set(o.ids), q = { t: '' };
  const groups = D().people.filter(p => p.kind === 'group').map(p => ({ p, m: membersAt(p.id, S.today).filter(m => can.has(m)) })).filter(g => g.m.length > 1).sort((a, b) => b.m.length - a.m.length);
  const houses = (X().familyClusters || [{ label: '', people: X().family }]).map(c => ({ label: c.label, ids: c.people.map(p => p.id).filter(id => can.has(id)) })).filter(c => c.ids.length);
  const others = o.ids.filter(id => !fam.has(id)).map(id => ({ id, n: person(id).trips.length })).sort((a, b) => b.n - a.n).map(x => x.id);
  if (others.length) houses.push({ label: 'Friends and others', ids: others });
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const html = () => {
    const on = o.on(), me = S.me && can.has(S.me.id) ? S.me.id : S.focus;
    const quick = [['Just ' + firstName(me), [me]], ['All family', [...fam].filter(id => can.has(id))]].concat(groups.map(g => ['👥 ' + String(g.p.name).replace(/\s*\d+$/, ''), g.m]));
    if (!o.need1) quick.push(['Nobody', []]);
    const face = id => `<button type="button" class="who-face${on.includes(id) ? ' on' : ''}" data-pn="${esc(id)}" data-name="${esc(String(P0(id).name || '').toLowerCase())}" aria-pressed="${on.includes(id)}">${avatar(id, 40)}<span>${esc(firstName(id))}</span></button>`;
    return `<div class="who-sheet pick-names"><div class="who-chips">${quick.map(([l, ids], i) => `<button type="button" class="who-chip" data-pq="${i}" aria-pressed="${i ? ids.length > 0 && ids.every(x => on.includes(x)) : same(ids, on)}">${esc(l)}</button>`).join('')}</div>
      ${o.ids.length > 8 ? `<input id="pnQ" type="search" placeholder="Find someone" autocomplete="off" value="${esc(q.t)}">` : ''}
      ${houses.map((h, i) => { const all = h.ids.every(id => on.includes(id)); return `<div class="who-group"><h4><button type="button" class="pn-house" data-ph="${i}">${esc(h.label || 'Family')} · ${all ? 'turn off' : 'turn all on'}</button></h4><div class="who-grid">${h.ids.map(face).join('')}</div></div>`; }).join('')}
      <p class="small muted" id="pnNone" style="display:none">Nobody by that name.</p>
      <button class="btn gold" data-pn-done style="width:100%">Done · ${on.length} on</button></div>`;
  };
  const quickIds = () => { const me = S.me && can.has(S.me.id) ? S.me.id : S.focus; const l = [[me], [...fam].filter(id => can.has(id))].concat(groups.map(g => g.m)); if (!o.need1) l.push([]); return l; };
  const filter = body => {
    const t = q.t.trim().toLowerCase(); let any = false;
    body.querySelectorAll('.who-group').forEach(g => { let n = 0; g.querySelectorAll('.who-face').forEach(b => { const on = !t || b.dataset.name.includes(t); b.style.display = on ? '' : 'none'; n += on; }); g.style.display = n ? '' : 'none'; any = any || n > 0; });
    body.querySelector('#pnNone').style.display = any ? 'none' : '';
  };
  const set = ids => { if (o.need1 && !ids.length) return toast('Keep at least one name on.'); o.set(ids); const c = $('#sheet .sheet-card'), y = c.scrollTop; showSheet(); c.scrollTop = y; };
  openSheet(o.title, html, body => {
    filter(body);
    const box = body.querySelector('#pnQ'); if (box) { box.oninput = () => { q.t = box.value; filter(body); }; if (q.t) { box.focus(); box.setSelectionRange(q.t.length, q.t.length); } }
    body.onclick = e => {
      const f = e.target.closest('[data-pn]'), k = e.target.closest('[data-pq]'), h = e.target.closest('[data-ph]');
      if (e.target.closest('[data-pn-done]')) return closeSheet();
      const on = o.on();
      if (f) { const id = f.dataset.pn; set(on.includes(id) ? on.filter(x => x !== id) : on.concat(id)); }
      if (k) { const i = Number(k.dataset.pq), ids = quickIds()[i];
        // "Just me" and "Nobody" pick exactly that; a family adds its people, or takes them off when they're all on
        if (!i || !ids.length) return set(ids);
        const next = ids.every(x => on.includes(x)) ? on.filter(x => !ids.includes(x)) : uniq(on.concat(ids));
        set(next.length || !o.need1 ? next : quickIds()[0]); }
      if (h) { const ids = houses[Number(h.dataset.ph)].ids, all = ids.every(id => on.includes(id)); set(all ? on.filter(x => !ids.includes(x)) : uniq(on.concat(ids))); }
    };
  });
}
// everyone the map can show: family, then anyone else who has been along
const whoPickable = () => uniq(X().family.map(p => p.id).concat(D().people.filter(p => p.kind !== 'group' && X().seen(p.id) && person(p.id).trips.length).map(p => p.id)));
// everything the map draws, for whoever is on
function mapView() {
  const ids = whoOn(), Ps = ids.map(person), many = ids.length > 1, apart = many && mapOpts.apart;
  if (!many) return { ids, many, apart, trips: Ps[0].trips, legs: Ps[0].legs, nights: Ps[0].nights, homes: Ps[0].homes, visited: Ps[0].visited, airportOnly: Ps[0].airportOnly, has: Ps[0].mine };
  const trips = tripsOf(ids, apart), on = new Set(trips.map(t => t.id)), seen = new Set();
  const legs = uniq(Ps.flatMap(P => P.legs)).filter(l => apart || on.has(l.trip_id));
  // a night somewhere counts once, however many of them were there
  const nights = Ps.flatMap(P => P.nights).filter(n => { const k = n.d + '|' + n.place; if (seen.has(k) || (!apart && !on.has(n.trip))) return false; seen.add(k); return true; });
  const visited = uniq(nights.map(n => n.country).filter(Boolean).concat(legs.flatMap(groundCountries)));
  return { ids, many, apart, trips, legs, nights, homes: apart ? Ps.flatMap(P => P.homes) : [], visited, airportOnly: uniq(Ps.flatMap(P => P.airportOnly)).filter(c => apart && !visited.includes(c)), has: id => on.has(id) };
}
// their mountains: the ones they all climbed, or with everyone's trips, any of them
function summitsFor(V) {
  const all = V.ids.map(summits), pick = k => V.many && !V.apart ? all[0][k].filter(x => all.every(s => s[k].includes(x))) : uniq(all.flatMap(s => s[k]));
  return { climbed: pick('climbed'), planned: pick('planned'), want: pick('want') };
}
const mapInYear = d => mapOpts.year === 'All' || String(d || '').slice(0, 4) === mapOpts.year;
// the bar along the bottom of the map: whose trips these are, Replay, and the names to tap
let whoFolded = localStorage.getItem('whoFolded') === '1';
// On a computer it's a list down the left of the map, everyone grouped by family with a box to tick; on a phone the
// same list sits along the bottom. Family groups at the top turn a whole family on at once.
let whoQ = '';
function whoHouses() {
  const can = new Set(whoPickable()), fam = new Set(X().family.map(p => p.id));
  const houses = (X().familyClusters || [{ label: '', people: X().family }]).map(c => ({ id: c.id, label: c.label || 'Family', ids: c.people.map(p => p.id).filter(id => can.has(id)) })).filter(h => h.ids.length);
  const others = [...can].filter(id => !fam.has(id)).map(id => ({ id, n: person(id).trips.length })).sort((a, b) => b.n - a.n).map(x => x.id);
  if (others.length) houses.push({ label: 'Friends and others', ids: others, others: true });
  return houses;
}
function renderWhoBar() {
  const bar = $('#mapWho'), V = mapView(), list = bar.querySelector('.who-list'), at = list ? list.scrollTop : 0, typing = document.activeElement && document.activeElement.id === 'whoQ';
  if (X().family.length < 2) { bar.className = 'hidden'; return; }
  const n = V.trips.filter(t => mapInYear(t.start_date) || mapInYear(t.end_date)).length, on = V.ids, houses = whoHouses();
  // families change: the buttons take who was in each family at the end of the year the map shows (today for all years)
  const ref = mapOpts.year === 'All' ? S.today : (`${mapOpts.year}-12-31` < S.today ? `${mapOpts.year}-12-31` : S.today);
  const me = S.me && X().person[S.me.id] ? S.me.id : S.focus, famIds = X().family.map(p => p.id).filter(id => hereBy(id, ref));
  const groups = D().people.filter(p => p.kind === 'group').map(p => ({ p, m: membersAt(p.id, ref).filter(m => X().seen(m)) })).filter(g => g.m.length > 1).sort((a, b) => b.m.length - a.m.length);
  const same = ids => ids.length === on.length && ids.every(x => on.includes(x));
  // the two sides of the family (Schwarz, Larson): everyone on that side, and anyone on both
  const sides = X().twoSides ? ['1', '2'].map(k => [String(X().sideNames[k]).replace(/\s+side$/i, ''), X().family.filter(p => sidesOf(p).includes(k) && hereBy(p.id, ref)).map(p => p.id)]).filter(([, ids]) => ids.length) : [];
  const quick = [['Just ' + firstName(me), [me]], ['All family', famIds]].concat(sides, groups
    // family groups only (not travel teams). One named like a side ("Schwarz family", the original six) says how many,
    // so it reads apart from the side's button (everyone on that side, in-laws and grandkids too)
    .filter(g => g.m.every(m => X().family.some(p => p.id === m)))
    // and after a family whose children have families of their own, the ones still at home, by name ("Bob & Laura"),
    // with no group of their own needed (today's families only)
    .flatMap(g => { const home = mapOpts.year === 'All' && houses.find(h => h.id === g.p.id);
      const out = [['👥 ' + groupLabel(g.p, g.m.length), g.m]];
      if (home && home.ids.length > 1 && home.ids.length < g.m.length && !groups.some(x => x.m.length === home.ids.length && home.ids.every(id => x.m.includes(id)))) out.push([home.ids.map(firstName).join(' & ').replace(/ & (?=.* & )/g, ', '), home.ids]);
      return out; }));
  const total = houses.reduce((k, h) => k + h.ids.length, 0);
  const box = id => `<label class="who-row" data-name="${esc(String(P0(id).name || '').toLowerCase())}"><input type="checkbox" data-who-box="${esc(id)}" ${on.includes(id) ? 'checked' : ''} style="accent-color:${personColor(P0(id))}"><i style="background:${personColor(P0(id))}"></i><span>${esc(firstName(id))}</span></label>`;
  bar.className = 'map-who side' + (whoFolded ? ' folded' : '');
  bar.innerHTML = `<div class="who-head"><div class="grow"><b>${esc(whoWords(on))}</b><span>${countWords(n, on.length, V.apart)}${mapOpts.year === 'All' ? '' : ` in ${esc(mapOpts.year)}`}</span></div><button class="icon small" data-fold title="Show or hide the names" aria-label="Show or hide the names">${whoFolded ? '▸' : '▾'}</button></div>
    <div class="who-go"><button class="btn small gold" data-click="replayMenu">▶ Replay</button><button class="btn small ghost" data-click="onDate" title="Where everyone was on any date">📅 Pick a date</button></div>
    <div class="who-body">
    ${V.many ? `<div class="seg">${[['', 'Together'], ['1', "Everyone's trips"]].map(([v, l]) => `<button class="${V.apart === !!v ? 'on' : ''}" data-apart="${v}">${l}</button>`).join('')}</div>` : ''}
    ${mapOpts.year === 'All' ? '' : `<div class="small muted">Families as they were in ${esc(mapOpts.year)}</div>`}<div class="who-quick">${quick.map(([l, ids], k) => `<button type="button" class="who-chip" data-quick="${k}" aria-pressed="${k ? ids.every(x => on.includes(x)) : same(ids)}">${esc(l)}</button>`).join('')}</div>
    ${total > 10 ? `<input type="search" id="whoQ" placeholder="Find someone" autocomplete="off" value="${esc(whoQ)}">` : ''}
    <div class="who-list">${houses.map((h, k) => { const all = h.ids.every(id => on.includes(id)); return `<div class="who-house"><div class="who-house-h"><span>${esc(h.label)}</span><button type="button" data-house="${k}">${all ? 'none' : 'all'}</button></div>${h.ids.map(box).join('')}</div>`; }).join('')}<p class="small muted who-none" style="display:none">Nobody by that name.</p></div></div>`;
  const filter = () => { const t = whoQ.trim().toLowerCase(); let any = false;
    bar.querySelectorAll('.who-house').forEach(h => { let c = 0; h.querySelectorAll('.who-row').forEach(r => { const ok = !t || r.dataset.name.includes(t); r.style.display = ok ? '' : 'none'; c += ok; }); h.style.display = c ? '' : 'none'; any = any || c > 0; });
    bar.querySelector('.who-none').style.display = any ? 'none' : ''; };
  filter();
  const l2 = bar.querySelector('.who-list'); if (l2) l2.scrollTop = at;
  const q = bar.querySelector('#whoQ'); if (q) { q.oninput = () => { whoQ = q.value; filter(); }; if (typing) { q.focus(); q.setSelectionRange(whoQ.length, whoQ.length); } }
  bar.querySelectorAll('[data-who-box]').forEach(b => b.onchange = () => { if (!toggleWho(b.dataset.whoBox)) { b.checked = true; toast('Turn someone else on first.'); } });
  // "Just me" picks only you; a family or side button adds its people, or takes them off again when they're all on
  bar.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => { const k = Number(b.dataset.quick), ids = quick[k][1];
    if (!k) return setWho(ids);
    // turning one off keeps anyone on the other side that's still on (Nate is on both sides)
    const keep = new Set(sides.filter(([, m], j) => j + 2 !== k && m.every(x => on.includes(x))).flatMap(([, m]) => m));
    const next = ids.every(x => on.includes(x)) ? on.filter(x => !ids.includes(x) || keep.has(x)) : uniq(on.concat(ids));
    setWho(next.length ? next : [me]); });
  bar.querySelectorAll('[data-house]').forEach(b => b.onclick = () => { const ids = houses[Number(b.dataset.house)].ids, all = ids.every(id => on.includes(id)), next = all ? on.filter(x => !ids.includes(x)) : uniq(on.concat(ids)); if (!next.length) return toast('Turn someone else on first.'); setWho(next); });
  bar.querySelectorAll('[data-apart]').forEach(b => b.onclick = () => { mapOpts.apart = !!b.dataset.apart; mapOpts.trip = ''; renderMap(true); });
  bar.querySelector('[data-fold]').onclick = () => { whoFolded = !whoFolded; localStorage.setItem('whoFolded', whoFolded ? '1' : '0'); renderWhoBar(); };
}
// replay the people who are on: only their trips together, or everything each of them did
function replayWho() { const ids = whoOn(); startGroupReplay(ids, mapOpts.apart ? null : new Set(tripsOf(ids).map(t => t.id))); }

// ------------------------------------------------------------------ MAP
const mapOpts = { apart: false, photos: false, photoApprox: true, photoSat: true, photoYear: 'All', slept: true, routes: true, summits: true, peaksLeft: false, countries: false, states: false, year: 'All', trip: '', panelOpen: innerWidth > 640 };
function renderMap(fit) {
  renderWhoBar();
  const panel = $('#mapPanel'), V = mapView();
  if (mapOpts.photos) { mapInit(); renderPhotoPanel(); setTimeout(() => map.invalidateSize(), 60); drawMap(fit); return; }
  const years = uniq(V.nights.map(n => n.d.slice(0, 4))).sort().reverse();
  panel.className = 'map-panel' + (mapOpts.panelOpen ? '' : ' min');
  panel.innerHTML = `<div class="row between">${mapModeSeg()}<button class="icon small" data-click="mapPanel">${mapOpts.panelOpen ? '–' : '☰'}</button></div><div class="body">
    ${X().family.length < 2 ? '<div class="row" style="gap:6px;margin:6px 0"><button class="btn small gold grow" data-click="replayMenu">▶ Replay</button><button class="btn small ghost grow" data-click="onDate">📅 Pick a date</button></div>' : ''}
    ${V.apart ? '' : `<label><input type="checkbox" data-map="slept" ${mapOpts.slept ? 'checked' : ''}> Where ${V.many ? 'they' : S.me && V.ids[0] === S.me.id ? 'I' : esc(firstName(V.ids[0]))} slept</label>`}
    <label><input type="checkbox" data-map="routes" ${mapOpts.routes ? 'checked' : ''}> Flights, drives and hikes</label>
    <label><input type="checkbox" data-map="summits" ${mapOpts.summits ? 'checked' : ''}> ⛰ Summits</label>
    <label><input type="checkbox" data-map="peaksLeft" ${mapOpts.peaksLeft ? 'checked' : ''}> Colorado 14ers to go</label>
    <label><input type="checkbox" data-map="countries" ${mapOpts.countries ? 'checked' : ''}> Countries by nights</label>
    <label><input type="checkbox" data-map="states" ${mapOpts.states ? 'checked' : ''}> US states</label>
    <select id="mapYear" style="margin-top:6px"><option value="All">All years</option>${years.map(y => `<option ${mapOpts.year === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <select id="mapTrip" style="margin-top:6px"><option value="">All trips</option>${tripOptions(false).filter(([v]) => V.has(v)).map(([v, l]) => `<option value="${esc(v)}" ${mapOpts.trip === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  panel.querySelectorAll('[data-map]').forEach(cb => cb.onchange = () => { mapOpts[cb.dataset.map] = cb.checked; drawMap(); });
  $('#mapYear').onchange = e => { mapOpts.year = e.target.value; renderWhoBar(); drawMap(true); };
  $('#mapTrip').onchange = e => { mapOpts.trip = e.target.value; drawMap(true); };
  mapInit();
  // the first time, fit everything to the screen (later visits keep where you left the map)
  const first = !mapFitPts;
  setTimeout(() => { map.invalidateSize(); if (first) refitMap(); }, 60);
  drawMap(first || fit);
}
// the one Leaflet map on the Map page, and its base: street map, or satellite for the photo map
function mapInit() {
  if (!map) {
    map = L.map('map', { worldCopyJump: true, zoomControl: false, zoomSnap: 0.1, wheelPxPerZoomLevel: 120 }).setView([30, 0], 2);
    L.control.zoom({ position: 'topleft' }).addTo(map);
    // full screen: the map covers the page, and the browser goes full screen too where it can (not on iPhone).
    // The whole page goes full screen, not just the map, so sheets opened from map popups still show.
    const FS = L.Control.extend({ options: { position: 'topleft' }, onAdd() {
      const b = L.DomUtil.create('a', 'leaflet-bar map-fs-btn'); b.href = '#'; b.title = 'Full screen'; b.setAttribute('role', 'button'); b.textContent = '⛶';
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); toggleMapFullscreen(); });
      return b;
    } });
    new FS().addTo(map);
    // 🌍: back to everything on the map, fitted to the screen (after you've panned or zoomed around)
    const FIT = L.Control.extend({ options: { position: 'topleft' }, onAdd() {
      const b = L.DomUtil.create('a', 'leaflet-bar map-fs-btn map-fit-btn'); b.href = '#'; b.title = 'Fit everything'; b.setAttribute('role', 'button'); b.textContent = '🌍';
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); refitMap(); });
      return b;
    } });
    new FIT().addTo(map);
    mapBase.street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' });
    map.on('moveend', () => { if (mapOpts.photos) drawPhotoPins(); });
    map.on('zoomend moveend resize', () => { if (replayState && replayState.pills) spreadPills(); });
  }
  setMapBase(mapOpts.photos && mapOpts.photoSat ? 'sat' : 'street');
}
let fsLeaving = false; // we asked the browser to leave full screen (it answers a moment later)
function toggleMapFullscreen(force) {
  const wrap = $('#mapWrap'), on = force !== undefined ? force : !wrap.classList.contains('fullscreen');
  if (!on) fsByReplay = false;
  wrap.classList.toggle('fullscreen', on);
  document.body.classList.toggle('map-fs', on);
  const btn = wrap.querySelector('.map-fs-btn:not(.map-fit-btn)'); if (btn) { btn.textContent = on ? '✕' : '⛶'; btn.title = on ? 'Exit full screen' : 'Full screen'; }
  try {
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) { fsLeaving = true; document.exitFullscreen().catch(() => { fsLeaving = false; }); }
  } catch (e) { /* the CSS overlay still works */ }
  // once the map has its new size, fit everything to it again
  setTimeout(() => { if (map) { map.invalidateSize(); refitMap(); } }, 200);
}
// On a computer or TV a replay takes the whole screen, and gives it back when it stops (unless you were already in
// full screen). The map's filters hide while it plays and come back when you move the mouse.
let fsByReplay = false, uiTimer = null;
function replayScreen() {
  document.body.classList.add('replaying');
  if (window.innerWidth < 900 || $('#mapWrap').classList.contains('fullscreen')) return;
  toggleMapFullscreen(true); fsByReplay = true;
  if (map) map.invalidateSize();
}
$('#mapWrap').addEventListener('mousemove', () => {
  if (!document.body.classList.contains('replaying')) return;
  document.body.classList.add('show-ui'); clearTimeout(uiTimer);
  uiTimer = setTimeout(() => document.body.classList.remove('show-ui'), 2500);
});
// leaving browser full screen (Esc or the system gesture) also leaves ours
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) return;
  const ours = fsLeaving, on = $('#mapWrap') && $('#mapWrap').classList.contains('fullscreen'); fsLeaving = false; if (!on) return;
  // one replay stopped and the next one already started: stay in full screen for it
  if (ours) document.documentElement.requestFullscreen().catch(() => {}); else toggleMapFullscreen(false);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#mapWrap') && $('#mapWrap').classList.contains('fullscreen')) toggleMapFullscreen(false); });
// While the map is in full screen or a replay fills the window, ask the browser to keep the screen on, so the
// computer doesn't dim or start its screen saver mid-show. The browser drops the lock when the tab is hidden, so
// it's asked for again when the tab comes back.
let wakeLock = null, wakeAsking = false;
function wantAwake() {
  const m = $('#mapWrap'), w = $('#wrapped');
  return !!((m && m.classList.contains('fullscreen')) || (w && !w.classList.contains('hidden')) || document.fullscreenElement);
}
function syncWake() {
  if (!navigator.wakeLock) return;
  const want = wantAwake() && document.visibilityState === 'visible';
  if (want && !wakeLock && !wakeAsking) {
    wakeAsking = true;
    navigator.wakeLock.request('screen').then(l => {
      wakeAsking = false; wakeLock = l; l.addEventListener('release', () => { if (wakeLock === l) wakeLock = null; });
      if (!wantAwake()) syncWake();
    }).catch(() => { wakeAsking = false; });
  } else if (!want && wakeLock) { const l = wakeLock; wakeLock = null; l.release().catch(() => {}); }
}
['#mapWrap', '#wrapped'].forEach(sel => { const el = $(sel); if (el) new MutationObserver(syncWake).observe(el, { attributes: true, attributeFilter: ['class'] }); });
document.addEventListener('fullscreenchange', syncWake);
document.addEventListener('visibilitychange', syncWake);
async function drawMap(fit) {
  if (!map) return;
  Object.values(mapLayers).forEach(l => map.removeLayer(l)); mapLayers = {};
  if (mapOpts.photos) return drawPhotoMap(fit);
  const P = mapView(), inY = mapInYear, inT = id => !mapOpts.trip || id === mapOpts.trip;
  const nights = P.nights.filter(n => inY(n.d) && (!mapOpts.trip || n.trip === mapOpts.trip));
  if (mapOpts.countries) {
    try {
      const topo = await cachedJson(CDN.world), counts = {}; nights.forEach(n => { if (n.country) counts[n.country] = (counts[n.country] || 0) + 1; });
      const max = Math.max(1, ...Object.values(counts)), visited = new Set(P.visited), airport = new Set(P.airportOnly), wish = new Set(D().wishes.filter(w => !P.many && w.person_id === P.ids[0]).map(w => w.country));
      mapLayers.countries = L.geoJSON(topojson.feature(topo, topo.objects.countries), {
        style: f => { const n = ATLAS_ALIAS[f.properties.name] || f.properties.name, c = counts[n] || 0, w = wish.has(n) && !visited.has(n);
          return { weight: w ? 2 : .5, color: w ? '#c98a12' : '#8899aa', fillColor: w ? '#e3bb5b' : c ? '#1f4e79' : visited.has(n) ? '#6fa0d8' : airport.has(n) ? '#b9b2a3' : '#cccccc', fillOpacity: w ? .45 : c ? .25 + .6 * Math.sqrt(c / max) : visited.has(n) ? .35 : airport.has(n) ? .3 : .05 }; },
        onEachFeature: (f, layer) => { const n = ATLAS_ALIAS[f.properties.name] || f.properties.name; layer.bindTooltip(`${esc(n)}: ${airport.has(n) ? 'airport only' : fmt(counts[n] || 0) + ' nights'}`); layer.on('click', () => X().continent[n] !== undefined && countryDetail(n)); },
      }).addTo(map);
    } catch (e) { toast('Could not load the countries map', true); }
  }
  if (mapOpts.states) {
    try {
      const topo = await cachedJson(CDN.us), counts = {}; nights.filter(n => n.country === 'United States').forEach(n => { const s = X().stateOf(n.place); if (s) counts[s] = (counts[s] || 0) + 1; });
      mapLayers.states = L.geoJSON(topojson.feature(topo, topo.objects.states), { style: f => ({ weight: .7, color: '#7a8a8c', fillColor: counts[f.properties.name] ? '#1f4e79' : '#eb6834', fillOpacity: counts[f.properties.name] ? .45 : .12 }), onEachFeature: (f, l) => l.bindTooltip(`${esc(f.properties.name)}: ${counts[f.properties.name] ? fmt(counts[f.properties.name]) + ' nights' : 'not yet'}`) }).addTo(map);
    } catch (e) { toast('Could not load the states map', true); }
  }
  if (mapOpts.routes && P.apart) mapLayers.routes = drawApart(P.ids, l => inY(l.date) && inT(l.trip_id), n => inY(n.d) && inT(n.trip)).addTo(map);
  else if (mapOpts.routes) {
    const g = L.featureGroup();
    P.legs.filter(l => inY(l.date) && inT(l.trip_id)).forEach(l => {
      const [a, b] = legEnds(l); if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return;
      legLine(l, a, b, legStyle(l, { weight: isFlight(l) ? 1.6 : 2.6, opacity: .7, dashArray: isFlight(l) ? '4 4' : undefined }))
        .bindPopup(`<b>${esc(legName(l))}</b><br>${niceDate(l.date)} · ${fmt(l.miles)} mi<br>${esc((X().trip[l.trip_id] || {}).name || '')}<br>${(l.people || []).filter(p => P.many || p !== P.ids[0]).map(p => esc(P0(p).name)).join(', ')}`).addTo(g);
    });
    mapLayers.routes = g.addTo(map);
  }
  if (mapOpts.slept && !P.apart) {
    const counts = {}; nights.forEach(n => counts[n.place] = (counts[n.place] || 0) + 1);
    const g = L.featureGroup();
    Object.entries(counts).forEach(([p, n]) => {
      const ll = X().ll[p]; if (!ll) return;
      const home = P.homes.some(h => h.place === p);
      worldPin(c => L.circleMarker(c, { radius: Math.min(26, 4 + Math.sqrt(n) * 1.6), color: home ? '#1baf7a' : '#c8402f', weight: 1, fillColor: home ? '#1baf7a' : '#c8402f', fillOpacity: .5 })
        .bindPopup(`<b>${esc(p)}</b><br>${fmt(n)} night${n === 1 ? '' : 's'}<br><a href="#" data-click="place" data-arg="${esc(p)}">Open</a> · <a href="#" data-click="storyAtPlace" data-arg="${esc(p)}">+ Story</a>`), ll).addTo(g);
    });
    mapLayers.slept = g.addTo(map);
  }
  if (mapOpts.summits || mapOpts.peaksLeft) {
    const g = L.featureGroup(), sm = summitsFor(P), done = new Set();
    if (mapOpts.summits) sm.climbed.concat(sm.planned, sm.want).filter(x => (!isDate(x.date) || inY(x.date)) && inT(x.trip_id)).forEach(x => {
      const ll = summitLL(x); if (!ll) return; const f = fourteenerOf(x); if (f && (x.status || 'Climbed') === 'Climbed') done.add(f.name);
      worldPin(c => summitMarker(x, c), ll).addTo(g);
    });
    if (mapOpts.peaksLeft) { sm.climbed.forEach(x => { const f = fourteenerOf(x); if (f) done.add(f.name); });
      FOURTEENERS.filter(p => !done.has(p.name)).forEach(p => L.marker(p.ll, { icon: peakIcon('left') }).bindPopup(`<b>${esc(p.name)}</b><br>${fmt(p.ft)} ft · ${esc(p.range)}<br><a href="#" data-click="newSummitPeak" data-arg="${esc(p.name)}">+ Log it</a>`).addTo(g)); }
    mapLayers.summits = g.addTo(map);
  }
  if (fit) { const ls = [mapLayers.slept, mapLayers.routes, mapLayers.summits].filter(Boolean); fitWorld(ls.flatMap(l => layerPts(l, [], true)), {}, ls.flatMap(l => layerPts(l))); }
}
// ---- Photo map: only your photos, as little thumbnail pins (no trips, routes or timeline). A photo with GPS from
// the camera sits where it was taken; one without sits on that night's stay, or its place, and is marked
// approximate (dashed frame). Pins close together on screen join into one with a count; tap it to zoom in, or to
// see them all when they share a spot. Tap a single photo to open it. Same people as the travel map.
const mapModeSeg = () => `<div class="seg map-mode">${[[false, 'Travels'], [true, '📸 Photos']].map(([k, v]) => `<button class="${mapOpts.photos === k ? 'on' : ''}" data-click="mapMode" data-arg="${k ? 'photos' : 'travels'}">${v}</button>`).join('')}</div>`;
function setMapBase(kind) {
  if (!map) return;
  if (kind === 'sat' && !mapBase.sat) {
    const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
    mapBase.sat = L.layerGroup([L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, maxNativeZoom: 17, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' }),
      L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, maxNativeZoom: 17 })]);
  }
  ['street', 'sat'].forEach(k => { const l = mapBase[k]; if (!l) return; if (k === kind && !map.hasLayer(l)) l.addTo(map); if (k !== kind && map.hasLayer(l)) map.removeLayer(l); });
}
function leavePhotoMap() { if (!mapOpts.photos) return; mapOpts.photos = false; if (UI.page === 'map') renderMap(); }
// where a photo goes: the camera's spot, else that night's stay, else its place, else the trip's place
function photoSpot(p) {
  const ll = parseLL(p.latlong); if (ll) return { ll, exact: true };
  const st = p.stay_id && D().stays.find(s => s.id === p.stay_id), night = !st && p.trip_id && isDate(p.date) ? nightStay(p.trip_id, p.date) : null;
  for (const pl of [st && st.place, p.place, night && night.place, (X().trip[p.trip_id] || {}).place]) if (pl && X().ll[pl]) return { ll: X().ll[pl], exact: false, place: pl };
  return null;
}
// the photos the person being viewed can see: from their trips, ones they're tagged in, and (for yourself) loose ones
function photoMapList() {
  const V = mapView(), me = S.me && !V.many && S.me.id === V.ids[0], tagged = p => V.many && !V.apart ? V.ids.every(id => has(p, id)) : V.ids.some(id => has(p, id));
  return D().photos.filter(p => V.has(p.trip_id) || tagged(p) || (!p.trip_id && !(p.people || []).length && me))
    .map(p => ({ p, at: photoSpot(p) })).filter(x => x.at)
    .sort((a, b) => String(b.p.taken_at || b.p.date || '').localeCompare(String(a.p.taken_at || a.p.date || '')));
}
function renderPhotoPanel() {
  const panel = $('#mapPanel'), all = photoMapList(), years = uniq(all.map(x => yearOf(x.p.date)).filter(Boolean)).sort().reverse();
  const exact = all.filter(x => x.at.exact).length, unplaced = D().photos.length - all.length;
  panel.className = 'map-panel' + (mapOpts.panelOpen ? '' : ' min');
  panel.innerHTML = `<div class="row between">${mapModeSeg()}<button class="icon small" data-click="mapPanel">${mapOpts.panelOpen ? '–' : '☰'}</button></div><div class="body">
    <p class="small" style="margin:6px 0">${fmt(all.length)} photo${all.length === 1 ? '' : 's'} on the map: ${fmt(exact)} where the camera says, ${fmt(all.length - exact)} placed by their stay or place <span class="ph-key"></span>.</p>
    <label><input type="checkbox" data-pm="photoApprox" ${mapOpts.photoApprox ? 'checked' : ''}> Include approximate spots</label>
    <label><input type="checkbox" data-pm="photoSat" ${mapOpts.photoSat ? 'checked' : ''}> Satellite</label>
    <select id="photoYear" style="margin-top:6px"><option value="All">All years</option>${years.map(y => `<option ${mapOpts.photoYear === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
    ${unplaced > 0 ? `<p class="tiny muted" style="margin:8px 0 0">${fmt(unplaced)} other photo${unplaced === 1 ? ' isn\'t' : 's aren\'t'} shown: no spot, stay or place, or from other trips.</p>` : ''}</div>`;
  panel.querySelectorAll('[data-pm]').forEach(cb => cb.onchange = () => { mapOpts[cb.dataset.pm] = cb.checked; if (cb.dataset.pm === 'photoSat') setMapBase(cb.checked ? 'sat' : 'street'); else drawMap(true); });
  $('#photoYear').onchange = e => { mapOpts.photoYear = e.target.value; drawMap(true); };
}
let photoPts = [], photoFitted = false;
function drawPhotoMap(fit) {
  photoPts = photoMapList().filter(x => (mapOpts.photoApprox || x.at.exact) && (mapOpts.photoYear === 'All' || yearOf(x.p.date) === mapOpts.photoYear));
  if ((fit || !photoFitted) && photoPts.length) {
    const b = L.latLngBounds(photoPts.map(x => x.at.ll)); photoFitted = true;
    map.fitBounds(b.pad(.1), { maxZoom: 12 });   // fires moveend, which draws the pins
  }
  drawPhotoPins();
  if (!photoPts.length) toast(D().photos.length ? 'No photos to show here yet.' : 'No photos yet. Add some with ＋ → A folder of photos.');
}
// join pins that would overlap on screen (about a thumbnail apart), drawing only those in view
function drawPhotoPins() {
  if (!map || !mapOpts.photos) return;
  if (mapLayers.photos) map.removeLayer(mapLayers.photos);
  const z = map.getZoom(), R = 58, view = map.getBounds().pad(.3), groups = [];
  for (const x of photoPts) {
    const pt = map.project(x.at.ll, z);
    let g = groups.find(g => Math.abs(g.pt.x - pt.x) < R && Math.abs(g.pt.y - pt.y) < R);
    if (!g) groups.push(g = { pt, list: [] });
    g.list.push(x);
  }
  const lay = L.layerGroup();
  for (const g of groups) {
    const ll = map.unproject(g.pt, z); if (!view.contains(ll)) continue;
    const n = g.list.length, cover = g.list.find(x => x.at.exact) || g.list[0], approx = g.list.every(x => !x.at.exact);
    const icon = L.divIcon({ className: '', iconSize: [52, 52], iconAnchor: [26, 26],
      html: `<div class="ph-pin${approx ? ' approx' : ''}${n > 1 ? ' many' : ''}"><img data-path="${esc(cover.p.path)}" alt="">${n > 1 ? `<b>${n > 999 ? '999+' : n}</b>` : ''}</div>` });
    const m = L.marker(ll, { icon, title: n > 1 ? `${n} photos` : [cover.p.caption, cover.at.place, niceDate(cover.p.date)].filter(Boolean).join(' · ') });
    m.on('click', () => photoPinTap(g.list));
    m.addTo(lay);
  }
  mapLayers.photos = lay.addTo(map);
  hydrateImages($('#map'));
}
function photoPinTap(list) {
  if (list.length === 1) return photoViewer(list[0].p.id);
  const b = L.latLngBounds(list.map(x => x.at.ll)), same = b.getNorthEast().distanceTo(b.getSouthWest()) < 30;
  if (!same && map.getZoom() < map.getMaxZoom() - 1) return map.flyToBounds(b.pad(.3), { maxZoom: map.getMaxZoom() - 1, duration: .6 });
  const places = uniq(list.map(x => x.at.place || x.p.place).filter(Boolean));
  const ps = list.map(x => x.p).sort((a, c) => String(a.taken_at || a.date || '').localeCompare(String(c.taken_at || c.date || '')));
  openSheet(places.length === 1 ? places[0] : `${list.length} photos here`, `<p class="small muted">${list.length} photos${list.some(x => !x.at.exact) ? ', some placed by their stay rather than the camera' : ''}. Tap one to open it.</p>${photoGrid(ps)}`);
}

// Replay: every flight and drive in date order, drawn like a time-lapse
function startReplay() {
  leavePhotoMap();
  if (UI.page !== 'map') { go('map'); setTimeout(startReplay, 300); return; }
  stopReplay();
  const P = person(viewId()), inY = d => mapOpts.year === 'All' || String(d || '').slice(0, 4) === mapOpts.year;
  const legs = orderLegs(P.legs.filter(l => isDate(l.date) && inY(l.date) && (!mapOpts.trip || l.trip_id === mapOpts.trip))).map(l => ({ l, e: legEnds(l) })).filter(x => x.e[0] && x.e[1]);
  if (!legs.length) return toast('Nothing to replay yet.', true);
  replayScreen();
  Object.values(mapLayers).forEach(l => map.removeLayer(l)); mapLayers = {};
  const g = L.featureGroup().addTo(map), plane = worldPin(c => L.marker(c, { icon: L.divIcon({ className: 'plane-icon', html: `<span>${legEmoji(legs[0].l)}</span>`, iconSize: [20, 20] }) }), legs[0].e[0]).addTo(g);
  const bar = $('#replayBar'); bar.classList.remove('hidden');
  bar.innerHTML = `<div class="grow"><b id="rpDate">—</b><div class="s" id="rpSub"></div></div><div style="text-align:right"><b id="rpMiles">0</b><div class="s">miles</div></div><button id="rpSpeed">1×</button><button id="rpStop">■</button>`;
  fitWorld(legs.flatMap(x => x.e), {}, legs.flatMap(x => isFlight(x.l) ? arc(x.e[0], x.e[1], 16) : x.e));
  const st = replayState = { stop: false, speed: 1, miles: 0, countries: new Set() };
  $('#rpSpeed').onclick = () => { st.speed = st.speed === 1 ? 4 : st.speed === 4 ? 16 : 1; $('#rpSpeed').textContent = st.speed + '×'; };
  $('#rpStop').onclick = () => { stopReplay(); drawMap(); };
  let i = 0;
  const nextLeg = () => {
    if (st.stop) return;
    if (i >= legs.length) { $('#rpSub').textContent = `Done! ${legs.length} flights and drives, ${st.countries.size} countries.`; return; }
    const { l, e: [a, b] } = legs[i++], pts = unwrapLine(isFlight(l) ? arc(a, b, 40) : groundPoints(l, a, b)), walk = along(pts);
    const line = worldLine([pts[0]], { color: isFlight(l) ? '#2a78d6' : '#eb6834', weight: 2, opacity: .85 }).addTo(g);
    const icon = legEmoji(l); if (icon !== st.icon) { st.icon = icon; plane.setIcon(L.divIcon({ className: 'plane-icon', html: `<span>${icon}</span>`, iconSize: [20, 20] })); }
    groundCountries(l).forEach(c => st.countries.add(c));
    $('#rpDate').textContent = niceDate(l.date);
    $('#rpSub').textContent = `${legName(l)} · ${(X().trip[l.trip_id] || {}).name || ''} · ${st.countries.size} countries`;
    const dur = Math.max(160, Math.min(1400, 200 + Math.sqrt(num(l.miles)) * 12)) / st.speed, t0 = performance.now(), m0 = st.miles;
    const tick = t => {
      if (st.stop) return;
      const k = Math.min(1, (t - t0) / dur), at = walk(k);
      line.setPts(walk.upTo(k)); plane.setLatLng(at);
      st.miles = m0 + num(l.miles) * k; $('#rpMiles').textContent = fmt(st.miles);
      if (k < 1) requestAnimationFrame(tick); else setTimeout(nextLeg, 60 / st.speed);
    };
    requestAnimationFrame(tick);
  };
  nextLeg();
  mapLayers.replay = g;
}
// "Where was I?": scrub or play through every night since the first one. A glowing pin sits where you slept,
// a trail shows the last few places, dots light up as you first reach them, and the counters keep score.
function startWhereWasI() {
  leavePhotoMap();
  if (UI.page !== 'map') { go('map'); setTimeout(startWhereWasI, 300); return; }
  stopReplay();
  const P = person(viewId()), nights = P.nights.filter(n => X().ll[n.place]);
  if (!nights.length) return toast('No nights logged yet.', true);
  replayScreen();
  Object.values(mapLayers).forEach(l => map.removeLayer(l)); mapLayers = {};
  // running totals as of each night
  const legs = P.legs.filter(l => isDate(l.date)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const seen = new Set(), tot = [], changes = [], first = {};
  let li = 0, miles = 0, abroad = 0;
  nights.forEach((n, i) => {
    while (li < legs.length && legs[li].date <= n.d) { miles += num(legs[li].miles); groundCountries(legs[li]).forEach(c => seen.add(c)); li++; }
    if (n.country) seen.add(n.country);
    if (n.country && n.country !== P.homeCountry) abroad++;
    tot.push({ miles, abroad, countries: [...seen].filter(c => c !== P.homeCountry).length });
    if (!i || n.place !== nights[i - 1].place) changes.push(i);
    if (first[n.place] === undefined) first[n.place] = i;
  });
  const g = L.featureGroup().addTo(map);
  const dots = Object.keys(first).map(p => ({ p, i: first[p], on: null, m: worldPin(c => L.circleMarker(c, { radius: 4, color: '#fff', weight: 1, fillColor: '#eda100', fillOpacity: 1 }).bindTooltip(esc(p)), X().ll[p]) }));
  const trail = worldLine([], { color: '#eda100', weight: 2.5, opacity: .8 }).addTo(g);
  const pin = worldPin(c => L.marker(c, { icon: L.divIcon({ className: 'wwi-pin', html: '<span></span>', iconSize: [18, 18] }), zIndexOffset: 1000 }), X().ll[nights[0].place]).addTo(g);
  fitWorld(dots.map(d => X().ll[d.p]));
  const bar = $('#replayBar'); bar.classList.remove('hidden'); bar.classList.add('wwi');
  bar.innerHTML = `<div class="wwi-top"><div class="grow"><b id="wwDate">—</b><div class="s" id="wwSub"></div></div>
      <div class="wwi-stat"><b id="wwAbroad">0</b><div class="s">nights abroad</div></div><div class="wwi-stat"><b id="wwCountries">0</b><div class="s">countries</div></div><div class="wwi-stat"><b id="wwMiles">0</b><div class="s">miles</div></div></div>
    <div class="wwi-bottom"><button id="wwPlay">▶</button><input id="wwRange" type="range" min="0" max="${nights.length - 1}" value="0" aria-label="Date"><button id="wwSpeed">1×</button><button id="wwStop">■</button></div>`;
  const st = replayState = { stop: false, speed: 1, playing: false, pos: 0, last: -1 };
  const show = i => {
    if (i === st.last) return;
    const n = nights[i], t = tot[i], ll = X().ll[n.place], prev = st.last < 0 ? null : X().ll[nights[st.last].place], moved = !prev || nights[st.last].place !== n.place;
    st.last = i;
    pin.setLatLng(ll);
    dots.forEach(d => { const on = d.i <= i; if (on !== d.on) { d.on = on; on ? d.m.addTo(g) : g.removeLayer(d.m); } });
    // trail through the last 12 places, found from the list of nights where the place changed
    let lo = 0, hi = changes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (changes[mid] <= i) lo = mid; else hi = mid - 1; }
    trail.setPts((changes.slice(Math.max(0, lo - 11), lo + 1).map(k => X().ll[nights[k].place])));
    $('#wwDate').textContent = niceDate(n.d);
    const trip = n.trip && X().trip[n.trip];
    $('#wwSub').textContent = `${n.place}${n.away ? (trip ? ' · ' + trip.name : '') : ' · home'}${n.transit ? ' · in transit' : ''}`;
    $('#wwAbroad').textContent = fmt(t.abroad); $('#wwCountries').textContent = t.countries; $('#wwMiles').textContent = fmt(t.miles);
    $('#wwRange').value = i;
    // across the date line, jump straight there rather than sliding the long way round the world
    if (moved && !map.getBounds().pad(-.1).contains(ll)) map.panTo(ll, { animate: !prev || Math.abs(prev[1] - ll[1]) <= 180, duration: .6 });
  };
  const play = on => { st.playing = on; $('#wwPlay').textContent = on ? '❚❚' : '▶'; if (on) { st.t = performance.now(); requestAnimationFrame(tick); } };
  // nights per second: trips play slowly enough to follow, long stretches at home fly by
  const tick = t => {
    if (st.stop || !st.playing) return;
    // the first frame's timestamp can be a hair before the one taken at play(), so never step backwards
    const dt = Math.max(0, Math.min(.1, (t - st.t) / 1000)); st.t = t;
    const n = nights[Math.floor(st.pos)];
    st.pos += dt * st.speed * (n.away ? 5 : 60);
    if (st.pos >= nights.length - 1) { st.pos = nights.length - 1; show(st.pos); play(false); return; }
    show(Math.floor(st.pos));
    requestAnimationFrame(tick);
  };
  $('#wwRange').oninput = e => { st.pos = +e.target.value; show(st.pos); };
  $('#wwPlay').onclick = () => { if (st.pos >= nights.length - 1) st.pos = 0; play(!st.playing); };
  $('#wwSpeed').onclick = () => { st.speed = st.speed === 1 ? 4 : st.speed === 4 ? 16 : 1; $('#wwSpeed').textContent = st.speed + '×'; };
  $('#wwStop').onclick = () => { stopReplay(); drawMap(); };
  show(0);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play(true);
  mapLayers.replay = g;
}
// the people chips can be folded away (▾ / ▴) so the bar is one short line over the map; remembered between visits
let famFolded = localStorage.getItem('famFolded') === '1';
function famFoldWire(bar) {
  bar.classList.toggle('folded', famFolded);
  bar.querySelectorAll('.fam-fold').forEach(b => b.onclick = () => {
    famFolded = !famFolded; localStorage.setItem('famFolded', famFolded ? '1' : '0');
    bar.classList.toggle('folded', famFolded); b.textContent = famFolded ? '▴' : '▾';
  });
}
// Everyone's trips at once: each person's flights and drives in their own color, with a star wherever two or more of
// them slept in the same place on the same night (away from a shared home) or rode the same leg.
function drawApart(ids, legOk, nightOk) {
  const on = ids.map(id => ({ p: P0(id), P: person(id) })), g = L.featureGroup();
  // wider lines first, so a leg two people shared shows as stacked stripes
  on.forEach((x, k) => {
    const col = personColor(x.p), w = 2 + Math.min(on.length - 1 - k, 5) * 1.5;
    x.P.legs.filter(legOk).forEach(l => {
      const [a, b] = legEnds(l); if (!a || !b || (a[0] === b[0] && a[1] === b[1])) return;
      legLine(l, a, b, { color: col, weight: w, opacity: .75 }).bindTooltip(`${esc(x.p.name)}: ${esc(legName(l))} · ${niceDate(l.date)}`).addTo(g);
    });
  });
  // crossings: same place, same night, at least one of them away from home; runs of nights merge into one star
  const byNight = {};
  on.forEach(x => x.P.nights.filter(nightOk).forEach(n => { if (!n.transit) (byNight[n.d + '|' + n.place] = byNight[n.d + '|' + n.place] || []).push({ id: x.p.id, away: n.away }); }));
  const runs = [];
  Object.keys(byNight).sort().forEach(k => {
    const who = byNight[k]; if (who.length < 2 || !who.some(w => w.away)) return;
    const [d, place] = k.split('|'), ids = who.map(w => w.id).sort().join(',');
    const last = runs.find(r => r.place === place && r.ids === ids && addDays(r.to, 1) === d);
    if (last) { last.to = d; last.n++; } else runs.push({ place, ids, from: d, to: d, n: 1 });
  });
  // legs ridden together, one star per trip and group of people
  const together = {};
  on.forEach(x => x.P.legs.filter(legOk).forEach(l => {
    const ids = on.filter(y => has(l, y.p.id)).map(y => y.p.id).sort(); if (ids.length < 2) return;
    const k = (l.trip_id || l.id) + '|' + ids.join(','), t = together[k] = together[k] || { ids: ids.join(','), legs: new Set(), trip: X().trip[l.trip_id] };
    t.legs.add(l);
  }));
  Object.values(together).forEach(t => {
    const legs = [...t.legs], ds = legs.map(l => l.date).filter(isDate).sort();
    runs.push({ place: (t.trip && X().ll[t.trip.place] ? t.trip.place : legs[legs.length - 1].to_place), ids: t.ids, from: ds[0], to: ds[ds.length - 1], n: 0, together: `${t.trip ? esc(t.trip.name) : 'the road'} (${legs.length} flight${legs.length === 1 ? '' : 's'} and drives together)` });
  });
  runs.forEach(r => {
    const ll = X().ll[r.place]; if (!ll) return;
    const ids = r.ids.split(','), wg = whoGroups(ids, r.from), names = wg.groups.map(p => '👥 ' + esc(p.name)).concat(wg.rest.map(id => esc(P0(id).name))).join(' + ');
    worldPin(c => L.marker(c, { icon: L.divIcon({ className: 'cross-star', html: '★', iconSize: [18, 18] }), zIndexOffset: 500 })
      .bindPopup(`<b>${names}</b><br>${r.together ? 'Traveled together: ' + r.together : esc(r.place)}<br>${r.from ? niceDate(r.from) : ''}${r.to && r.to !== r.from ? ' – ' + niceDate(r.to) : ''}${r.n ? ` · ${r.n} night${r.n === 1 ? '' : 's'}` : ''}`), ll).addTo(g);
  });
  return g;
}
// Replay several people at once: one timeline across all their trips, a colored dot for each person.
// People who are in the same place, or on the same flight or drive, share one marker. Long quiet
// stretches between trips are skipped with a short "3 years later" pause.
const HOUSE_COLORS = ['#2a78d6', '#c8402f', '#2f8f4e', '#8a4fc0', '#d07a00', '#0f8b8d', '#b83b7d', '#6b5b3e'];
// Keep the names in a group replay from covering each other: a label that would land on another one moves up or
// down, with a line back to where the person really is. People standing still get their spot first, so only the
// moving labels step aside, and a moving label keeps the side it picked until something is in its way.
function spreadPills() {
  const box = map && map.getContainer(); if (!box) return;
  const W = box.clientWidth, H = box.clientHeight, pane = L.DomUtil.getPosition(map.getPane('mapPane')) || { x: 0, y: 0 }, taken = [];
  const bar = $('#replayBar'), o = box.getBoundingClientRect();
  if (bar && !bar.classList.contains('hidden')) { const r = bar.getBoundingClientRect(); taken.push({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top }); }
  const pills = [];
  box.querySelectorAll('.grp-mark').forEach(el => {
    const p = L.DomUtil.getPosition(el), pill = el.querySelector('.grp-pill'); if (!p || !pill) return;
    const x = p.x + pane.x, y = p.y + pane.y, gone = x < -10; if (pill._gone !== gone) { pill._gone = gone; el.style.visibility = gone ? 'hidden' : ''; } // on a copy of the world off to the left
    if (gone || x > W + 10 || y < -10 || y > H + 10) return;
    if (pill._forW !== W) { pill._forW = W; pill._w = pill.offsetWidth; pill._h = pill.offsetHeight; } // measured once per label
    pills.push({ el, pill, x, y, w: pill._w, h: pill._h, moving: el.classList.contains('moving') });
  });
  pills.sort((a, b) => a.moving - b.moving || a.y - b.y || a.x - b.x);
  pills.forEach(q => {
    // starts at the dot, or ends at it near the right edge; a label too wide for either slides over until it all shows
    let l = q.x + q.w > W - 4 ? q.x - q.w + 8 : q.x - 8; if (q.x >= 0) l = Math.max(4, Math.min(l, W - 4 - q.w));
    const dx = Math.round(l - q.x), step = q.h + 5, was = q.pill._dy || 0;
    const free = dy => { const t = q.y + dy - q.h / 2, b = t + q.h; return t >= 4 && b <= H - 4 && !taken.some(k => l < k.r + 5 && l + q.w > k.l - 5 && t < k.b + 3 && b > k.t - 3); };
    let dy = q.moving && free(was) ? was : 0;
    if (!free(dy)) { for (let n = 1; n < 16; n++) { if (free(-n * step)) { dy = -n * step; break; } if (free(n * step)) { dy = n * step; break; } } }
    taken.push({ l, t: q.y + dy - q.h / 2, r: l + q.w, b: q.y + dy + q.h / 2 });
    q.el.style.zIndex = 5000 - Math.round(Math.abs(dy)); // a line back never crosses over a nearer label
    if (q.pill._dy === dy && q.pill._dx === dx) return;
    // a label that just appeared goes straight to its spot; one that's already there slides
    q.pill.style.transition = q.pill._dy === undefined ? 'none' : '';
    q.pill._dy = dy; q.pill._dx = dx;
    q.pill.style.transform = `translate(${dx}px, calc(-50% + ${dy}px))`;
    const stem = q.el.querySelector('.grp-stem'); stem.style.top = Math.min(0, dy) + 'px'; stem.style.height = Math.abs(dy) + 'px'; stem.className = 'grp-stem' + (dy < 0 ? ' up' : dy > 0 ? ' down' : '');
  });
}
// the name labels used by the family replay and "Pick a date"
function pillMaker() {
  const col = id => personColor(P0(id)), first = id => esc(String(P0(id).name || '').split(' ')[0]);
  // name a bunch of people: a whole group shows as its name ("👥 Family + Jim"), otherwise first names
  // (the number at the end of a group's name goes: "Larson Family 5" reads as "Larson Family")
  const label = (who, d, all) => { const { groups, rest, whole } = whoGroups(who, d); if (!groups.length) return who.length > 3 && !all ? `${who.slice(0, 2).map(first).join(' + ')} + ${who.length - 2} more` : who.map(first).join(' + ');
    // on the map, two groups are as much as a label can hold
    if (groups.length > 2 && !all) { const two = new Set(groups.slice(0, 2).flatMap(g => membersAt(g.id, d))); rest.splice(0, rest.length, ...who.filter(id => !two.has(id))); groups.length = 2; }
    return groups.map(p => '👥 ' + (p.id === whole ? 'Whole ' : '') + esc(String(p.name).replace(/\s*\d+$/, ''))).concat(rest.length > 2 && !all ? [rest.length + ' more'] : rest.map(first)).join(' + '); };
  // each family has its own color around the label, and people change color when they start their own; a mix stays neutral
  const hues = {}; X().familyClusters.map(c => c.id).concat(familyGroups().map(x => x.g.id)).filter(Boolean).forEach(id => { if (!hues[id]) hues[id] = HOUSE_COLORS[Object.keys(hues).length % HOUSE_COLORS.length]; });
  const ring = (who, d) => { const fam = familyOn(who[0], d); return fam && who.every(id => familyOn(id, d) === fam) ? hues[fam.id] : ''; };
  const dotIcon = (who, emoji, d) => L.divIcon({ className: 'grp-mark' + (emoji ? ' moving' : ''), iconSize: null, html: `<i class="grp-stem"></i><span class="grp-pill${whoGroups(who, d).groups.length ? ' whole' : ''}"${ring(who, d) ? ` style="--ring:${ring(who, d)}"` : ''}>${emoji ? `<i>${emoji}</i>` : ''}${who.slice(0, 8).map(id => `<b style="background:${col(id)}" title="${esc(P0(id).name)}"></b>`).join('')}<em>${label(who, d)}</em></span>` });
  return { col, label, dotIcon };
}
function startGroupReplay(ids, only) {      // only: a set of trip ids, or nothing for all their trips
  leavePhotoMap();
  if (UI.page !== 'map') { go('map'); setTimeout(() => startGroupReplay(ids, only), 300); return; }
  stopReplay();
  ids = ids.filter(id => X().person[id]);
  const seenLeg = new Set(), legs = [];
  const inY = d => mapOpts.year === 'All' || String(d).slice(0, 4) === mapOpts.year;
  ids.forEach(id => person(id).legs.forEach(l => { if (seenLeg.has(l.id) || !isDate(l.date) || !inY(l.date) || (only && !only.has(l.trip_id))) return; const e = legEnds(l); if (!e[0] || !e[1]) return; seenLeg.add(l.id); legs.push({ l, e, who: ids.filter(p => has(l, p)) }); }));
  const order = new Map(orderLegs(legs.map(x => x.l)).map((l, i) => [l.id, i]));
  legs.sort((a, b) => order.get(a.l.id) - order.get(b.l.id));
  if (!legs.length) return toast(only ? 'No dated trips together to replay yet.' : 'None of these people have dated flights or drives yet.', true);
  replayScreen();
  // a step is one day: everyone who traveled that day moves at once, in leg order for anyone with several legs
  const steps = []; legs.forEach(x => { const last = steps[steps.length - 1]; if (last && last.d === x.l.date && !last.legs.some(y => y.who.some(p => x.who.includes(p)))) last.legs.push(x); else steps.push({ d: x.l.date, legs: [x] }); });
  Object.values(mapLayers).forEach(l => map.removeLayer(l)); mapLayers = {};
  const g = L.featureGroup().addTo(map), trails = L.featureGroup().addTo(g), marks = L.featureGroup().addTo(g);
  fitWorld(legs.flatMap(x => x.e), {}, legs.flatMap(x => isFlight(x.l) ? arc(x.e[0], x.e[1], 16) : x.e));
  const where = {}, { col, label, dotIcon } = pillMaker();
  const bar = $('#replayBar'); bar.classList.remove('hidden'); bar.classList.add('wwi');
  bar.innerHTML = `<div class="wwi-top"><div class="grow"><b id="gpDate">—</b><div class="s" id="gpSub"></div></div><div class="wwi-stat"><b id="gpMiles">0</b><div class="s">miles</div></div>
    <button id="gpSpeed">1×</button><button class="fam-fold" title="Show or hide the people">${famFolded ? '▴' : '▾'}</button><button id="gpStop">■</button></div>
    <div class="fam-chips">${ids.map(id => `<span class="fam-chip on" style="--c:${col(id)}">${esc(P0(id).name)}</span>`).join('')}</div>`;
  const st = replayState = { stop: false, speed: 1, miles: 0, pills: true };
  const SPEEDS = [1, 4, 16, .5];
  $('#gpSpeed').onclick = () => { st.speed = SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length]; $('#gpSpeed').textContent = (st.speed === .5 ? '½' : st.speed) + '×'; };
  $('#gpStop').onclick = () => { stopReplay(); drawMap(); };
  famFoldWire(bar);
  // everyone starts at home, or with no home saved, where their first flight or drive leaves from, so their label is there from the start
  const day0 = steps[0].d, homeBy = (id, d) => homesLived(id).filter(h => h.from_date <= d && X().ll[h.place]).pop(), atHome = (h, since) => ({ ll: X().ll[h.place], key: h.place, since });
  legs.forEach(x => x.who.forEach(id => { if (where[id]) return; const h = homeBy(id, day0); where[id] = h ? atHome(h, day0) : { ll: x.e[0], key: x.l.from_place || x.e[0].join(','), since: day0 }; }));
  // someone who moved house without a logged trip is at the new home from that day (unless they're away on a stay)
  const moveHouse = d => Object.keys(where).forEach(id => { const h = homeBy(id, d); if (h && h.from_date > where[id].since && !(placeOn(id, d) || {}).trip) where[id] = atHome(h, h.from_date); });
  // everyone not moving right now, grouped by where they are. Markers that haven't changed are left alone,
  // so labels stay put instead of blinking off and on at every step.
  const still = new Map();
  const drawStill = (moving, d) => {
    const at = {}; if (d) moveHouse(d);
    Object.entries(where).forEach(([id, w]) => { if (moving.has(id) || !hereBy(id, d)) return; (at[w.key] = at[w.key] || { ll: w.ll, who: [] }).who.push(id); });
    still.forEach((m, k) => { if (!at[k]) { marks.removeLayer(m.marker); still.delete(k); } });
    Object.entries(at).forEach(([k, a]) => {
      const sig = a.who.join(',') + '|' + label(a.who, d), old = still.get(k);
      if (old && old.sig === sig) return;
      if (old) { old.marker.setIcon(dotIcon(a.who, null, d)); old.marker.setTooltipContent(a.who.map(id => esc(P0(id).name)).join(', ')); old.sig = sig; return; }
      still.set(k, { sig, marker: worldPin(c => L.marker(c, { icon: dotIcon(a.who, null, d), zIndexOffset: 200 }).bindTooltip(a.who.map(id => esc(P0(id).name)).join(', ')), a.ll).addTo(marks) });
    });
    spreadPills();
  };
  let i = 0, lastD = null;
  // weddings and births along the way get a moment of their own
  const moments = familyMoments(ids, steps[0].d, mapOpts.year === 'All' ? S.today : `${mapOpts.year}-12-31`);
  const nextStep = () => {
    if (st.stop) return;
    if (lastD && moments.length && (i >= steps.length || moments[0].d <= steps[i].d)) {
      const m = moments.shift(); lastD = m.d;
      // a new baby appears where their family is
      const kin = m.kind === 'born' && ((familyOn(m.id, m.d) || {}).members || []).find(x => x !== m.id && where[x]); if (kin) where[m.id] = { ...where[kin], since: m.d };
      $('#gpDate').textContent = `${MONTHS[Number(m.d.slice(5, 7)) - 1]} ${m.d.slice(0, 4)}`;
      $('#gpSub').textContent = m.kind === 'born' ? `👶 ${P0(m.id).name} is born` : `💍 ${P0(m.id).name} begins`;
      drawStill(new Set(), m.d); setTimeout(nextStep, 1800 / st.speed); return;
    }
    if (i >= steps.length) { $('#gpSub').textContent = `Done! ${legs.length} flights and drives.`; drawStill(new Set(), lastD); return; }
    const step = steps[i++], gap = lastD ? daysBetween(lastD, step.d) : 0; lastD = step.d;
    const run = () => {
      if (st.stop) return;
      $('#gpDate').textContent = niceDate(step.d);
      $('#gpSub').innerHTML = step.legs.map(x => `${label(x.who, step.d)}: ${esc(legName(x.l))}`).join(' · ');
      const moving = new Set(step.legs.flatMap(x => x.who)); drawStill(moving, step.d);
      const anims = step.legs.map(x => { const [a, b] = x.e, pts = unwrapLine(isFlight(x.l) ? arc(a, b, 40) : groundPoints(x.l, a, b));
        return { x, walk: along(pts), line: worldLine([pts[0]], { color: col(x.who[0]), weight: 2.5, opacity: .8 }).addTo(trails), m: worldPin(c => L.marker(c, { icon: dotIcon(x.who, legEmoji(x.l), step.d), zIndexOffset: 600 }), a).addTo(g) }; });
      const miles = Math.max(...step.legs.map(x => num(x.l.miles))), dur = Math.max(260, Math.min(1600, 260 + Math.sqrt(miles) * 12)) / st.speed, t0 = performance.now(), m0 = st.miles, add = sum(step.legs, x => num(x.l.miles));
      const tick = t => {
        if (st.stop) return;
        const k = Math.min(1, (t - t0) / dur);
        anims.forEach(a => { const at = a.walk(k); a.line.setPts(a.walk.upTo(k)); a.m.setLatLng(at); });
        spreadPills();
        st.miles = m0 + add * k; $('#gpMiles').textContent = fmt(st.miles);
        if (k < 1) return requestAnimationFrame(tick);
        // hand the travelers straight back to a still marker where they landed, so their label never disappears
        anims.forEach(a => { g.removeLayer(a.m); a.x.who.forEach(id => where[id] = { ll: a.x.e[1], key: a.x.l.to_place || a.x.e[1].join(','), since: step.d }); });
        drawStill(new Set(), step.d);
        setTimeout(nextStep, 140 / st.speed);
      };
      requestAnimationFrame(tick);
    };
    // quiet stretch: say how long, briefly, then carry on
    if (gap > 45) { const y = Math.floor(gap / 365), mo = Math.round(gap / 30); $('#gpSub').textContent = `… ${y >= 1 ? y + ' year' + (y === 1 ? '' : 's') : mo + ' months'} later`; setTimeout(run, 700 / st.speed); }
    else run();
  };
  drawStill(new Set(), steps[0].d);
  nextStep();
  mapLayers.replay = g;
}
function stopReplay() { document.body.classList.remove('replaying', 'show-ui'); if (fsByReplay) toggleMapFullscreen(false); if (replayState) { replayState.stop = true; replayState = null; } const b = $('#replayBar'); if (b) { b.classList.add('hidden'); b.classList.remove('wwi', 'folded', 'on-date'); } }

// ------------------------------------------------------------------ MORE (planning and tools)
function missingInfo() {
  const P = F(), g = [];
  g.push({ title: 'Trips with estimated or missing dates', items: P.trips.filter(t => (t.date_confidence && t.date_confidence !== 'Exact') || !isDate(t.start_date)).map(t => ({ label: t.name, sub: t.date_confidence || 'No dates', click: 'trip', arg: t.id })) });
  g.push({ title: 'Flights and drives with no trip', items: P.legs.filter(l => !l.trip_id).map(l => ({ label: legName(l), sub: l.date || '', click: 'editLeg', arg: l.id })) });
  g.push({ title: 'Flights and drives with no miles', items: P.legs.filter(l => !num(l.miles)).map(l => ({ label: legName(l), sub: (X().trip[l.trip_id] || {}).name || '', click: 'editLeg', arg: l.id })) });
  g.push({ title: "Trips that don't quite connect", items: X().sideTrips.map(t => ({ t, n: checkTrip(t.id).length })).filter(x => x.n).map(x => ({ label: x.t.name, sub: `${x.n} thing${x.n === 1 ? '' : 's'} to check`, click: 'trip', arg: x.t.id })) });
  g.push({ title: 'Flights and drives with no date', items: P.legs.filter(l => !isDate(l.date)).map(l => ({ label: legName(l), sub: (X().trip[l.trip_id] || {}).name || '', click: 'editLeg', arg: l.id })) });
  g.push({ title: 'Stays with estimated dates', items: P.stays.filter(s => s.confidence && s.confidence !== 'Exact').map(s => ({ label: s.place, sub: `${niceDate(s.arrive)} · ${(X().trip[s.trip_id] || {}).name || ''}`, click: 'editStay', arg: s.id })) });
  g.push({ title: 'Places that need an exact spot on the map', items: spotsToPlace().map(p => ({ label: p.place, sub: 'in ' + p.parent, click: 'editPlace', arg: p.place })) });
  g.push({ title: 'Places with no map spot', items: D().places.filter(p => !parseLL(p.latlong)).map(p => ({ label: p.place, sub: '', click: 'editPlace', arg: p.place })) });
  g.push({ title: 'Family with an empty home ledger', items: X().family.filter(p => !homesLived(p.id).length).map(p => ({ label: p.name, sub: 'Add where they lived', click: 'person', arg: p.id })) });
  g.push({ title: 'People with no photo', items: companions(S.focus).filter(c => !P0(c.id).photo && P0(c.id).kind !== 'group').map(c => ({ label: P0(c.id).name, sub: `${fmt(c.miles)} mi together`, click: 'person', arg: c.id })) });
  return g.map(x => Object.assign(x, { items: x.items.filter(i => may(i.click === 'trip' ? 'editTrip' : i.click === 'person' ? 'editPerson' : i.click, i.arg)) })).filter(x => x.items.length);
}
// The ☰ menu: four entries, each its own page
function moreSheet() {
  openSheet('Menu', () => {
    const n = sum(missingInfo(), x => x.items.length) + (isAdmin() ? profileGaps().length : 0);
    return `<div class="list">${[['peopleSheet', '👥', 'People and groups', 'Add or edit someone, or put people in a family'], ['fixSheet', '🔧', 'Things to fix', n ? `${fmt(n)} thing${n === 1 ? '' : 's'} missing or worth checking` : 'Nothing right now'], ['backupSheet', '💾', 'Backups', lastBackup() ? 'Last one ' + niceDate(lastBackup()) : 'None on this device yet'], ['accountSheet', '👤', 'Account', 'Signed in as ' + (S.email || '')]]
      .map(([c, e, t, s]) => `<div class="item tap" data-click="${c}"><span style="font-size:24px;width:34px;text-align:center">${e}</span><div class="grow"><div class="t">${t}</div><div class="s">${esc(s)}</div></div><span class="icon">›</span></div>`).join('')}</div>`;
  });
}
function fixSheet() {
  openSheet('Things to fix', () => { const miss = missingInfo(); return `
    ${miss.map(x => `<details class="card"><summary><b>${esc(x.title)}</b> <span class="muted small">(${x.items.length})</span></summary><div class="list">${x.items.slice(0, 80).map(i => `<div class="item tap" data-click="${i.click}" data-arg="${esc(i.arg)}"><div class="grow"><div class="t">${esc(i.label)}</div><div class="s">${esc(i.sub)}</div></div>›</div>`).join('')}</div></details>`).join('') || '<div class="card empty">Nothing missing. Nice.</div>'}
    ${isAdmin() ? profileGapsCard() : ''}
    ${isAdmin() && spotsToPlace().length ? `<div class="section"><h3>Spots</h3></div><div class="card"><p class="small muted">${spotsToPlace().length} spots (like a church or a friend's house) are still sitting on their town's pin. This looks each one up on the map and moves it there; ones it can't find stay put.</p><button class="btn small" data-click="placeSpots">Put spots on the map</button></div>` : ''}
    ${isAdmin() ? `<div class="section"><h3>Places</h3><span class="kicker">${D().places.length}</span></div><div class="card row between"><span class="small muted">Fix, merge, add or delete places.</span><button class="btn small" data-click="places">Manage places</button></div>` : ''}`; });
}
function backupSheet() {
  openSheet('Backups', () => `
    <div class="card"><p class="small muted">The data file has every trip, flight, stay, place, person and story. Photos and voice recordings come as a separate .zip. Keep both somewhere safe, like Google Drive. Restoring adds back anything missing and puts matching rows back to the backup's version; anything added since stays.</p>
      <div class="row wrap" style="gap:8px"><button class="btn small ghost" data-click="exportJson">Download data</button><button class="btn small ghost" data-click="exportPhotos">Download photos (.zip)</button><button class="btn small ghost" data-click="restoreBackup">Restore from backup</button></div></div>
    <div class="section"><h3>Old app photos</h3></div>
    <div class="card"><p class="small muted">Pick the files from your old AppSheet folders (Trips_Images, Legs_Images…). Each one is matched to its trip or flight by file name.</p><button class="btn small ghost" data-click="importLegacy">Choose photos</button></div>`);
}
function accountSheet() {
  openSheet('Account', () => `<div class="card small">Signed in as ${esc(S.email || '')}. <span class="tiny muted">App version 1.3</span> ${db.kind === 'local' ? '(test copy, nothing is saved)' : ''}<div class="row wrap" style="gap:8px;margin-top:10px"><button class="btn small ghost" data-click="setPassword">Set password</button><button class="btn small ghost" data-click="signOut">Sign out</button></div></div>`);
}
// the packing list each trip starts from, opened from one of your upcoming trips
function packingSheet() {
  openSheet('Packing list', () => `<div class="row" style="margin-bottom:8px"><button class="btn small" data-click="newPackItem">+ Item</button></div>
    <div class="card">${['Any'].concat(TRIP_TYPES).map(tt => { const it = D().packing.filter(p => p.trip_type === tt); return it.length ? `<div style="margin-bottom:10px"><b class="small">${esc(tt === 'Any' ? 'Every trip' : tt)}</b><div class="row wrap" style="gap:6px;margin-top:4px">${it.map(p => `<span class="chip gray">${esc(p.item)} <a href="#" data-click="deletePack" data-arg="${esc(p.id)}" style="text-decoration:none">✕</a></span>`).join('')}</div></div>` : ''; }).join('')}</div>`);
}
// Home ledger: where someone lived, each home running until the next one starts. Nights at home don't
// count as travel, and trips start and end there.
const homesOf = pid => D().homes.filter(h => h.person_id === pid).sort((a, b) => a.from_date < b.from_date ? -1 : 1);
function homeLedger(pid) {
  const hs = homesOf(pid), name = esc(P0(pid).name);
  return `<div class="section"><h3>Home ledger</h3><div class="row" style="gap:6px"><button class="btn small ghost" data-click="copyHomes" data-arg="${esc(pid)}">Same as…</button><button class="btn small ghost" data-click="newHome" data-arg="${esc(pid)}">+ Home</button></div></div>
    <div class="card list">${hs.map((h, i) => `<div class="item tap" data-click="editHome" data-arg="${esc(h.id)}"><div class="grow"><div class="t">${esc(h.place)}</div><div class="s">${niceDate(h.from_date)} – ${hs[i + 1] ? niceDate(addDays(hs[i + 1].from_date, -1)) : 'now'}</div></div>›</div>`).join('')
      || (homesLived(pid).length ? `<div class="empty">Nothing saved, so ${name} lives with ${esc(P0(homesLived(pid)[0].with).name)} from ${niceDate(homesLived(pid)[0].from_date)}. Add a home if that's not right.</div>` : '') || `<div class="empty">Add where ${name} lived, so nights at home don't count as travel. Use "Same as…" to copy a parent's or partner's homes.</div>`}</div>`;
}
function homeForm(pid, hid) {
  const h = hid ? D().homes.find(x => x.id === hid) : {}; pid = pid || h.person_id;
  openSheet(hid ? 'Edit home' : 'New home', `${datalists()}<form id="homeF">${field({ k: 'place', label: 'Home place', value: h.place, list: 'placesList', hint: placeHint })}${field({ k: 'from_date', label: 'Lived there from', type: 'date', value: h.from_date, hint: 'It runs until the next home in the ledger starts.' })}
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button>${hid ? `<button type="button" class="btn danger" data-click="deleteHome" data-arg="${esc(hid)}">Delete</button>` : ''}</div></form>`,
    body => body.querySelector('#homeF').onsubmit = e => { e.preventDefault(); submit(async () => { const r = readForm(e.target); r.place = await placeFor(r.place); if (!r.place || !r.from_date) throw new Error('Add the place and the date.'); await save('homes', { id: hid || newId(), person_id: pid, place: r.place, from_date: r.from_date }); closeSheet(); refresh(); }); });
}
// copy someone else's homes (a kid living with their parents, a couple), between two dates
function copyHomesForm(pid) {
  const others = D().people.filter(p => p.id !== pid && p.kind !== 'group' && homesOf(p.id).length).sort((a, b) => (b.kind === 'family') - (a.kind === 'family') || a.name.localeCompare(b.name));
  if (!others.length) return toast('Nobody has homes to copy yet.', true);
  openSheet(`Same homes as…`, `<form id="copyHomesF">${field({ k: 'from', label: `${P0(pid).name} lived with`, type: 'select', options: others.map(p => [p.id, `${p.name} (${homesOf(p.id).length} home${homesOf(p.id).length === 1 ? '' : 's'})`]) })}
    <div class="two">${field({ k: 'start', label: 'From (optional)', type: 'date', hint: 'Like the day they were born' })}${field({ k: 'until', label: 'Until (optional)', type: 'date', hint: 'Like the day they moved out' })}</div>
    <p class="tiny muted">Their homes in those dates are added to ${esc(P0(pid).name)}'s ledger. Homes ${esc(P0(pid).name)} already has stay.</p>
    <button class="btn" style="width:100%;margin-top:12px">Copy homes</button></form>`, body => body.querySelector('#copyHomesF').onsubmit = e => { e.preventDefault(); submit(async () => {
      const r = readForm(e.target), src = homesOf(r.from), mine = new Set(homesOf(pid).map(h => h.from_date)), rows = [];
      src.forEach((h, i) => {
        const end = src[i + 1] ? addDays(src[i + 1].from_date, -1) : '9999-12-31';
        if (r.until && h.from_date > r.until) return; if (r.start && end < r.start) return;
        const from = r.start && h.from_date < r.start ? r.start : h.from_date;
        if (!mine.has(from)) rows.push({ id: newId(), person_id: pid, place: h.place, from_date: from });
      });
      if (r.until) { const after = homesOf(pid).find(h => h.from_date > r.until); if (!after) toast(`Add where ${P0(pid).name} moved after ${niceDate(r.until)} with + Home.`); }
      if (!rows.length) throw new Error('No homes in those dates to copy.');
      await saveMany('homes', rows); toast(`Copied ${rows.length} home${rows.length === 1 ? '' : 's'}`); closeSheet(); refresh();
    }); });
}

// ------------------------------------------------------------------ backups
const BACKUP_KEY = 'mt-last-backup';
function lastBackup() { try { return localStorage.getItem(BACKUP_KEY) || ''; } catch (e) { return ''; } }
function setLastBackup() { try { localStorage.setItem(BACKUP_KEY, S.today); } catch (e) { /* private mode: no reminder, nothing else breaks */ } }
function downloadBlob(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
async function exportPhotos() {
  const paths = uniq(['photos', 'people', 'trips', 'legs', 'clips'].flatMap(t => D()[t].map(r => t === 'photos' || t === 'clips' ? r.path : r.photo)).filter(Boolean));
  if (!paths.length) return toast('No photos yet.');
  const zip = new JSZip(); let done = 0, missing = 0;
  for (let i = 0; i < paths.length; i += 50) {
    const batch = paths.slice(i, i + 50), urls = await db.sign(batch);
    await Promise.all(batch.map(async p => {
      try { if (!urls[p]) throw 0; const r = await fetch(urls[p]); if (!r.ok) throw 0; zip.file(p, await r.blob()); } catch (e) { missing++; }
      if (++done % 25 === 0) toast(`Zipping photos… ${done} of ${paths.length}`);
    }));
  }
  downloadBlob(await zip.generateAsync({ type: 'blob' }), `miles-traveled-photos-${S.today}.zip`);
  toast(`Saved ${paths.length - missing} photos${missing ? ` (${missing} could not be found)` : ''}.`);
}
// parents before children, so every reference already exists when a row lands
const RESTORE_ORDER = ['countries', 'people', 'places', 'airports', 'trips', 'legs', 'stays', 'summits', 'stories', 'photos', 'wishes', 'packing', 'packing_checks', 'homes', 'clips'];
// a backup made by an older version: bring its rows up to today's columns and words (same as update 16)
const SURE_OLD = { 'Estimated dates': 'Estimated', 'Estimated length': 'Estimated', 'Estimated date': 'Estimated', 'Fixed year': 'Rough guess', Logged: 'Exact', 'From flights/drives': 'Exact', 'Logged live': 'Exact', Added: 'Exact', 'No date': null, 'No dates': null };
// columns the database no longer has; a row that still brings one would be refused
const GONE = { legs: ['same_day', 'from_text', 'to_text', 'map_group'], trips: ['status', 'map_group'] };
function upgradeRow(t, r) {
  (GONE[t] || []).forEach(k => delete r[k]);
  if (t === 'legs') { if (r.date_confidence in SURE_OLD) r.date_confidence = SURE_OLD[r.date_confidence]; }
  if (t === 'trips' && r.date_confidence in SURE_OLD) r.date_confidence = SURE_OLD[r.date_confidence];
  if (t === 'stays') { if (r.confidence === 'In transit') { r.in_transit = true; r.confidence = 'Exact'; } else if (r.confidence in SURE_OLD) r.confidence = SURE_OLD[r.confidence]; }
  return r;
}
async function restoreBackup(file) {
  let data; try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('That file is not a Miles Traveled backup.'); }
  if (!data || !Array.isArray(data.trips) || !Array.isArray(data.legs)) throw new Error('That file is not a Miles Traveled backup.');
  const n = RESTORE_ORDER.reduce((a, t) => a + (Array.isArray(data[t]) ? data[t].length : 0), 0);
  if (!confirm(`Restore ${fmt(n)} rows from ${file.name}? Anything missing comes back, and matching rows go back to the backup's version. Nothing added since gets deleted.`)) return;
  for (const t of RESTORE_ORDER) {
    const rows = Array.isArray(data[t]) ? data[t] : [];
    if (!rows.length || (S.missing || []).includes(t)) continue;
    rows.forEach(r => upgradeRow(t, r));
    for (let i = 0; i < rows.length; i += 500) { toast(`Restoring ${t}…`); await db.upsertMany(t, rows.slice(i, i + 500)); }
  }
  await load(); refresh(); toast(`Restored ${fmt(n)} rows.`);
}
async function importLegacy(files) {
  const base = s => String(s || '').split('/').pop().toLowerCase();
  let n = 0, skipped = 0;
  for (const f of files) {
    const name = f.name.toLowerCase(), t = D().trips.find(x => base(x.photo) === name), l = D().legs.find(x => base(x.photo) === name);
    if (!t && !l) { skipped++; continue; }
    const blob = await shrink(f), pid = newId(), path = await db.upload(`legacy/${pid}-${f.name}`, blob);
    await save('photos', { id: pid, path, trip_id: t ? t.id : l.trip_id, leg_id: l ? l.id : null, date: l ? l.date : t.start_date, caption: l ? legName(l) : null, people: l ? l.people : [] });
    toast(`Imported ${++n}…`);
  }
  toast(`${n} old photos imported${skipped ? `, ${skipped} didn't match a trip or flight` : ''}`); refresh();
}

// ------------------------------------------------------------------ add menu & actions
function addMenu() {
  const cur = F().current && mayTrip(F().current.id) ? F().current : null;
  openSheet('Add', `<div class="list">${[['tripTable', '🗂', 'Trip table', 'One row per place: how they got there, where, and when'], ['imHere', '📍', "I'm here", 'Log tonight from your location'], cur ? ['nextStop', '🧳', 'Next place on ' + cur.name, 'Where you went next, and how you got there', cur.id] : ['newTrip', '🧳', 'Trip', 'Then add your travel out and your travel back'], ['newStory', '✎', 'Story or photos', 'Tie it to a trip, a day or a place'], ['photoFolder', '🖼', 'A folder of photos', 'Hundreds at once, sorted into trips by date and GPS']]
    .map(([c, e, t, s, a]) => `<div class="item tap" data-click="${c}" ${a ? `data-arg="${esc(a)}"` : ''} data-fresh="1"><span style="font-size:24px;width:34px;text-align:center">${e}</span><div class="grow"><div class="t">${esc(t)}</div><div class="s">${s}</div></div></div>`).join('')}</div>
    <div class="row wrap small" style="gap:12px;margin-top:12px">${cur ? '<a href="#" data-click="newTrip" data-fresh="1">+ Another trip</a>' : ''}<a href="#" data-click="newSummit" data-fresh="1">+ Summit</a><a href="#" data-click="newLeg" data-fresh="1">+ Flight or drive</a><a href="#" data-click="newStay" data-fresh="1">+ Night</a><a href="#" data-click="newPerson" data-fresh="1">+ Person</a><a href="#" data-click="newPlace" data-fresh="1">+ Place</a></div>`);
}
// ------------------------------------------------------------------ trip table
// A trip as a table, one row per place: how they got there, the place, and the date (triptable.js turns it into
// flights, drives and nights). Built for typing while someone talks: Enter moves on, a ＋ between any two rows adds a
// place there, and the arrows or the ⠿ handle move a place. Dates stay in order when places move; blank ones are
// spread between the known ones and marked Estimated. Nothing is looked up while typing beyond the usual place
// suggestions: a new place is found when the trip is saved, and you pick the match. The same table edits a trip that's
// already there, keeping its photos, stories, people and the details on each flight and night.
// (It replaced Tell a trip, which read typed sentences with Claude. The read-story function and its key are still in
// Supabase, unused.)
const TT_KEY = 'tripTable';
let tt = null, ttSeq = 0;
const ttRow = (o = {}) => ({ key: ++ttSeq, how: 'Car', place: '', code: null, date: '', over: 0, transit: true, ...o });
const keepTT = () => { try { localStorage.setItem(TT_KEY, JSON.stringify(tt)); } catch (e) {} };
const ttWho = () => tt.people.filter(p => !isGroup(p));
const ttHome = () => { const d = (ttDays().rows[0] || {}).date || S.today; return ttWho().map(p => homeOn(d, p)).find(Boolean) || ''; };
// every row's date, typed or spread (readDay takes the year from the row above)
function ttDays() {
  let after = null; const bad = [];
  const days = tt.rows.map((r, i) => { if (!String(r.date).trim()) return null; const d = readDay(r.date, after); if (!d) { bad.push(i); return null; } after = d.date; return d; });
  // an airport typed by its code, flown into or on from, is only passed through unless its dates say otherwise
  const quick = tt.rows.map((r, i) => { const a = ttKnown(r), nx = tt.rows[i + 1]; return !!(a && a.air && nx && (nx.how === 'Flight' || r.how === 'Flight')); });
  return Object.assign(fillDates(days, quick, tt.rows.map(r => r.over || 0)), { bad, typed: days });
}
// a row's place as it will be saved: one of yours, or an airport by its code
function ttKnown(r) {
  const t = r.place.trim(); if (!t) return null;
  if (X().place[t]) return { place: t, code: r.code && X().airport[r.code] && X().airport[r.code].place === t ? r.code : null };
  const up = t.toUpperCase(); if (/^[A-Z]{3}$/.test(up) && X().airport[up]) return { place: X().airport[up].place || X().airport[up].name, code: up, air: X().airport[up] };
  return null;
}
// A trip already in the app, as rows. An overnight ride keeps how long it took; a night in transit on the way isn't a
// row of its own, since saving puts it back. A ride that leaves from somewhere other than where the last one got to
// gets a row for that place, with no ride into it, so nothing is joined up that wasn't.
function ttFromTrip(id) {
  const { stops } = tripStops(id), legs = (X().legsByTrip.get(id) || []).filter(l => isDate(l.date)), over = legs.filter(overnightLeg);
  const transit = s => s && s.in_transit && over.some(l => samePlace(l.from_place, s.place) && s.arrive >= l.date && s.arrive < l.end_date);
  const rows = [];
  stops.forEach(x => {
    if (x.kind === 'start') return rows.push(ttRow({ how: '', place: x.place || '', code: legs.length && isFlight(legs[0]) ? legs[0].from_airport || null : null, date: x.date || '' }));
    if (x.kind === 'gap') return rows.push(ttRow({ how: '', place: x.to, date: x.date || '' }));
    const l = x.leg;
    if (!l) { if (!transit(x.stay)) rows.push(ttRow({ how: '', place: x.place, date: x.stay ? x.stay.arrive : x.date || '' })); return; }
    const days = overnightLeg(l) ? daysBetween(l.date, l.end_date) : 0, slept = days && (X().staysByTrip.get(id) || []).some(s => s.in_transit && samePlace(s.place, l.from_place) && s.arrive === l.date);
    // a ride from the start that took more than a day: the start is the day they set out, the place the day they got there
    if (days && !slept && rows.length === 1) { rows[0].date = l.date; return rows.push(ttRow({ how: l.mode, place: l.to_place, code: isFlight(l) ? l.to_airport || null : null, date: l.end_date })); }
    rows.push(ttRow({ how: l.mode, place: l.to_place, code: isFlight(l) ? l.to_airport || null : null, date: l.date, over: days, transit: !!slept }));
  });
  // dates in the table say the year only when it changes (a short box on a phone); the row above gives it otherwise
  let y = ''; rows.forEach(r => { if (!isDate(r.date)) return; const yr = r.date.slice(0, 4); r.date = niceDate(r.date, yr !== y); y = yr; });
  return rows;
}
function tripTable(id, pid) {
  const t = id && X().trip[id];
  if (id && !t) return;
  let saved = null; try { saved = JSON.parse(localStorage.getItem(TT_KEY) || 'null'); } catch (e) {}
  if (tt && (tt.trip || null) !== (id || null)) {
    const busy = tt.rows.slice(1).some(r => r.place.trim());
    if (busy && !confirm(`Put away the ${tt.trip ? 'trip you were changing' : 'new trip you were typing'}? What's typed there will be cleared.`)) return;
    tt = null;
  }
  // a new trip typed earlier comes back; a trip being changed is always read fresh, since it may have changed since
  if (!tt && !id && saved && !saved.trip && saved.rows && saved.rows.length) { tt = saved; ttSeq = Math.max(0, ...tt.rows.map(r => r.key)); }
  if (!tt && t) tt = { trip: id, rows: ttFromTrip(id), name: t.name, people: tripPeople(id), auto: false };
  if (!tt) {
    tt = { trip: null, rows: [ttRow({ how: '' }), ttRow()], name: '', people: [pid && X().person[pid] ? pid : S.focus], auto: true };
    tt.rows[0].place = ttHome();
  } else if (!t && pid && X().person[pid] && !tt.rows.slice(1).some(r => r.place.trim())) { tt.people = [pid]; if (tt.auto) tt.rows[0].place = ttHome(); }
  tt.people = tt.people.filter(p => X().person[p]);
  if (tt.rows.length < 2) tt.rows.push(ttRow());
  keepTT();
  const undated = t ? (X().legsByTrip.get(id) || []).filter(l => !isDate(l.date)).length : 0;
  openSheet(() => tt && tt.trip && X().trip[tt.trip] ? `Edit ${X().trip[tt.trip].name}` : 'New trip', () => `${datalists()}<form id="ttF" class="tt" autocomplete="off">
    <div class="tt-top"><span class="small muted">One row per place: how they got there, the place, and the day they got there. Leave a date blank when nobody's sure.</span>${hasVoice() ? '<button type="button" class="btn small ghost" data-click="newVoice" data-arg="|table">🎙 Record</button>' : ''}</div>
    <div class="tt-head" aria-hidden="true"><span></span><span>How</span><span>Place</span><span>Date</span><span></span></div>
    <div id="ttRows">${ttRowsHtml()}</div>
    <div class="row wrap tt-more"><button type="button" class="btn small ghost" data-tt="same">↩ Came back the same way</button><button type="button" class="btn small ghost" data-tt="home">🏠 Back home</button></div>
    <div id="ttNote" class="tiny muted"></div>${undated ? `<div class="tiny muted">${undated} ride${undated === 1 ? '' : 's'} with no date ${undated === 1 ? "isn't" : "aren't"} in the table. ${undated === 1 ? 'It stays' : 'They stay'} as ${undated === 1 ? 'it is' : 'they are'}.</div>` : ''}
    <label for="ttName">Trip name${tt.trip ? '' : ' (optional)'}</label><input id="ttName" value="${esc(tt.name)}">
    ${peoplePicker(tt.people)}
    <div class="row" style="margin-top:14px"><button class="btn grow">${tt.trip ? 'Save the trip' : 'Make the trip'}</button><button type="button" class="btn ghost" data-tt="clear">${tt.trip ? 'Undo my changes' : 'Start over'}</button></div></form>`, body => {
    const f = body.querySelector('#ttF'), box = body.querySelector('#ttRows');
    const rowOf = el => { const r = el.closest('.tt-row'); return r ? tt.rows.findIndex(x => x.key === +r.dataset.key) : -1; };
    f.addEventListener('input', e => {
      if (!tt) return; const k = e.target.dataset.k, i = rowOf(e.target);
      if (e.target.id === 'ttName') { tt.name = e.target.value.trim(); return keepTT(); }
      if (i < 0 || !k) return;
      const r = tt.rows[i]; r[k] = e.target.value;
      if (k === 'place') { if (!i) tt.auto = false; const a = ttKnown(r); r.code = a ? a.code : null; }
      keepTT(); ttHints();
    });
    f.addEventListener('change', e => {
      if (!tt) return;
      if (e.target.name === 'people') { tt.people = [...new Set([...f.querySelectorAll('input[name=people]:checked')].map(x => x.value))]; if (tt.auto) { tt.rows[0].place = ttHome(); const s = box.querySelector('[data-k=place]'); if (s) s.value = tt.rows[0].place; } keepTT(); return ttHints(); }
      const i = rowOf(e.target); if (i < 0) return;
      if (e.target.dataset.k === 'how') { tt.rows[i].how = e.target.value; keepTT(); ttHints(); }
    });
    // a date that was understood is shown back in full, so you can see what it was read as
    f.addEventListener('focusout', e => {
      if (!tt || e.target.dataset.k !== 'date') return; const i = rowOf(e.target), r = tt.rows[i]; if (!r) return;
      const d = ttDays(), got = d.typed[i], above = d.typed.slice(0, i).filter(Boolean).pop();
      const shown = got && niceDate(got.date, !above || above.date.slice(0, 4) !== got.date.slice(0, 4));
      if (got && got.sure === 'Exact' && shown !== r.date) { r.date = e.target.value = shown; keepTT(); ttHints(); }
    });
    f.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || !tt) return; const k = e.target.dataset.k, i = rowOf(e.target); if (i < 0 || !k || k === 'how') return;
      if (dropFor === e.target && dropOn >= 0) return;   // picking a suggestion
      e.preventDefault(); if (dropFor === e.target) hideDrop();
      if (k === 'place') return ttFocus(i, 'date');
      if (i === tt.rows.length - 1) return ttAdd(i); ttFocus(i + 1, 'place');
    });
    f.addEventListener('click', e => {
      const b = e.target.closest('[data-tt]'); if (!b || !tt) return; e.preventDefault();
      const i = rowOf(b), what = b.dataset.tt;
      if (what === 'add') return ttAdd(+b.dataset.i);
      if (what === 'up' || what === 'down') { ttMove(i, i + (what === 'up' ? -1 : 1)); return ttFocusBtn(i + (what === 'up' ? -1 : 1), what); }
      if (what === 'del') { const r = tt.rows[i]; if (r.place.trim() && !confirm(`Take ${r.place.trim()} out of the trip?`)) return; tt.rows.splice(i, 1); if (tt.rows.length < 2) tt.rows.push(ttRow()); return ttRedraw(); }
      if (what === 'same' || what === 'home') return ttBack(what === 'same');
      if (what === 'clear') {
        if (!confirm(tt.trip ? 'Undo the changes and show the trip as it is saved?' : 'Clear this trip and start over?')) return;
        const id = tt.trip, ppl = tt.people; tt = null; try { localStorage.removeItem(TT_KEY); } catch (er) {}
        closeSheet(); tripTable(id, id ? null : ppl.find(p => !isGroup(p)));
      }
    });
    // drag a row by its ⠿ handle (mouse or finger). The table follows the pointer; dates stay where they are.
    box.addEventListener('pointerdown', e => {
      const g = e.target.closest('.tt-grip'); if (!g || !tt) return; e.preventDefault();
      let at = rowOf(g); if (at < 1) return;
      box.setPointerCapture(e.pointerId); box.classList.add('dragging'); ttMark(at);
      const move = ev => {
        const rs = [...box.querySelectorAll('.tt-row')], y = ev.clientY;
        let to = rs.findIndex(el => { const b = el.getBoundingClientRect(); return y < b.top + b.height / 2; }); if (to < 0) to = rs.length - 1; else if (to > at) to--;
        to = Math.max(1, Math.min(tt.rows.length - 1, to)); if (to !== at) { ttMove(at, to); at = to; ttMark(at); }
      };
      const end = () => { box.removeEventListener('pointermove', move); box.classList.remove('dragging'); ttMark(-1); };
      box.addEventListener('pointermove', move); box.addEventListener('pointerup', end, { once: true }); box.addEventListener('pointercancel', end, { once: true });
    });
    f.onsubmit = e => { e.preventDefault(); submit(saveTT); };
    ttHints();
    const first = tt.rows.find((r, i) => i && !r.place.trim()); if (first && !tt.trip) setTimeout(() => ttFocus(tt.rows.indexOf(first), 'place'), 50);
  });
}
// on a phone the How box shows only the picture, so the place gets the room
const howLabel = (m, narrow) => { const h = HOWS.find(x => x[0] === m); return narrow ? h[1] : `${h[1]} ${h[2]}`; };
function ttRowsHtml() {
  const n = tt.rows.length, narrow = innerWidth <= 520;
  return tt.rows.map((r, i) => `<div class="tt-row${i ? '' : ' start'}" data-key="${r.key}">
      ${i ? '<span class="tt-grip" title="Drag to move" aria-hidden="true">⠿</span>' : '<span></span>'}
      ${i ? `<select data-k="how" aria-label="How they got there">${r.how ? '' : `<option value="" selected>${narrow ? '—' : '— no ride'}</option>`}${HOWS.map(([m, e, w]) => `<option value="${m}" ${m === r.how ? 'selected' : ''} label="${esc(howLabel(m, narrow))}">${esc(howLabel(m, narrow))}</option>`).join('')}</select>` : `<span class="tt-start">🏁${narrow ? '' : ' Start'}</span>`}
      <div class="tt-cell"><input data-k="place" list="placesList" value="${esc(r.place)}" placeholder="${i ? 'Where?' : 'Where they set out from'}" aria-label="Place"><div class="tt-hint" data-hint="place"></div></div>
      <div class="tt-cell"><input data-k="date" value="${esc(r.date)}" placeholder="not sure" aria-label="Date" inputmode="text"><div class="tt-hint" data-hint="date"></div></div>
      ${i ? `<span class="tt-arrows"><button type="button" class="icon small" data-tt="up" title="Move up" aria-label="Move up" ${i === 1 ? 'disabled' : ''}>↑</button><button type="button" class="icon small" data-tt="down" title="Move down" aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>↓</button></span>
      <button type="button" class="icon small tt-x" data-tt="del" title="Take this place out" aria-label="Take this place out">×</button>` : '<span></span><span></span>'}
    </div><div class="tt-plus"><button type="button" data-tt="add" data-i="${i}" title="Add a place here" aria-label="Add a place ${i === n - 1 ? 'at the end' : 'here'}">＋</button></div>`).join('');
}
function ttRedraw() { const box = $('#ttRows'); if (!box) return; box.innerHTML = ttRowsHtml(); keepTT(); ttHints(); }
const ttMark = i => document.querySelectorAll('#ttRows .tt-row').forEach((el, k) => el.classList.toggle('lifted', k === i));
function ttFocus(i, k) { const el = document.querySelectorAll('#ttRows .tt-row')[i]; const inp = el && el.querySelector(`[data-k=${k}]`); if (inp) { inp.focus(); if (inp.select && k === 'date') inp.select(); } }
function ttFocusBtn(i, what) { const el = document.querySelectorAll('#ttRows .tt-row')[i], b = el && el.querySelector(`[data-tt=${what}]:not([disabled])`); if (b) b.focus(); }
// a place moves (with how they got there); the dates stay in their rows, so they stay in order
function ttMove(i, j) {
  if (i < 1 || j < 1 || j >= tt.rows.length || i === j) return;
  const dates = tt.rows.map(r => r.date), [r] = tt.rows.splice(i, 1); tt.rows.splice(j, 0, r);
  tt.rows.forEach((x, k) => { x.date = dates[k]; }); ttRedraw();
}
// ＋ under row i: an empty row there, ready to type in. It takes the way of getting there of the row below it.
function ttAdd(i) {
  const below = tt.rows[i + 1], above = tt.rows[i];
  tt.rows.splice(i + 1, 0, ttRow({ how: (below && below.how) || (i && above.how) || 'Car' })); ttRedraw(); ttFocus(i + 1, 'place');
}
// back the way they came: the places in reverse, each reached the way they left it; or straight home
function ttBack(same) {
  const rows = tt.rows.filter(r => r.place.trim()); if (rows.length < 2) return toast('Type where they went first.');
  const add = same ? rows.slice(0, -1).reverse().map((r, k, all) => ttRow({ how: rows[rows.length - 1 - k].how || 'Car', place: r.place, code: r.code }))
    : [ttRow({ how: rows[rows.length - 1].how || 'Car', place: rows[0].place, code: rows[0].code })];
  while (tt.rows.length > 2 && !tt.rows[tt.rows.length - 1].place.trim()) tt.rows.pop();
  tt.rows.push(...add); ttRedraw();
}
// under each box: what the place is, the date the app filled in, and the nights that come out of the dates
function ttHints() {
  const box = $('#ttRows'); if (!box || !tt) return;
  const d = ttDays(), els = [...box.querySelectorAll('.tt-row')], n = tt.rows.length, filled = d.rows;
  const arrive = i => filled[i] && (tt.rows[i].over ? addDays(filled[i].date, tt.rows[i].over) : filled[i].date);
  tt.rows.forEach((r, i) => {
    const el = els[i]; if (!el) return;
    const ph = el.querySelector('[data-hint=place]'), dh = el.querySelector('[data-hint=date]'), di = el.querySelector('[data-k=date]'), a = ttKnown(r), t = r.place.trim();
    ph.textContent = a && a.air ? `✈︎ ${a.air.name || a.code}` : a ? (r.code ? `✈︎ ${r.code}` : '') : t ? (picked[t] ? 'New place, picked' : 'New place: you pick the match when you save') : '';
    ph.classList.toggle('new', !!t && !a);
    const f = filled[i], bad = d.bad.includes(i) || d.back === i;
    di.placeholder = f && f.est ? '~' + niceDate(f.date, filled.some(x => x && x.date.slice(0, 4) !== f.date.slice(0, 4))) : 'not sure';
    el.classList.toggle('bad', bad);
    let nights = '';
    if (bad) nights = d.back === i ? 'Before the date above' : !/\d{4}/.test(r.date) && !d.typed.slice(0, i).some(Boolean) ? 'Add the year' : 'Not a date';
    else if (!i) nights = f ? 'set out' : '';
    else if (r.over && f) nights = `🌙 got there ${niceDate(arrive(i), false)}`;
    if (!bad && i && i < n - 1 && f && filled[i + 1]) { const k = daysBetween(arrive(i), filled[i + 1].date), est = f.est || filled[i + 1].est; if (k >= 0) nights = (nights ? nights + ' · ' : '') + (k ? `${est ? '~' : ''}${k} night${k === 1 ? '' : 's'}` : 'passed through'); }
    if (!bad && i === n - 1 && i) nights = nights || (f ? 'the end' : '');
    dh.textContent = nights;
  });
  // back home already: no need for the buttons that add the way back
  const last = tt.rows[n - 1], home = n > 1 && last.place.trim() && last.place.trim() === tt.rows[0].place.trim(); document.querySelectorAll('.tt-more').forEach(x => { x.hidden = !!home; });
  const note = $('#ttNote');
  if (note) note.textContent = d.none ? 'Type at least one date. Just the year is enough.' : filled.some(x => x && x.est) ? 'Dates with ~ are filled in for you, spread between the ones you typed. Type over any of them.' : '';
  const nm = $('#ttName'); if (nm) nm.placeholder = ttName(d) || 'Named for you';
}
function ttName(d) {
  const f = d.rows, rows = tt.rows, start = rows[0].place.trim();
  const st = rows.map((r, i) => ({ r, i, k: i && i < rows.length - 1 && f[i] && f[i + 1] ? daysBetween(f[i].date, f[i + 1].date) : 0 })).filter(x => x.i && x.r.place.trim() && x.r.place.trim() !== start && !(ttKnown(x.r) || {}).code);
  const main = st.slice().sort((a, b) => b.k - a.k)[0]; if (!main) return '';
  const place = (ttKnown(main.r) || {}).place || main.r.place.trim(), y = (f[0] || {}).date;
  const lands = uniq(st.filter(x => x.k).map(x => ((X().place[(ttKnown(x.r) || {}).place] || {}).country))), away = lands.length === 1 && lands[0] && lands[0] !== 'United States' && st.filter(x => x.k).length > 1;
  return `${away ? lands[0] : town1(place)}${y ? ' ' + y.slice(0, 4) : ''}`;
}
async function saveTT() {
  const f = $('#ttF'); if (!tt || !f) return;
  tt.rows = tt.rows.filter((r, i) => !i || r.place.trim()); if (tt.rows.length < 2) { tt.rows.push(ttRow()); ttRedraw(); ttFocus(1, 'place'); throw new Error('Type at least one place they went.'); }
  ttRedraw();
  const who = ttWho(); if (!who.length) throw new Error('Tick at least one person who went.');
  if (!tt.rows[0].place.trim()) { ttFocus(0, 'place'); throw new Error('Where did they set out from?'); }
  const d = ttDays();
  if (d.bad.length) { ttFocus(d.bad[0], 'date'); throw new Error(`"${tt.rows[d.bad[0]].date}" isn't a date I can read. Try Jun 12 2004, 6/12/2004 or just 2004.`); }
  if (d.none) { ttFocus(0, 'date'); throw new Error('Type at least one date. Just the year is enough.'); }
  if (d.back != null) { ttFocus(d.back, 'date'); throw new Error(`The date on ${tt.rows[d.back].place.trim()} is before the one above it.`); }
  // the places: yours, an airport by its code, or a new one looked up now (you pick when there's more than one)
  const got = [];
  for (const [i, r] of tt.rows.entries()) {
    const t = r.place.trim(); let a = ttKnown(r);
    if (!a && /\bairport\b/i.test(t)) { const fa = findAirport(t.replace(/\bairport\b/i, '').trim()); if (fa.a && fa.code) a = { place: fa.a.place || fa.a.name, code: fa.code }; }
    if (a && a.code) await airportPlace(a.code);
    if (!a || !X().place[a.place]) {
      try { a = { place: await placeFor(a ? a.place : t), code: a ? a.code : null }; } catch (e) { ttFocus(i, 'place'); throw e; }
      if (!a.place || !X().place[a.place]) { ttFocus(i, 'place'); throw new Error(`Couldn't place "${t}". Pick it from the list as you type, or 📍 on the map.`); }
    }
    got.push({ ...a, ll: X().ll[a.place] });
  }
  const rows = tt.rows.map((r, i) => ({ how: i ? r.how : '', place: got[i].place, code: got[i].code, date: d.rows[i].date, sure: d.rows[i].sure, over: r.over || 0, transit: r.transit !== false }));
  const plan = planTrip(rows), old = tt.trip && X().trip[tt.trip], tid = old ? old.id : newId();
  if (!plan.stays.length && !plan.legs.length) throw new Error('Every row is the same place. Add where they went.');
  // someone on it already slept somewhere else on one of these nights
  const clash = plan.stays.map(s => D().stays.find(o => o.trip_id !== tid && isDate(o.arrive) && o.arrive < s.leave && s.arrive < o.leave && who.some(p => has(o, p)))).find(Boolean);
  if (clash && !confirm(`${firstNames(who.filter(p => has(clash, p)))} ${who.filter(p => has(clash, p)).length > 1 ? 'were' : 'was'} already on ${(X().trip[clash.trip_id] || {}).name || clash.place} then (${niceDate(clash.arrive)} – ${niceDate(clash.leave)}). Save anyway?`)) return;
  const sureAll = rows.reduce((a, r) => worse(a, r.sure), 'Exact'), ll = p => X().ll[p];
  const est = (l, fly) => ll(l.from) && ll(l.to) ? Math.round(hav(ll(l.from), ll(l.to)) * (fly ? 1 : 1.25)) : null;
  const oldLegs = old ? (X().legsByTrip.get(tid) || []).filter(l => isDate(l.date)) : [], oldStays = old ? (X().staysByTrip.get(tid) || []).slice() : [];
  const m = matchOld(plan.legs, plan.stays, oldLegs, oldStays);
  const copy = o => { const c = Object.assign({}, o, { people: (o.ownPeople || o.people || []).slice() }); delete c.created_at; return c; };
  const legs = plan.legs.map((l, i) => {
    const o = m.legs[i], fly = l.mode === 'Flight';
    const rec = o ? copy(o) : { id: newId(), trip_id: tid, people: [], ...(S.dbVersion >= 18 ? { miles_source: 'estimate' } : {}) };
    const samePath = o && o.from_place === l.from && o.to_place === l.to;
    if (l.end_date || 'end_date' in rec) rec.end_date = l.end_date;
    Object.assign(rec, { mode: l.mode, date: l.date, from_place: l.from, to_place: l.to,
      from_airport: fly ? (o && o.from_place === l.from && o.from_airport ? o.from_airport : l.from_airport) : null, to_airport: fly ? l.to_airport || (o && o.to_place === l.to ? o.to_airport : null) : null,
      date_confidence: o && o.date === l.date && o.end_date == l.end_date ? o.date_confidence : l.sure });
    if (!samePath) { rec.miles = est(l, fly); if (S.dbVersion >= 18) rec.miles_source = 'estimate'; }
    if (S.dbVersion >= 20) rec.seq = l.seq;
    return rec;
  });
  const stays = plan.stays.map((s, i) => {
    const o = m.stays[i], rec = o ? copy(o) : { id: newId(), trip_id: tid, people: [] };
    Object.assign(rec, { place: s.place, arrive: s.arrive, leave: s.leave, in_transit: o ? !!o.in_transit || s.in_transit : s.in_transit, confidence: o && o.arrive === s.arrive && o.leave === s.leave ? o.confidence : s.sure });
    return rec;
  });
  const main = plan.stays.filter(s => !s.in_transit && s.place !== rows[0].place).sort((a, b) => daysBetween(b.arrive, b.leave) - daysBetween(a.arrive, a.leave))[0] || { place: rows[rows.length - 1].place };
  const name = tt.name || (old ? old.name : ttName(d)) || town1(main.place);
  const trip = old ? Object.assign(copy(old), { name, people: who, groups: tt.people.filter(isGroup), date_confidence: sureAll === 'Exact' ? old.date_confidence || 'Exact' : worse(old.date_confidence || 'Exact', sureAll) })
    : { id: tid, name, place: main.place, start_date: rows[0].date, end_date: rows[rows.length - 1].date, date_confidence: sureAll, people: who, groups: tt.people.filter(isGroup) };
  await save('trips', trip);
  const gone = [...oldLegs.filter(o => !m.legs.includes(o)).map(o => ['legs', o.id]), ...oldStays.filter(o => !m.stays.includes(o)).map(o => ['stays', o.id])];
  for (const [t, id] of gone) await remove(t, id);
  if (legs.length) await saveMany('legs', legs);
  if (stays.length) await saveMany('stays', stays);
  if ((take.on || take.file) && !take.trip) Object.assign(take, { trip: tid, who: take.who || who[0] });   // what's being recorded is about this trip
  tt = null; try { localStorage.removeItem(TT_KEY); } catch (e) {}
  const nights = sum(stays, s => daysBetween(s.arrive, s.leave));
  toast(`${old ? 'Saved' : 'Made'} ${name}: ${rides(legs)}${legs.length ? ', ' : ''}${nights} night${nights === 1 ? '' : 's'}`); closeAll(); refresh(); tripDetail(tid); if (!old) askTrip(tid, true);
}
// ------------------------------------------------------------------ voice clips
// Someone telling a trip in their own voice (voice.js records). Recording goes on while you use the rest of the app,
// with a small bar to stop it. A take is kept on this device until it's saved or thrown away.
const hasVoice = () => !(S.missing || []).includes('clips');
let take = { on: false, trip: '', who: '', file: null };   // file: { blob, ext, seconds } once stopped
const clipPath = c => `voice/${c.trip_id || 'misc'}/${c.id}.${c.ext}`;
const clipLabel = c => `<span class="clip-i" data-clip="${esc(c.id)}">${playing.id === c.id ? '⏸' : '▶'}</span> ${esc(String(P0(c.person_id || '').name || 'Someone').split(' ')[0])}, ${voice.clock(c.seconds)}`;
function clipsHtml(list, withTrip) {
  if (!list || !list.length) return '';
  return `<div class="section"><h3>In their own voice</h3></div><div class="card list">${list.slice().sort((a, b) => String(a.created_at) < String(b.created_at) ? -1 : 1).map(c => `<div class="item"><button class="btn small" data-click="playClip" data-arg="${esc(c.id)}">${clipLabel(c)}</button>
    <div class="grow"><div class="t">${esc(c.note || (withTrip ? (X().trip[c.trip_id] || {}).name : '') || '')}</div>${withTrip && c.note && X().trip[c.trip_id] ? `<div class="s">${esc(X().trip[c.trip_id].name)}</div>` : ''}</div><button class="icon small" title="Delete" aria-label="Delete this recording" data-click="deleteClip" data-arg="${esc(c.id)}">🗑</button></div>`).join('')}</div>`;
}
const sound = new Audio(), playing = { id: null, inReplay: false };
function markClips() { document.querySelectorAll('.clip-i').forEach(e => { e.textContent = playing.id === e.dataset.clip && !sound.paused ? '⏸' : '▶'; }); }
function stopClip() { sound.pause(); playing.id = null; markClips(); }
['play', 'pause'].forEach(k => sound.addEventListener(k, markClips));
sound.addEventListener('ended', stopClip);
// closing a replay stops the voice that was playing over it
sound.addEventListener('timeupdate', () => { if (playing.inReplay && $('#wrapped').classList.contains('hidden')) stopClip(); });
async function playClip(id) {
  if (playing.id === id) return sound.paused ? sound.play() : sound.pause();
  const c = D().clips.find(x => x.id === id); if (!c) return;
  stopClip(); playing.id = id; playing.inReplay = !$('#wrapped').classList.contains('hidden');
  const url = (await db.sign([c.path]))[c.path]; if (playing.id !== id) return;       // another one was tapped meanwhile
  if (!url) { playing.id = null; throw new Error("Couldn't open that recording."); }
  sound.src = url; await sound.play().catch(() => { playing.id = null; throw new Error("This browser can't play that recording."); });
}
// arg: "tripId", or "|who" from the trip table ("table" = whoever is ticked there) or an interview
function newVoice(arg) {
  let [trip, who] = String(arg || '').split('|');
  if (who === 'table') who = tt ? tt.people.find(p => !isGroup(p)) : '';
  if (take.on) return toast('Already recording. Stop that one first.');
  if (take.file) return saveVoice();
  if (trip && !who) who = tripWho(trip).includes(S.focus) ? S.focus : tripWho(trip)[0];
  take = { on: false, trip, who: who || '', file: null };
  if (voice.canRecord() && !trip) return startVoice();     // while they talk: no extra step
  openSheet('Record a voice', `<p class="small muted">Someone telling this trip in their own words. It plays on the trip and over its replay.</p>
    <div class="row wrap" style="gap:8px">${voice.canRecord() ? '<button class="btn gold" data-click="startVoice">● Start recording</button>' : ''}<button class="btn ghost" data-click="pickVoice">Choose a sound file</button></div>
    <p class="tiny muted" style="margin-top:10px">You can keep using the app while it records.${voice.canRecord() ? ' A voice memo from a phone works too.' : ' This browser can\'t record, but a voice memo from a phone works.'}</p>`);
}
function startVoice() {
  return submit(async () => {
    const at = sheetStack.length && $('#sheetTitle').textContent === 'Record a voice';
    await voice.start({ onStopped: file => { take.on = false; take.file = file; voiceBar(); if (!file.blob.size) { take.file = null; voiceBar(); return toast('Nothing was recorded. Check the microphone.', true); } saveVoice(); } });
    take.on = true; voiceBar(); if (at) closeSheet(); toast('Recording');
  });
}
let barTick = 0;
function voiceBar() {
  let b = $('#voiceBar'); if (!b) { b = document.createElement('div'); b.id = 'voiceBar'; b.className = 'voice-bar'; document.body.appendChild(b); }
  clearInterval(barTick); b.classList.toggle('hidden', !take.on && !take.file); b.classList.toggle('on', take.on);
  if (take.on) {
    b.innerHTML = '<i></i><span id="voiceClock" role="timer">0:00</span><button class="btn small" data-click="stopVoice">Stop</button>';
    const tick = () => { if (voice.live) $('#voiceClock').textContent = voice.clock(voice.live.seconds()); }; tick(); barTick = setInterval(tick, 500);
  } else if (take.file) b.innerHTML = `<span>${voice.clock(take.file.seconds)} recorded, not saved</span><button class="btn small" data-click="saveVoice">Save it</button>`;
}
window.addEventListener('beforeunload', e => { if (take.on || take.file) { e.preventDefault(); e.returnValue = ''; } });
function pickVoice() {
  pickFiles(false, async files => {
    const f = files[0], ext = voice.extOf(f.type, f.name); if (!ext) throw new Error('Pick a sound file, like an .m4a voice memo or an .mp3.');
    const url = URL.createObjectURL(f), a = new Audio(url);
    const seconds = await new Promise(ok => { a.onloadedmetadata = () => ok(isFinite(a.duration) ? Math.round(a.duration) : 0); a.onerror = () => ok(0); setTimeout(() => ok(0), 8000); }); URL.revokeObjectURL(url);
    take.file = { blob: new Blob([f], { type: voice.typeOf(ext) }), ext, seconds }; voiceBar(); closeSheet(); saveVoice();
  }, 'audio/*,.m4a,.mp3,.aac,.wav,.webm,.ogg');
}
function saveVoice() {
  const file = take.file; if (!file) return;
  if (sheetStack.length && $('#voiceF')) return;            // already open
  const people = D().people.filter(p => p.kind !== 'group' && X().seen(p.id) && (p.kind === 'family' || p.id === take.who)).sort((a, b) => a.name.localeCompare(b.name));
  const url = URL.createObjectURL(file.blob);
  openSheet('Save the recording', () => `<audio controls src="${url}" style="width:100%"></audio>
    <form id="voiceF">${field({ k: 'person_id', label: "Who's talking", type: 'select', options: people.map(p => [p.id, p.name]), value: take.who || S.focus })}
    ${field({ k: 'trip_id', label: 'About which trip', type: 'select', options: tripOptions(), value: take.trip })}
    ${field({ k: 'note', label: 'What about (optional)', ph: 'The night the bus broke down' })}
    <div class="row" style="margin-top:16px"><button class="btn grow">Save</button><a class="btn ghost" href="${url}" download="recording-${S.today}.${file.ext}">Download</a><button type="button" class="btn danger" data-click="dropVoice">Throw away</button></div></form>`,
  body => body.querySelector('#voiceF').onsubmit = e => { e.preventDefault(); submit(async () => {
    const r = readForm(e.target); if (!r.trip_id) throw new Error('Pick the trip it belongs to. If it isn\'t in the app yet, make the trip first; the recording waits.');
    if (file.blob.size > voice.MAX_BYTES) throw new Error('That recording is over 50 MB, too big to store. Download it and cut it into parts.');
    const c = { id: newId(), trip_id: r.trip_id, person_id: r.person_id, seconds: file.seconds, note: r.note || null }; c.path = clipPath(Object.assign({ ext: file.ext }, c));
    toast('Saving the recording…'); await db.upload(c.path, file.blob);
    try { await save('clips', c); } catch (err) { await db.removeFile(c.path); throw err; }
    take = { on: false, trip: '', who: '', file: null }; voiceBar(); toast('Recording saved'); closeSheet(); refresh();
  }); });
}
function dropVoice() { if (!confirm("Throw this recording away? This can't be undone.")) return; take = { on: false, trip: '', who: '', file: null }; voiceBar(); closeSheet(); }

// ------------------------------------------------------------------ before they go, and who to interview
// Two or three quick questions while the person who told a trip is still in the room (interview.js picks them). Any of
// them can be left blank: it stays on that person's interview page until it's answered or marked "They don't know".
let asked = null; // { trip, fresh, teller, story, door, type, photos }
const canSkip = () => 'skip' in (D().trips[0] || {}), canTalk = () => 'talked' in (D().people[0] || {});
const guessDay = id => travelDays(X().legsByTrip.get(id) || []).filter(t => t.legs.length > 1 && t.hours >= 5).sort((a, b) => b.hours - a.hours)[0] || null;
const asksFor = id => tripAsks({ trip: X().trip[id], stories: D().stories.filter(s => s.trip_id === id).length, photos: D().photos.filter(p => p.trip_id === id).length, day: hasDoor() ? guessDay(id) : null });
function askTrip(id, fresh) {
  const who = tripPeople(id).filter(p => P0(p).kind !== 'group'), me = S.me && S.me.id;
  asked = { trip: id, fresh: !!fresh, teller: asked && who.includes(asked.teller) ? asked.teller : who.includes(S.focus) && S.focus !== me ? S.focus : who.includes(me) ? me : who[0] || me || '', story: '', door: '', type: '', photos: 0 };
  if (!asksFor(id).length) return fresh ? null : tripDetail(id);
  openSheet(() => asked && asked.fresh ? 'Before they go' : (X().trip[id] || {}).name || 'Trip', () => askHtml(), body => {
    const f = body.querySelector('#askF'); if (!f) return;
    ['story', 'door'].forEach(k => { const el = f.querySelector('#ask_' + k); if (el) el.oninput = () => { asked[k] = el.value; }; });
    f.onsubmit = e => { e.preventDefault(); submit(() => saveAsk()); };
  });
}
// redraw after a tap without losing the place on the page
function showAsk() { const c = $('#sheet .sheet-card'), y = c.scrollTop; showSheet(); c.scrollTop = y; }
function askHtml() {
  const t = asked && X().trip[asked.trip]; if (!t) return '<div class="empty">This trip was deleted.</div>';
  const all = asksFor(t.id), who = tripPeople(t.id).filter(p => P0(p).kind !== 'group'), day = guessDay(t.id), short = p => esc(String(p || '?').split(',')[0]);
  const shown = all.filter(k => k !== 'photo' && !(k === 'when' && asked.fresh)).slice(0, 3);
  const skip = k => canSkip() ? `<button type="button" class="ask-skip" data-click="askSkip" data-arg="${k}">Don't ask again</button>` : '';
  const head = (label, k, id) => `<div class="row between ask-q"><label ${id ? `for="${id}"` : ''}>${label}</label>${skip(k)}</div>`;
  const home = homeOn(isDate(t.start_date) ? t.start_date : S.today, asked.teller), Q = {
    story: () => `${head('What do you still tell people about it?', 'story', 'ask_story')}<textarea id="ask_story" rows="4" placeholder="In their words">${esc(asked.story)}</textarea>`,
    door: () => `${head(`How long did ${tdRoute(day)} take, door to door?`, 'door', 'ask_door')}<input id="ask_door" value="${esc(asked.door)}" placeholder="55 hours" autocomplete="off"><div class="tiny muted" style="margin-top:3px">The app's guess is about ${fmt(day.hours)} hours. What they remember replaces it.</div>`,
    type: () => `${head('What was the trip for?', 'type')}<div class="seg">${TRIP_TYPES.map(x => `<button type="button" class="${asked.type === x ? 'on' : ''}" aria-pressed="${asked.type === x}" data-click="askType" data-arg="${x}">${x}</button>`).join('')}</div>`,
    when: () => `${head('About when was it?', 'when')}<div class="small">${isDate(t.start_date) ? `Now it says ${niceDate(t.start_date)}, a rough guess.` : 'No date yet.'}${home ? ` Were they living in ${short(home)} then?` : ''}</div><button type="button" class="btn small ghost" style="margin-top:6px" data-click="editTrip" data-arg="${esc(t.id)}">Change the dates</button>`
  };
  return `<form id="askF" class="ask">
    ${who.length > 1 ? `<div class="ask-q"><label>Who's telling it?</label></div><div class="seg">${who.map(p => `<button type="button" class="${asked.teller === p ? 'on' : ''}" aria-pressed="${asked.teller === p}" data-click="askTeller" data-arg="${esc(p)}">${esc(P0(p).name)}</button>`).join('')}</div>` : ''}
    ${shown.map(k => Q[k]()).join('')}
    ${all.includes('photo') ? `${head('Got a photo from it?', 'photo')}<button type="button" class="btn small ghost" data-click="askPhoto">📷 Add photos</button>` : asked.photos ? `<div class="small muted" style="margin-top:16px">📷 ${asked.photos} photo${asked.photos === 1 ? '' : 's'} added</div>` : ''}
    <div class="row wrap" style="gap:8px;margin-top:20px"><button type="button" class="btn gold" data-click="askReplay">▶ Save and replay</button><button class="btn">Save</button></div>
    <p class="tiny muted" style="margin:10px 0 0">Leave anything blank. It waits under Logbook → People → Who to interview.</p></form>`;
}
async function askPhoto() {
  const a = asked; pickFiles(true, async files => { await uploadPhotos(files, { trip_id: a.trip, date: (X().trip[a.trip] || {}).start_date || null, people: [] }); a.photos += files.length; showAsk(); });
}
function skipAsk(k) {
  submit(async () => { const t = X().trip[asked.trip]; await save('trips', { id: t.id, name: t.name, skip: uniq((t.skip || []).concat(k)) }); if (asksFor(t.id).length) showAsk(); else { asked = null; closeSheet(); } });
}
async function saveAsk(replay) {
  const a = asked, t = X().trip[a.trip], me = S.me && S.me.id, p = X().person[a.teller]; let n = 0;
  if (Number.isNaN(readHours(a.door))) { $('#ask_door').focus(); throw new Error('Type the time like "55 hours" or "2 days".'); }
  if (a.door.trim()) { await saveDoor(guessDay(t.id), a.door); a.door = ''; n++; }
  if (a.type) { await save('trips', { id: t.id, name: t.name, trip_type: a.type }); a.type = ''; n++; }
  if (a.story.trim()) { await save('stories', { id: newId(), date: t.start_date || null, title: p ? `${p.name} on ${t.name}` : t.name, body: a.story.trim(), trip_id: t.id, place: t.place || null, people: p ? [p.id] : [], author: p ? p.id : me || null }); a.story = ''; n++; }
  if ((n || a.photos || a.fresh) && p && p.id !== me && canTalk() && mayPerson(p.id) && p.talked !== S.today) await save('people', { id: p.id, name: p.name, talked: S.today });
  asked = null; if (n) toast('Saved'); closeSheet(); refresh(); if (replay) playTrip(t.id);
}
// family old enough to ask, except whoever is signed in
const interviewees = () => D().people.filter(p => p.kind === 'family' && X().seen(p.id) && !(S.me && S.me.id === p.id) && !(isDate(p.birthday) && daysBetween(p.birthday, S.today) < 5 * 365.25))
  .map(p => ({ person: p, trips: person(p.id).trips, homes: homesLived(p.id), today: S.today }));
const askList = r => personAsks(r);
function interviewCard() {
  if (!isAdmin()) return '';
  const rows = interviewOrder(interviewees()); if (!rows.length) return '';
  const next = rows[0], first = askList(next)[0], left = rows.filter(r => !r.person.talked).length;
  return `<div class="card row between tap" data-click="interviews" style="gap:12px">${avatar(next.person, 44)}<div class="grow"><b>Who to interview</b><div class="small muted">Next: ${esc(next.person.name)}${first ? `. "${esc(first)}"` : ''}${canTalk() ? ` ${left ? `${left} of ${rows.length} not talked to yet.` : 'Everyone has been talked to.'}` : ''}</div></div><span class="icon">›</span></div>`;
}
const tripYears = ts => { const y = ts.map(t => t.start_date).filter(isDate).map(d => d.slice(0, 4)).sort(); return y.length ? (y[0] === y[y.length - 1] ? y[0] : `${y[0]} to ${y[y.length - 1]}`) : ''; };
function interviewsSheet() {
  openSheet('Who to interview', () => `<div class="card list">${interviewOrder(interviewees()).map(r => { const q = askList(r), y = tripYears(r.trips);
    return `<div class="item tap" data-click="interview" data-arg="${esc(r.person.id)}">${avatar(r.person, 40)}<div class="grow"><div class="t">${esc(r.person.name)}</div><div class="s">${r.trips.length ? `${r.trips.length} trip${r.trips.length === 1 ? '' : 's'}${y ? `, ${y}` : ''}` : 'No trips yet'}${q[0] ? ` · ${esc(q[0])}` : ''}</div></div>${canTalk() ? `<span class="chip ${r.person.talked ? 'gray' : 'warn'}">${r.person.talked ? 'Talked ' + niceDate(r.person.talked) : 'Not yet'}</span>` : ''}<span class="icon">›</span></div>`; }).join('')}</div>
    <p class="tiny muted">People you haven't talked to come first, then whoever has the longest stretch with no trips.</p>`);
}
function interviewSheet(id) {
  openSheet(() => `Interview ${P0(id).name}`, () => {
    const p = X().person[id], r = interviewees().find(x => x.person.id === id) || { person: p, trips: person(id).trips, homes: homesLived(id), today: S.today }, q = askList(r);
    const NAMES = { story: 'a story', door: 'door-to-door time', type: 'what it was for', when: 'when it was', photo: 'a photo' };
    // day hikes would bury the real trips, and the longest trips have the most to tell
    const open = r.trips.filter(t => !(isDate(t.start_date) && t.start_date > S.today) && (tripDays(t) || 2) > 1).map(t => ({ t, k: asksFor(t.id) })).filter(x => x.k.length).sort((a, b) => b.k.length - a.k.length || (tripDays(b.t) || 0) - (tripDays(a.t) || 0));
    const row = ({ t, k }) => `<div class="item tap" data-click="askTrip" data-arg="${esc(t.id)}"><div class="grow"><div class="t">${esc(t.name)}</div><div class="s">${isDate(t.start_date) ? t.start_date.slice(0, 4) + ' · ' : ''}missing ${esc(k.map(x => NAMES[x]).join(', '))}</div></div><span class="icon">›</span></div>`;
    return `<div class="row wrap" style="gap:8px"><button class="btn gold" data-click="tripTable" data-arg="${esc(id)}">🗂 Trip table</button>${hasVoice() ? `<button class="btn ghost" data-click="newVoice" data-arg="|${esc(id)}">🎙 Record</button>` : ''}${canTalk() ? `<button class="btn ghost" data-click="talkedTo" data-arg="${esc(id)}">${p.talked === S.today ? '✓ Talked today' : 'Mark as talked today'}</button>` : ''}<button class="btn ghost" data-click="person" data-arg="${esc(id)}">Their page</button></div>
      ${canTalk() && p.talked && p.talked !== S.today ? `<p class="small muted" style="margin:8px 0 0">Last talked ${niceDate(p.talked)}.</p>` : ''}
      ${q.length ? `<div class="section"><h3>Ask ${esc(p.name)}</h3></div><div class="card"><ul class="ask-list">${q.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${open.length ? `<div class="section"><h3>About trips already here</h3><span class="kicker">${open.length}</span></div><div class="card list">${open.slice(0, 6).map(row).join('')}</div>${open.length > 6 ? `<details class="card"><summary>${open.length - 6} more</summary><div class="list">${open.slice(6).map(row).join('')}</div></details>` : ''}` : ''}`;
  });
}
async function confirmDel(table, id, what, cleanup) {
  if (!confirm(`Delete ${what}? This can't be undone.`)) return;
  await submit(async () => { if (cleanup) await cleanup(); await remove(table, id); toast('Deleted'); closeSheet(); refresh(); });
}
const ACTIONS = {
  tripTable: a => tripTable(null, a), tableTrip: a => tripTable(a), interviews: () => interviewsSheet(), interview: a => interviewSheet(a), askTrip: a => askTrip(a), askTeller: a => { asked.teller = a; showAsk(); }, askType: a => { asked.type = asked.type === a ? '' : a; showAsk(); }, askSkip: a => skipAsk(a), askPhoto: () => askPhoto(), askReplay: () => submit(() => saveAsk(true)),
  talkedTo: a => submit(async () => { const p = P0(a), on = p.talked === S.today; await save('people', { id: p.id, name: p.name, talked: on ? null : S.today }); toast(on ? 'Unmarked' : `Marked: talked to ${p.name} today`); refresh(); }),
  newVoice: a => newVoice(a), startVoice: () => startVoice(), stopVoice: () => { if (voice.live) voice.live.stop(); }, saveVoice: () => saveVoice(), dropVoice: () => dropVoice(), pickVoice: () => pickVoice(), playClip: a => playClip(a).catch(err => toast(err.message, true)),
  deleteClip: a => { const c = D().clips.find(x => x.id === a); confirmDel('clips', a, 'this recording', async () => { stopClip(); await db.removeFile(c.path); }); },
  places: () => placesSheet(), peopleSheet: () => peopleSheet(),
  mergePlace: a => submit(async () => { const v = $('#mergeTo').value.trim(); if (!v) throw new Error('Type the right place.'); const to = await placeFor(v); if (!to) return; const n = placeUses(a); await mergePlace(a, to); toast(`Moved ${n} thing${n === 1 ? '' : 's'} to ${to}`); closeSheet(); refresh(); }),
  deletePlace: a => { if (placeUses(a)) return toast('Something still uses this place.', true); confirmDel('places', a, a); },
  saveSides: () => submit(async () => { const f = readForm($('#sidesF')); await save('app_settings', { key: 'side_names', value: JSON.stringify({ 1: f.s1 || 'Side 1', 2: f.s2 || 'Side 2' }) }); toast('Saved'); refresh(); }),
  go: a => { closeAll(); go(a); }, pickWho, whoSide: a => setSide(a), focus: a => { S.focus = a; closeAll(); go(UI.page); toast(`Viewing ${P0(a).name}'s travels`); },
  trip: a => tripDetail(a), place: a => placeDetail(a), country: a => countryDetail(a), photo: a => photoViewer(a), person: a => personDetail(a), story: a => storyDetail(a),
  more: () => moreSheet(), fixSheet: () => fixSheet(), backupSheet: () => backupSheet(), accountSheet: () => accountSheet(), packingSheet: () => packingSheet(), addMenu: () => addMenu(), photoFolder: () => photoFolder(), imHere: () => { closeAll(); imHere(); },
  travelDay: a => travelDaySheet(a), tdLeg: a => tdLeg(a), insStop: a => insStop(a), tdDelete: a => tdDelete(a), tripRide: a => tripRide(a),
  newTrip: () => tripForm(), editTrip: a => tripForm(a), newLeg: a => legForm({ trip: a }), editLeg: a => legForm({ id: a }),
  dayByDay: a => { UI.dayScroll = null; dayByDay(a); },
  slideDates: a => { UI.slideScroll = null; slideDates(a); }, deleteStop: a => deleteStop(a), slideNight: a => dayNight(a),
  dayPhotos: a => { const [id, d] = a.split('|'), place = dayPlace(id, d), st = nightStay(id, d); UI.dayScroll = { id, y: $('#sheet .sheet-card').scrollTop };
    pickFiles(true, files => uploadPhotos(files, { trip_id: id, date: d, place, stay_id: st && st.trip_id === id && st.place === place ? st.id : null, people: [] }).then(() => { refresh(); dayByDay(id); })); },
  nextStop: a => nextStop(a), backHome: a => travelBack(a), travelOut: a => travelOut(a),
  joinLeg: a => { const [, lid, ...rest] = a.split('|'), l = D().legs.find(x => x.id === lid); if (l) submit(async () => { await save('legs', { id: l.id, trip_id: l.trip_id, mode: l.mode, from_place: rest.join('|') }); toast('Joined'); refresh(); }); },
  fillGap: a => { const [id, from, to, d] = a.split('|'); nextStop(id, { from, to, date: d || null, nights: 0, title: 'Fill the gap' }); },
  moveLeg: a => submit(() => moveLeg(a)), dayLeg: a => dayLeg(a), dayNight: a => dayNight(a), dayExtend: a => dayExtend(a),
  newStay: a => stayForm({ trip: a }), editStay: a => stayForm({ id: a }), newStory: a => storyForm({ trip: a }), editStory: a => storyForm({ id: a }),
  ownTown: a => submit(async () => { if (await ownTown(a)) refresh(); }), useOneTown: a => submit(async () => { const [x, y] = JSON.parse(a); if (await useOneTown(x, y)) refresh(); }),
  storyAtPlace: a => storyForm({ prefill: { place: a } }), newPlace: () => placeForm(), mapPick: (a, el) => mapPick(a, el), editPlace: a => placeForm({ id: a }),
  newPerson: () => personForm(), newGroup: () => personForm(null, 'group'), editPerson: a => personForm(a),
  addMember: () => submit(async () => {
    const inp = $('#newMemberName'), name = inp.value.trim(); if (!name) return;
    let p = D().people.find(x => x.name.toLowerCase() === name.toLowerCase() && x.kind !== 'group');
    if (!p) p = await save('people', { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '-' + newId().slice(0, 3), name, kind: 'person' });
    const cb = $(`#memberPick input[value="${CSS.escape(p.id)}"]`);
    if (cb) cb.checked = true; else $('#memberPick').insertAdjacentHTML('beforeend', `<label>${avatar(p, 24)}<input type="checkbox" name="members" value="${esc(p.id)}" checked>${esc(p.name)}</label>`);
    inp.value = '';
  }), addPickPerson: () => submit(addPickPerson), newHome: a => homeForm(a || S.focus), editHome: a => homeForm(null, a), copyHomes: a => copyHomesForm(a),
  addPhotos: a => pickFiles(true, files => uploadPhotos(files, { trip_id: a || (F().current && mayTrip(F().current.id) ? F().current.id : null), people: [] }).then(refresh)),
  photosAtPlace: a => pickFiles(true, files => uploadPhotos(files, { place: a }).then(refresh)),
  facePhoto: a => pickFiles(false, async files => { const blob = await shrink(files[0], 400), path = await db.upload(`faces/${a}-${Date.now()}.jpg`, blob); await save('people', Object.assign({}, X().person[a], { photo: path })); toast('Looking good'); refresh(); }),
  mapTrip: a => { closeAll(); mapOpts.photos = false; resetWho(); if (!wasOn(X().trip[a], S.focus) && tripWho(a).length) who = new Set([tripWho(a)[0]]); mapOpts.trip = a; mapOpts.year = 'All'; go('map'); setTimeout(() => drawMap(true), 120); },
  replayMenu: () => { if (sheetStack.length) closeAll(); replayMenu(); }, pickShow: () => pickShow(), showAll: () => showAll(), clearShow: () => clearShow(), playShow: () => playShow(),
  onDate: () => { closeAll(); startOnDate(); }, replayWho: () => { closeAll(); replayWho(); },
  replay: () => { closeAll(); startReplay(); }, lifeReplay: () => { closeAll(); lifeReplay(); }, whereWasI: () => { closeAll(); startWhereWasI(); }, flyover: a => playTrip(a), playNow: a => { closeAll(); flyover(a); }, fixCheck: a => fixCheck(a), wrapped: a => wrapped(a || S.today.slice(0, 4)),
  deleteTrip: a => { if ((X().legsByTrip.get(a) || []).length || (X().staysByTrip.get(a) || []).length) return toast('Delete or move its flights, drives and stays first.', true); confirmDel('trips', a, 'this trip').then(() => closeAll()); },
  mountains: () => mountainsSheet(), newSummit: a => summitForm({ trip: a }), editSummit: a => summitForm({ id: a }), newSummitPeak: a => summitForm({ prefill: { peak: a } }),
  wantSummit: a => summitForm({ prefill: { peak: a, status: 'Want to climb', date: null } }),
  planHike: () => tripForm(null, { trip_type: 'Hike' }), deleteSummit: a => confirmDel('summits', a, 'this summit'),
  placeSpots: () => submit(placeSpots),
  deleteLeg: a => confirmDel('legs', a, 'this flight or drive'), deleteStay: a => confirmDel('stays', a, 'this stay'), deleteStory: a => confirmDel('stories', a, 'this story'),
  deletePhoto: a => { const p = D().photos.find(x => x.id === a); confirmDel('photos', a, 'this photo', () => db.removeFile(p.path)); },
  deletePerson: a => confirmDel('people', a, 'this person'), deleteHome: a => submit(async () => { await remove('homes', a); closeSheet(); refresh(); }),
  deletePack: a => submit(async () => { await remove('packing', a); refresh(); }), deleteWish: a => submit(async () => { await remove('wishes', a); refresh(); }),
  importLegacy: () => pickFiles(true, importLegacy),
  newPackItem: () => openSheet('Packing item', `<form id="pkF">${field({ k: 'item', label: 'Item' })}${field({ k: 'trip_type', label: 'For', type: 'select', options: [['Any', 'Every trip']].concat(TRIP_TYPES.map(t => [t, t])) })}${field({ k: 'category', label: 'Category', type: 'select', options: ['Documents', 'Clothes', 'Toiletries', 'Tech', 'Other'] })}<button class="btn" style="width:100%;margin-top:16px">Add</button></form>`,
    b => b.querySelector('#pkF').onsubmit = e => { e.preventDefault(); submit(async () => { const r = readForm(e.target); if (!r.item) return; r.id = newId(); await save('packing', r); closeSheet(); refresh(); }); }),
  addWish: () => openSheet('Bucket list', `<form id="wishF">${field({ k: 'country', label: 'Country', type: 'select', options: D().countries.map(c => c.country).sort() })}<button class="btn" style="width:100%;margin-top:16px">Add as "Want to go"</button></form>`,
    b => b.querySelector('#wishF').onsubmit = e => { e.preventDefault(); submit(async () => { await save('wishes', { id: newId(), person_id: S.focus, country: e.target.country.value, status: 'Want to go' }); closeSheet(); refresh(); }); }),
  tripYear: a => { UI.tripYear = a; renderPage(); }, tripWho: a => { UI.tripWho = a; UI.tripYear = 'All'; renderPage(); }, tripType: a => { UI.tripType = a; renderPage(); }, storyPerson: a => { UI.storyPerson = a; renderPage(); },
  statsAll: () => { UI.statsAll = !(UI.statsAll || UI.statsYear !== 'All'); UI.statsYear = 'All'; renderPage(); window.scrollTo(0, 0); },
  statsYear: a => { UI.statsAll = true; UI.statsYear = a; renderPage(); window.scrollTo(0, 0); }, raceMetric: a => { UI.raceMetric = a; renderPage(); }, famMetric: a => { UI.famMetric = a; renderPage(); },
  // only fold the panel: redrawing the map here would wipe out a replay that's playing
  mapMode: a => { stopReplay(); mapOpts.photos = a === 'photos'; photoFitted = false; renderMap(); },
  mapPanel: (a, el) => { mapOpts.panelOpen = !mapOpts.panelOpen; $('#mapPanel').classList.toggle('min', !mapOpts.panelOpen); if (el) el.textContent = mapOpts.panelOpen ? '–' : '☰'; },
  scanPass: () => scanPass(),
  shareStays: a => submit(async () => { const st = sharedStays(a); await saveMany('stays', st.map(s => Object.assign({}, s, { people: uniq((s.people || []).concat(a)) }))); toast(`Added ${P0(a).name} to ${st.length} stays`); refresh(); }),
  addLegRow: () => $('#legRows').insertAdjacentHTML('beforeend', legRowHtml()), addStayRow: () => $('#stayRows').insertAdjacentHTML('beforeend', stayRowHtml()),
  removeRow: (a, el) => el.closest('.leg-row').remove(),
  addHop: (a, el) => el.closest('form').addHop(), removeHop: (a, el) => el.closest('form').removeHop(el),
  exportJson: () => { downloadBlob(new Blob([JSON.stringify(plainData(), null, 1)], { type: 'application/json' }), `miles-traveled-${S.today}.json`); setLastBackup(); refresh(); },
  exportPhotos: () => submit(exportPhotos),
  restoreBackup: () => pickFiles(false, files => submit(() => restoreBackup(files[0])), '.json,application/json'),
  setPassword: () => {
    const pw = prompt('New password (at least 6 characters):'); if (pw == null) return;
    if (pw.length < 6) { toast('Password needs at least 6 characters'); return; }
    if (prompt('Type it again to confirm:') !== pw) { toast("Passwords didn't match"); return; }
    submit(async () => { await db.setPassword(pw); toast('Password updated'); });
  },
  signOut: async () => { await db.signOut(); location.reload(); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-click]'); if (!el) return;
  e.preventDefault();
  if (el.dataset.fresh) { sheetStack.length = 0; showSheet(); }
  if (!may(el.dataset.click, el.dataset.arg)) return toast(NOT_YOURS, true);
  const fn = ACTIONS[el.dataset.click]; if (fn) fn(el.dataset.arg, el);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.group) tickGroup(el);
  if (el.dataset.change === 'side' && seesAll()) setSide(el.value);
  if (el.dataset.change === 'pack') submit(async () => {
    const ex = D().packing_checks.find(c => c.trip_id === el.dataset.trip && c.item_id === el.dataset.item);
    if (el.checked && !ex) await save('packing_checks', { id: newId(), trip_id: el.dataset.trip, item_id: el.dataset.item });
    if (!el.checked && ex) await remove('packing_checks', ex.id);
  });
  if (el.closest('#timelineCard') && el.tagName === 'SELECT') { $('#timelineCard').innerHTML = timeline(F(), el.value); }
});
document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => go(b.dataset.page === 'you' ? (['stats', 'people', 'stories'].includes(UI.youPage) ? UI.youPage : 'stats') : b.dataset.page));
$('#sheetClose').onclick = closeAll; $('#sheetBack').onclick = closeSheet;
// close when tapping the dark area outside the sheet, but only if the press also started there,
// so dragging to select text and letting go outside the sheet doesn't close it
let sheetDownOutside = false;
$('#sheet').addEventListener('pointerdown', e => { sheetDownOutside = e.target.id === 'sheet'; });
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet' && sheetDownOutside) closeAll(); sheetDownOutside = false; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#wrapped').classList.contains('hidden')) $('#wrapped').classList.add('hidden'); else closeSheet(); } });

boot();
