import { readFileSync } from 'node:fs';
import { planSplit, buildSplit, suggestEnds, stopsAlong } from '../src/core/split-directions.js';
import { seal, problems } from '../src/core/upload-guard.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  e = JSON.stringify(e);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 120) : g + ' expected ' + e);
};
const D = 111320;
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shuffle = (l) =>
  l
    .map((x) => [rnd(), x])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);

/** A line from west to east. Every section is a two-way street, or two one-way streets 15 m or 200 m apart. Stops on the left. */
function city(sections) {
  const nodes = new Map();
  const ways = new Map();
  let n = 0;
  const N = (x, y, tags = {}) => (nodes.set(++n, { type: 'node', id: n, lat: y / D, lon: x / D, tags }), n);
  const W = (l, tags) => (
    ways.set(1000 + ways.size, { type: 'way', id: 1000 + ways.size, nodes: l, tags }),
    999 + ways.size
  );
  const out = [];
  const back = [];
  const so = [];
  const sb = [];
  const P = (x, y) => ({ type: 'node', ref: N(x, y, { highway: 'bus_stop' }), role: 'platform' });
  let x = 0;
  let here = N(0, 0);
  for (let i = 0; i < sections; i++) {
    const L = 250 + rnd() * 400;
    const next = N(x + L, 0);
    const kind = rnd();
    if (kind < 0.5) {
      const w = W(rnd() < 0.5 ? [here, next] : [next, here], { highway: 'secondary' });
      (out.push(w), back.unshift(w));
      (so.push(P(x + L / 2, 8)), sb.unshift(P(x + L / 2 + 30, -8)));
    } else {
      const g = kind < 0.75 ? 8 : 100;
      const [a, b] = [N(x + L / 4, g), N(x + (3 * L) / 4, g)];
      const [c, d] = [N(x + L / 4, -g), N(x + (3 * L) / 4, -g)];
      const o = { highway: 'secondary', oneway: 'yes' };
      out.push(W([here, a, b], o), W([b, next], o));
      back.unshift(W([next, d, c], o), W([c, here], o));
      (so.push(P(x + L / 2, g + 6)), sb.unshift(P(x + L / 2, -g - 6)));
    }
    x += L;
    here = next;
  }
  return { nodes, ways, out, back, so, sb, a: nodes.get(1), b: nodes.get(here) };
}
const rel = (c, ids, stops) => ({
  type: 'relation',
  id: 50,
  version: 3,
  tags: {
    type: 'route',
    route: 'bus',
    ref: '2A',
    name: 'Trans 2A',
    network: 'Trans Jogja',
    operator: 'X',
    colour: '#f00',
    wikidata: 'Q1',
    from: 'A',
    to: 'B',
  },
  members: [...stops, ...ids.map((ref) => ({ type: 'way', ref, role: '' }))],
});
const refs = (l) => l.map((m) => m.ref);
const fails = { roads: 0, stops: 0, rest: 0, order: 0 };
for (let t = 0; t < 1500; t++) {
  const c = city(2 + Math.floor(rnd() * 12));
  const get = (i) => c.ways.get(i);
  const once = shuffle([...new Set([...c.out, ...c.back])]); // every road listed once, any order
  const p = planSplit(rel(c, once, shuffle([...c.so, ...c.sb])), c, get, c.nodes);
  fails.roads += JSON.stringify([p.out.wayIds, p.back.wayIds]) !== JSON.stringify([c.out, c.back]);
  fails.stops +=
    JSON.stringify([refs(p.out.stops), refs(p.back.stops)]) !== JSON.stringify([refs(c.so), refs(c.sb)]);
  fails.rest += p.unused.length + p.ask.length + p.out.gaps.length + p.back.gaps.length + p.out.splits.length;
  const q = planSplit(rel(c, [...c.out, ...c.back], [...c.so, ...c.sb]), c, get, c.nodes); // complete round trip in order
  fails.order +=
    JSON.stringify([q.out.wayIds, q.back.wayIds, q.how]) !== JSON.stringify([c.out, c.back, 'order']);
}
ok('1500 random lines, shuffled and in order: both directions right', fails, {
  roads: 0,
  stops: 0,
  rest: 0,
  order: 0,
});

// one road missing: nothing may disappear
let lostRoads = 0;
let badGaps = 0;
for (let t = 0; t < 500; t++) {
  const c = city(6);
  const ids = shuffle([...new Set([...c.out, ...c.back])]);
  const gone = ids.pop();
  const p = planSplit(rel(c, ids, []), c, (i) => c.ways.get(i), c.nodes);
  lostRoads += !p.ok || ids.some((i) => ![...p.out.wayIds, ...p.back.wayIds, ...p.unused].includes(i));
  badGaps +=
    p.out.gaps.length > 1 ||
    p.back.gaps.length > 1 ||
    (gone !== c.out[0] &&
      gone !== c.out.at(-1) &&
      gone !== c.back[0] &&
      gone !== c.back.at(-1) &&
      !(p.out.gaps.length + p.back.gaps.length));
}
ok('500 lines with one road missing: nothing lost, gap reported', [lostRoads, badGaps], [0, 0]);

