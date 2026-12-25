import { readFileSync } from 'node:fs';
import {
  routesAtStop,
  addToRoute,
  roadsToLoad,
  roadPasses,
  passesOf,
  boxAround,
  withPlanned,
  routeGroups,
  PLANNED,
} from '../src/core/stop-routes.js';
import { placeStopPosition } from '../src/core/bus-stops.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  e = JSON.stringify(e);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 120) : g + ' expected ' + e);
};
// a street to the east: ways 1..5, 200 m each; node 100+i at x = 200*i. Left of eastbound = north (y > 0)
const D = 111320;
const at = (id, x, y = 0, tags = {}) => ({ type: 'node', id, lat: y / D, lon: x / D, tags });
const nodes = new Map();
const put = (n) => (nodes.set(n.id, n), n);
for (let i = 0; i <= 5; i++) put(at(100 + i, 200 * i));
const ways = new Map();
for (let i = 1; i <= 5; i++) {
  const mid = put(at(200 + i, 200 * i - 100));
  ways.set(i, { type: 'way', id: i, nodes: [99 + i, mid.id, 100 + i], tags: { highway: 'secondary' } });
}
const get = (i) => ways.get(i);
const route = (id, ws, stops = [], tags = {}) => ({
  type: 'relation',
  id,
  tags: { type: 'route', route: 'bus', ref: String(id), ...tags },
  members: [...stops, ...ws.map((ref) => ({ type: 'way', ref, role: '' }))],
});
const pf = (ref) => ({ type: 'node', ref, role: 'platform' });
const sp = (ref) => ({ type: 'node', ref, role: 'stop' });
const north = put(at(900, 500, 8, { highway: 'bus_stop' })); // beside way 3
const east = [1, 2, 3, 4, 5];
const west = [...east].reverse();
const R = [
  route(2, west),
  route(10, east),
  route(3, east, [pf(900)]),
  route(4, [1, 2]),
  route(5, east, [], { route: 'hiking' }),
];
ok(
  'routes here: our side first, number order, hiking and far routes left out',
  routesAtStop(north, null, R, get, nodes).map((r) => [r.id, r.side, r.has]),
  [
    [3, 'left', 'complete'],
    [10, 'left', 'no'],
    [2, 'right', 'no'],
  ],
);
ok(
  'only routes that already have the stop start ticked, also with one half',
  routesAtStop(north, nodes.get(203), [...R, route(11, east, [sp(203)])], get, nodes).map((r) => [
    r.id,
    r.has,
    r.ticked,
  ]),
  [
    [3, 'platform only', true],
    [10, 'no', false],
    [11, 'stop only', true],
    [2, 'no', false],
  ],
);
const few = (i) => (i === 3 ? get(3) : undefined);
ok(
  'direction unknown with one road loaded',
  routesAtStop(north, null, [R[1]], few, nodes)[0].side,
  'unknown',
);
ok('asks for the neighbours only', roadsToLoad(north, [R[1]], few, nodes), [2, 4]);
ok(
  'both directions in one relation counts as our side',
  routesAtStop(north, null, [route(6, [...east, ...west])], get, nodes)[0].side,
  'left',
);

// the existing placement code works without an open route
const uses = new Map([
  [102, 2],
  [103, 2],
]);
const spot = placeStopPosition(north, roadPasses([get(3)]), nodes, uses);
ok(
  'stop position without a route: road and node',
  [spot.ok, spot.way, spot.node ?? spot.index, spot.warn],
  [true, 3, 203, []],
);
ok('footpaths are not roads', roadPasses([{ nodes: [1, 2], tags: { highway: 'footway' } }]), []);

