// Tests for the parts every replay and total depends on: the order of a trip's legs, where each person slept, and the
// trip check. Everyone and everything here is made up. Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const place = (place, country, latlong, parent = null) => ({ place, country, latlong, parent });
const base = {
  people: [
    { id: 'ann', name: 'Ann Sample', kind: 'family', email: 'a@example.com' }, { id: 'ben', name: 'Ben Sample', kind: 'family' },
    { id: 'pal', name: 'Pal Friend', kind: 'person' }, { id: 'all', name: 'Everyone', kind: 'group', members: ['ann', 'ben'] },
  ],
  homes: [{ id: 'h1', person_id: 'ann', place: 'Denver', from_date: '2000-01-01' }, { id: 'h2', person_id: 'ben', place: 'Denver', from_date: '2000-01-01' }],
  countries: [{ country: 'United States', continent: 'North America' }, { country: 'France', continent: 'Europe' }],
  places: [place('Denver', 'United States', '39.74,-104.99'), place('Paris', 'France', '48.85,2.35'), place('Lyon', 'France', '45.76,4.84'), place('Hotel, Lyon', 'France', '45.80,4.80', 'Lyon'),
    place('Dijon', 'France', '47.32,5.04'), place('Trailhead', 'France', '45.95,5.20'), place('Aspen', 'United States', '39.19,-106.82')],
  airports: [{ code: 'DEN', name: 'Denver', place: 'Denver', latlong: '39.86,-104.67' }, { code: 'CDG', name: 'Charles de Gaulle', place: 'Paris', latlong: '49.01,2.55' }],
};
globalThis.window = { TRAVEL_LOCAL: {} };
const store = await import('../web/js/store.js'), { checkTrip } = await import('../web/js/check.js');
const { S } = store;

let n = 0;
const leg = (date, from, to, o = {}) => ({ id: 'l' + String(++n).padStart(3, '0'), trip_id: 't', mode: 'Car', date, from_place: from, to_place: to, miles: 10, people: [], ...o });
const fly = (date, from, to, o = {}) => leg(date, from, to, { mode: 'Flight', from_airport: { Denver: 'DEN', Paris: 'CDG' }[from], to_airport: { Denver: 'DEN', Paris: 'CDG' }[to], ...o });
const stay = (place, arrive, leave, o = {}) => ({ id: 's' + ++n, trip_id: 't', place, arrive, leave, people: [], ...o });
function setup({ legs = [], stays = [], people = ['ann', 'ben'], trips = [], homes = base.homes }) {
  S.D = JSON.parse(JSON.stringify({ ...base, homes, legs, stays, trips: [{ id: 't', name: 'Test trip', people }, ...trips], stories: [], photos: [], documents: [], wishes: [], packing: [], packing_checks: [], layers: [], pins: [], summits: [], app_settings: [] }));
  S.today = '2024-01-01'; store.derive();
}
const kinds = (id = 't') => checkTrip(id).map(x => x.kind);
const route = legs => store.orderLegs(legs).map(l => `${l.from_place}>${l.to_place}`);

test('a drive to the airport plays before the flight, whatever order they were typed in', () => {
  const legs = [fly('2020-05-02', 'Paris', 'Denver'), leg('2020-05-02', 'Lyon', 'Paris'), leg('2020-05-01', 'Paris', 'Lyon')];
  setup({ legs });
  assert.deepEqual(route(S.D.legs), ['Paris>Lyon', 'Lyon>Paris', 'Paris>Denver']);
});
test('an order set by hand wins over the guess', () => {
  const legs = [leg('2020-05-01', 'Lyon', 'Dijon', { seq: 2 }), leg('2020-05-01', 'Paris', 'Lyon', { seq: 3 }), leg('2020-05-01', 'Dijon', 'Paris', { seq: 1 })];
  setup({ legs });
  assert.deepEqual(route(S.D.legs), ['Dijon>Paris', 'Lyon>Dijon', 'Paris>Lyon']);
});
test('legs with no date go last', () => {
  setup({ legs: [leg(null, 'Lyon', 'Dijon'), leg('2020-05-01', 'Paris', 'Lyon')] });
  assert.deepEqual(route(S.D.legs), ['Paris>Lyon', 'Lyon>Dijon']);
});

