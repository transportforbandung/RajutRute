// Train stops: stations along the route, the user's picks, travel order, clearing after a track change.
import { stationButtons } from '../src/core/stations.js';
import { pointsOf, asStation, mergeStations, picksByStation, placePick, clearOffTrack, useCountOf, isTrainPlatform } from '../src/core/train-stops.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const C = Math.cos((6.9 * Math.PI) / 180);
const N = (id, x, y, tags = {}) => ({ type: 'node', id, lat: -6.9 + y / 111320, lon: 107.6 + x / (111320 * C), tags });
const sp = { public_transport: 'stop_position', railway: 'stop', train: 'yes' };
const pf = { public_transport: 'platform', railway: 'platform' };
const E = new Map();
const put = (e) => E.set(`${e.type}/${e.id}`, e);
[
  N(1, -1000, 0),
  N(2, -500, 0),
  N(3, 0, 0, sp),
  N(4, 1000, 0),
  N(5, 2000, 0, sp),
  N(9, 0, 8, pf),
  N(10, 2000, 8, pf),
  N(20, 0, 40, { railway: 'station', name: 'A' }),
  N(21, 2000, 40, { railway: 'halt', name: 'B' }),
  N(31, -1050, 30),
  N(32, -950, 50),
].forEach(put);
put({ type: 'way', id: 100, nodes: [1, 2, 3], tags: { railway: 'rail' } });
put({ type: 'way', id: 101, nodes: [3, 4, 5], tags: { railway: 'rail' } });
put({ type: 'way', id: 30, nodes: [31, 32, 31], tags: { railway: 'station', name: 'C' } });
put({ type: 'relation', id: 40, members: [{ type: 'way', ref: 30, role: 'outer' }], tags: { type: 'multipolygon' } });
const get = (t, id) => E.get(`${t}/${id}`);
const route = [
  { way: get('way', 100), reversed: false },
  { way: get('way', 101), reversed: false },
];
const nodes = new Map([...E.values()].filter((e) => e.type === 'node').map((e) => [e.id, e]));

ok('points of a node', pointsOf(get('node', 3), get).length, '1');
ok('points of a way', pointsOf(get('way', 30), get).length, '3');
ok('points of a relation: its ways', pointsOf(get('relation', 40), get).length, '3');
ok('points of something not loaded', pointsOf(undefined, get), '[]');
const sc = asStation(get('way', 30), get);
ok('station area: placed at its centre', [sc.type, Math.round((sc.lon - 107.6) * 111320 * C)], '["way",-1000]');
ok('not a station', asStation(get('node', 3), get), 'null');
ok(
  'live copy replaces the file copy',
  mergeStations([{ type: 'node', id: 20, tags: { name: 'old' } }], [{ type: 'node', id: 20, tags: { name: 'new' } }]).map((s) => s.tags.name),
  '["new"]',
);

const buttons = stationButtons([get('node', 20), get('node', 21), sc], route, nodes);
ok('three stations along the route, in travel order', buttons.map((b) => b.station.tags.name), '["C","A","B"]');

const stopsA = [
  { type: 'node', ref: 3, role: 'stop' },
  { type: 'node', ref: 9, role: 'platform' },
];
const byA = picksByStation(stopsA, buttons, get);
ok('picks found at station A', [byA.picks.get('node/20').stop.ref, byA.picks.get('node/20').platform.ref], '[3,9]');
ok('nothing picked at B yet', byA.picks.get('node/21').stop, 'null');

const withB = placePick(stopsA, [], { stop: { type: 'node', ref: 5 }, platform: { type: 'node', ref: 10 } }, route, get);
ok('B goes after A (travel order)', withB.map((m) => m.ref), '[3,9,5,10]');
const onlyB = [
  { type: 'node', ref: 5, role: 'stop' },
  { type: 'node', ref: 10, role: 'platform' },
];
ok(
  'A added later goes before B',
  placePick(onlyB, [], { stop: { type: 'node', ref: 3 }, platform: { type: 'node', ref: 9 } }, route, get).map((m) => m.ref),
  '[3,9,5,10]',
);
const exitOnly = [{ type: 'node', ref: 3, role: 'stop_exit_only' }];
ok(
  'replacing keeps the role suffix',
  placePick(exitOnly, exitOnly, { stop: { type: 'node', ref: 3 }, platform: { type: 'node', ref: 9 } }, route, get),
  '[{"type":"node","ref":3,"role":"stop_exit_only"},{"type":"node","ref":9,"role":"platform"}]',
);
ok('removing a pick (nothing chosen)', placePick(withB, stopsA, { stop: null, platform: null }, route, get).map((m) => m.ref), '[5,10]');
ok('platform only', placePick([], [], { stop: null, platform: { type: 'node', ref: 9 } }, route, get), '[{"type":"node","ref":9,"role":"platform"}]');

const shorter = [{ way: get('way', 101), reversed: false }];
const off = clearOffTrack(withB, buttons, [{ way: { id: 102, nodes: [4, 5] }, reversed: false }], get);
ok('track at A removed: A cleared with its platform', [off.stops.map((m) => m.ref), off.cleared], '[[5,10],["node/20"]]');
ok('stop still on the track: nothing cleared', clearOffTrack(withB, buttons, shorter, get).cleared, '[]');
ok('ways per node', [...useCountOf([get('way', 100), get('way', 101)])].filter(([, c]) => c > 1), '[[3,2]]');

ok('train platform', isTrainPlatform({ railway: 'platform' }), 'true');
ok('PTv2 platform at a station', isTrainPlatform({ public_transport: 'platform', train: 'yes' }), 'true');
ok('bus stop is not a train platform', isTrainPlatform({ public_transport: 'platform', highway: 'bus_stop', bus: 'yes' }), 'false');
ok('bus platform without highway tag', isTrainPlatform({ public_transport: 'platform', bus: 'yes' }), 'false');

process.exitCode = bad ? 1 : 0;
