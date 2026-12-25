// Split mode: what to load before a split, running it, the summary for the screen, the dots on the map.
import { lengthOf, neighbourWays, relationsUsing, runSplit, splitSummary, waysAt, isLoop, splitTiles, quarters } from '../src/core/route-split.js';
import { splitPoints } from '../src/core/route-editing.js';
import { useCountOf } from '../src/core/train-stops.js';
import { splitFeatures } from '../src/core/route-map.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const C = Math.cos((6.9 * Math.PI) / 180);
const N = (id, x, y, tags = {}) => ({ type: 'node', id, lat: -6.9 + y / 111320, lon: 107.6 + x / (111320 * C), tags });
const nodes = new Map(
  [
    N(1, 0, 0),
    N(2, 100, 0),
    N(3, 300, 0, { public_transport: 'stop_position', bus: 'yes' }),
    N(4, 400, 0),
    N(5, 600, 0),
    N(6, 400, 100),
    N(7, 700, 0),
    N(8, 650, 50),
    N(9, 650, -50),
    N(10, 800, 0),
  ].map((n) => [n.id, n]),
);
const getNode = (id) => nodes.get(id);
const W = new Map(
  [
    { id: 10, nodes: [1, 2] },
    { id: 11, nodes: [2, 3, 4, 5] }, // the road to split
    { id: 12, nodes: [5, 7] },
    { id: 13, nodes: [4, 6] }, // side road at node 4
    { id: 20, nodes: [7, 8, 10, 9, 7], tags: { junction: 'roundabout' } },
    { id: 21, nodes: [10, 10] },
  ].map((w) => [w.id, { tags: { highway: 'primary' }, ...w, type: 'way' }]),
);
const getWay = (id) => W.get(id);
const way = (ref, role = '') => ({ type: 'way', ref, role });
const route = { type: 'relation', id: 100, tags: { type: 'route', route: 'bus' }, members: [{ type: 'node', ref: 3, role: 'stop' }, way(10), way(11), way(12)] };
const back = { type: 'relation', id: 101, tags: { type: 'route', route: 'bus' }, members: [way(12), way(11), way(10)] };
const lone = { type: 'relation', id: 102, tags: { type: 'route', route: 'bus' }, members: [way(11)] };
const turn = {
  type: 'relation',
  id: 103,
  tags: { type: 'restriction', restriction: 'no_left_turn' },
  members: [way(11, 'from'), { type: 'node', ref: 2, role: 'via' }, way(10, 'to')],
};
const badTurn = { ...turn, id: 104, members: [way(11, 'from'), { type: 'node', ref: 4, role: 'via' }, way(13, 'to')] };
let next = 0;
const newId = () => --next;

// --- length ---
ok('length of a road in metres', Math.round(lengthOf([2, 3, 4, 5], getNode)), '500');
ok('unknown nodes count as nothing', Math.round(lengthOf([1, 99, 2], getNode)), '0');

// --- what to load first ---
ok('neighbours of the road in routes', neighbourWays([route, back], 11).sort(), '[10,12]');
ok('every way of a turn restriction', neighbourWays([badTurn], 11), '[13]');
ok('relations without the road add nothing', neighbourWays([{ ...route, members: [way(10)] }], 11), '[]');
ok('the road itself is not loaded again', neighbourWays([{ ...route, members: [way(11), way(11)] }], 11), '[]');

// --- which relations take part ---
const edited = { ...route, members: route.members.filter((m) => m.ref !== 11) };
const getRel = (id) => (id === 100 ? edited : id === 101 ? back : undefined);
ok('the draft version counts, not the one from OSM', relationsUsing(11, [route, back], [], getRel).map((r) => r.id), '[101]');
const neu = { type: 'relation', id: -5, tags: { type: 'route' }, members: [way(11)] };
ok('new relations in the draft take part too', relationsUsing(11, [back], [neu, back], getRel).map((r) => r.id), '[101,-5]');