const goodLegs = () => [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-03', 'Paris', 'Hotel, Lyon'), leg('2020-05-06', 'Lyon', 'Paris'), fly('2020-05-06', 'Paris', 'Denver')];
const goodStays = () => [stay('Paris', '2020-05-01', '2020-05-03'), stay('Lyon', '2020-05-03', '2020-05-06')];
test('a trip that connects has nothing to check', () => {
  setup({ legs: goodLegs(), stays: goodStays() });
  assert.deepEqual(checkTrip('t'), []);
});
test('nights: away on the trip, home before and after', () => {
  setup({ legs: goodLegs(), stays: goodStays() });
  const at = Object.fromEntries(store.person('ann').nights.map(x => [x.d, x.place]));
  assert.equal(at['2020-05-02'], 'Paris'); assert.equal(at['2020-05-05'], 'Lyon'); assert.equal(at['2020-05-06'], 'Denver');
  assert.equal(store.person('ann').nightsAbroad, 5);
});
test('a leg that starts somewhere else is a break', () => {
  setup({ legs: [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-03', 'Lyon', 'Dijon')], stays: [stay('Paris', '2020-05-01', '2020-05-03')] });
  const [x] = checkTrip('t');
  assert.equal(x.kind, 'break'); assert.equal(x.from, 'Paris'); assert.equal(x.to, 'Lyon'); assert.deepEqual(x.who, ['ann', 'ben']);
});
test('a day trip with no drive back is one note, not two', () => {
  setup({ legs: [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-02', 'Paris', 'Dijon'), fly('2020-05-04', 'Paris', 'Denver')], stays: [stay('Paris', '2020-05-01', '2020-05-04')] });
  // Dijon to Paris is about 160 miles, too far to be "near the airport"
  assert.deepEqual(kinds(), ['return']); assert.equal(checkTrip('t')[0].date, '2020-05-02');
});
test('a night logged back at the old place', () => {
  setup({ legs: [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-03', 'Paris', 'Lyon'), leg('2020-05-05', 'Lyon', 'Dijon')], stays: [stay('Paris', '2020-05-01', '2020-05-04'), stay('Lyon', '2020-05-04', '2020-05-05')] });
  const [x, ...rest] = checkTrip('t');
  assert.equal(x.kind, 'night'); assert.equal(x.date, '2020-05-03'); assert.equal(rest.length, 0);
});
test('nights saved for one person leave the others blank', () => {
  setup({ legs: goodLegs(), stays: goodStays().map(s => ({ ...s, people: ['ann'] })) });
  const found = checkTrip('t');
  assert.deepEqual(found.map(x => [x.kind, x.nights, x.who.join()]), [['blank', 2, 'ben'], ['blank', 3, 'ben']]);
});
test('friends who came along are not followed unless asked for', () => {
  setup({ legs: goodLegs(), stays: goodStays().map(s => ({ ...s, people: ['ann'] })), people: ['ann', 'pal'] });
  assert.deepEqual(checkTrip('t'), []);
  assert.equal(checkTrip('t', () => true).length, 2);
});
test('people who split up are each followed on their own route', () => {
  setup({ legs: [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-02', 'Paris', 'Lyon', { people: ['ann'] }), leg('2020-05-02', 'Paris', 'Dijon', { people: ['ben'] }), leg('2020-05-04', 'Lyon', 'Paris', { people: ['ann'] }), leg('2020-05-04', 'Dijon', 'Paris', { people: ['ben'] }), fly('2020-05-04', 'Paris', 'Denver')],
    stays: [stay('Paris', '2020-05-01', '2020-05-02'), stay('Lyon', '2020-05-02', '2020-05-04', { people: ['ann'] }), stay('Dijon', '2020-05-02', '2020-05-04', { people: ['ben'] })] });
  assert.deepEqual(checkTrip('t'), []);
});
test('hikes from town, airports, layovers and nights at home are fine', () => {
  setup({ legs: [fly('2020-05-01', 'Denver', 'Paris'), leg('2020-05-03', 'Paris', 'Lyon'), leg('2020-05-04', 'Trailhead', 'Trailhead', { mode: 'Hike' }), leg('2020-05-05', 'Lyon', 'Dijon')],
    stays: [stay('Paris', '2020-05-01', '2020-05-03', { in_transit: true }), stay('Lyon', '2020-05-03', '2020-05-05')] });
  assert.deepEqual(checkTrip('t'), []);
  setup({ legs: [leg('2020-05-01', 'Denver', 'Aspen'), leg('2020-05-01', 'Aspen', 'Denver'), leg('2020-05-09', 'Denver', 'Aspen')] });
  assert.deepEqual(checkTrip('t'), []);
});
test('being on two trips at once', () => {
  setup({ legs: goodLegs(), stays: goodStays(), trips: [{ id: 'u', name: 'Other trip', people: ['ben'] }] });
  S.D.legs.push(leg('2020-05-02', 'Denver', 'Aspen', { trip_id: 'u' }), leg('2020-05-04', 'Aspen', 'Denver', { trip_id: 'u' })); store.derive();
  const x = checkTrip('t').find(y => y.kind === 'clash');
  assert.deepEqual(x.who, ['ben']); assert.equal(x.trip, 'u');
});
test('with no home saved, the first trip out says which country is home', () => {
  setup({ legs: goodLegs(), stays: goodStays(), homes: [] });
  assert.equal(store.person('ann').homeCountry, 'United States'); assert.equal(store.person('ann').nightsAbroad, 5);
});
