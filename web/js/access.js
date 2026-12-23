// Who may change what. The database enforces these same rules (supabase/schema.sql, "Who sees and changes what");
// this copy only lets the app leave out buttons that wouldn't work.
//   Admins change everything. Everyone else changes their own household: its people and homes, and the trips someone
//   in it was on. A household is the smallest family group you're in.

/** @returns ids of everyone in `id`'s household, `id` included */
export function household(people, id, today) {
  const family = new Set(people.filter(p => p.kind === 'family').map(p => p.id));
  const groups = people.filter(g => g.kind === 'group' && (!g.started || g.started <= today))
    .map(g => ({ id: g.id, name: String(g.name), who: (g.members || []).filter(m => family.has(m)) })).filter(g => g.who.length >= 2)
    .sort((a, b) => a.who.length - b.who.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const smallest = p => (groups.find(g => g.who.includes(p)) || {}).id;
  const mine = family.has(id) ? smallest(id) : undefined;
  return mine ? [...family].filter(p => smallest(p) === mine) : [id];
}
/** Can someone in this household change a trip with these people on it? */
export const touches = (people, home) => (people || []).some(p => home.includes(p));
/** Is everyone on it from this household? Then they may delete the whole trip. */
export const onlyUs = (people, home) => !!(people || []).length && people.every(p => home.includes(p));
