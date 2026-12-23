// What's still worth asking: about one trip while the person who told it is in the room ("Before they go"), and
// about a person's travels as a whole (the interview list). Everything is worked out from what's already saved, so a
// question goes away by itself once it's answered. No page code in here, so tests can load it.
const yr = d => Number(String(d).slice(0, 4)), dated = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

// The questions left on one trip, most useful first. `day` is its longest travel day still going by the app's guess.
export function tripAsks({ trip, stories = 0, photos = 0, day = null }) {
  const skip = trip.skip || [], out = [];
  if (!stories) out.push('story');
  if (day && day.legs.length > 1 && !day.told) out.push('door');
  if (!trip.trip_type) out.push('type');
  if (trip.date_confidence === 'Rough guess' || !dated(trip.start_date)) out.push('when');
  if (!photos) out.push('photo');
  return out.filter(k => !skip.includes(k));
}

// Years with no trips in someone's life: before the first one, between two, and since the last. Shorter stretches than
// `min` years are normal and stay out. Nobody is asked about before they were 5.
export function quietYears({ birthday, trips, today, min = 4 }) {
  const years = [...new Set(trips.filter(t => dated(t.start_date) && t.start_date <= today).flatMap(t => [yr(t.start_date), yr(dated(t.end_date) ? t.end_date : t.start_date)]))].sort((a, b) => a - b);
  if (!years.length) return [];
  const out = [], add = (kind, from, to) => { if (to - from >= min) out.push({ kind, from, to, years: to - from }); };
  if (dated(birthday)) add('before', yr(birthday) + 5, years[0]);
  years.slice(1).forEach((y, i) => add('between', years[i], y));
  add('since', years[years.length - 1], yr(today));
  return out.sort((a, b) => b.years - a.years);
}

// Questions for a person that aren't about one trip. `homes` is oldest first; a move inside a quiet stretch makes a
// better hook than a year ("after you moved to Fort Collins").
export function personAsks({ person, trips, homes = [], today }) {
  const out = [];
  if (!trips.length) out.push('Which family trips were you on?');
  quietYears({ birthday: person.birthday, trips, today }).slice(0, 3).forEach(q => {
    const move = homes.slice(1).find(h => dated(h.from_date) && yr(h.from_date) > q.from && yr(h.from_date) < q.to), hook = move ? ` You moved to ${String(move.place).split(',').slice(0, 2).join(',')} in ${yr(move.from_date)}.` : '';
    out.push((q.kind === 'before' ? `Any trips as a kid, before ${q.to}?` : q.kind === 'since' ? `Where have you been since ${q.from}?` : `Any trips between ${q.from} and ${q.to}?`) + hook);
  });
  if (trips.length < 3) out.push("What's the farthest from home you've ever been?");
  if (!homes.length) out.push('Where did you live growing up, and where since then?');
  if (!dated(person.birthday)) out.push("When's your birthday?");
  return out;
}

// Who to sit down with next: people not talked to yet first, then whoever has the longest quiet stretch.
export function interviewOrder(rows) {
  const score = r => (r.person.talked ? 0 : 1000) + (r.trips.length ? 0 : 15) + (quietYears({ birthday: r.person.birthday, trips: r.trips, today: r.today })[0] || { years: 0 }).years;
  return rows.slice().sort((a, b) => score(b) - score(a) || String(a.person.talked || '').localeCompare(String(b.person.talked || '')) || a.person.name.localeCompare(b.person.name));
}

// "55", "55 hours", "2 days 4 hours", "9:30" or "about 9 and a half hours" as a number of hours
export function readHours(t) {
  const s = String(t || '').toLowerCase().replace(/ and a half/g, '.5').trim(); if (!s) return null;
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(s); if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  const n = re => { const m = re.exec(s); return m ? Number(m[1]) : 0; };
  const d = n(/(\d+(?:\.\d+)?)\s*(?:days?|d)\b/), h = n(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?![a-z])/), m = n(/(\d+)\s*(?:minutes?|mins?|m)\b/);
  const v = d * 24 + h + m / 60 || (/^\D*\d+(?:\.\d+)?\D*$/.test(s) ? Number(/\d+(?:\.\d+)?/.exec(s)[0]) : NaN);
  return v > 0 && v <= 400 ? Math.round(v * 100) / 100 : NaN;
}
