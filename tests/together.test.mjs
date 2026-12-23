// Tests for turning people on and off on the map. Everyone here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tripsFor, nameList, countWords } from '../web/js/together.js';

const trips = [{ id: 'both', who: ['ann', 'ben'] }, { id: 'ann', who: ['ann'] }, { id: 'ben', who: ['ben', 'gus'] }, { id: 'three', who: ['ann', 'ben', 'gus'] }], was = (t, id) => t.who.includes(id);
const ids = (who, apart) => tripsFor(trips, who, was, apart).map(t => t.id);
test('one person shows their trips, more people the trips they were all on', () => {
  assert.deepEqual(ids(['ann']), ['both', 'ann', 'three']); assert.deepEqual(ids(['ann', 'ben']), ['both', 'three']);
  assert.deepEqual(ids(['ann', 'ben', 'gus']), ['three']); assert.deepEqual(ids([]).length, 4);
});
test('apart shows everything any of them did', () => {
  assert.deepEqual(ids(['ann', 'gus'], true), ['both', 'ann', 'ben', 'three']); assert.deepEqual(ids(['gus'], true), ['ben', 'three']);
});
test('names and counts read like a sentence', () => {
  assert.equal(nameList(['Ann']), 'Ann'); assert.equal(nameList(['Ann', 'Ben']), 'Ann and Ben'); assert.equal(nameList(['Ann', 'Ben', 'Gus']), 'Ann, Ben and Gus');
  assert.equal(nameList(['A', 'B', 'C', 'D', 'E']), 'A, B and 3 more'); assert.equal(nameList([]), '');
  assert.equal(countWords(1, 2), '1 trip together'); assert.equal(countWords(12, 1), '12 trips'); assert.equal(countWords(0, 3), 'no trips together yet'); assert.equal(countWords(9, 2, true), '9 trips');
});
