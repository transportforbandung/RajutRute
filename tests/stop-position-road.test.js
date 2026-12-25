// Stop position: reusing a road node within 5 m, and choosing which road it goes on (stopRoads + placeStopPosition { way }).
import { placeStopPosition as SP, stopRoads, FIXES } from '../src/core/bus-stops.js';
const N = (id, x, y, tags = {}) => ({
  type: 'node',
  id,
  lat: -6.9 + y / 111320,
  lon: 107.6 + x / (111320 * Math.cos((6.9 * Math.PI) / 180)),
  tags,
});
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, g, g === e ? '' : 'expected ' + e);
};
// main road 7 along y = 0 (junction at x = 100), plain shape nodes at x = 57, 64, 104, 111; service road 8 along y = 10
const nd = [N(1, 0, 0), N(57, 57, 0), N(64, 64, 0), N(2, 100, 0), N(104, 104, 0), N(111, 111, 0), N(3, 200, 0), N(11, 0, 10), N(12, 200, 10)];
const nodes = new Map(nd.map((n) => [n.id, n]));
const main = { id: 7, nodes: [1, 57, 64, 2, 104, 111, 3], tags: { highway: 'primary' } },
  service = { id: 8, nodes: [11, 12], tags: { highway: 'service' } };
const use = new Map([[1, 2], [2, 2], [3, 2], [11, 2], [12, 2]]);
const E = [{ way: main, reversed: false }];
ok('reuse radius is 5 m', FIXES.reuseNode, '5');
let r = SP(N(9, 60, 6), E, nodes, use);
ok('closest plain node within 5 m is reused', r.action + ' ' + r.node, 'tag-existing-node 57');
r = SP(N(9, 105, 6), E, nodes, use);
ok('node too close to a junction is not reused', r.action + ' ' + r.node, 'tag-existing-node 111');
r = SP(N(9, 150, 6), E, nodes, use);
ok('no node within 5 m: inserted', r.action, 'insert-node');
// a two-way service road closer to the platform than the main road
const both = [...E, { way: service, reversed: false }, { way: service, reversed: true }];
const roads = stopRoads(N(9, 60, 6), both, nodes);
ok('roads listed once each, closest first', roads.map((x) => `${x.way}:${Math.round(x.distance)}:${x.left}`).join(' '), '8:4:true 7:6:true');
r = SP(N(9, 60, 6), both, nodes, use);
ok('default: the closest road', r.way, '8');
r = SP(N(9, 60, 6), both, nodes, use, { way: 7 });
ok('chosen road is used', r.way + ' ' + r.node, '7 57');
ok('chosen road not near', SP(N(9, 60, 6), both, nodes, use, { way: 99 }).why, 'chosen road is not near');
ok('far roads are not listed', stopRoads(N(9, 60, 90), both, nodes).length, '0');
console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
