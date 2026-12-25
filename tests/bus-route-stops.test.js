// Bus stops on a route: platform buttons, visits in the stop list, which stop position a platform can use, map features.
import { pairStops } from '../src/core/bus-stops.js';
import { isBusPlatform, isBusStopPosition, modeOf, asPoint, platformButtons, visitsOf, stopChoices, stopsOffRoute, usedByOthers } from '../src/core/bus-route-stops.js';
import { placePick } from '../src/core/train-stops.js';
import { busStopFeatures, busPartFeatures } from '../src/core/route-map.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const C = Math.cos((6.9 * Math.PI) / 180);
const N = (id, x, y, tags = {}) => ({ type: 'node', id, lat: -6.9 + y / 111320, lon: 107.6 + x / (111320 * C), tags });
const sp = (name) => ({ public_transport: 'stop_position', bus: 'yes', ...(name ? { name } : {}) });
const pf = (name) => ({ public_transport: 'platform', highway: 'bus_stop', bus: 'yes', name });
const E = new Map();
const put = (e) => E.set(`${e.type}/${e.id}`, e);
// way 200 runs east along y = 0, then way 202 comes back west along y = -12 (a dual carriageway)
[
  N(1, -500, 0),
  N(13, -200, 0, sp()), // S6
  N(2, 0, 0, sp('Dago')), // S1
  N(3, 20, 0, sp()), // S2
  N(6, 300, 0, sp('Lembang')), // S4
  N(4, 500, 0),
  N(10, 500, -12),
  N(11, -170, -12, sp()), // S7
  N(12, -500, -12),
  N(20, -500, 20),
  N(21, 0, 20, sp('Dago')), // S3, on another road
  N(22, 500, 20),
  N(30, 0, 8, pf('Halte Dago')), // A, left of the eastbound road
  N(31, 300, -5, pf('Halte Lembang')), // B, nearer the eastbound road
  N(32, 0, 100, pf('Halte Jauh')), // C, too far
  N(33, -200, -14, pf()), // D, between the carriageways
  N(34, 2000, 2000, pf('Halte Lain')), // E, in the route but far away
  N(40, 3000, 3000, sp('Sendiri')), // S9
].forEach(put);
put({ type: 'way', id: 200, nodes: [1, 13, 2, 3, 6, 4], tags: { highway: 'primary' } });
put({ type: 'way', id: 202, nodes: [4, 10, 11, 12], tags: { highway: 'primary', oneway: 'yes' } });
put({ type: 'way', id: 201, nodes: [20, 21, 22], tags: { highway: 'residential' } });
const get = (t, id) => E.get(`${t}/${id}`);
const nodes = { get: (id) => get('node', id) };
const route = [
  { way: get('way', 200), reversed: false },
  { way: get('way', 202), reversed: false },
];
const m = (id) => ({ type: 'node', ref: id });
const areas = [
  { id: 900, members: [m(30), m(2), m(3), m(21)] },
  { id: 901, members: [m(33), m(13), m(11)] },
];
const all = [...E.values()].filter((e) => e.type === 'node');
const platforms = all.filter((e) => isBusPlatform(e.tags));
const stops = all.filter((e) => isBusStopPosition(e.tags));
const pairs = pairStops(platforms, stops, areas);

// --- what counts as a bus stop ---
ok('bus platform', isBusPlatform(pf('X')), 'true');
ok('old style bus stop', isBusPlatform({ highway: 'bus_stop' }), 'true');
ok('train platform is not a bus platform', isBusPlatform({ public_transport: 'platform', railway: 'platform', train: 'yes' }), 'false');
ok('platform for trains only', isBusPlatform({ public_transport: 'platform', train: 'yes' }), 'false');
ok('platform for trains and buses', isBusPlatform({ public_transport: 'platform', train: 'yes', bus: 'yes' }), 'true');
ok('bus stop position', isBusStopPosition(sp()), 'true');
ok('train stop position is not a bus one', isBusStopPosition({ public_transport: 'stop_position', railway: 'stop', train: 'yes' }), 'false');
ok('mode of an angkot route', modeOf({ route: 'share_taxi' }), 'share_taxi');
ok('mode of something else', modeOf({ route: 'ferry' }), 'bus');
ok('a way is placed at its centre', asPoint({ type: 'way', id: 5, nodes: [1, 4], tags: {} }, get).lon.toFixed(6), (107.6).toFixed(6));
ok('a node without position', asPoint({ type: 'node', id: 9 }, get), 'null');

// --- platform buttons ---
const buttons = platformButtons(platforms, route, nodes, new Set(["node/34"]));
ok('buttons near the route, in travel order, plus one in the route', buttons.map((b) => b.platform.id), '[30,31,34,33]');
ok('platform 100 m away has no button', buttons.some((b) => b.platform.id === 32), 'false');
ok('distance of a platform to the route', Math.round(buttons[0].distance), '8');
const far = buttons.find((b) => b.platform.id === 34);
ok('far platform in the route is kept and marked', [far.inRoute, far.distance > 1000], '[true,true]');
ok('platform not in the route', buttons[0].inRoute, 'false');
ok('no route: only platforms in the route', platformButtons(platforms, [], nodes, new Set(['node/30'])).map((b) => b.platform.id), '[30]');

