// Repairing a route by hand: gaps, where a new road goes, what a tap means, start and end choices.
import { readFileSync } from 'node:fs';
import { gapsOf, placeNewRoad, tapRoad, changeWays, endChoices, usableWay, isRail } from '../src/core/route-repair.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};

// a straight street, 1 to 5, about 111 m between nodes; ways a b c d in a row
const N = new Map([1, 2, 3, 4, 5].map((i) => [i, { lat: 0, lon: (i - 1) * 0.001 }]));
const W = new Map([
  [10, { id: 10, nodes: [1, 2], tags: { highway: 'residential', name: 'Jl. A' } }],
  [11, { id: 11, nodes: [2, 3], tags: { highway: 'residential' } }],
  [12, { id: 12, nodes: [3, 4], tags: { highway: 'residential' } }],
  [13, { id: 13, nodes: [4, 5], tags: { highway: 'residential', name: 'Jl. D' } }],
]);
const getWay = (id) => W.get(id);
const node = (id) => N.get(id);

const whole = gapsOf([10, 11, 12, 13], getWay, node);
ok('connected route: no gaps, one piece', [whole.gaps.length, whole.pieces], '[0,1]');
ok('its open ends', whole.ends, '[1,5]');
const broken = gapsOf([10, 11, 13], getWay, node);
ok('missing road: one gap after the second pass', broken.gaps.map((g) => [g.after, g.from, g.to]), '[[1,3,4]]');
ok('gap length in metres', broken.gaps[0].metres, '111');
ok('two pieces', broken.pieces, '2');
ok('open ends include both sides of the gap', broken.ends.sort(), '[1,3,4,5]');
ok('unloaded road between: two pieces, no measured gap', [gapsOf([10, 99, 13], getWay, node).pieces, gapsOf([10, 99, 13], getWay, node).gaps.length], '[2,0]');
// a dead-end spur listed once (test server, "Uji jalan dua kali"): 1-2, spur 2-6 out to a dead end, then 2-3. The road back along
// the spur is missing, so the bus would jump from 6 to 2: a break, though the spur and the next road share node 2.
N.set(6, { lat: 0.001, lon: 0.001 });
W.set(14, { id: 14, nodes: [2, 6], tags: { highway: 'service', name: 'Jl. Buntu' } });
const spur = gapsOf([10, 14, 11], getWay, node);
ok('spur listed once: a break after the spur', [spur.pieces, spur.gaps.map((g) => [g.after, g.from, g.to])], '[2,[[1,6,2]]]');
ok('spur out and back: no break', gapsOf([10, 14, 14, 11], getWay, node).pieces, '1');
ok('empty route', gapsOf([], getWay, node), '{"gaps":[],"pieces":0,"ends":[]}');

ok('new road closing a gap goes into it', placeNewRoad([10, 11, 13], W.get(12), getWay), '2');
ok('new road at the start goes first', placeNewRoad([11, 12, 13], W.get(10), getWay), '0');
ok('new road at the end goes last', placeNewRoad([10, 11, 12], W.get(13), getWay), '3');
const far = { id: 20, nodes: [8, 9], tags: { highway: 'residential' } };
ok('unconnected road goes last', placeNewRoad([10, 11], far, getWay), '2');

ok('tap a road not in the route: add', tapRoad(W.get(12), [10, 11, 13], getWay).action, 'add');
ok('tap the road at the open start: remove it', tapRoad(W.get(10), [10, 11, 13], getWay), '{"action":"remove","passes":[0]}');
ok('tap a road in the middle: remove', tapRoad(W.get(11), [10, 11, 12, 13], getWay).action, 'remove');
ok('passes are positions in the full list, also with unloaded roads', tapRoad(W.get(13), [10, 99, 13], getWay).passes, '[2]');

ok('insert', changeWays([10, 11, 13], { insert: 2, id: 12 }), '[10,11,12,13]');
ok('remove', changeWays([10, 11, 12], { remove: 1 }), '[10,12]');
let threw = false;
try {
  changeWays([10], { remove: 3 });
} catch {
  threw = true;
}
ok('remove a pass that is not there: refused', threw, 'true');

const stops = [
  { name: 'Halte Awal', lat: 0, lon: 0.0001 },
  { name: 'Halte Akhir', lat: 0, lon: 0.004 },
];
const ch = endChoices([10, 11, 13], getWay, node, stops);
ok('choices: piece ends only, not inner junctions', ch.choices.map((c) => c.node), '[1,3,4,5]');
ok('labels: road name and nearby stop', [ch.choices[0].name, ch.choices[0].stop, ch.choices[0].metres], '["Jl. A","Halte Awal",11]');
ok('suggested start and end: near the first and last stop', [ch.start, ch.end], '[1,5]');
ok('no stops: first and last end', [endChoices([10, 11, 13], getWay, node).start, endChoices([10, 11, 13], getWay, node).end], '[1,5]');

ok('bus on a residential road', usableWay({ highway: 'residential' }, { route: 'bus' }), 'true');
ok('bus on a footway', usableWay({ highway: 'footway' }, { route: 'bus' }), 'false');
ok('bus on a road area', usableWay({ highway: 'service', area: 'yes' }, { route: 'bus' }), 'false');
ok('angkot on a service road', usableWay({ highway: 'service' }, { route: 'share_taxi' }), 'true');
ok('train on a rail track', usableWay({ railway: 'rail' }, { route: 'train' }), 'true');
ok('train on a road', usableWay({ highway: 'primary' }, { route: 'train' }), 'false');
ok('tram on tram tracks', usableWay({ railway: 'tram' }, { route: 'tram' }), 'true');
ok('ferry line', usableWay({ route: 'ferry' }, { route: 'ferry' }), 'true');
ok('hiking route uses nothing', usableWay({ highway: 'path' }, { route: 'hiking' }), 'false');
ok('rail modes', [isRail({ route: 'train' }), isRail({ route: 'bus' })], '[true,false]');

// the real broken angkot route
const E = JSON.parse(readFileSync(new URL('./fixtures/route-4432958.json', import.meta.url))).elements;
const RW = new Map(E.filter((e) => e.type === 'way').map((e) => [e.id, e]));
const RN = new Map(E.filter((e) => e.type === 'node').map((e) => [e.id, e]));
const rel = E.at(-1);
const ids = rel.members.filter((m) => m.type === 'way').map((m) => m.ref);
const real = gapsOf(ids, (i) => RW.get(i), (i) => RN.get(i));
ok('4432958 in member order: 27 pieces', real.pieces, '27');
ok('every break has a gap with a length', real.gaps.length === 26 && real.gaps.every((g) => Number.isInteger(g.metres)), 'true');
const rc = endChoices(ids, (i) => RW.get(i), (i) => RN.get(i));
ok('4432958: start and end are among the choices', [rc.start, rc.end].every((n) => rc.choices.some((c) => c.node === n)), 'true');

process.exitCode = bad ? 1 : 0;
