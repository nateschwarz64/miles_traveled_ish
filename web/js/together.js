// Turning people on and off, on the map and in "Trips, with photos": which trips that leaves, and how to say it.

/** The trips to show. One person: theirs. Several: the ones all of them were on, or with `apart`, any of them.
 *  Nobody: every trip. `was(trip, personId)` says whether someone was on a trip. */
export function tripsFor(trips, ids, was, apart = false) {
  if (!ids.length) return trips.slice();
  return trips.filter(t => apart ? ids.some(id => was(t, id)) : ids.every(id => was(t, id)));
}
/** "Nathan", "Nathan and Bob", "Nathan, Bob and Jim", "Nathan, Bob and 3 more" */
export function nameList(names, most = 4) {
  if (names.length > most) return `${names.slice(0, most - 2).join(', ')} and ${names.length - most + 2} more`;
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** "12 trips", "1 trip together", "no trips together yet" */
export function countWords(n, people, apart = false) {
  const both = people > 1 && !apart ? ' together' : '';
  return n ? `${n.toLocaleString('en-US')} trip${n === 1 ? '' : 's'}${both}` : `no trips${both} yet`;
}
