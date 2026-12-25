// One route -> map features.
import { readFileSync } from 'node:fs';
import { routeFeatures, gapFeatures, roadFeatures, stationFeatures, partFeatures } from '../src/core/route-map.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const N = new Map([
  [1, { lat: 0, lon: 0 }],
  [2, { lat: 0, lon: 1 }],
  [3, { lat: 0, lon: 2 }],
  [4, { lat: 1, lon: 2, tags: { public_transport: 'platform' } }],
]);
const W = new Map([
  [10, { nodes: [1, 2], tags: {} }],
  [11, { nodes: [3, 2], tags: {} }], // drawn against its node order
]);
const get = (t, id) => (t === 'node' ? N : t === 'way' ? W : new Map()).get(id);
const r = routeFeatures(
  {
    members: [
      { type: 'node', ref: 4, role: 'platform' },
      { type: 'node', ref: 2, role: 'stop' },
      { type: 'way', ref: 10, role: '' },
      { type: 'way', ref: 11, role: '' },
      { type: 'way', ref: 12, role: '' },
    ],
  },
  get,
);
ok('lines follow driving order', r.lines.features.map((f) => f.geometry.coordinates.map((c) => c[0]).join('')), '["01","12"]');
ok('direction known', r.lines.features.map((f) => f.properties.known), '[true,true]');
ok('stops', r.stops.features.map((f) => f.properties.key + ':' + f.properties.kind), '["node/4:platform","node/2:stop"]');
ok('missing member reported', r.missing, '["way/12"]');
ok('bounds', r.bounds, '[0,0,2,1]');

const { elements: e } = JSON.parse(readFileSync(new URL('./fixtures/route-4432958.json', import.meta.url)));
const M = { node: new Map(), way: new Map(), relation: new Map() };
for (const x of e) M[x.type].set(x.id, x);
const B = routeFeatures(e.at(-1), (t, id) => M[t].get(id));
ok('Bandung 4432958: every member drawn', B.missing, '[]');
ok('Bandung 4432958: pieces numbered from the start, 27 in all', [B.lines.features[0].properties.piece, Math.max(...B.lines.features.map((f) => f.properties.piece))], '[0,26]');
ok('first piece: only roads up to the first break', B.lines.features.filter((f) => f.properties.piece === 0).every((f, i) => f.properties.pass === i), 'true');
ok('Bandung 4432958: one line per road member', B.lines.features.length, String(e.at(-1).members.filter((m) => m.type === 'way').length));

const gf = gapFeatures(
  [
    { after: 0, from: 1, to: 3, metres: 222 },
    { after: 1, from: 2, to: 2, metres: 0 },
    { after: 2, from: 1, to: 77, metres: 5 },
  ],
  get,
);
ok('gap: its two ends as points, no line across', gf.features.slice(0, 2).map((f) => [f.geometry.type, f.properties.end]), '[["Point","from"],["Point","to"]]');
ok('gap at one point (wrong direction): one point', gf.features.filter((f) => f.properties.n === 1).length, '1');
ok('unloaded end: only the loaded end shown', gf.features.filter((f) => f.properties.n === 2).length, '1');
const rf = roadFeatures([{ id: 10, nodes: [1, 2], tags: { name: 'Jl. X' } }, { id: 12, nodes: [1, 77], tags: {} }], get);
ok('road to add: a line with its name', [rf.features.length, rf.features[0].properties.key, rf.features[0].properties.name], '[1,"way/10","Jl. X"]');

const btn = [{ station: { type: 'node', id: 20, lat: 1, lon: 2, tags: { name: 'A' } } }, { station: { type: 'way', id: 21, lat: 1, lon: 3, tags: {} } }, { station: { type: 'node', id: 22, lat: 1, lon: 4, tags: {} } }];
const sf = stationFeatures(btn, new Map([['node/20', { stop: {}, platform: {} }], ['way/21', { stop: {}, platform: null }]]), ['node/22']);
ok('station buttons: key and status', sf.features.map((x) => [x.properties.key, x.properties.status]), '[["station/node/20","both"],["station/way/21","part"],["station/node/22","again"]]');
const pf = partFeatures(
  { stops: [{ id: 3, lat: 0, lon: 0 }], otherTracks: [{ id: 6, lat: 0, lon: 1 }], platforms: [{ type: 'way', id: 9, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }], nextToRoute: true }] },
  { stop: 'node/3' },
);
ok('station parts: kinds, chosen, platform as a line', pf.features.map((x) => [x.properties.kind, x.properties.chosen, x.geometry.type]), '[["stop",true,"Point"],["other",false,"Point"],["platform",false,"LineString"]]');
ok('no station open: nothing', partFeatures(null).features.length, '0');

console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;

// ===== split directions =====
{
  const { directionFeatures } = await import('../src/core/route-map.js');
  const el = {
    'node/1': { lat: 0, lon: 0 },
    'node/2': { lat: 0, lon: 0.01 },
    'way/10': { nodes: [1, 2] },
    'way/11': { nodes: [2, 1] },
    'way/12': { nodes: [1, 2] },
    'way/13': { nodes: [1, 2] },
    'way/14': { nodes: [1, 2] },
  };
  const get = (t, id) => el[`${t}/${id}`];
  const side = new Map([[10, 'out'], [11, 'back'], [12, 'both'], [13, 'none'], [14, 'none']]);
  const f = directionFeatures(side, new Set([14]), 'out', { a: { lat: 0, lon: 0 }, b: null }, get);
  const got = f.features.map((x) => `${x.properties.key}:${x.properties.side ?? x.properties.label}`).join(' ');
  const want = 'way/11:other way/13:none way/14:open end/a:A';
  console.log(got === want ? 'ok  ' : 'FAIL', 'direction features', '->', got);
  if (got !== want) process.exitCode = 1;
}
