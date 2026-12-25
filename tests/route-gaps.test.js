import { readFileSync } from 'node:fs';
import { orderWithGaps } from '../src/core/route-gaps.js';
import { reorder, oneway } from '../src/core/route-editing.js';
import { addToRoute } from '../src/core/stop-routes.js';
import { readMembers } from '../src/core/route-members.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  e = JSON.stringify(e);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 120) : g + ' expected ' + e);
};
const same = (a, b) => [...a].sort().join() === [...b].sort().join();
const legal = (r, ways) =>
  r.pieces.every((p) =>
    p.every((a, i) => {
      const w = ways.get(a.id);
      const ring = w.nodes[0] === w.nodes.at(-1);
      const o = oneway(w.tags);
      if (!ring && o && o < 0 !== a.reversed) return false;
      if (!i) return true;
      const b = p[i - 1];
      const v = ways.get(b.id);
      const end = v.nodes[0] === v.nodes.at(-1) ? v.nodes : [b.reversed ? v.nodes[0] : v.nodes.at(-1)];
      const begin = ring ? w.nodes : [a.reversed ? w.nodes.at(-1) : w.nodes[0]];
      return end.some((n) => begin.includes(n));
    }),
  );

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const count = { changed: 0, illegal: 0, tooMany: 0 };
for (let t = 0; t < 3000; t++) {
  // a random drive over a 7 x 7 street grid; some streets are one-way in the direction driven, one corner can be a roundabout
  const pos = new Map();
  const ways = new Map();
  const id = (x, y) => x * 10 + y + 1;
  for (let x = 0; x < 7; x++)
    for (let y = 0; y < 7; y++) pos.set(id(x, y), [-6.9 + x / 500, 107.6 + y / 500]);
  let [x, y] = [3, 3];
  const drive = [];
  const n = 3 + Math.floor(rnd() * 25);
  while (drive.length < n) {
    const [dx, dy] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ][Math.floor(rnd() * 4)];
    const [u, v] = [x + dx, y + dy];
    if (u < 0 || v < 0 || u > 6 || v > 6) continue;
    const key = 1000 + Math.min(id(x, y), id(u, v)) * 100 + Math.max(id(x, y), id(u, v));
    if (!ways.has(key)) {
      const flip = rnd() < 0.5;
      const nodes = flip ? [id(u, v), id(x, y)] : [id(x, y), id(u, v)];
      ways.set(key, { nodes, tags: !flip && rnd() < 0.3 ? { oneway: 'yes' } : {} });
    } else if (oneway(ways.get(key).tags) && ways.get(key).nodes[0] !== id(x, y)) continue;
    drive.push(key);
    [x, y] = [u, v];
  }
  const cut = Math.floor(rnd() * 4);
  const left = drive.filter(() => true);
  for (let i = 0; i < cut && left.length > 1; i++) left.splice(Math.floor(rnd() * left.length), 1);
  left.sort(() => rnd() - 0.5);
  const r = orderWithGaps(left, ways, pos);
  count.changed += !same(left, r.ways);
  count.illegal += !legal(r, ways);
  count.tooMany += r.pieces.length > cut + 1 || r.gaps.length !== r.pieces.length - 1;
}
ok('3000 shuffled routes with 0 to 3 roads missing', count, { changed: 0, illegal: 0, tooMany: 0 });

const load = (f) => {
  const { elements: e } = JSON.parse(readFileSync(new URL(`./fixtures/route-${f}.json`, import.meta.url)));
  const nodes = new Map(e.filter((x) => x.type === 'node').map((x) => [x.id, { tags: {}, ...x }]));
  const ways = new Map(e.filter((x) => x.type === 'way').map((x) => [x.id, { tags: {}, ...x }]));
  const route = e.find((x) => x.type === 'relation');
  const ids = route.members
    .filter((m) => m.type === 'way' && !m.role.startsWith('platform'))
    .map((m) => m.ref);
  return { nodes, ways, route, ids, pos: new Map([...nodes].map(([k, n]) => [k, [n.lat, n.lon]])) };
};
const S = load(5401980);
const mixed = [...S.ids].sort(() => rnd() - 0.5);
const s = orderWithGaps(mixed, S.ways, S.pos);
ok(
  'complete real route with roundabouts, shuffled: one piece',
  [s.pieces.length, legal(s, S.ways)],
  [1, true],
);

// real broken route from Bandung: both directions in one relation, roads missing
const B = load(4432958);
ok('Bandung 4432958: reorder() alone gives up', reorder(B.ids, B.ways, B.pos).ok, false);
const b = orderWithGaps(B.ids, B.ways, B.pos, { start: B.pos.get(B.route.members[0].ref) });
ok(
  'Bandung 4432958: pieces, nothing lost, legal',
  [b.pieces.length, same(b.ways, B.ids), legal(b, B.ways)],
  [22, true, true],
);
ok(
  'Bandung 4432958: stop without a role is kept and flagged',
  readMembers(B.route.members, (t, i) => (t === 'way' ? B.ways : B.nodes).get(i)).flags,
  [{ type: 'unknown_member', member: 'node/11138593915', role: '' }],
);
const extra = { type: 'node', id: 1, lat: -6.885, lon: 107.61385, tags: {} };
const add = addToRoute(B.route, { platform: extra }, (i) => B.ways.get(i), B.nodes);
ok(
  'Bandung 4432958: adding a stop warns about the order',
  [add.ok, add.check],
  [true, ['roads have a gap or are out of order']],
);
if (bad) process.exit(1);
