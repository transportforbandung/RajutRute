// Stops along a route: the small boxes that follow the route, and what is kept from each download.
import { alongBoxes, keepStops, ALONG } from '../src/core/stops-along.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const R = 111320;
const lat0 = -6.9;
const k = Math.cos((lat0 * Math.PI) / 180);
// a point x metres east and y metres north of (107.6, -6.9)
const P = (x, y = 0) => ({ lat: lat0 + y / R, lon: 107.6 + x / (R * k) });
const widthM = (b) => (b[2] - b[0]) * R * k;
const heightM = (b) => (b[3] - b[1]) * R;
const r = (x) => Math.round(x);

// one straight 1 km road east: 5 pieces of 200 m, each about 230 m by 30 m
let b = alongBoxes([[P(0), P(1000)]]);
ok('1 km straight road: 5 boxes', b.length, '5');
ok('box width piece + 2 margins', r(widthM(b[0].box)), String(ALONG.piece + 2 * ALONG.margin));
ok('box height 2 margins', r(heightM(b[0].box)), String(2 * ALONG.margin));
ok('every box small enough for the client', b.every((x) => (x.box[2] - x.box[0]) * (x.box[3] - x.box[1]) < 0.01), 'true');
ok('a box key is its box', b[0].key === b[0].box.join(','), 'true');

// short roads in a row are joined into one piece: 4 roads of 50 m = one box
b = alongBoxes([[P(0), P(50)], [P(50), P(100)], [P(100), P(150)], [P(150), P(200)]]);
ok('four 50 m roads joined', b.length, '1');
// a road drawn the other way is still joined
b = alongBoxes([[P(0), P(50)], [P(100), P(50)]]);
ok('reversed road joined', b.length + ' ' + r(widthM(b[0].box)), '1 130');
// a gap starts a new piece
b = alongBoxes([[P(0), P(50)], [P(500), P(550)]]);
ok('gap: two boxes', b.length, '2');
ok('the gap is not covered', b[0].box[2] < P(500).lon && b[1].box[0] > P(50).lon, 'true');

// an L-shaped road: the corner piece's box covers both legs within the margin
b = alongBoxes([[P(0), P(100), P(100, 100)]]);
ok('L-shape one box', b.length, '1');
ok('L-shape box covers both legs', r(widthM(b[0].box)) + ' ' + r(heightM(b[0].box)), '130 130');

// a road listed twice (both directions in one relation, the store passes each road once, but pieces can fold back)
b = alongBoxes([[P(0), P(100)], [P(100), P(0)]]);
ok('folded back: one box', b.length, '1');
// nothing to load
ok('no roads', alongBoxes([]).length, '0');
ok('road without points', alongBoxes([[], [null, { lat: NaN, lon: 1 }]]).length, '0');
// a one-point road (a node only) still gets a box
ok('single point', alongBoxes([[P(0)]]).length, '1');

// 15 km of roads: about 75 requests
const long = [];
for (let i = 0; i < 150; i++) long.push([P(i * 100), P((i + 1) * 100)]);
ok('15 km: 75 boxes', alongBoxes(long).length, '75');

// keepStops
const els = [
  { type: 'node', id: 1, lat: 0, lon: 0, tags: { highway: 'bus_stop', name: 'A' } },
  { type: 'node', id: 2, lat: 0, lon: 0, tags: { public_transport: 'stop_position', bus: 'yes' } },
  { type: 'node', id: 3, lat: 0, lon: 0, tags: { public_transport: 'stop_position', train: 'yes', railway: 'stop' } },
  { type: 'node', id: 4, lat: 0, lon: 0, tags: { shop: 'bakery' } },
  { type: 'node', id: 5, lat: 0, lon: 0 },
  { type: 'node', id: 6, lat: 0, lon: 0 },
  { type: 'node', id: 7, lat: 0, lon: 0 },
  { type: 'way', id: 10, nodes: [5, 6, 5], tags: { public_transport: 'platform', bus: 'yes', area: 'yes' } },
  { type: 'way', id: 11, nodes: [6, 7], tags: { highway: 'primary' } },
  { type: 'way', id: 12, nodes: [7, 5], tags: { building: 'yes' } },
  { type: 'way', id: 13, nodes: [7, 6], tags: { railway: 'platform', public_transport: 'platform' } },
  { type: 'relation', id: 20, members: [], tags: { public_transport: 'stop_area', name: 'A' } },
  { type: 'relation', id: 21, members: [], tags: { type: 'route', route: 'bus' } },
];
ok('kept', keepStops(els).map((e) => e.type[0] + e.id).sort().join(' '), 'n1 n2 n5 n6 r20 w10');
ok('nothing in, nothing out', keepStops(undefined).length, '0');

process.exitCode = bad ? 1 : 0;
