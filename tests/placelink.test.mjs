// Tests for reading Google Maps links and search results. The links have the shapes Google uses; the places are public ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMapsLink, parseCoords, photonHit, nameFits, airportsNamed, sameWord } from '../web/js/placelink.js';

test('a plain name is not a link', () => { for (const t of ['Vail', 'Vail, Colorado', '', 'Route 66', '12, 5', 'Hotel 31.5']) assert.equal(parseMapsLink(t), null, t); });
test('a place link gives its name and its pin, not the middle of the screen', () => {
  const l = parseMapsLink('https://www.google.com/maps/place/Red+Rocks+Amphitheatre/@39.70,-105.30,13z/data=!4m6!3m5!1s0x876b86b7:0x4f!8m2!3d39.6654!4d-105.2057!16zL20?entry=ttu&g_ep=abc');
  assert.deepEqual(l, { ll: [39.6654, -105.2057], name: 'Red Rocks Amphitheatre' });
});
test('accents, commas and percent codes in the name', () => {
  const l = parseMapsLink('https://www.google.com/maps/place/C%C3%A1diz,+Spain/@36.51,-6.33,12z/data=!3m1!4b1!4m6!3m5!1s0xd0!8m2!3d36.5210142!4d-6.2804565');
  assert.equal(l.name, 'Cádiz, Spain'); assert.deepEqual(l.ll, [36.5210142, -6.2804565]);
  assert.deepEqual(parseMapsLink('https://www.google.com/maps/place/X/@1.50,2.50,3z/data=!3m5!1s0x1%3A0x2!8m2%213d10.25%214d20.75').ll, [10.25, 20.75]);
});
test('the last pin wins when a search list is open too', () => {
  assert.deepEqual(parseMapsLink('https://www.google.com/maps/place/B/@1.00,1.00,9z/data=!3d10.11!4d20.22!5m1!3d30.33!4d40.44').ll, [30.33, 40.44]);
});
test('other countries, no https, and older link shapes', () => {
  assert.deepEqual(parseMapsLink('google.co.uk/maps/@51.5073,-0.1276,12z'), { ll: [51.5073, -0.1276], name: '' });
  assert.deepEqual(parseMapsLink('https://maps.google.com/?q=39.6403,-106.3742'), { ll: [39.6403, -106.3742], name: '' });
  assert.deepEqual(parseMapsLink('https://www.google.com/maps/search/?api=1&query=Medan+Indonesia'), { ll: null, name: 'Medan Indonesia' });
  assert.deepEqual(parseMapsLink('https://www.google.com/maps/place/Vail,+CO'), { ll: null, name: 'Vail, CO' });
  assert.equal(parseMapsLink('https://www.google.com/maps/').ll, null);
});
test('a dropped pin has coordinates for a name', () => {
  const l = parseMapsLink(`https://www.google.com/maps/place/39%C2%B038'25.1%22N+106%C2%B022'27.0%22W/@39.64,-106.37,17z/data=!3m1!4b1!4m4!3m3!8m2!3d39.6403!4d-106.3742`);
  assert.deepEqual(l, { ll: [39.6403, -106.3742], name: '' });
});
test('copied coordinates', () => {
  assert.deepEqual(parseCoords('39.64030, -106.37420'), [39.6403, -106.3742]); assert.deepEqual(parseCoords('(-8.55, 125.56)'), [-8.55, 125.56]);
  const d = parseCoords(`8°33'00.0"S 125°33'36.0"E`); assert.ok(Math.abs(d[0] + 8.55) < 1e-9 && Math.abs(d[1] - 125.56) < 1e-9);
  assert.equal(parseCoords('99.12, 10.12'), null);
});
test('share links and whole routes say what they are', () => {
  assert.deepEqual(parseMapsLink('https://maps.app.goo.gl/AbC123'), { short: true, name: '' });
  assert.deepEqual(parseMapsLink('Burnt Rancheria Campground\nhttps://maps.app.goo.gl/AbC123?g_st=ic'), { short: true, name: 'Burnt Rancheria Campground' });
  assert.deepEqual(parseMapsLink('https://www.google.com/maps/dir/Tangier/Tarifa,+Spain/@36,-6,9z/data=!4m2'), { route: true });
});
test('search results take the shape the map lookup uses', () => {
  const f = (p, c = [10, 20]) => ({ properties: p, geometry: { coordinates: c } });
  const t = photonHit(f({ name: 'Berlin', state: 'Berlin', country: 'Germany', osm_key: 'place', osm_value: 'city', type: 'city' }, [13.38, 52.51]));
  assert.equal(t.addresstype, 'city'); assert.equal(t.address.city, 'Berlin'); assert.equal(t.lat, 52.51); assert.equal(t.display_name, 'Berlin, Germany');
  const s = photonHit(f({ name: 'Berlin Olympic Stadium', street: 'Olympischer Platz', city: 'Berlin', country: 'Germany', osm_key: 'leisure', osm_value: 'stadium', type: 'house' }));
  assert.equal(s.addresstype, 'stadium'); assert.equal(s.address.city, 'Berlin');
  const st = photonHit(f({ name: 'Colorado', country: 'United States', osm_key: 'place', osm_value: 'state', type: 'state' })); assert.equal(st.addresstype, 'state'); assert.equal(st.address.state, 'Colorado');
  assert.equal(photonHit({ properties: {}, geometry: {} }), null);
});

// A map search hit has to look like what was typed. "Dever airport" (Denver, one letter short) came back as a school.
test('a search hit fits only when a typed word is in its name or town', () => {
  assert.equal(nameFits('Dever airport', 'Devereaux Advanced Behavioral Health Cares School', 'Southborough'), false);
  assert.equal(nameFits('Cancun Mexico', 'Cancún', 'Cancún'), true);
  assert.equal(nameFits('Dever airport', 'Denver International Airport', 'Denver'), true);
  assert.equal(nameFits('Springfield Illinois', 'Lincoln Home', 'Springfield'), true);
  assert.equal(nameFits('airport', 'Anything'), true);   // nothing but filler: nothing to check against
});
test('one slip in a word of four letters or more, two from eight', () => {
  for (const [a, b] of [['dever', 'denver'], ['cancum', 'cancun'], ['albuqerque', 'albuquerque'], ['mineapolis', 'minneapolis']]) assert.ok(sameWord(a, b), a);
  for (const [a, b] of [['dever', 'devereaux'], ['rome', 'nome'.slice(0, 2)], ['lax', 'lux']]) assert.ok(!sameWord(a, b), a);
});
test('airports by name, the exact spelling first', () => {
  const ap = [{ code: 'DEN', name: 'Denver International Airport', place: 'Denver, Colorado' }, { code: 'DOV', name: 'Dover Air Force Base', place: 'Dover, Delaware' },
    { code: 'COS', name: 'City Of Colorado Springs Municipal Airport', place: 'Colorado Springs, Colorado' }, { code: 'CUN', name: 'Cancún International Airport', place: 'Cancún, Mexico' }];
  assert.deepEqual(airportsNamed('Denver airport', ap).map(a => a.code), ['DEN']);
  assert.deepEqual(airportsNamed('Dever airport', ap).map(a => a.code).sort(), ['DEN', 'DOV']);   // the caller takes the nearest
  assert.deepEqual(airportsNamed('cancun intl', ap).map(a => a.code), ['CUN']);
  assert.deepEqual(airportsNamed('Colorado Springs airport', ap).map(a => a.code), ['COS']);
  assert.deepEqual(airportsNamed('airport', ap), []);
});
