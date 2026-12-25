import {
  stationButtons as SB,
  stationOptions as SO,
  newStopPosition as NS,
  syncPicks as SY,
} from '../src/core/stations.js';
const C = Math.cos((6.9 * Math.PI) / 180),
  N = (id, x, y, tags = {}) => ({
    type: 'node',
    id,
    lat: -6.9 + y / 111320,
    lon: 107.6 + x / (111320 * C),
    tags,
  });
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, g === e ? g : g + ' expected ' + e);
};
const sp = { public_transport: 'stop_position', railway: 'stop', train: 'yes' };
const nd = [
    N(1, -3000, 0),
    N(2, -200, 0),
    N(3, 0, 0, sp),
    N(4, 200, 0),
    N(5, 3000, 0),
    N(6, 0, 5, sp),
    N(7, 0, 80),
  ],
  nodes = new Map(nd.map((n) => [n.id, n]));
const w = (id, ...n) => ({ way: { id, nodes: n }, reversed: false }),
  A = [w(10, 1, 2), w(11, 2, 3, 4), w(12, 4, 5)],
  B = [w(10, 1, 2), w(13, 2, 6, 4), w(12, 4, 5)],
  use = new Map([
    [2, 3],
    [4, 3],
  ]);
const st = (id, x, y, t = 'station') => N(id, x, y, { railway: t, name: 'S' + id });
ok(
  'stations in travel order, 300 m, halts too',
  SB([st(52, 2500, -100, 'halt'), st(51, 0, 40), st(53, 1000, 310), st(54, 1500, 290)], A, nodes).map(
    (b) => b.station.id,
  ),
  '51,54,52',
);
const rect = (id, x1, y1, x2, y2) => ({
  type: 'way',
  id,
  geometry: [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
    [x1, y1],
  ].map(([x, y]) => N(0, x, y)),
});
const D = {
  stops: [nd[2], nd[5], N(8, 0, 0, { public_transport: 'stop_position', bus: 'yes' })],
  platforms: [rect(61, -80, 7, 80, 12), rect(60, -80, -6, 80, -1.7), rect(62, -80, 30, 80, 35)],
};
const o = SO(D, A);
ok(
  'stop on our track selectable',
  o.stops.map((s) => s.id),
  '3',
);
ok(
  'other track shown separately, bus ignored',
  o.otherTracks.map((s) => s.id),
  '6',
);
ok(
  'platforms: nearest first, * = next to route',
  o.platforms(nodes).map((p) => p.id + (p.nextToRoute ? '*' : '')),
  '60*,61*,62',
);
let r = NS(N(0, 60, 6), st(51, 0, 0), A, nodes, use);
ok(
  'add on tapped track, existing one offered',
  r.ok + ' way' + r.way + ' idx' + r.index + ' ' + r.existing + ' ' + r.tags.name,
  'true way11 idx2 node/3 S51',
);
ok('refused at switch', NS(N(0, 198, 2), st(51, 0, 0), A, nodes, use).ok, 'false');
ok('refused far from track', NS(N(0, 60, 60), st(51, 0, 0), A, nodes, use).ok, 'false');
const picks = [
    { stop: nd[2], platform: { id: 60 } },
    { stop: nd[0], platform: { id: 9 } },
  ],
  near = () => 99;
ok(
  'reroute drops only that station',
  JSON.stringify([
    SY(picks, B, nodes, near).keep.length,
    SY(picks, B, nodes, near).dropped.map((p) => p.stop.id),
  ]),
  '[1,[3]]',
);
ok(
  'split track keeps pick',
  SY(picks, [w(10, 1, 2), w(11, 2, 3), w(99, 3, 4), w(12, 4, 5)], nodes, near).dropped.length,
  '0',
);
// long route: 500 km, 10k points, 800 stations
const big = [...Array(10000)].map((_, i) => N(1000 + i, i * 50, Math.sin(i / 90) * 800)),
  bn = new Map(big.map((n) => [n.id, n])),
  br = [...Array(1111)].map((_, j) => w(5000 + j, ...big.slice(j * 9, j * 9 + 10).map((n) => n.id))),
  ss = [...Array(800)].map((_, i) => st(90000 + i, i * 620, 0));
let t = performance.now();
const q = SB(ss, br, bn).length;
console.log('500 km route, 800 stations:', (performance.now() - t).toFixed(0) + ' ms,', q, 'buttons');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