// ===== does the relation hold both directions? =====
{
  // sections 0 = two-way street, 1 = two one-way streets: a fixed line for each case
  let both = 0;
  let oneDir = 0;
  let twoWayOnly = 0;
  for (let t = 0; t < 200; t++) {
    const c = city(8);
    const get = (i) => c.ways.get(i);
    const pairs = new Set([...c.out].filter((i) => c.ways.get(i).tags.oneway)).size;
    const p = planSplit(rel(c, shuffle([...new Set([...c.out, ...c.back])]), []), c, get, c.nodes);
    const q = planSplit(rel(c, [...c.out], []), c, get, c.nodes); // one direction only
    if (pairs >= 4) both += !p.sure; // plenty of one-way pairs: both directions are clear
    oneDir += !!q.ok && q.sure && pairs > 0;
    if (!pairs) twoWayOnly += p.sure; // only two-way streets: the data cannot tell
  }
  ok('both directions with one-way pairs: sure', both, 0);
  ok('one direction only: never sure', oneDir, 0);
  ok('only two-way streets listed once: not sure', twoWayOnly, 0);
}

// ===== stops along a direction =====
{
  const c = city(6);
  const get = (i) => c.ways.get(i);
  const a = stopsAlong(shuffle([...c.so]), c.out, get, c.nodes);
  ok('platforms put in driving order', refs(a.stops), refs(c.so));
  ok('nothing off the direction', a.off, []);
  const b = stopsAlong([...c.so, c.sb[0]], c.out, get, c.nodes);
  ok('a platform of the other side still goes in, beside the road', b.stops.length, c.so.length + 1);
  const far = { type: 'node', ref: 99999, role: 'stop' };
  c.nodes.set(99999, { type: 'node', id: 99999, lat: 1, lon: 1, tags: {} });
  const f = stopsAlong([far, ...c.so], c.out, get, c.nodes);
  ok('a stop position not on the roads is kept, at the end', [refs(f.off), f.stops.at(-1).ref], [[99999], 99999]);
}

// ===== building the relations =====
const c = city(6);
const get = (i) => c.ways.get(i);
const old = rel(c, [...new Set([...c.out, ...c.back])], [...c.so, ...c.sb]);
const plan = planSplit(old, c, get, c.nodes);
const opt = (o) => {
  let n = 0;
  return { ends: { from: 'Giwangan', to: 'Jombor' }, newId: () => --n, ...o };
};
const one = buildSplit(old, plan, opt({ parents: [] }));
const M = one.changes.at(-1);
ok(
  'no route_master: two new routes, the old relation becomes the master',
  one.changes.map((x) => [x.action, x.id, x.tags.type]),
  [
    ['create', -1, 'route'],
    ['create', -2, 'route'],
    ['modify', 50, 'route_master'],
  ],
);
ok('master tags', M.tags, {
  ref: '2A',
  name: 'Trans 2A',
  network: 'Trans Jogja',
  operator: 'X',
  colour: '#f00',
  wikidata: 'Q1',
  type: 'route_master',
  route_master: 'bus',
});
ok(
  'master members and version',
  [M.members, M.version],
  [
    [
      { type: 'relation', ref: -1, role: '' },
      { type: 'relation', ref: -2, role: '' },
    ],
    3,
  ],
);
ok(
  'direction names',
  one.changes.slice(0, 2).map((x) => [x.tags.name, x.tags.from, x.tags.to, x.tags.ref, x.tags.wikidata]),
  [
    ['2A: Giwangan → Jombor', 'Giwangan', 'Jombor', '2A', null],
    ['2A: Jombor → Giwangan', 'Jombor', 'Giwangan', '2A', null],
  ],
);
ok('accepted by the upload guard', [problems(one.changes), seal(one.changes, { uid: 7 }).ok], [[], true]);

const master = {
  type: 'relation',
  id: 60,
  version: 9,
  tags: { type: 'route_master', route_master: 'bus' },
  members: [
    { type: 'relation', ref: 50, role: '' },
    { type: 'relation', ref: 51, role: '' },
  ],
};
const two = buildSplit(old, plan, opt({ parents: [master] }));
ok(
  'route_master exists: only one new route',
  two.changes.map((x) => [x.action, x.id, x.tags.type, x.tags.name]),
  [
    ['create', -1, 'route', '2A: Jombor → Giwangan'],
    ['modify', 50, 'route', '2A: Giwangan → Jombor'],
    ['modify', 60, 'route_master', null],
  ],
);
ok('new route stands after the old one in the master', refs(two.changes[2].members), [50, -1, 51]);
ok('warns when the master has other routes', two.warn.length, 1);
ok(
  'old relation can keep the other direction',
  buildSplit(old, plan, opt({ parents: [master], keep: 'back' })).changes[1].tags.from,
  'Jombor',
);
ok('also accepted by the guard', problems(two.changes), []);
ok(
  'two masters: ask',
  buildSplit(old, plan, opt({ parents: [master, { ...master, id: 61 }] })).why,
  'in more than one route_master: ask which',
);
ok('parents not loaded: refuse', buildSplit(old, plan, opt({})).why, 'load the parent relations first');
const half = { ...plan, back: { ...plan.back, stops: plan.back.stops.slice(1) } };
ok('undecided member blocks the split', buildSplit(old, half, opt({ parents: [] })).lost.length, 1);
ok(
  'unless the user removed it',
  buildSplit(old, half, opt({ parents: [], removed: ['node/' + plan.back.stops[0].ref] })).ok,
  true,
);
ok(
  'original is untouched',
  [old.tags.type, old.members.length],
  ['route', c.so.length + c.sb.length + new Set([...c.out, ...c.back]).size],
);