// --- running a split ---
next = 0;
const s = runSplit(getWay(11), [3], [route, back, lone, turn], getWay, getNode, newId);
ok('split works', s.ok && 'true' || s.why, 'true');
ok('the longer piece keeps the id', s.pieces.map((p) => [p.id, p.nodes]), '[[-1,[2,3]],[11,[3,4,5]]]');
ok('the route lists both pieces in its direction', s.relations.find((r) => r.id === 100).members.map((m) => m.ref), '[3,10,-1,11,12]');
ok('the other direction lists them backwards', s.relations.find((r) => r.id === 101).members.map((m) => m.ref), '[12,11,-1,10]');
ok('a lone member cannot tell its direction', s.unsure, '[102]');
ok('the turn restriction takes the piece at its via point', s.relations.find((r) => r.id === 103).members[0].ref, '-1');
ok('an unclear turn restriction stops the split', runSplit(getWay(11), [3], [badTurn], getWay, getNode, newId).why, 'turn restriction 104 is unclear');
ok('a point at the end of the road is refused', runSplit(getWay(11), [5], [route], getWay, getNode, newId).why, 'already the end of this road');
ok('a road takes one point', runSplit(getWay(11), [3, 4], [route], getWay, getNode, newId).ok, 'false');
ok('a roundabout needs two points', runSplit(getWay(20), [8], [], getWay, getNode, newId).ok, 'false');
next = 0;
const ring = runSplit(getWay(20), [8, 9], [], getWay, getNode, newId);
ok('a roundabout in two pieces', ring.pieces.length, '2');
ok('loop is recognised', [isLoop(getWay(20)), isLoop(getWay(11)), isLoop(getWay(21))], '[true,false,false]');

// --- summary for the screen ---
ok('summary: other relations and unsure ones', splitSummary(s, 100), '{"pieces":2,"others":[101,102,103],"unsure":[102],"extra":0}');
ok('no summary when the split failed', splitSummary({ ok: false }, 100), 'null');

// --- dots ---
const ways = [getWay(10), getWay(11), getWay(12), getWay(20)];
const pts = splitPoints(ways, nodes, useCountOf([...W.values()]));
ok('dots at junctions and stop positions', pts.map((p) => `${p.node}:${p.kind}`).sort(), '["10:junction","3:stop_position","4:junction","7:junction"]');
ok('waysAt drops a road that no longer has the point', waysAt({ node: 4, ways: [11, 12] }, getWay), '[11]');
const f = splitFeatures(pts, (t, id) => getNode(id), 7).features;
ok('dot keys', f.map((x) => x.properties.key).sort(), '["split/10","split/3","split/4","split/7"]');
ok('the first tapped point of a loop is marked', f.find((x) => x.properties.first).properties.key, 'split/7');
ok('loop points are marked', f.filter((x) => x.properties.loop).map((x) => x.properties.key).sort(), '["split/10","split/7"]');

// --- tiles to load ---
const route3 = [{ lat: -6.905, lon: 107.601 }, { lat: -6.905, lon: 107.615 }, { lat: -6.925, lon: 107.601 }];
const tiles = splitTiles([107.59, -6.91, 107.62, -6.9], route3);
ok('only tiles with the route in view', tiles.length, '2');
ok('tile boxes are 0.01 degrees', tiles.map((t) => t.box.map((x) => x.toFixed(2))), '[["107.60","-6.91","107.61","-6.90"],["107.61","-6.91","107.62","-6.90"]]');
ok('the same place gives the same tile', splitTiles([107.6, -6.906, 107.602, -6.904], route3)[0].key, tiles[0].key);
ok('nothing in view, nothing to load', splitTiles([107.7, -6.8, 107.71, -6.79], route3).length, '0');
ok('quarters cover the box', quarters([0, 0, 2, 2]), '[[0,0,1,1],[1,0,2,1],[0,1,1,2],[1,1,2,2]]');

process.exitCode = bad ? 1 : 0;
