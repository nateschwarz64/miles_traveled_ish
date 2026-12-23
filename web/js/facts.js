// Which facts about someone's travels are worth showing first. app.js works out the candidates; this picks a handful:
// the ones where they stand out in the family, plus one "first". No page code in here, so tests can load it.

// facts: [{ k, v, min, big, label, sub, first? }]. `v` is the number compared, and a fact below `min` isn't interesting.
// peers: one { k: v } for each other person in the family.
export function pickFacts(facts, peers = [], n = 5) {
  const ok = facts.filter(f => f && (f.first || f.v >= f.min)).map(f => {
    if (f.first) return { ...f, score: 0 };
    const others = peers.map(p => p[f.k] || 0), above = others.filter(v => v > f.v).length, tied = others.some(v => v === f.v);
    // where they rank in the family counts most, then how far past "interesting" the number is
    return { ...f, top: others.length >= 3 && !above && !tied, score: (others.length ? 1 - above / others.length : .5) + Math.min(1, Math.log2(f.v / f.min) / 4) * .5 };
  });
  const first = ok.find(f => f.first), rest = ok.filter(f => !f.first).sort((a, b) => b.score - a.score).slice(0, first ? n - 1 : n);
  return first ? rest.concat(first) : rest;
}

// "at age 6", or nothing when the birthday isn't known
export function ageOn(birthday, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birthday || '')) || !(date >= birthday)) return null;
  return Number(date.slice(0, 4)) - Number(birthday.slice(0, 4)) - (date.slice(5) < birthday.slice(5) ? 1 : 0);
}
