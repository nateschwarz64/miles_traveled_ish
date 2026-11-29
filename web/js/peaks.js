// Colorado's 58 named fourteeners: [name, range, feet, lat, lng].
// The 53 ranked peaks are from Wikipedia's "List of Colorado fourteeners"; the five unranked ones
// (North Maroon, El Diente, Mount Cameron, Conundrum, North Eolus) are the extra peaks 14ers.com counts.
export const FOURTEENERS = [
  ['Mount Elbert', 'Sawatch Range', 14440, 39.1178, -106.4454], ['Mount Massive', 'Sawatch Range', 14428, 39.1875, -106.4757],
  ['Mount Harvard', 'Sawatch Range', 14421, 38.9244, -106.3207], ['Blanca Peak', 'Sangre de Cristo Range', 14351, 37.5775, -105.4856],
  ['La Plata Peak', 'Sawatch Range', 14343, 39.0294, -106.4729], ['Uncompahgre Peak', 'San Juan Mountains', 14321, 38.0717, -107.4621],
  ['Crestone Peak', 'Sangre de Cristo Range', 14300, 37.9669, -105.5855], ['Mount Lincoln', 'Mosquito Range', 14293, 39.3515, -106.1116],
  ['Castle Peak', 'Elk Mountains', 14279, 39.0097, -106.8614], ['Grays Peak', 'Front Range', 14278, 39.6339, -105.8176],
  ['Mount Antero', 'Sawatch Range', 14276, 38.6741, -106.2462], ['Torreys Peak', 'Front Range', 14275, 39.6428, -105.8212],
  ['Quandary Peak', 'Mosquito Range', 14271, 39.3973, -106.1064], ['Mount Blue Sky', 'Front Range', 14271, 39.5883, -105.6438],
  ['Longs Peak', 'Front Range', 14259, 40.2550, -105.6151], ['Mount Wilson', 'San Miguel Mountains', 14252, 37.8391, -107.9916],
  ['Mount Cameron', 'Mosquito Range', 14238, 39.3463, -106.1189], ['Mount Shavano', 'Sawatch Range', 14231, 38.6192, -106.2393],
  ['Mount Princeton', 'Sawatch Range', 14204, 38.7492, -106.2424], ['Mount Belford', 'Sawatch Range', 14203, 38.9607, -106.3607],
  ['Crestone Needle', 'Sangre de Cristo Range', 14203, 37.9647, -105.5766], ['Mount Yale', 'Sawatch Range', 14200, 38.8442, -106.3138],
  ['Mount Bross', 'Mosquito Range', 14178, 39.3354, -106.1077], ['Kit Carson Mountain', 'Sangre de Cristo Range', 14171, 37.9797, -105.6026],
  ['El Diente Peak', 'San Miguel Mountains', 14165, 37.8394, -108.0053], ['Maroon Peak', 'Elk Mountains', 14163, 39.0708, -106.9890],
  ['Tabeguache Peak', 'Sawatch Range', 14162, 38.6255, -106.2509], ['Mount Oxford', 'Sawatch Range', 14160, 38.9648, -106.3388],
  ['Mount Sneffels', 'Sneffels Range', 14158, 38.0038, -107.7923], ['Mount Democrat', 'Mosquito Range', 14155, 39.3396, -106.1400],
  ['Capitol Peak', 'Elk Mountains', 14137, 39.1503, -107.0829], ['Pikes Peak', 'Front Range', 14115, 38.8405, -105.0442],
  ['Snowmass Mountain', 'Elk Mountains', 14099, 39.1188, -107.0665], ['Windom Peak', 'Needle Mountains', 14093, 37.6212, -107.5919],
  ['Mount Eolus', 'Needle Mountains', 14090, 37.6218, -107.6227], ['Challenger Point', 'Sangre de Cristo Range', 14087, 37.9804, -105.6066],
  ['Mount Columbia', 'Sawatch Range', 14077, 38.9039, -106.2975], ['Missouri Mountain', 'Sawatch Range', 14074, 38.9476, -106.3785],
  ['Humboldt Peak', 'Sangre de Cristo Range', 14070, 37.9762, -105.5552], ['Mount Bierstadt', 'Front Range', 14065, 39.5826, -105.6688],
  ['Sunlight Peak', 'Needle Mountains', 14065, 37.6274, -107.5959], ['Conundrum Peak', 'Elk Mountains', 14060, 39.0153, -106.8633],
  ['Handies Peak', 'San Juan Mountains', 14058, 37.9130, -107.5044], ['Culebra Peak', 'Culebra Range', 14053, 37.1224, -105.1858],
  ['Ellingwood Point', 'Sangre de Cristo Range', 14048, 37.5826, -105.4927], ['Mount Lindsey', 'Sangre de Cristo Range', 14048, 37.5837, -105.4449],
  ['Little Bear Peak', 'Sangre de Cristo Range', 14043, 37.5666, -105.4972], ['Mount Sherman', 'Mosquito Range', 14043, 39.2250, -106.1699],
  ['Redcloud Peak', 'San Juan Mountains', 14041, 37.9410, -107.4219], ['North Eolus', 'Needle Mountains', 14039, 37.6253, -107.6208],
  ['Pyramid Peak', 'Elk Mountains', 14025, 39.0717, -106.9502], ['Wilson Peak', 'San Miguel Mountains', 14023, 37.8603, -107.9847],
  ['San Luis Peak', 'La Garita Mountains', 14022, 37.9868, -106.9313], ['Wetterhorn Peak', 'San Juan Mountains', 14021, 38.0607, -107.5109],
  ['North Maroon Peak', 'Elk Mountains', 14014, 39.0761, -106.9874], ['Mount of the Holy Cross', 'Sawatch Range', 14011, 39.4668, -106.4817],
  ['Huron Peak', 'Sawatch Range', 14010, 38.9455, -106.4381], ['Sunshine Peak', 'San Juan Mountains', 14007, 37.9228, -107.4256],
].map(([name, range, ft, lat, lng]) => ({ name, range, ft, ll: [lat, lng] }));

const ALIAS = { evans: 'Mount Blue Sky', 'mount evans': 'Mount Blue Sky', 'mt evans': 'Mount Blue Sky', pikes: 'Pikes Peak', longs: 'Longs Peak', 'holy cross': 'Mount of the Holy Cross' };
// "Quandary", "Mt. Elbert", "elbert" and "Mount Elbert" are all the same peak
const core = s => String(s || '').toLowerCase().replace(/[.,']/g, '').replace(/\b(mount|mt|peak|mountain|point)\b/g, '').replace(/\s+/g, ' ').trim();
export function findFourteener(name) {
  const lc = String(name || '').toLowerCase().replace(/\./g, '').trim(); if (!lc) return null;
  if (ALIAS[lc]) return FOURTEENERS.find(p => p.name === ALIAS[lc]);
  return FOURTEENERS.find(p => p.name.toLowerCase() === lc) || FOURTEENERS.find(p => core(p.name) === core(lc) && core(lc)) || null;
}
// the 14er a summit row is for (by name), or null for any other mountain
export const fourteenerOf = s => findFourteener(s && s.peak);
