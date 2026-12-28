// The trip table: a trip typed as rows, one per place. Each row is how they got there, the place, and the date they
// got there (blank when nobody remembers). The first row is where they set out from.
//   🏁 Start  Colorado Springs   Jun 9
//   🚗 Car    Denver airport     Jun 9
//   ✈️ Plane  London             Jun 10
//   ✈️ Plane  Colorado Springs   (blank)
// Blank dates are spread between the ones that are known and marked Estimated. Nights come from the dates: a place's
// nights run from the day they got there to the date on the next row. Nothing here touches the page or your data,
// so tests/ can check it on its own.
import { addDays, daysBetween, isDate } from './util.js';
import { readWhen } from './storytext.js';

export const HOWS = [['Car', '🚗', 'Car'], ['Flight', '✈️', 'Plane'], ['Boat', '⛴', 'Boat'], ['Train', '🚆', 'Train'], ['Bus', '🚌', 'Bus'], ['Hike', '🥾', 'Hike'], ['Overland', '🛻', 'Overland']];
// nights a stop gets when nothing says otherwise; with only one date for the whole trip, it's about ten days in all
export const GUESS_NIGHTS = 3, GUESS_TRIP = 10;
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = n => String(n).padStart(2, '0');
const real = d => isDate(d) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const WORSE = { Exact: 0, Estimated: 1, 'Rough guess': 2 };
export const worse = (a, b) => (WORSE[b] || 0) > (WORSE[a] || 0) ? b : a;

// one date box → { date, sure } or null. "Jun 12" and "6/12" take their year from the row above (`after`), and roll
// into the next year when that would go backward (a trip over New Year). "2004" or "June 2004" are rough.
export function readDay(text, after) {
  const t = String(text || '').trim().toLowerCase(); if (!t) return null;
  const yr = isDate(after) ? Number(after.slice(0, 4)) : null;
  const fit = (m, d) => { if (!yr) return null; let s = `${yr}-${pad(m)}-${pad(d)}`; if (!real(s)) return null; if (s < after) s = `${yr + 1}-${pad(m)}-${pad(d)}`; return real(s) ? { date: s, sure: 'Exact' } : null; };
  let m = t.match(/^(\d{1,2})\/(\d{1,2})$/); if (m) return fit(+m[1], +m[2]);
  if (!/\b(19|20)\d{2}\b/.test(t)) {
    const mon = MON.findIndex(x => new RegExp(`\\b${x}[a-z]*\\.?`).test(t)), day = (t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/) || [])[1];
    return mon >= 0 && day ? fit(mon + 1, +day) : null;
  }
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2})$/))) return readDay(`${m[1]}/${m[2]}/20${m[3]}`);
  const w = readWhen(t); return w ? { date: w.date, sure: w.sure } : null;
}

// Every row's date: the typed ones, and the blanks spread between them. `days` is one { date, sure } or null per row,
// row 0 being the start. Returns { rows: [{ date, sure, est }], back } where back is the first row whose typed date is
// before the one above it (null when they're in order), or { none: true } when no row has a date.
// Getting to a place takes a day of its own only after a stop: from the start, the first place is reached the same day,
// and so is the place after an airport (`quick[i]`: row i is only passed through unless its dates say otherwise).
// `over[i]`: the ride into row i got there that many days after its date (an overnight flight), so its nights start then.
export function fillDates(days, quick = [], over = []) {
  const n = days.length, known = days.map((d, i) => d && isDate(d.date) ? i : -1).filter(i => i >= 0);
  if (!known.length) return { none: true, rows: days.map(() => null) };
  for (let k = 1; k < known.length; k++) if (days[known[k]].date < days[known[k - 1]].date) return { back: known[k], rows: [] };
  const out = days.map(d => d && isDate(d.date) ? { date: d.date, sure: d.sure || 'Exact', est: false } : null);
  const w = i => i >= 2 && !quick[i - 1] ? 1 : 0;   // reaching row i takes nights at row i-1 (the start has none)
  const est = sure => ({ sure: worse('Estimated', sure), est: true }), got = i => addDays(out[i].date, over[i] || 0);
  // between two known dates: the days in between shared out over the stops there
  for (let k = 1; k < known.length; k++) {
    const a = known[k - 1], b = known[k]; if (b - a < 2) continue;
    let W = 0; for (let i = a + 1; i <= b; i++) W += w(i);
    const D = Math.max(0, daysBetween(got(a), out[b].date)), each = W ? Math.floor(D / W) : 0, sure = worse(out[a].sure, out[b].sure);
    let left = W ? D - each * W : 0, d = got(a);
    for (let i = a + 1; i < b; i++) { if (w(i)) { d = addDays(d, each + (left > 0 ? 1 : 0)); left--; } out[i] = { date: d, ...est(sure) }; d = got(i); }
  }
  // before the first known date: a few nights a stop, counted back
  const f = known[0];
  for (let i = f - 1; i >= 0; i--) out[i] = { date: addDays(out[i + 1].date, -w(i + 1) * GUESS_NIGHTS), ...est(out[f].sure) };
  // after the last: a few nights a stop, or about ten days in all when that was the only date
  const l = known[known.length - 1]; let W = 0; for (let i = l + 1; i < n; i++) W += w(i);
  const step = known.length === 1 && W ? Math.max(1, Math.round(GUESS_TRIP / W)) : GUESS_NIGHTS;
  for (let i = l + 1; i < n; i++) out[i] = { date: addDays(got(i - 1), w(i) * step), ...est(out[l].sure) };
  return { rows: out, back: null };
}

