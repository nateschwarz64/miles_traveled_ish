// Tests for reading a trip told as numbered stops. The trips are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readStory, storyLines, nightsIn, fillNights, readWhen, enterInList, isProse, endOf } from '../web/js/storytext.js';
import { directionStops } from '../web/js/placelink.js';

const brief = t => readStory(t).map(s => [s.kind === 'home' ? 'home' : s.text, s.kind === 'layover' ? 'layover' : s.nights, s.mode].map(x => x ?? '-').join('|'));

test('a numbered list, the way Nate types it', () => {
  assert.deepEqual(brief('1. JFK, but we only were in the airport\n2. Jakarta\n3. the mountains\n4. medan\n5. home'), ['JFK|layover|-', 'Jakarta|-|-', 'the mountains|-|-', 'medan|-|-', 'home|0|-']);
  assert.equal(readStory('1. the mountains')[0].vague, true); assert.equal(readStory('1. Medan')[0].vague, false); assert.equal(readStory('1. The Hague')[0].vague, false); assert.equal(readStory('1. beach')[0].vague, true);
});
test('all the ways to say airport only', () => {
  for (const t of ['Doha, airport only', 'Doha (layover)', 'Doha - just the airport', 'Doha only in the airport', 'Doha, connection', 'layover in Doha', 'Doha, only a layover']) assert.deepEqual(brief('1. ' + t + '\n2. X'), ['Doha|layover|-', 'X|-|-'], t);
});
test('nights and how they got there', () => {
  assert.deepEqual(brief('1. flew to Lima, 3 nights\n2. took a train to Cusco for a week\n3. Machu Picchu by bus, day trip\n4. hiked to Aguas Calientes overnight\n5. drove back home'),
    ['Lima|3|Flight', 'Cusco|7|Train', 'Machu Picchu|0|Bus', 'Aguas Calientes|1|Hike', 'home|0|Car']);
  assert.deepEqual(nightsIn('a couple of days'), { nights: 2, sure: false }); assert.deepEqual(nightsIn('5 nights'), { nights: 5, sure: true }); assert.equal(nightsIn('Vail'), null);
});
test('names that look like other words stay whole', () => {
  for (const n of ['Trinidad', 'Busan', 'Carthage', 'The Hague', 'Vail, Colorado', 'Homer, Alaska', 'Flying J Ranch', 'Intercourse, Pennsylvania', 'Atlanta', 'Nice, France', 'Los Angeles', 'Three Rivers']) assert.equal(readStory('1. ' + n)[0].text, n, n);
});
test('back the same way goes through everything in reverse without staying', () => {
  assert.deepEqual(brief('1. JFK airport only\n2. flew to Jakarta 4 nights\n3. train to Bandung 2 nights\n4. flew back the same way'), ['JFK|layover|-', 'Jakarta|4|Flight', 'Bandung|2|Train', 'Jakarta|0|Train', 'JFK|layover|Flight', 'home|0|-']);
});
test('one line works too, numbered or not', () => {
  assert.deepEqual(storyLines('1. Lima 2. Cusco 3. home'), ['Lima', 'Cusco', 'home']); assert.deepEqual(storyLines('Denver to JFK then Jakarta, then a train to Bandung'), ['Denver to JFK', 'Jakarta', 'a train to Bandung']);
  assert.deepEqual(storyLines('1. Lima\n\n2) Cusco\n- home'), ['Lima', 'Cusco', 'home']);
  assert.deepEqual(storyLines('1. Lima\n2. Cusco\n3 Puno\n4 nights in Vail'), ['Lima', 'Cusco', 'Puno', '4 nights in Vail']);
});
test("nights nobody said share what's left", () => {
  const n = (t, total) => fillNights(readStory(t), total).map(s => s.nights + (s.guess ? '?' : ''));
  assert.deepEqual(n('1. Lima\n2. Cusco, 3 nights\n3. Puno\n4. home', 9), ['3?', '3', '3?', '0']); assert.deepEqual(n('1. Lima\n2. Cusco\n3. home'), ['5?', '5?', '0']); assert.deepEqual(n('1. A 20 nights\n2. B\n3. home'), ['20', '1?', '0']);
});
test('when it was', () => {
  assert.deepEqual(readWhen('June 12, 2004'), { date: '2004-06-12', sure: 'Exact', span: 0 }); assert.equal(readWhen('6/12/2004').date, '2004-06-12'); assert.equal(readWhen('summer 2004').sure, 'Estimated');
  assert.equal(readWhen('around 2004').sure, 'Rough guess'); assert.equal(readWhen('June 2004').date, '2004-06-01'); assert.equal(readWhen('Feb 31 2004'), null); assert.equal(readWhen('a while ago'), null);
});
test('Enter adds the next number, renumbers what follows, and ends an empty one', () => {
  assert.deepEqual(enterInList('1. Lima', 7), { value: '1. Lima\n2. ', at: 11 }); assert.deepEqual(enterInList('1. Lima\n2. ', 11), { value: '1. Lima\n', at: 8 });
  assert.equal(enterInList('1. Lima\n2. Puno', 7).value, '1. Lima\n2. \n3. Puno'); assert.equal(enterInList('hello', 5), null);
});
test('the stops of a Google Maps route', () => {
  assert.deepEqual(directionStops('https://www.google.com/maps/dir/Tangier,+Morocco/Tarifa,+Spain/Gibraltar/@36.1,-5.6,9z/data=!3m1!4b1'), ['Tangier, Morocco', 'Tarifa, Spain', 'Gibraltar']); assert.equal(directionStops('https://www.google.com/maps/place/Vail'), null);
});
test('sentences are told apart from a list', () => {
  assert.equal(isProse('We flew from Denver to JFK and changed planes there, then on to Jakarta where we spent about four days'), true);
  assert.equal(isProse('1. JFK, but we only were in the airport because the next flight was leaving in an hour or so\n2. Jakarta'), false);
  assert.equal(isProse('Lima then Cusco then home'), false);
  assert.equal(isProse('Lima\nCusco'), false);
});
test('one-way trips', () => {
  assert.equal(endOf('1. JFK, airport only\n2. moved to Lima'), 'moved');
  assert.equal(endOf('1. moved the car to Lima\n2. Cusco'), '');
  assert.equal(endOf('1. Lima, one way'), 'oneway');
  assert.equal(endOf('1. Lima\n2. home'), '');
  assert.deepEqual(readStory('1. one-way flight to Lima\n2. moved to Cusco').map(s => [s.text, s.mode]), [['Lima', 'Flight'], ['Cusco', null]]);
  assert.deepEqual(readStory("1. Lima\n2. Cusco, and never came back").map(s => s.text), ['Lima', 'Cusco']);
});