// --- which stop position a platform can use ---
const a = stopChoices(get('node', 30), pairs.get('node/30'), route, nodes);
ok('platform A: stop positions of its stop_area', a.choices.map((c) => c.key).sort(), '["node/2","node/21","node/3"]');
ok('one on another road cannot be chosen', a.choices.find((c) => c.key === 'node/21').onRoute, 'false');
ok('on the route, platform on the left', a.choices.find((c) => c.key === 'node/2').left, 'true');
ok('nearest on the left is preselected', a.preselect, 'node/2');
const d = stopChoices(get('node', 33), pairs.get('node/33'), route, nodes);
ok('platform D: two stop positions', d.choices.map((c) => c.key).sort(), '["node/11","node/13"]');
ok('D is on the right of the eastbound road', d.choices.find((c) => c.key === 'node/13').left, 'false');
ok('D is on the left of the westbound road', d.choices.find((c) => c.key === 'node/11').left, 'true');
ok('left side wins over a nearer one on the right', d.preselect, 'node/11');
ok('no pairing: nothing preselected', stopChoices(get('node', 33), [], route, nodes).preselect, 'null');
const notAuto = pairs.get('node/33').map((x) => ({ ...x, auto: false }));
ok('only pairings that fit by name or area are preselected', stopChoices(get('node', 33), notAuto, route, nodes).preselect, 'null');

// --- visits ---
const list = [
  { type: 'node', ref: 2, role: 'stop' },
  { type: 'node', ref: 30, role: 'platform' },
  { type: 'node', ref: 31, role: 'platform_entry_only' },
  { type: 'node', ref: 6, role: 'stop' },
  { type: 'node', ref: 40, role: 'stop' },
  { type: 'node', ref: 34, role: 'platform' },
];
const v = visitsOf(list, pairs, get);
const show = (x) => `${x.platform?.ref ?? '-'}+${x.stop?.ref ?? '-'}`;
ok('visits: stop before its platform, stop after, alone, platform alone', v.map(show), '["30+2","31+6","-+40","34+-"]');
ok('a stop far from any platform stays alone', visitsOf([list[4], list[5]], new Map(), get).map(show), '["-+40","34+-"]');
ok('a stop is used by one platform only', visitsOf([list[1], list[0], { type: 'node', ref: 30, role: 'platform' }], pairs, get).map(show), '["30+2","30+-"]');
ok('other roles are left out', visitsOf([{ type: 'node', ref: 2, role: '' }], pairs, get).length, '0');

// --- stops off the route ---
ok('stop position on another road', stopsOffRoute([{ type: 'node', ref: 21, role: 'stop' }, list[0]], route), '["node/21"]');
ok('platforms are not checked', stopsOffRoute([list[1]], route), '[]');

// --- saving a choice keeps everything else (placePick) ---
const next = placePick(list, [list[1], list[0]], { stop: { type: 'node', ref: 3 }, platform: { type: 'node', ref: 30 } }, route, get);
ok('changing the stop position of A', next.map((x) => `${x.ref}:${x.role}`), JSON.stringify(['3:stop', '30:platform', '31:platform_entry_only', '6:stop', '40:stop', '34:platform']));
const added = placePick(list.slice(0, 2), [], { stop: { type: 'node', ref: 13 }, platform: { type: 'node', ref: 33 } }, route, get);
ok('a new visit goes where the route passes it', added.map((x) => x.ref), '[13,33,2,30]');

// --- map ---
const inList = new Set(list.map((x) => `${x.type}/${x.ref}`));
const f = busStopFeatures(platformButtons(platforms, route, nodes, inList), v, pairs).features;
const p = (id) => f.find((x) => x.properties.kind === 'platform' && x.properties.key === `node/${id}`).properties.status;
ok('platform with stop position in the route', p(30), 'in');
ok('platform in the route without one', p(34), 'part');
ok('platform not in the route', p(33), 'out');
ok('several stop positions: linked dots', f.filter((x) => x.properties.key === 'node/30' && x.properties.kind === 'link').length, '3');
ok('dots of A', f.filter((x) => x.properties.kind === 'position').map((x) => x.properties.key).slice(0, 3).sort(), '["node/2","node/21","node/3"]');
ok('the one in the route is marked', f.find((x) => x.properties.key === 'node/2' && x.properties.kind === 'position').properties.used, 'true');
ok('one stop position: nothing extra', f.some((x) => x.properties.kind === 'link' && x.properties.key === 'node/31'), 'false');
ok('a dot shared by two platforms is drawn once', new Set(f.filter((x) => x.properties.kind === 'position').map((x) => x.properties.key)).size === f.filter((x) => x.properties.kind === 'position').length, 'true');
const parts = busPartFeatures({
  choices: a.choices,
  choice: 'node/2',
  platform: get('node', 30),
  preview: { lat: -6.9, lon: 107.6 },
}).features.map((x) => `${x.properties.key}:${x.properties.kind}:${x.properties.chosen}`);
ok('open stop on the map', parts.sort(), JSON.stringify(['new:new:true', 'node/21:other:false', 'node/2:stop:true', 'node/30:platform:false', 'node/3:stop:false']));
ok('nothing open', busPartFeatures(null).features.length, '0');


// stop positions and platforms other visits of the route already use
{
  const V = [
    { platform: { type: 'node', ref: 10 }, stop: { type: 'node', ref: 1 } },
    { platform: { type: 'node', ref: 11 }, stop: { type: 'node', ref: 2 } },
    { platform: { type: 'node', ref: 12 }, stop: null },
    { platform: null, stop: { type: 'node', ref: 3 } },
  ];
  const u = usedByOthers(V, 'node/10');
  ok('used: stop positions of other platforms only', JSON.stringify([...u.stops]), '[["node/2","node/11"]]');
  ok('used: platforms paired with other stop positions', JSON.stringify([...u.platforms]), '[["node/11","node/2"]]');
  ok('used: open stop position leaves its own pair out', JSON.stringify([...usedByOthers(V, 'node/2').stops]), '[["node/1","node/10"]]');
  ok('used: no visits', usedByOthers(undefined, 'node/1').stops.size, '0');
}

process.exitCode = bad ? 1 : 0;