// members are written by writeMembers(): road roles and the place of unusual members are kept
{
  const o = {
    type: 'relation',
    id: 9,
    version: 1,
    tags: { type: 'route', route: 'bus', ref: '1' },
    members: [
      { type: 'node', ref: 1, role: 'stop' },
      { type: 'way', ref: 10, role: 'hail_and_ride' },
      { type: 'node', ref: 77, role: 'odd' },
      { type: 'way', ref: 11, role: '' },
      { type: 'way', ref: 12, role: '' },
    ],
  };
  const p = {
    out: { wayIds: [10, 11], stops: [o.members[0], o.members[2]] },
    back: { wayIds: [12, 10], stops: [] },
  };
  const s = buildSplit(o, p, opt({ parents: [] }));
  ok(
    'roles and unusual members kept in place',
    s.changes.slice(0, 2).map((x) => x.members.map((m) => m.ref + ':' + m.role).join(' ')),
    ['1:stop 10:hail_and_ride 77:odd 11:', '12: 10:hail_and_ride'],
  );
  const w = (ref, role) => ({ type: 'way', ref, role });
  const fb = { ...o, members: [w(10, ''), w(11, 'forward'), w(12, ''), w(11, 'backward'), w(13, 'backward')] };
  const q = { out: { wayIds: [10, 11, 12], stops: [] }, back: { wayIds: [12, 11, 13, 10], stops: [] } };
  ok(
    'forward and backward kept, one per direction',
    buildSplit(fb, q, opt({ parents: [] })).changes.slice(0, 2).map((x) => x.members.map((m) => m.ref + ':' + m.role).join(' ')),
    ['10: 11:forward 12:', '12: 11:backward 13:backward 10:'],
  );
  ok('unusual member left out: refused', buildSplit(o, { ...p, out: { ...p.out, stops: [o.members[0]] } }, opt({ parents: [] })).lost, ['node/77']);
}

// the real broken route
const { elements: e } = JSON.parse(readFileSync(new URL('./fixtures/route-4432958.json', import.meta.url)));
const bn = new Map(e.filter((x) => x.type === 'node').map((x) => [x.id, { tags: {}, ...x }]));
const bw = new Map(e.filter((x) => x.type === 'way').map((x) => [x.id, { tags: {}, ...x }]));
const B = { version: 116, ...e.at(-1) };
const ids = B.members.filter((m) => m.type === 'way').map((m) => m.ref);
const [a, b] = suggestEnds(ids, (i) => bw.get(i), bn);
const r = planSplit(B, { a, b }, (i) => bw.get(i), bn);
const seen = new Set([...r.out.wayIds, ...r.back.wayIds, ...r.unused]);
ok(
  'Bandung 4432958: every road is in a direction or listed as unused',
  ids.filter((i) => !seen.has(i)),
  [],
);
ok('Bandung 4432958: refuses until the user has decided', buildSplit(B, r, opt({ parents: [] })).ok, false);
console.log(
  `     out ${r.out.wayIds.length} roads, ${r.out.gaps.length} gaps; back ${r.back.wayIds.length}, ${r.back.gaps.length}; unused ${r.unused.length}; ask ${r.ask.length}`,
);
if (bad) process.exit(1);

// ===== which end is A =====
{
  const { orientEnds } = await import('../src/core/split-directions.js');
  const W = { lat: 0, lon: 0 };
  const E = { lat: 0, lon: 0.05 };
  const stops = [
    { name: 'Tejokusuman', lat: 0, lon: 0.04 },
    { name: 'Halte Park and Ride Gamping', lat: 0, lon: 0.0001 },
  ];
  ok('a stop named like from decides, not the first stop', orientEnds([E, W], { from: 'Park and Ride Gamping', to: 'Malioboro' }, stops), [W, E]);
  ok('a stop named like to puts B there', orientEnds([W, E], { from: 'X', to: 'Tejokusuman' }, stops), [W, E]);
  ok('no names: the first stop', orientEnds([W, E], {}, stops), [E, W]);
  ok('nothing known: the order stays', orientEnds([W, E], {}, []), [W, E]);
  ok('from and to at the same end: the first stop decides', orientEnds([W, E], { from: 'Gamping', to: 'Park' }, stops), [E, W]);
  ok('from = to: from alone decides', orientEnds([E, W], { from: 'Park and Ride Gamping', to: 'Park and Ride Gamping' }, stops), [W, E]);
}
