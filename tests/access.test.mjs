// Tests for who may change what in the app. The database has its own copy of these rules. Everyone here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = { TRAVEL_LOCAL: {} };
const store = await import('../web/js/store.js'), { S } = store, { household } = await import('../web/js/access.js');

const kin = (id, o = {}) => ({ id, name: id, kind: 'family', side: '1', email: id + '@x.y', ...o }), group = (id, members, started) => ({ id, name: id, kind: 'group', members, started });
const people = [kin('mom'), kin('dad'), kin('ann', { admin: true, side: 'both' }), kin('ben'), kin('kim'), kin('tot', { side: 'both' }), kin('gus', { side: '2' }), kin('loner'), { id: 'pal', name: 'pal', kind: 'person', side: '1' },
  group('Big family', ['mom', 'dad', 'ann', 'ben']), group('Ben & Kim', ['ben', 'kim', 'pal']), group('Ann', ['ann', 'tot']), group('Team', ['ben', 'pal']), group('Later', ['mom', 'gus'], '2030-01-01')];
const trip = (id, ...who) => ({ id, name: id, people: who });
function as(id) {
  S.D = { people, homes: [], countries: [], places: [{ place: 'Denver' }], airports: [], trips: [trip('parents', 'mom', 'dad'), trip('all', 'mom', 'ann', 'ben'), trip('anns', 'ann'), trip('bens', 'ben', 'pal')],
    legs: [{ id: 'l1', trip_id: 'anns' }, { id: 'l2', trip_id: 'parents' }], stays: [], stories: [], photos: [{ id: 'p1', path: 'a', people: ['dad'] }, { id: 'p2', path: 'b', people: [] }], documents: [], wishes: [], packing: [], packing_checks: [], layers: [], pins: [], summits: [], app_settings: [] };
  S.today = '2026-01-01'; S.email = id + '@x.y'; S.side = null; store.derive();
}

test('a household is the smallest family group someone is in', () => {
  assert.deepEqual(household(people, 'mom', '2026-01-01').sort(), ['dad', 'mom']);          // not Ann or Ben, who have families of their own
  assert.deepEqual(household(people, 'ben', '2026-01-01').sort(), ['ben', 'kim']);          // friends in the group don't count
  assert.deepEqual(household(people, 'loner', '2026-01-01'), ['loner']);
});
test('a family that has not begun yet does not count', () => {
  assert.deepEqual(household(people, 'gus', '2026-01-01'), ['gus']);
  assert.deepEqual(household(people, 'gus', '2031-01-01').sort(), ['gus', 'mom']);
});
test('an admin may change everything', () => {
  as('ann'); assert.ok(['parents', 'all', 'anns', 'bens'].every(store.mayTrip) && store.mayPerson('gus') && store.mayDropTrip('all') && store.seesAll());
});
test('a relative may change trips their household was on, and drop only their own', () => {
  as('mom'); assert.deepEqual(['parents', 'all', 'anns', 'bens'].filter(store.mayTrip), ['parents', 'all']); assert.deepEqual(['parents', 'all'].filter(store.mayDropTrip), ['parents']);
  assert.ok(store.mayPerson('dad') && !store.mayPerson('ann')); assert.deepEqual(S.D.legs.map(store.mayRow), [false, true]); assert.deepEqual(S.D.photos.map(store.mayRow), [true, false]);
});
test('seeing both sides does not mean changing both', () => {
  as('tot'); assert.ok(store.seesAll() && store.mayTrip('anns') && !store.mayTrip('parents')); as('mom'); S.side = 'all'; store.derive(); assert.equal(S.side, '1');
});
test('a relative cannot save a trip nobody in their household is on', async () => {
  as('mom'); await assert.rejects(store.save('trips', { id: 'new', name: 'New', people: ['ann'] }), /your own family/);
});
