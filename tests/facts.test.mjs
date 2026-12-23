// Tests for picking the most interesting facts. The numbers are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickFacts, ageOn } from '../web/js/facts.js';

test('facts where someone stands out come first, dull ones never show, and one first is kept', () => {
  const facts = [{ k: 'miles', v: 20, min: 10 }, { k: 'far', v: 90, min: 10 }, { k: 'dull', v: 1, min: 10 }, { k: 'nights', v: 30, min: 10 }, { k: 'abroad', first: true }];
  const peers = [{ miles: 50, far: 10, nights: 40 }, { miles: 40, far: 20, nights: 10 }, { miles: 30, far: 30 }];
  const got = pickFacts(facts, peers, 3);
  assert.deepEqual(got.map(f => f.k), ['far', 'nights', 'abroad']); assert.deepEqual(got.map(f => !!f.top), [true, false, false]);
  assert.deepEqual(pickFacts(facts, [], 5).map(f => f.k), ['far', 'nights', 'miles', 'abroad'], 'works for someone with no family in the app');
  assert.equal(pickFacts([{ k: 'far', v: 90, min: 10 }], [{ far: 90 }, {}, {}])[0].top, false, 'a tie is not a record');
});
test('age on a day', () => {
  assert.equal(ageOn('1995-04-30', '2001-04-29'), 5); assert.equal(ageOn('1995-04-30', '2001-04-30'), 6);
  assert.equal(ageOn(null, '2001-04-30'), null); assert.equal(ageOn('1995-04-30', '1990-01-01'), null);
});
