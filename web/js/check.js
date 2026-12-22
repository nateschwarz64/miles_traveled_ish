// Does a trip hang together? Finds the spots where a replay would jump: a flight or drive that starts somewhere
// other than where the last one ended, and nights logged in a different place from where the trip had got to.
// Nothing here changes data. The trip page, and the note before a replay, show what it finds.
import { S, orderLegs, legEnds, has } from './store.js';
import { isDate, addDays, hav } from './util.js';

// How far apart two spots can be, in miles, before the map visibly jumps. A town and its airport can be an hour or
// so apart and nobody logs that drive, and neither does the drive from town to a trailhead.
// A home can be saved as the big city it's near.
const NEAR = 15, NEAR_TRAILHEAD = 40, NEAR_AIRPORT = 90, NEAR_HOME = 40;
const reach = (...modes) => modes.includes('Flight') ? NEAR_AIRPORT : modes.includes('Hike') ? NEAR_TRAILHEAD : NEAR;
const parentOf = p => ((S.X.place[p] || {}).parent) || p;
const lands = l => isDate(l.end_date) && l.end_date > l.date ? l.end_date : l.date;
const sleepable = s => isDate(s.arrive) && isDate(s.leave) && s.arrive < s.leave;

// The same spot, near enough for the map not to jump
function close(nameA, llA, nameB, llB, miles) {
  if (nameA && nameB && parentOf(nameA) === parentOf(nameB)) return true;
  if (!llA || !llB) return true; // no pin to compare, so nothing to say
  return hav(llA, llB) <= miles;
}

// Every problem on a trip, in date order: { kind, date, from, to, who, ... }
//   break   the next leg starts at `to`, but the last one ended at `from`
//   night   the night of `date` is logged at `to`, but the trip had got to `from`
//   return  a day trip with no way back: you got to `from`, but slept at `to` and carried on from there
//   blank   `nights` nights from `date` with nothing logged at `from`, so the map goes back home for them
//   clash   this trip overlaps `trip`, so someone would be in two places at once
// By default it only follows family, whose travels the app keeps; friends who came along don't need every night.
export function checkTrip(id, who = p => p.kind === 'family') {
  const trip = S.X.trip[id]; if (!trip) return [];
  const all = orderLegs((S.X.legsByTrip.get(id) || []).filter(l => isDate(l.date)));
  const stays = (S.X.staysByTrip.get(id) || []).filter(sleepable).sort((a, b) => a.arrive < b.arrive ? -1 : 1);
  const people = [...new Set(all.concat(stays).flatMap(r => r.people || []))].filter(p => who(S.X.person[p] || {}));
  const found = new Map();
  const add = (p, x) => { const k = [x.kind, x.date, x.from, x.to].join('|'); if (!found.has(k)) found.set(k, Object.assign(x, { who: [] })); found.get(k).who.push(p); };
  // people split up and join again, so each person's own route is followed on its own
  people.forEach(p => {
    const legs = all.filter(l => has(l, p)), mine = stays.filter(s => has(s, p));
    legs.forEach((l, i) => {
      const next = legs[i + 1]; if (!next) return;
      const got = legEnds(l)[1], from = legEnds(next)[0], end = lands(l), near = reach(l.mode), moves = next.date <= end;
      const own = d => mine.find(s => s.arrive <= d && d < s.leave);
      // where the people they rode with slept, for when their own night is missing
      const shared = d => own(d) || stays.find(s => s.arrive <= d && d < s.leave && s.people.some(q => has(l, q)));
      const away = s => !s.in_transit && !close(l.to_place, got, s.place, S.X.ll[s.place], near);
      const slept = moves ? null : shared(end);
      let back = false;
      if (!close(l.to_place, got, next.from_place, from, reach(l.mode, next.mode))) {
        back = !!slept && away(slept) && close(slept.place, S.X.ll[slept.place], next.from_place, from, reach(next.mode));
        // back to where the day started, if that's where they slept
        const home = back && close(l.from_place, legEnds(l)[0], slept.place, S.X.ll[slept.place], near) ? l.from_place : next.from_place;
        add(p, back ? { kind: 'return', date: end, from: l.to_place, to: home, after: l, leg: next } : { kind: 'break', date: next.date, from: l.to_place, to: next.from_place, after: l, leg: next });
      }
      if (moves) return; // moving on the same day, so no night here
      if (!back && own(end) && away(own(end))) add(p, { kind: 'night', date: end, from: l.to_place, to: own(end).place, stay: own(end), after: l, leg: next });
      // nights with nothing logged; each run of them is its own note
      const atSea = l.mode === 'Boat' && mine.some(s => s.arrive > end && s.arrive < next.date);
      if (atSea || atHome(p, end, l.to_place, got, near)) return;
      for (let d = end, first = null, nights = 0; ; d = addDays(d, 1)) {
        if (d < next.date && !own(d)) { first = first || d; nights++; continue; }
        if (nights) add(p, { kind: 'blank', date: first, from: (shared(first) || {}).place || l.to_place, to: '', nights, after: l, leg: next });
        first = null; nights = 0;
        if (d >= next.date) break;
      }
    });
  });
  // on two trips at once
  people.forEach(p => {
    const me = span(id, p); if (!me) return;
    S.D.trips.forEach(t => { const o = t.id !== id && span(t.id, p); if (o && o[0] < me[1] && me[0] < o[1]) add(p, { kind: 'clash', date: o[0] > me[0] ? o[0] : me[0], from: trip.name, to: t.name, trip: t.id }); });
  });
  const rank = { return: 0, night: 1, break: 2, blank: 3, clash: 4 };
  return [...found.values()].sort((a, b) => a.date === b.date ? rank[a.kind] - rank[b.kind] : a.date < b.date ? -1 : 1);
}
// the first and last day someone was on a trip
function span(id, p) {
  const ds = (S.X.legsByTrip.get(id) || []).filter(l => has(l, p) && isDate(l.date)).flatMap(l => [l.date, lands(l)])
    .concat((S.X.staysByTrip.get(id) || []).filter(s => sleepable(s) && has(s, p)).flatMap(s => [s.arrive, s.leave])).sort();
  return ds.length ? [ds[0], ds[ds.length - 1]] : null;
}
// nothing needs logging for nights at your own home in the middle of a trip
function atHome(p, d, place, ll, miles) {
  const h = S.D.homes.filter(x => x.person_id === p && x.from_date <= d).sort((a, b) => a.from_date < b.from_date ? -1 : 1).pop();
  return h ? close(place, ll, h.place, S.X.ll[h.place], Math.max(miles, NEAR_HOME)) : false;
}
