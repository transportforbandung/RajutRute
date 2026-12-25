import { findIssues, placeStopPosition as SP, placePlatform as PP } from '../src/core/bus-stops.js';
const N = (id, x, y, tags = {}) => ({
  type: 'node',
  id,
  lat: -6.9 + y / 111320,
  lon: 107.6 + x / (111320 * Math.cos((6.9 * Math.PI) / 180)),
  tags,
});
const xy = (p) =>
  [
    ((p.lon - 107.6) * 111320 * Math.cos((6.9 * Math.PI) / 180)).toFixed(1),
    ((p.lat + 6.9) * 111320).toFixed(1),
  ].join();
const nd = [N(1, 0, 0), N(2, 100, 0), N(3, 200, 0), N(4, 150, 0, { highway: 'crossing' })],
  nodes = new Map(nd.map((n) => [n.id, n]));
const w = { id: 7, nodes: [1, 2, 4, 3], tags: { highway: 'secondary', lanes: '2' } },
  use = new Map([
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 1],
  ]);
const E = [{ way: w, reversed: false }],
  W = [{ way: w, reversed: true }],
  EW = [...E, ...W];
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, g, g === e ? '' : 'expected ' + e);
};
let r = SP(N(9, 60, 6, { name: 'Halte Dago' }), E, nodes, use);
ok(
  'inserted beside platform',
  xy(r) + ' idx' + r.index + ' ' + r.tags.name + ' ' + r.warn.length,
  '60.0,0.0 idx1 Halte Dago 0',
);
r = SP(N(9, 60, -6), E, nodes, use);
ok('right side warned', r.warn[0], 'platform is on the right-hand side of the route');
r = SP(N(9, 60, -6), EW, nodes, use);
ok('used twice: westbound pass chosen', r.pass + ' ' + r.warn.length, '1 0');
r = SP(N(9, 101, 6), E, nodes, use);
ok('moved off junction', xy(r) + ' ' + r.warn, '108.0,0.0 moved away from a junction or crossing');
r = SP(N(9, 150, 6), E, nodes, use);
ok('kept clear of crossing', xy(r) + ' ' + r.action, '142.0,0.0 insert-node');
r = SP(N(9, 60, 90), E, nodes, use);
ok('far platform refused', r.ok, 'false');
const s = N(5, 60, 0, { name: 'Dago', public_transport: 'stop_position' });
nodes.set(5, s);
const w2 = { ...w, nodes: [1, 5, 2, 4, 3] },
  E2 = [{ way: w2, reversed: false }],
  W2 = [{ way: w2, reversed: true }];
r = PP(s, E2, nodes);
ok('platform left, eastbound', xy(r), '60.0,4.7');
r = PP(s, W2, nodes);
ok('platform left, westbound', xy(r), '60.0,-4.7');
ok(
  'both directions asks',
  PP(s, [...E2, ...W2], nodes).why,
  'road is used in both directions: ask which visit',
);
ok('both directions, visit known', xy(PP(s, [...E2, ...W2], nodes, { visit: 1 })), '60.0,-4.7');
const p = N(8, 60, 5, { name: 'Dago' }),
  b = { passes: E2, nodes, useCount: use };
ok(
  'pair without area',
  findIssues({ ...b, visits: [{ platform: p, stop: s }] })[0].fix.action,
  'create-area',
);
ok(
  'half in area',
  JSON.stringify(
    findIssues({
      ...b,
      visits: [{ platform: p, stop: s }],
      areas: [{ id: 3, members: [{ type: 'node', ref: 8 }] }],
    })[0].fix,
  ),
  '{"ok":true,"action":"add-to-area","area":3,"member":"node/5"}',
);
ok(
  'pair in area: no flag',
  findIssues({
    ...b,
    visits: [{ platform: p, stop: s }],
    areas: [
      {
        id: 3,
        members: [
          { type: 'node', ref: 8 },
          { type: 'node', ref: 5 },
        ],
      },
    ],
  }).length,
  '0',
);
ok(
  'existing stop offered, no duplicate',
  findIssues({ ...b, visits: [{ platform: p, stop: null }], allStops: [s] })[0].fix.options[0],
  'node/5',
);
ok(
  'existing platform offered',
  findIssues({ ...b, visits: [{ platform: null, stop: s }], allPlatforms: [p] })[0].fix.element,
  'node/8',
);
// --- is it really missing?
const M = (id, ...r) => ({ id, members: r.map((ref) => ({ type: 'node', ref })) });
const go = (P, S, areas = [], plats = []) => {
  const nn = new Map(nd.map((n) => [n.id, n])),
    ids = [1, 2, 4, 3];
  for (const x of S)
    if (x.on) {
      nn.set(x.id, x);
      ids.push(x.id);
    }
  ids.sort((a, b) => nn.get(a).lon - nn.get(b).lon);
  const way = { ...w, nodes: ids };
  const q = findIssues({
    visits: [{ platform: P, stop: null }],
    passes: [{ way, reversed: false }],
    nodes: nn,
    useCount: use,
    areas,
    allStops: S,
    allPlatforms: [P, ...plats],
  })[0];
  return q.type + ' ' + (q.fix.options || '') + ' ' + ((q.fix.area || q.fix.ifNone?.area)?.action || '');
};
const D = N(20, 60, 5, { name: 'Dago' }),
  sp = (id, x, name, o = {}) => ({
    ...N(id, x, 0, { public_transport: 'stop_position', ...(name ? { name } : {}), ...o }),
    on: true,
  });
ok('truly none -> create + new area', go(D, []), 'no_stop_position  create-area');
ok('truly none, has area -> added to it', go(D, [], [M(3, 20)]), 'no_stop_position  add-to-area');
ok(
  'same name, not in area -> link',
  go(D, [sp(30, 90, 'Dago')], [M(3, 20)]),
  'stop_position_not_linked node/30 add-to-area',
);
ok('unnamed 10 m away -> link', go(D, [sp(30, 70)]), 'stop_position_not_linked node/30 create-area');
ok('unnamed 45 m away -> ask', go(D, [sp(30, 15)]), 'maybe_has_stop_position node/30 create-area');
ok('other name nearby -> ask', go(D, [sp(30, 70, 'Simpang')]), 'maybe_has_stop_position node/30 create-area');
ok(
  'in another area -> ask',
  go(D, [sp(30, 62, 'Dago')], [M(4, 21, 30)], [N(21, 60, -5, { name: 'Dago' })]),
  'maybe_has_stop_position node/30 ask-area',
);
ok(
  'old bus_stop tag on the road -> found',
  go(D, [{ ...N(30, 70, 0, { highway: 'bus_stop', name: 'Dago' }), on: true }]),
  'stop_position_not_linked node/30 create-area',
);
ok('train-only ignored', go(D, [sp(30, 70, 'Dago', { train: 'yes' })]), 'no_stop_position  create-area');
ok(
  'only on another road -> create, warned',
  go(D, [N(30, 60, -20, { public_transport: 'stop_position', name: 'Dago' })]),
  'no_stop_position  create-area',
);
ok(
  'twin across road has area -> ask which',
  go(D, [], [M(4, 21)], [N(21, 60, -5, { name: 'Dago' })]),
  'no_stop_position  ask-area',
);
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