const list = (r) => (r.ok ? r.members.filter((m) => m.type === 'node').map((m) => m.ref) : r.why);
(put(at(801, 150, 8)), put(at(802, 350, 8)), put(at(804, 750, 8)));
const E = route(7, east, [pf(801), pf(802), pf(804)]);
ok(
  'placed between its neighbours',
  list(addToRoute(E, { platform: north }, get, nodes)),
  [801, 802, 900, 804],
);
const s = nodes.get(203);
ok(
  'platform and stop position stay together',
  list(addToRoute(E, { platform: north, stop: s }, get, nodes)),
  [801, 802, 203, 900, 804],
);
ok('first stop of an empty route', list(addToRoute(route(8, east), { platform: north }, get, nodes)), [900]);
ok(
  'only the missing half is added',
  list(addToRoute(route(9, east, [pf(801), pf(900), pf(804)]), { platform: north, stop: s }, get, nodes)),
  [801, 203, 900, 804],
);
ok('already there', list(addToRoute(R[2], { platform: north }, get, nodes)), 'already in this route');
ok(
  'route not fully loaded',
  list(addToRoute(E, { platform: north }, few, nodes)),
  'load the whole route first',
);
ok(
  'not on this route',
  list(addToRoute(route(8, [1]), { platform: north }, get, nodes)),
  'the route does not pass this stop',
);
ok('wrong side is reported', addToRoute(route(8, west), { platform: north }, get, nodes).check, [
  'stop is on the right-hand side',
]);
ok('gap is reported', addToRoute(route(8, [1, 3, 4], [pf(801)]), { platform: north }, get, nodes).check, [
  'roads have a gap or are out of order',
]);
ok(
  'stops out of order are reported',
  addToRoute(route(8, east, [pf(804), pf(801)]), { platform: north }, get, nodes).check,
  ['existing stops are out of order'],
);
const loop = route(8, [2, 3, 4, 4, 3, 2, 2, 3, 4]);
const q = addToRoute(loop, { platform: north }, get, nodes);
ok('passes twice on our side: ask', [q.why, q.visits?.length], ['which visit', 2]);
ok(
  'turning back flips the direction',
  passesOf([3, 4, 4, 3], get).map((p) => p.reversed),
  [false, false, true, true],
);
const odd = { ...E, members: [...E.members, { type: 'relation', ref: 55, role: 'guide' }] };
ok('unusual member survives', addToRoute(odd, { platform: north }, get, nodes).members.at(-1).ref, 55);
const [w, , e] = boxAround(north);
ok('load box is 400 m wide', Math.round((e - w) * D), 400);

// random: take a stop out of a correct route and add it again -> must return to the same place
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let wrong = 0;
let asked = 0;
for (let t = 0; t < 2000; t++) {
  const N = new Map();
  const W = new Map();
  const n = 4 + Math.floor(rnd() * 12);
  let [x, y, dir] = [0, 0, 0];
  N.set(0, at(0, 0, 0));
  const stops = [];
  for (let i = 1; i <= n; i++) {
    const [px, py] = [x, y];
    const len = 150 + rnd() * 400;
    dir = Math.floor(rnd() * 3) - 1; // never heads west, so the route does not cross itself
    if (dir === 0) x += len;
    else ((x += len), (y += dir * len * rnd()));
    N.set(i, at(i, x, y));
    const flip = rnd() < 0.5;
    W.set(i, { type: 'way', id: i, nodes: flip ? [i, i - 1] : [i - 1, i], tags: {} });
    if (rnd() < 0.8) {
      const f = 0.3 + rnd() * 0.4;
      const l = Math.hypot(x - px, y - py);
      const id = 1000 + i;
      N.set(id, at(id, px + f * (x - px) - ((y - py) / l) * 8, py + f * (y - py) + ((x - px) / l) * 8));
      stops.push(id);
    }
  }
  if (!stops.length) continue;
  const ids = [...W.keys()];
  const full = route(1, ids, stops.map(pf));
  const gone = stops[Math.floor(rnd() * stops.length)];
  const r = addToRoute(
    { ...full, members: full.members.filter((m) => m.ref !== gone || m.type === 'way') },
    { platform: N.get(gone) },
    (i) => W.get(i),
    N,
  );
  if (!r.ok) asked++;
  else wrong += JSON.stringify(r.members) !== JSON.stringify(full.members) || r.check.length > 0;
}
ok('2000 random routes: back in the same place', [wrong, asked], [0, 0]);

