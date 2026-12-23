// Tests for what's still worth asking. The people and trips are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tripAsks, quietYears, personAsks, interviewOrder, readHours } from '../web/js/interview.js';

const today = '2026-12-23', trip = (a, b = a) => ({ start_date: a, end_date: b });

test('a trip asks only for what is missing, and never what they said to stop asking', () => {
  const t = { trip_type: '', date_confidence: 'Exact', start_date: '2004-06-01' }, day = { legs: [1, 2], told: 0 };
  assert.deepEqual(tripAsks({ trip: t, day }), ['story', 'door', 'type', 'photo']);
  assert.deepEqual(tripAsks({ trip: { ...t, skip: ['story', 'photo'] }, day }), ['door', 'type']);
  assert.deepEqual(tripAsks({ trip: { ...t, trip_type: 'Fun' }, stories: 1, photos: 2, day: { ...day, told: 55 } }), []);
  assert.deepEqual(tripAsks({ trip: { ...t, trip_type: 'Fun', date_confidence: 'Rough guess' }, stories: 1, photos: 1 }), ['when']);
});
test('quiet years: before the first trip, between trips and since the last, longest first', () => {
  const q = quietYears({ birthday: '1980-01-01', trips: [trip('1995-07-01'), trip('2007-07-01'), trip('2025-12-30', '2026-01-04')], today });
  assert.deepEqual(q.map(x => [x.kind, x.from, x.to]), [['between', 2007, 2025], ['between', 1995, 2007], ['before', 1985, 1995]]);
  assert.deepEqual(quietYears({ trips: [], today }), []);
  assert.deepEqual(quietYears({ trips: [trip('2025-01-01'), trip('2030-01-01')], today }), [], 'a planned trip is not a gap');
});
test('questions for a person use a move as the hook', () => {
  const q = personAsks({ person: { birthday: '1980-01-01' }, trips: [trip('1986-01-01'), trip('1987-01-01'), trip('2006-01-01'), trip('2025-01-01')], homes: [{ place: 'San Diego, California', from_date: '1980-01-01' }, { place: 'Fort Collins, Colorado', from_date: '2010-07-03' }], today });
  assert.deepEqual(q, ['Any trips between 1987 and 2006?', 'Any trips between 2006 and 2025? You moved to Fort Collins, Colorado in 2010.']);
  assert.equal(personAsks({ person: {}, trips: [], today }).length, 4);
});
test('people not talked to come first, then the longest quiet stretch', () => {
  const r = (name, trips, talked) => ({ person: { name, talked }, trips, today });
  assert.deepEqual(interviewOrder([r('Ann', [trip('2025-01-01')]), r('Bo', [trip('1990-01-01')], today), r('Cy', [trip('2001-01-01')]), r('Di', [])]).map(x => x.person.name), ['Cy', 'Di', 'Ann', 'Bo']);
});
test('door-to-door time the way people say it', () => {
  assert.deepEqual(['55', '55 hours', 'like 55 hrs door to door', '2 days 4 hours', '9:30', '9 and a half hours', '10h 15m', ''].map(readHours), [55, 55, 55, 52, 9.5, 9.5, 10.25, null]);
  ['forever', '0', '5000 hours', 'from 9 to 5'].forEach(x => assert.ok(Number.isNaN(readHours(x)), x));
});
