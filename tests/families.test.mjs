// Tests for families that change over time: who counts as a family on a date, where someone lived, and the moments a
// replay stops for. Everyone here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = { TRAVEL_LOCAL: {} };
const store = await import('../web/js/store.js'), { S, whoGroups, familyOn, homesLived, hereBy, familyMoments, person } = store;

const kin = (id, o = {}) => ({ id, name: id, kind: 'family', ...o }), group = (id, members, started) => ({ id, name: id, kind: 'group', members, started });
function setup(o = {}) {
  S.D = { people: [kin('mom'), kin('dad'), kin('ann', { birthday: '1995-01-10' }), kin('ben', { birthday: '1997-01-10' }), kin('sue', { birthday: '1996-01-10' }), kin('kim', { birthday: '1998-01-10' }), kin('baby', { birthday: '2021-03-01' }), kin('tot'),
      group('Big 4', ['mom', 'dad', 'ann', 'ben']), group('Ann & Sue', ['ann', 'sue', 'baby', 'tot'].slice(0, o.tot ? 4 : 3), '2020-06-01'), group('Ben & Kim', ['ben', 'kim'], '2022-06-01')],
    homes: [{ id: 1, person_id: 'ann', place: 'Denver', from_date: '1990-01-01' }, { id: 2, person_id: 'ann', place: 'Boise', from_date: '2023-01-01' }, ...(o.homes || [])],
    countries: [{ country: 'United States' }], places: [{ place: 'Denver', country: 'United States' }, { place: 'Boise', country: 'United States' }], airports: [], trips: [], legs: o.legs || [], stays: [], stories: [], photos: [], documents: [], wishes: [], packing: [], packing_checks: [], layers: [], pins: [], summits: [], app_settings: [] };
  S.today = '2024-01-01'; store.derive();
}
const names = (who, d) => { const w = whoGroups(who, d); return [w.groups.map(g => g.id).join('+'), w.rest.join('+'), w.whole]; };

test('before the wedding a couple is two people, after it they are a family', () => {
  setup(); assert.deepEqual(names(['ann', 'sue'], '2020-05-31'), ['', 'ann+sue', '']); assert.deepEqual(names(['ann', 'sue'], '2020-06-01'), ['Ann & Sue', '', '']);
});
test('once the baby is born, the family needs the baby', () => {
  setup(); assert.deepEqual(names(['ann', 'sue'], '2021-03-02'), ['', 'ann+sue', '']); assert.deepEqual(names(['ann', 'sue', 'baby'], '2021-03-02'), ['Ann & Sue', '', '']);
});
test('people belong to the family they grew up in until they start their own', () => {
  setup(); assert.equal(familyOn('ann', '2010-01-01').id, 'Big 4'); assert.equal(familyOn('ann', '2021-01-01').id, 'Ann & Sue'); assert.equal(familyOn('ben', '2021-01-01').id, 'Big 4'); assert.equal(familyOn('sue', '2010-01-01'), null);
});
test('everyone together is the whole family; one couple short is not', () => {
  setup(); const big = ['mom', 'dad', 'ann', 'ben'];
  assert.deepEqual(names(big.concat('sue', 'baby', 'kim'), '2023-01-01'), ['Big 4', '', 'Big 4']);
  assert.deepEqual(names(big.concat('sue', 'baby'), '2023-01-01'), ['Big 4+Ann & Sue', '', '']);
  assert.deepEqual(names(big, '2023-01-01'), ['Big 4', '', '']);
});
test('someone with no homes saved lives with their family from its start, a child from birth', () => {
  setup(); const h = p => homesLived(p).map(x => x.place + ' ' + x.from_date);
  assert.deepEqual(h('sue'), ['Denver 2020-06-01', 'Boise 2023-01-01']); assert.deepEqual(h('baby'), ['Denver 2021-03-01', 'Boise 2023-01-01']);
  assert.equal(person('sue').homeNow, 'Boise'); assert.deepEqual(h('kim'), []);
});
test('homes saved from before someone was born start at their birthday', () => {
  setup({ homes: [{ id: 3, person_id: 'baby', place: 'Denver', from_date: '1990-01-01' }] });
  assert.deepEqual(homesLived('baby').map(x => x.from_date), ['2021-03-01']); assert.deepEqual(homesLived('ann').map(x => x.from_date), ['1995-01-10', '2023-01-01']);
});
test('a child with no birthday stays out until the family begins, and no home is guessed', () => {
  setup({ tot: true }); assert.equal(hereBy('tot', '2010-01-01'), false); assert.equal(hereBy('tot', '2020-06-01'), true); assert.deepEqual(homesLived('tot'), []);
  assert.equal(hereBy('mom', '1950-01-01'), true);
});
test('weddings and births come in order, only for the people shown', () => {
  setup(); assert.deepEqual(familyMoments(['ann', 'sue', 'baby', 'ben'], '2000-01-01', '2024-01-01').map(m => m.kind + ' ' + m.id), ['began Ann & Sue', 'born baby']);
});
