// Real routes, shuffled: the order must come back exactly. Plus repeated roads, stops on a road used twice, and train switches.
import fs from 'node:fs';
import { reorder, orderStops } from '../src/core/route-editing.js';
let bad = 0,
  seed = 7;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const R = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff,
  shuf = (a) => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
for (const id of [5401980, 2030162]) {
  const E = JSON.parse(fs.readFileSync(new URL(`./fixtures/route-${id}.json`, import.meta.url))).elements,
    ways = new Map(),
    pos = new Map();
  for (const e of E) {
    if (e.type === 'way') ways.set(e.id, e);
    if (e.type === 'node') pos.set(e.id, [e.lat, e.lon]);
  }
  const m = E.find((e) => e.type === 'relation' && e.id === id)
    .members.filter((x) => x.type === 'way' && ['', 'forward', 'backward'].includes(x.role))
    .map((x) => x.ref);
  const n1 = ways.get(m[0]).nodes,
    n2 = ways.get(m[1]).nodes,
    z1 = ways.get(m.at(-1)).nodes,
    z2 = ways.get(m.at(-2)).nodes,
    start = n2.includes(n1.at(-1)) ? n1[0] : n1.at(-1),
    end = z2.includes(z1[0]) ? z1.at(-1) : z1[0];
  let same = 0;
  for (let k = 0; k < 20; k++) {
    const o = reorder(shuf(m), ways, pos, { start, end });
    if (o.ok && o.ways.join() === m.join()) same++;
  }
  ok(
    `route ${id}, ${m.length} roads, ${m.length - new Set(m).size} repeats: exact order out of 20`,
    same,
    '20',
  );
  if (new Set(m).size < m.length)
    ok(
      'repeats deleted, then restored',
      reorder(shuf([...new Set(m)]), ways, pos, { start, end, extra: 12 }).ways?.join() === m.join(),
      'true',
    );
}
const P = {
  A: [-6.9, 107.6],
  B: [-6.9, 107.602],
  J: [-6.9, 107.604],
  K: [-6.896, 107.604],
  L: [-6.894, 107.605],
  M: [-6.9, 107.606],
  Z: [-6.9, 107.608],
  Y: [-6.894, 107.603],
  X: [-6.895, 107.606],
  S1: [-6.899, 107.604],
  S2: [-6.8975, 107.604],
  SS: [-6.8972, 107.6038],
};
const G = {
    1: ['A', 'B'],
    2: ['B', 'J'],
    3: ['J', 'S1', 'S2', 'K'],
    4: ['K', 'Y', 'L'],
    5: ['L', 'X', 'K'],
    6: ['J', 'M'],
    7: ['M', 'Z'],
  },
  d = 0.00006;
const w = new Map(
    Object.entries(G).map(([k, n]) => [
      +k,
      { nodes: n, tags: k === '4' || k === '5' ? { oneway: 'yes' } : {} },
    ]),
  ),
  pos = new Map(Object.entries(P));
const fac = [
  ['BackSouth2', -6.8988, 107.604 + d],
  ['OutNorth2', -6.8975, 107.604 - d, ['SS', 'S2']],
  ['End', -6.9 + d, 107.6075],
  ['Start', -6.9 + d, 107.6005],
  ['BackSouth1', -6.8972, 107.604 + d],
  ['OutNorth1', -6.899, 107.604 - d, ['S1']],
].map(([name, a, b, stops]) => ({ name, at: [a, b], stops }));
for (const ms of [
  [7, 3, 5, 1, 6, 3, 4, 2],
  [7, 3, 5, 1, 6, 4, 2],
]) {
  const o = reorder(ms, w, pos, { start: 'A', end: 'Z' });
  ok('spur used twice ' + ms, o.ways, '1,2,3,4,5,3,6,7');
  ok(
    'left-hand stops',
    orderStops(o.path, pos, fac)
      .map((x) => x.name + (x.stop ? '@' + x.stop : ''))
      .join(' '),
    'Start OutNorth1@S1 OutNorth2@S2 BackSouth1 BackSouth2 End',
  );
}
// switch at S: A-S continues to B or C. B to C through the switch is a sharp turn.
const Q = new Map(
    Object.entries({
      A: [-6.9, 107.6],
      S: [-6.9, 107.61],
      B: [-6.9, 107.62],
      C: [-6.8985, 107.62],
      D: [-6.9, 107.63],
    }),
  ),
  T = new Map(
    [
      ['a', ['A', 'S']],
      ['b', ['S', 'B']],
      ['c', ['S', 'C']],
      ['d', ['B', 'D']],
    ].map(([k, n]) => [k, { nodes: n, tags: {} }]),
  );
ok(
  'train goes straight over a switch',
  reorder(['d', 'a', 'b'], T, Q, { start: 'A', end: 'D', rail: true }).ways,
  'a,b,d',
);
ok(
  'train cannot turn sharply at a switch',
  reorder(['b', 'c'], T, Q, { start: 'B', end: 'C', rail: true }).ok,
  'false',
);
ok('a bus may', reorder(['b', 'c'], T, Q, { start: 'B', end: 'C' }).ok, 'true');
ok(
  'train turns back only where allowed',
  [
    reorder(['a', 'a'], T, Q, { start: 'A', end: 'A', rail: true }).ok,
    reorder(['a', 'a'], T, Q, { start: 'A', end: 'A', rail: true, turnBackAt: new Set(['S']) }).ok,
  ].join(),
  'false,true',
);
console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
