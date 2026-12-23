// Reads a trip told as numbered stops, one per line, into places, nights and how they got there:
//   1. JFK, airport only / 2. Jakarta, 3 nights / 3. train to Bandung / 4. the mountains / 5. home
// Nothing here touches the page or your data, so tests/ can check it on its own.

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, 'a couple': 2, 'a couple of': 2, 'a few': 3, few: 3, several: 4 };
const COUNT = '(\\d{1,3}|a couple(?: of)?|a few|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|few|several)';
const TIME = new RegExp(`(?:for |about |around |maybe |like )*\\b${COUNT}[ -](night|day|week|month)s?\\b(?: there)?`, 'i');
const UNIT = { night: 1, day: 1, week: 7, month: 30 };
const HOW = [['Flight', /\b(flew|fly|flying|flight|plane)\b/i], ['Train', /\b(train|rail(?:road)?|subway|metro)\b/i], ['Bus', /\b(bus|coach|shuttle)\b/i], ['Boat', /\b(boat|ferry|ship|cruise[ds]?|sail(?:ed)?)\b/i],
  ['Hike', /\b(hiked?|walked?|backpacked|trekked)\b/i], ['Car', /\b(drove|drive|driving|car|rental|road ?trip|taxi|uber)\b/i]];
const AIRPORT_ONLY = /[(,;:–-]*\s*\b(?:but |we |were |was |it was |just |only |in )*(?:(?:just|only)\s+(?:were |was |been |stayed )?(?:in |at )?(?:the )?airport|(?:in |at )?(?:the )?airport[ -]only|only (?:a )?(?:layover|connection|stopover)|layover|lay-over|stopover|connection|connecting flight|changed planes|passed through the airport)\b\s*(?:only|there)?\)?/i;
const PASSED = /[(,;:–-]*\s*\b(?:just )?(?:passed through|drove through|passing through|day trip|didn'?t (?:stay|sleep)(?: there)?|same day)\b\)?/i;
const SAME_WAY = /\b(?:the )?same (?:way|route)\b|\breversed?\b.*\b(?:way|route)\b|\bback the way\b/i;
// words around the place: "then we took a train to", "and flew on to", "stayed in"
const LEAD = /^(?:(?:and|then|so|next|first|after that|from there|we|i|they|he|she|all|went|go|got|took|take|caught|rode|had|stayed|slept|spent|visited|arrived|landed|headed|came|continued|moved|traveled|travelled|flew|fly|drove|drive|hiked|walked|sailed|a|an|the)\s+)*?(?:(?:flight|plane|train|bus|boat|ferry|ship|car|taxi|cruise|shuttle|coach|rental car)\s+)?(?:back\s+)?(?:on\s+|over\s+|up\s+|down\s+)?(?:to|in|at|into|through|via|near)\s+/i;
const LEAD2 = /^(?:(?:and|then|so|next|first|after that|from there|we|i|they|visited|flew|drove|hiked|sailed|took|rode)\s+)+/i;
const TAIL = /[\s,;:–(-]*\b(?:by|on|in|with)\s+(?:a |the )?(?:car|train|bus|boat|ferry|plane|ship|taxi|foot|rental(?: car)?|shuttle)\)?\s*$/i;
const GENERIC = '(?:mountains?|beach(?:es)?|village|countryside|jungle|islands?|desert|lake|coast|camp(?:ground|site)?|hotel|resort|city|town|farm|ranch|church|school|friends?|family|house)';
const VAGUE = new RegExp(`^(?:[Tt]he|[Ss]ome|[Aa]n?|[Tt]his|[Tt]hat|[Ss]omewhere|[Aa]nother|[Oo]ur|[Tt]heir|[Hh]is|[Hh]er|[Mm]y) [a-z]|^${GENERIC}$`);

// the lines: numbered ones (also "1. X 2. Y" typed on one line), else one stop per line or per "then"
export function storyLines(text) {
  const t = String(text || '').replace(/\r/g, '');
  let lines = t.split('\n').flatMap(l => {
    const cuts = []; let want = null; const re = /(?:^|\s)(\d{1,2})\s?[.)]\s+/g; let m;
    while ((m = re.exec(l))) { const n = Number(m[1]); if (want === null ? n < 3 : n === want) { cuts.push(m.index); want = n + 1; } }
    return cuts.length > 1 ? cuts.map((c, i) => l.slice(i ? c : 0, cuts[i + 1])) : [l];
  }).map(l => l.trim()).filter(Boolean);
  if (lines.length === 1 && !/^\d{1,2}\s?[.)]/.test(lines[0])) lines = lines[0].split(/\s*(?:→|->|;|,?\s+(?:and\s+)?then\b)\s*/i);
  // "4 Medan" with the dot forgotten, when it's the number that comes next
  lines = lines.map((l, i) => { const m = l.match(/^(\d{1,2}),?\s+(?!nights?\b|days?\b|weeks?\b|months?\b)(?=\D)/i); return i && m && Number(m[1]) === i + 1 ? l.slice(m[0].length) : l; });
  return lines.map(l => l.replace(/^\s*(?:#?\d{1,2}\s?[.):-]\s*|[-•*]\s+)/, '').trim()).filter(Boolean);
}
// a story in sentences rather than a list: too long for one stop, and not numbered
export const isProse = text => { const t = String(text || '').trim(); return !/^\s*\d{1,2}\s?[.)]/m.test(t) && t.split('\n').some(l => l.trim().split(/\s+/).length > 14); };
// how long someone said, in nights: "3 nights", "a week", "a couple of days"
export function nightsIn(text) {
  const m = String(text || '').match(TIME); if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : WORDS[m[1].toLowerCase()] || 1;
  return { nights: n * UNIT[m[2].toLowerCase()], sure: /^\d|^(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve)$/i.test(m[1]) && /night/i.test(m[2]) };
}
// how it ended, when the story says so: they moved there, or it was one way. Otherwise '' (they went home).
export const endOf = text => /\bmov(?:ed|ing)\b[^\n]*\s*$/i.test(String(text || '').trim()) ? 'moved' : /\b(?:one[- ]way|didn'?t (?:come|go|fly|drive) (?:back|home)|never (?:came|went) (?:back|home))\b/i.test(text || '') ? 'oneway' : '';
function readLine(line) {
  let s = line.replace(/[,(]?\s*\b(?:one[- ]way|(?:and )?(?:they |we |i |he |she )?(?:didn'?t (?:come|go|fly|drive)|never (?:came|went)) (?:back|home))\b\)?/i, ' '), stop = { text: '', kind: 'stop', nights: null, sure: true, mode: null, vague: false };
  const cut = re => { const hit = re.test(s); if (hit) s = s.replace(re, ' '); return hit; };
  if (SAME_WAY.test(s)) return { ...stop, kind: 'same', mode: (HOW.find(([, re]) => re.test(s)) || [null])[0] };
  if (cut(AIRPORT_ONLY)) { stop.kind = 'layover'; stop.nights = 0; }
  else if (cut(PASSED)) stop.nights = 0;
  const time = nightsIn(s); if (time) { s = s.replace(TIME, ' '); if (stop.kind !== 'layover') Object.assign(stop, time); }
  if (/\bovernight\b/i.test(s)) { s = s.replace(/[,(]?\s*\bovernight\b\)?/i, ' '); if (stop.nights === null) stop.nights = 1; }
  stop.mode = (HOW.find(([, re]) => re.test(s)) || [null])[0];
  s = s.replace(/\s+/g, ' ').trim().replace(TAIL, '').replace(LEAD, '').replace(LEAD2, '').replace(/^[\s,;:.–(-]+|[\s,;:.–(-]+$/g, '').replace(/\(\s*\)/g, '').replace(/\s+,/g, ',').trim();
  if (/^(?:(?:back|flew|drove|came|went|got|returned)\s+)*home\b(?!\s*(?:of|town))/i.test(s)) return { ...stop, kind: 'home', nights: 0 };
  stop.text = s; stop.vague = VAGUE.test(s);
  return stop;
}
// The whole story: [{ text, kind: 'stop' | 'layover' | 'home', nights (null = not said), sure, mode (null = not said), vague, back }].
// "Same way back" goes through every stop before the last one in reverse, without staying, then home.
export function readStory(text) {
  const out = [];
  storyLines(text).map(readLine).forEach(s => {
    if (s.kind !== 'same') { if (s.kind === 'home' || s.text) out.push(s); return; }
    const there = out.filter(x => x.kind !== 'home'), how = there.map(x => x.mode);
    for (let i = there.length - 2; i >= 0; i--) out.push({ ...there[i], nights: 0, sure: true, mode: how[i + 1], back: true, kind: there[i].kind });
    if (there.length) out.push({ text: '', kind: 'home', nights: 0, sure: true, mode: how[0] || null, vague: false, back: true });
  });
  return out.filter((s, i) => !(s.kind === 'home' && i && out[i - 1].kind === 'home'));
}
// Nights nobody mentioned share what's left of the trip's length, at least one each. With no length given, a trip is 10 days.
export function fillNights(stops, total) {
  const open = stops.filter(s => s.kind === 'stop' && s.nights === null), said = stops.reduce((a, s) => a + (s.nights || 0), 0);
  const left = Math.max(open.length, (total || Math.max(10, said + open.length)) - said); let k = 0;
  return stops.map(s => { if (!open.includes(s)) return { ...s, nights: s.nights || 0, guess: !s.sure }; const n = Math.floor(left / open.length) + (k++ < left % open.length ? 1 : 0); return { ...s, nights: n, guess: true }; });
}
// "June 12 2004", "6/12/2004", "summer 2004", "2004" → the day it started and how sure that is; null when there's no year
export function readWhen(text) {
  const t = String(text || '').trim().toLowerCase(), pad = n => String(n).padStart(2, '0'), real = d => !isNaN(new Date(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  let m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/), d = m && `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if (!d && (m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) d = `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  if (d) return real(d) ? { date: d, sure: 'Exact', span: 0 } : null;
  const year = (t.match(/\b(19|20)\d{2}\b/) || [])[0]; if (!year) return null;
  const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].findIndex(x => new RegExp(`\\b${x}[a-z]*\\b`).test(t));
  if (mon >= 0) { const day = (t.replace(year, ' ').match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/) || [])[1]; d = `${year}-${pad(mon + 1)}-${pad(day || 1)}`; return real(d) ? { date: d, sure: day ? 'Exact' : 'Estimated', span: day ? 0 : 27 } : null; }
  const part = [['spring', '04-01'], ['summer', '06-15'], ['fall', '09-15'], ['autumn', '09-15'], ['christmas', '12-20'], ['winter', '01-10']].find(([w]) => t.includes(w));
  return part ? { date: `${year}-${part[1]}`, sure: 'Estimated', span: part[0] === 'christmas' ? 5 : 60 } : { date: `${year}-07-01`, sure: 'Rough guess', span: 180 };
}
// Enter in a numbered list starts the next number (and renumbers what's below); Enter on an empty number ends the list
export function enterInList(value, at) {
  const start = value.lastIndexOf('\n', at - 1) + 1, line = value.slice(start, at), m = line.match(/^(\s*)(\d{1,2})([.)])\s?(.*)$/); if (!m) return null;
  if (!m[4].trim() && !value.slice(at).split('\n')[0].trim()) return { value: value.slice(0, start) + value.slice(at), at: start };
  let n = Number(m[2]) + 1; const add = `\n${m[1]}${n}${m[3]} `;
  const rest = value.slice(at).split('\n').map((l, i) => { const r = i && l.match(/^(\s*)\d{1,2}([.)].*)$/); return r ? `${r[1]}${++n}${r[2]}` : l; }).join('\n');
  return { value: value.slice(0, at) + add + rest.replace(/^ +/, ''), at: at + add.length };
}