// The rows, with their places found and their dates filled, as flights/drives and nights.
// row: { how, place, code (airport), date, sure, over, transit } where over is the days a ride took that got there
// after the day it left (an overnight flight, a two-day drive; only from the trip as it was) and transit says the
// night was spent on the way (an in-transit night where it left from)
// A ride goes into every row whose place differs from the one above and that has a "how" (an old trip can have
// nights with no ride logged between them). Nights at a place run up to the next row's date; the last row has none.
export function planTrip(rows) {
  const legs = [], stays = [];
  for (let k = 1; k < rows.length; k++) {
    const p = rows[k - 1], x = rows[k], fly = x.how === 'Flight';
    let arrive = x.date;
    if (x.how && x.place !== p.place) {
      const leg = { k, mode: x.how, date: x.date, end_date: null, from: p.place, to: x.place, from_airport: fly && p.code || null, to_airport: fly && x.code || null, sure: x.sure };
      if (x.over > 0) {                             // an overnight ride: the night is spent on the way
        leg.end_date = arrive = addDays(x.date, x.over);
        if (x.transit !== false) stays.push({ k: k - 1, place: p.place, arrive: x.date, leave: arrive, in_transit: true, sure: x.sure });
      } else if (k === 1 && p.date < x.date) {      // they set out before the day they got to the first place
        leg.date = p.date; leg.end_date = x.date; leg.sure = worse(p.sure, x.sure);
      }
      legs.push(leg);
    }
    const nx = rows[k + 1];
    if (nx && nx.date > arrive) {
      const prev = stays[stays.length - 1];
      if (prev && !prev.in_transit && prev.place === x.place && prev.leave === arrive) { prev.leave = nx.date; prev.sure = worse(prev.sure, nx.sure); }
      else stays.push({ k, place: x.place, arrive, leave: nx.date, in_transit: false, sure: worse(x.sure, nx.sure) });
    }
  }
  // the order of rides on the same day
  const seq = {}; legs.forEach(l => { l.seq = seq[l.date] = (seq[l.date] || 0) + 1; });
  return { legs, stays };
}

// Editing a trip that's already there: which flight, drive or night each new one is, so it keeps its id (photos and
// stories hang on it), flight number, notes and who was on it. First the same ride (or the same place's nights);
// then one with a place changed (a typo fixed) at about the same time. What's left over is new, or gone.
// Returns, for each new item, the old one it is (or null).
export function matchOld(legs, stays, oldLegs, oldStays) {
  const gap = (a, b) => isDate(a) && isDate(b) ? Math.abs(daysBetween(a, b)) : 9999;
  const pick = (news, olds, tests, dateOf, oldDate) => {
    const used = new Set(), out = news.map(() => null);
    tests.forEach(ok => news.forEach((n, i) => {
      if (out[i]) return;
      const best = olds.filter(o => !used.has(o.id) && ok(n, o)).sort((a, b) => gap(dateOf(n), oldDate(a)) - gap(dateOf(n), oldDate(b)))[0];
      if (best) { used.add(best.id); out[i] = best; }
    }));
    return out;
  };
  const legOut = pick(legs, oldLegs, [
    (n, o) => n.mode === o.mode && n.from === o.from_place && n.to === o.to_place,
    (n, o) => n.mode === o.mode && (n.from === o.from_place || n.to === o.to_place) && gap(n.date, o.date) <= 3,
  ], n => n.date, o => o.date);
  const stayOut = pick(stays, oldStays, [
    (n, o) => n.place === o.place && (!n.in_transit || !!o.in_transit),   // a layover night stays one
    (n, o) => !n.in_transit && !o.in_transit && n.arrive === o.arrive,
  ], n => n.arrive, o => o.arrive);
  return { legs: legOut, stays: stayOut };
}
