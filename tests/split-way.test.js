import { splitPoints as P, splitWay as S, splitLoop as SL } from '../src/core/route-editing.js';
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const w = (id, ...nodes) => ({ id, nodes, tags: {} }),
  W = new Map(
    [
      w('p', 'A', 'B'),
      w('x', 'B', 'm', 's', 'j', 'C'),
      w('q', 'C', 'D'),
      w('side', 'j', 'E'),
      w('ring', 'C', 'r1', 'r2', 'C'),
    ].map((x) => [x.id, x]),
  );
const X = W.get('x'),
  get = (i) => W.get(i),
  len = (n) => n.length,
  r = (id, s, tags = { type: 'route' }) => ({
    id,
    tags,
    members: s.split(' ').map((t) => {
      const [ref, role = ''] = t.split(':');
      return { type: /^[A-Zmsj]$/.test(ref) ? 'node' : 'way', ref, role };
    }),
  });
const go = (rel, n = 'j') => {
  const o = S(X, n, [rel], get, len, 'NEW');
  return o.ok
    ? (o.relations[0]?.members.map((m) => m.ref).join(' ') || 'unchanged') + (o.unsure.length ? ' ?' : '')
    : o.why;
};
ok(
  'points: junction + stop only',
  P([X], new Map([['s', { tags: { public_transport: 'stop_position' } }]]), new Map([['j', 2]])).map(
    (p) => p.node + ':' + p.kind,
  ),
  's:stop_position,j:junction',
);
ok(
  'longer piece keeps id',
  S(X, 'j', [], get, len, 'NEW').pieces.map((p) => p.id + '=' + p.nodes.join('')),
  'x=Bmsj,NEW=jC',
);
ok('forward', go(r(1, 'p x q')), 'p x NEW q');
ok('reversed', go(r(1, 'q x p')), 'q NEW x p');
ok('used twice, round a loop', go(r(1, 'p x ring x p')), 'p x NEW ring NEW x p');
ok('used twice in a row', go(r(1, 'p x x p')), 'p x NEW NEW x p');
ok('first member', go(r(1, 'x q')), 'x NEW q');
ok('last member, reversed', go(r(1, 'q x')), 'q NEW x');
ok('no connected neighbour: flagged', go(r(1, 'side x')), 'side x NEW ?');
ok(
  'stops untouched, roles kept',
  S(X, 'j', [r(1, 's:stop p x:forward q')], get, len, 'NEW').relations[0].members.map(
    (m) => m.ref + ':' + m.role,
  ),
  's:stop,p:,x:forward,NEW:forward,q:',
);
const R = { type: 'restriction' };
ok('turn restriction: keeps touching piece', go(r(1, 'x:from C:via q:to', R)), 'NEW C q');
ok('turn restriction at other end: unchanged', go(r(1, 'p:from B:via x:to', R)), 'unchanged');
ok('turn restriction unclear: refused', go(r(1, 'x:from E:via q:to', R)), 'turn restriction 1 is unclear');
ok('via way drawn from -> to: pieces in that order', go(r(1, 'p:from x:via q:to', R)), 'p x NEW q');
ok('via way drawn to -> from: pieces turned round', go(r(1, 'q:from x:via p:to', R)), 'q NEW x p');
ok('via way, members in another order: still from -> to', go(r(1, 'p:to x:via q:from', R)), 'p NEW x q');
ok('via way, only the from road known', go(r(1, 'q:from x:via', R)), 'q NEW x');
ok('boundary gets both pieces', go(r(1, 'p:outer x:outer q:outer', { type: 'boundary' })), 'p x NEW q');
ok('roundabout not split by one point', S(W.get('ring'), 'r1', [], get, len, 'N').ok, 'false');
ok('end of road refused', go(r(1, 'p x q'), 'C'), 'already the end of this road');
// roundabout, arms at n e s w, driven in node order
const V = new Map(
  [
    w('O', 'n', 'a', 'e', 'b', 's', 'c', 'w', 'd', 'n'),
    w('N', '0', 'n'),
    w('E', 'e', '1'),
    w('S', 's', '2'),
    w('Wt', 'w', '3'),
  ].map((x) => [x.id, x]),
);
V.get('O').tags = { junction: 'roundabout' };
const lp = (rels, tags) => {
  let k = 0;
  const o = SL(
    { ...V.get('O'), tags: tags || V.get('O').tags },
    'n',
    's',
    rels,
    (i) => V.get(i),
    len,
    () => 'new' + ++k,
  );
  if (!o.ok) return o.why;
  const nm = new Map(o.pieces.map((p) => [p.id, p.nodes[0] + '>' + p.nodes.at(-1)]));
  return (
    o.pieces.length +
    ' | ' +
    o.relations.map((x) => x.members.map((m) => nm.get(m.ref) || m.ref).join(' ')).join(' ; ') +
    (o.unsure.length ? ' ?' : '')
  );
};
const rr = (id, s, type = 'route') => ({
  id,
  tags: { type },
  members: s.split(' ').map((t) => {
    const [ref, role = ''] = t.split(':');
    return { type: ref.length === 1 && ref === ref.toLowerCase() ? 'node' : 'way', ref, role };
  }),
});
ok(
  'all arms are split points',
  P(
    [V.get('O')],
    new Map(),
    new Map([
      ['n', 2],
      ['e', 2],
      ['s', 2],
      ['w', 2],
    ]),
  ).length,
  '4',
);
ok('route n to s keeps only its half', lp([rr(1, 'N O S')]), '2 | N n>s S');
ok('opposite direction gets other half', lp([rr(1, 'S O N')]), '2 | S s>n N');
ok('both directions together', lp([rr(1, 'N O S'), rr(2, 'S O N')]), '2 | N n>s S ; S s>n N');
ok(
  'another route leaves at east arm: extra split',
  lp([rr(1, 'N O S'), rr(2, 'N O E')]),
  '3 | N n>e e>s S ; N n>e E',
);
ok('west to east passes n', lp([rr(1, 'Wt O E')]), '4 | Wt w>n n>e E');
ok('U-turn goes all round', lp([rr(1, 'N O N')]), '2 | N n>s s>n N');
ok('used twice', lp([rr(1, 'N O S O N')]), '2 | N n>s S s>n N');
ok('route ends on roundabout: flagged', lp([rr(1, 'N O')]), '2 | N n>s s>n ?');
ok('boundary keeps every piece', lp([rr(1, 'O', 'multipolygon')]), '2 | n>s s>n');
ok('turn restriction onto roundabout', lp([rr(1, 'N:from n:via O:to', 'restriction')]), '2 | N n n>s');
ok('turn restriction off roundabout', lp([rr(1, 'O:from s:via S:to', 'restriction')]), '2 | n>s s S');
ok('reversed one-way loop', lp([rr(1, 'N O S')], { oneway: '-1' }), '2 | N s>n S');
ok('two-way loop: flagged', lp([rr(1, 'N O S')], {}), '2 | N n>s S ?');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