// out and back on one street in one relation: each side must land in its own half
let mixed = 0;
for (let t = 0; t < 1000; t++) {
  const N = new Map(nodes);
  const go = [];
  const back = [];
  for (let i = 1; i <= 5; i++) {
    if (rnd() < 0.8) (N.set(1000 + i, at(1000 + i, 200 * i - 160 + rnd() * 120, 8)), go.push(1000 + i));
    if (rnd() < 0.8) (N.set(2000 + i, at(2000 + i, 200 * i - 160 + rnd() * 120, -8)), back.unshift(2000 + i));
  }
  const all = [...go, ...back];
  if (!all.length) continue;
  const gone = all[Math.floor(rnd() * all.length)];
  const r = addToRoute(
    route(1, [...east, ...west], all.filter((z) => z !== gone).map(pf)),
    { platform: N.get(gone) },
    get,
    N,
  );
  mixed += !r.ok || JSON.stringify(list(r)) !== JSON.stringify(all);
}
ok('1000 out-and-back routes: correct half', mixed, 0);

// real route with 29 stops and 7 repeated roads, from a country that drives on the right: mirrored, because this tool assumes Indonesia (left)
const { elements } = JSON.parse(readFileSync(new URL('./fixtures/route-5401980.json', import.meta.url)));
const rn = new Map(elements.filter((x) => x.type === 'node').map((x) => [x.id, { ...x, lon: -x.lon }]));
const rw = new Map(elements.filter((x) => x.type === 'way').map((x) => [x.id, x]));
const real = elements.find((x) => x.type === 'relation');
const count = {};
for (const m of real.members.filter((x) => x.type === 'node')) {
  const r = addToRoute(
    { ...real, members: real.members.filter((x) => x !== m) },
    { platform: rn.get(m.ref) },
    (i) => rw.get(i),
    rn,
  );
  const k = !r.ok
    ? r.why
    : list(r).join() === list({ ok: true, members: real.members }).join()
      ? 'same place'
      : 'moved';
  count[k] = (count[k] || 0) + 1;
}
ok('real route: each stop removed and added again', count, { 'same place': 29 });
// a stop that is not in the draft yet (step 10b): the preview sees it, nothing is changed
{
  const fix = placeStopPosition({ type: 'node', id: 0, lat: 8 / D, lon: 450 / D, tags: {} }, roadPasses([get(3)]), nodes, uses);
  const v = withPlanned(get, nodes, { platform: { lat: 8 / D, lon: 450 / D, tags: { highway: 'bus_stop' } }, fix });
  ok('planned stop: new node inside its road', [fix.action, v.getWay(3).nodes.includes(PLANNED.stop), get(3).nodes.includes(PLANNED.stop)], ['insert-node', true, false]);
  const r = addToRoute(route(12, east, [pf(801), pf(804)]), { platform: v.platform, stop: v.stop }, v.getWay, v.nodes);
  ok('planned stop goes between its neighbours', list(r), [801, PLANNED.stop, PLANNED.platform, 804]);
  ok('the real road is not touched', get(3).nodes, [102, 203, 103]);
  const tagged = withPlanned(get, nodes, { fix: { action: 'tag-existing-node', node: 203, tags: { public_transport: 'stop_position' } } });
  ok('tagging an existing node: seen with the new tags, real node unchanged', [tagged.stop.tags.public_transport, nodes.get(203).tags.public_transport], ['stop_position', undefined]);
  ok('existing platform is used as it is', withPlanned(get, nodes, { platform: north }).platform === north, true);
  const g = routeGroups(routesAtStop(north, null, R, get, nodes));
  ok('groups: our side, unknown, other side', [g.ours.map((x) => x.id), g.unknown.length, g.other.map((x) => x.id)], [[3, 10], 0, [2]]);
}
if (bad) process.exit(1);
