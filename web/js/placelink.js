// Places that come from somewhere else: a Google Maps link or copied coordinates, and the as-you-type map search.
// Nothing here touches the page or your data, so tests/ can check it on its own.

const dms = (d, m, s, h) => (+d + (+m || 0) / 60 + (+s || 0) / 3600) * (/[SW]/i.test(h) ? -1 : 1);
const okLL = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? [+lat, +lon] : null;

// "39.6403, -106.3742" or 39°38'25.1"N 106°22'27.0"W, the two ways Google Maps copies a spot
export function parseCoords(text) {
  const t = String(text || '').trim();
  let m = t.match(/^\(?\s*(-?\d{1,2}\.\d{2,})\s*[, ]\s*(-?\d{1,3}\.\d{2,})\s*\)?$/);
  if (m) return okLL(+m[1], +m[2]);
  m = t.match(/^(\d{1,2})°\s*(?:(\d{1,2})['′]\s*)?(?:([\d.]+)["″]\s*)?([NS])[, ]*(\d{1,3})°\s*(?:(\d{1,2})['′]\s*)?(?:([\d.]+)["″]\s*)?([EW])$/i);
  return m ? okLL(dms(m[1], m[2], m[3], m[4]), dms(m[5], m[6], m[7], m[8])) : null;
}

// What someone pasted: null when it's just a name. Otherwise { ll, name } (either can be missing), or
// { route: true } for directions, or { short: true, name } for a share link, which only Google can open.
export function parseMapsLink(text) {
  const t = String(text || '').trim(), spot = parseCoords(t);
  if (spot) return { ll: spot, name: '' };
  const at = t.search(/(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.|maps\.)?google\.[a-z.]{2,6}\/maps|maps\.google\.[a-z.]{2,6})/i);
  if (at < 0) return null;
  // a phone shares "Name of the place" and then the link
  const said = t.slice(0, at).trim().split('\n')[0].trim(), raw = t.slice(at).split(/\s/)[0];
  if (/goo\.gl/i.test(raw)) return { short: true, name: said };
  let u; try { u = new URL(/^https?:/i.test(raw) ? raw : 'https://' + raw); } catch (e) { return { ll: null, name: said }; }
  const plain = s => { try { s = decodeURIComponent(s); } catch (e) {} return s.replace(/\+/g, ' ').trim(); };
  if (/\/dir(\/|$)/.test(u.pathname)) return { route: true };
  const part = (u.pathname.match(/\/(?:place|search)\/([^/@][^/]*)/) || [])[1], param = ['q', 'query', 'll', 'center'].map(k => u.searchParams.get(k)).find(Boolean);
  let name = part ? plain(part) : (param || '').trim();
  const named = parseCoords(name); if (named) name = '';
  // the pin itself is in the data (!3d…!4d…, the last pair is the place that's open); @… is only the middle of the screen
  const pins = [...plain(u.pathname).matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)/g)], pin = pins[pins.length - 1], mid = u.pathname.match(/@(-?[\d.]+),(-?[\d.]+)/);
  const ll = pin ? okLL(+pin[1], +pin[2]) : named || parseCoords(u.searchParams.get('ll')) || (mid ? okLL(+mid[1], +mid[2]) : null);
  return { ll, name: name || said };
}

// A search result from Photon (OpenStreetMap's as-you-type search) in the same shape as the map lookup's results
const TOWNS = ['city', 'town', 'village', 'hamlet', 'suburb', 'municipality'];
export function photonHit(f) {
  const p = f.properties || {}, [lon, lat] = (f.geometry || {}).coordinates || [];
  if (!isFinite(lat) || !isFinite(lon) || !(p.name || p.street)) return null;
  const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
  const type = p.osm_key === 'place' && TOWNS.includes(p.osm_value) ? p.osm_value : ['city', 'state', 'country'].includes(p.type) ? p.type : p.osm_value || p.type;
  const town = TOWNS.includes(type), city = p.city || (town ? name : '');
  const label = [name, p.name && p.street, p.city, p.county, p.state, p.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ');
  return { name, lat, lon, addresstype: type, display_name: label, address: { city, county: p.county, state: p.state || (type === 'state' ? name : ''), country: p.country || (type === 'country' ? name : '') } };
}
export const photonUrl = (q, near) => `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=10&lang=en${near ? `&lat=${near[0].toFixed(2)}&lon=${near[1].toFixed(2)}&zoom=6` : ''}`;
// The stops of a pasted Google Maps directions link, in order; null when it isn't one
export function directionStops(text) {
  const t = String(text || '').trim(); if (!/^https?:\/\/(www\.|maps\.)?google\.[a-z.]{2,6}\/maps\/dir\/\S+$/i.test(t)) return null;
  const path = new URL(t).pathname.split('/dir/')[1].split('/').map(s => { try { return decodeURIComponent(s).replace(/\+/g, ' ').trim(); } catch (e) { return s; } });
  const end = path.findIndex(s => /^@|^data=/.test(s)), stops = (end < 0 ? path : path.slice(0, end)).filter(Boolean);
  return stops.length > 1 ? stops : null;
}

// Is a map search hit really the place someone typed? The search forgives a lot: "Dever airport" once came back as
// "Devereux Advanced Behavioral Health Cares School" in Massachusetts. A hit fits only when one of the typed words
// (not "airport", "the" and the like) is in its name or town, spelled the same or one slip off ("Dever" for "Denver").
const FILLER = new Set(['the', 'a', 'an', 'of', 'in', 'at', 'to', 'near', 'airport', 'airports', 'international', 'intl', 'regional', 'municipal', 'airfield', 'aerodrome']);
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const placeWords = s => fold(s).split(/[^a-z0-9]+/).filter(w => w.length > 1);
export const keyWords = s => placeWords(s).filter(w => !FILLER.has(w));
// how many letters to change to get from one word to the other, stopping early once it's past max
export function slips(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); low = Math.min(low, row[j]); }
    if (low > max) return max + 1; prev = row;
  }
  return prev[b.length];
}
// the same word, or a slip of the finger: one letter off in a word of 4 or more, two in a word of 8 or more
export const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && slips(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1));
export function nameFits(typed, ...names) {
  const want = keyWords(typed); if (!want.length) return true;
  const have = placeWords(names.filter(Boolean).join(' '));
  return want.some(w => have.some(h => sameWord(w, h)));
}
// "Dever airport", "denver intl", "Cancun": the airports whose town or name has every typed word (one slip allowed),
// those spelled exactly first. Many towns share a name, so the caller picks among them by distance.
export function airportsNamed(typed, airports) {
  const want = keyWords(typed); if (!want.length) return [];
  const out = [];
  for (const a of airports || []) {
    if (!a || !a.code || !a.name || a.name === a.code) continue;
    const have = placeWords(`${a.name} ${String(a.place || '').split(',')[0]}`); let exact = 0, ok = true;
    for (const w of want) { if (have.includes(w)) exact++; else if (!have.some(h => sameWord(w, h))) { ok = false; break; } }
    if (ok) out.push({ a, exact: exact === want.length });
  }
  return out.some(x => x.exact) ? out.filter(x => x.exact).map(x => x.a) : out.map(x => x.a);
}
