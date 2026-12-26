// Boat legs follow sea lanes (web/js/sea.js over web/data/sea.json). Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setNet, seaRoute } from '../web/js/sea.js';
import { hav } from '../web/js/util.js';

setNet(JSON.parse(readFileSync(new URL('../web/data/sea.json', import.meta.url))));
const len = pts => pts.slice(1).reduce((m, p, i) => m + hav(pts[i], p), 0);
const P = {
  juneau: [58.302, -134.42], wrangell: [56.471, -132.377], ketchikan: [55.342, -131.646], rupert: [54.315, -130.321],
  sanJuan: [18.439, -66.001], aruba: [12.501, -69.962], ftLauderdale: [26.123, -80.137], bvi: [18.402, -64.566],
  cozumel: [20.5, -86.943], playa: [20.646, -87.081], tokyo: [35.6, 139.8], sanFrancisco: [37.8, -122.4],
};

test('a ferry down the Inside Passage follows the water, starting and ending at the towns', () => {
  for (const [a, b] of [['juneau', 'wrangell'], ['wrangell', 'ketchikan'], ['ketchikan', 'rupert']]) {
    const r = seaRoute(P[a], P[b]);
    assert.ok(r && r.length > 3, `${a} to ${b} has a sea route`);
    assert.deepEqual(r[0], P[a]); assert.deepEqual(r[r.length - 1], P[b]);
    assert.ok(len(r) < 3 * hav(P[a], P[b]));
  }
});
test('a cruise goes round islands rather than over them', () => {
  const r = seaRoute(P.sanJuan, P.aruba);
  assert.ok(r && r.length > 3);
  // Puerto Rico's middle (18.2, -66.5) is not on the way
  assert.ok(r.every(p => hav(p, [18.2, -66.5]) > 15));
});
test('a long trip down the coast is a route, not a straight line', () => {
  const r = seaRoute(P.ftLauderdale, P.bvi);
  assert.ok(r && r.length > 3);
});
test('a short island ferry stays a straight line', () => {
  assert.equal(seaRoute(P.cozumel, P.playa), null);
});
test('crossing the Pacific stays continuous across the date line', () => {
  const r = seaRoute(P.tokyo, P.sanFrancisco);
  assert.ok(r);
  for (let i = 1; i < r.length; i++) assert.ok(Math.abs(r[i][1] - r[i - 1][1]) < 180);
  assert.equal(Math.round(r[r.length - 1][1]), Math.round(P.sanFrancisco[1] + 360));
});
