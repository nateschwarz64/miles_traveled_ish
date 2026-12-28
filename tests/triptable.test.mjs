// Tests for the trip table (web/js/triptable.js): reading date boxes, spreading blank dates, turning rows into rides
// and nights, and keeping a trip's own flights and nights when it's edited. Run with: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readDay, fillDates, planTrip, matchOld } from '../web/js/triptable.js';

test('date boxes: full dates, short ones that take the year above, and rough ones', () => {
  assert.deepEqual(readDay('2004-06-12'), { date: '2004-06-12', sure: 'Exact' });
  assert.deepEqual(readDay('6/12/2004'), { date: '2004-06-12', sure: 'Exact' });
  assert.deepEqual(readDay('June 12 2004'), { date: '2004-06-12', sure: 'Exact' });
  assert.deepEqual(readDay('Jun 14', '2004-06-12'), { date: '2004-06-14', sure: 'Exact' });
  assert.deepEqual(readDay('14 jun', '2004-06-12'), { date: '2004-06-14', sure: 'Exact' });
  assert.deepEqual(readDay('6/20', '2004-06-12'), { date: '2004-06-20', sure: 'Exact' });
  assert.deepEqual(readDay('Jan 2', '2004-12-28'), { date: '2005-01-02', sure: 'Exact' }, 'over New Year');
  assert.equal(readDay('Jun 14'), null, 'no year anywhere yet');
  assert.equal(readDay(''), null);
  assert.equal(readDay('2004').sure, 'Rough guess');
  assert.equal(readDay('June 2004').sure, 'Estimated');
  assert.equal(readDay('Feb 30', '2004-01-01'), null);
});

const day = d => d ? { date: d, sure: 'Exact' } : null;
test('blank dates: spread between the known ones, and marked estimated', () => {
  const { rows } = fillDates([day('2024-06-09'), null, null, day('2024-06-19')]);
  // start Jun 9 → first place the same day → second place after its nights → last on Jun 19
  assert.deepEqual(rows.map(r => r.date), ['2024-06-09', '2024-06-09', '2024-06-14', '2024-06-19']);
  assert.deepEqual(rows.map(r => r.est), [false, true, true, false]);
  assert.equal(rows[2].sure, 'Estimated');
});
test('blank dates: the start takes the day of the first place; after the last date a few nights a stop', () => {
  const { rows } = fillDates([null, day('2010-03-01'), null, null]);
  assert.deepEqual(rows.map(r => r.date), ['2010-03-01', '2010-03-01', '2010-03-06', '2010-03-11'], 'one date only: about ten days in all');
  const two = fillDates([day('2010-03-01'), day('2010-03-01'), day('2010-03-04'), null]).rows;
  assert.equal(two[3].date, '2010-03-07');
});
test('blank dates: none at all, or typed out of order', () => {
  assert.equal(fillDates([null, null]).none, true);
  assert.equal(fillDates([day('2010-03-05'), day('2010-03-01')]).back, 1);
});

const row = (place, how, date, extra = {}) => ({ place, how, date, sure: 'Exact', code: null, over: 0, ...extra });
test('rows become rides and nights', () => {
  const { legs, stays } = planTrip([
    row('Colorado Springs', '', '2024-06-09'), row('Denver', 'Car', '2024-06-09', { code: 'DEN' }), row('London', 'Flight', '2024-06-09', { code: 'LHR', over: 1 }),
    row('Penzance', 'Train', '2024-06-13'), row('Colorado Springs', 'Flight', '2024-06-23'),
  ]);
  assert.deepEqual(legs.map(l => [l.mode, l.from, l.to, l.date, l.end_date, l.seq]), [
    ['Car', 'Colorado Springs', 'Denver', '2024-06-09', null, 1], ['Flight', 'Denver', 'London', '2024-06-09', '2024-06-10', 2],
    ['Train', 'London', 'Penzance', '2024-06-13', null, 1], ['Flight', 'Penzance', 'Colorado Springs', '2024-06-23', null, 1]]);
  assert.equal(legs[1].from_airport, 'DEN'); assert.equal(legs[1].to_airport, 'LHR'); assert.equal(legs[0].from_airport, null);
  assert.deepEqual(stays.map(s => [s.place, s.arrive, s.leave, s.in_transit]), [
    ['Denver', '2024-06-09', '2024-06-10', true], ['London', '2024-06-10', '2024-06-13', false], ['Penzance', '2024-06-13', '2024-06-23', false]]);
});
test('rows: setting out a day early, the same place twice, and nights with no ride logged', () => {
  const a = planTrip([row('Home', '', '2001-07-01'), row('Moab', 'Car', '2001-07-02'), row('Home', 'Car', '2001-07-05')]);
  assert.deepEqual([a.legs[0].date, a.legs[0].end_date], ['2001-07-01', '2001-07-02']);
  const b = planTrip([row('Paris', '', '2001-07-01'), row('Paris', '', '2001-07-01'), row('Lyon', '', '2001-07-04'), row('Paris', 'Train', '2001-07-06')]);
  assert.deepEqual(b.legs.map(l => [l.from, l.to]), [['Lyon', 'Paris']], 'no ride where none is logged');
  assert.deepEqual(b.stays.map(s => [s.place, s.arrive, s.leave]), [['Paris', '2001-07-01', '2001-07-04'], ['Lyon', '2001-07-04', '2001-07-06']]);
});

test('editing: the same rides and nights keep their ids, a fixed typo too, the rest is new or gone', () => {
  const oldLegs = [{ id: 'L1', mode: 'Car', from_place: 'Home', to_place: 'Dever', date: '2020-01-01' }, { id: 'L2', mode: 'Flight', from_place: 'Dever', to_place: 'Cancun', date: '2020-01-01' },
    { id: 'L3', mode: 'Flight', from_place: 'Cancun', to_place: 'Home', date: '2020-01-08' }];
  const oldStays = [{ id: 'S1', place: 'Cancun', arrive: '2020-01-01', leave: '2020-01-08' }, { id: 'S2', place: 'Tulum', arrive: '2020-01-04', leave: '2020-01-05' }];
  const { legs, stays } = planTrip([row('Home', '', '2020-01-01'), row('Denver', 'Car', '2020-01-01'), row('Cancun', 'Flight', '2020-01-01'), row('Home', 'Flight', '2020-01-08')]);
  const m = matchOld(legs, stays, oldLegs, oldStays);
  assert.deepEqual(m.legs.map(o => o && o.id), ['L1', 'L2', 'L3']);
  assert.deepEqual(m.stays.map(o => o && o.id), ['S1']);
  const moved = matchOld([{ mode: 'Bus', from: 'Home', to: 'Dever', date: '2020-01-01' }], [], oldLegs, []);
  assert.equal(moved.legs[0], null, 'a different way of getting there is a new ride');
});
test('blank dates: an airport flown on from is passed through the same day', () => {
  const { rows } = fillDates([day('2024-06-09'), null, null, null], [false, true, false, false]);
  assert.deepEqual(rows.map(r => r.date), ['2024-06-09', '2024-06-09', '2024-06-09', '2024-06-19']);
});
test('blank dates: after an overnight flight the nights start the day it got there', () => {
  const { rows } = fillDates([day('2024-06-09'), day('2024-06-09'), day('2024-06-09'), null, day('2024-06-13')], [false, false, false, false, false], [0, 0, 1, 0, 0]);
  assert.equal(rows[3].date, '2024-06-12');
});
