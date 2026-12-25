import { problems as P, seal, open, differences as D, safeLink as L } from '../src/core/upload-guard.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : (JSON.stringify(g) ?? 'undefined');
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 140) : g + ' expected ' + e);
};
const n = (id, tags = {}, o = {}) => ({
  action: 'create',
  type: 'node',
  id,
  lat: -6.9,
  lon: 107.6,
  tags,
  ...o,
});
const way = {
  action: 'modify',
  type: 'way',
  id: 5,
  version: 3,
  nodes: [1, -1, 2],
  tags: { highway: 'primary' },
};
const rel = {
  action: 'modify',
  type: 'relation',
  id: 9,
  version: 12,
  members: [
    { type: 'node', ref: -1, role: 'stop' },
    { type: 'way', ref: 5, role: '' },
  ],
  tags: { type: 'route' },
};
const C = () => structuredClone([n(-1, { name: 'Halte Dago' }), way, rel]),
  thrown = (f) => {
    try {
      f();
      return 'allowed';
    } catch (e) {
      return e.message;
    }
  };
ok('normal change', P(C()), '[]');
ok(
  'missing version',
  P([{ ...way, version: undefined, nodes: [1, 2] }]).join(),
  'way/5: original version missing',
);
ok(
  'reference to a point that is not created',
  P([way]).join(),
  'way/5: refers to node/-1, which is not created',
);
ok('same element twice', P([n(-1), n(-1)]).join(), 'node/-1: listed twice');
ok('invalid position', P([n(-1, {}, { lat: NaN })]).join(), 'node/-1: invalid position');
ok(
  'mass deletion',
  P(Array.from({ length: 21 }, (_, i) => ({ action: 'delete', type: 'node', id: i + 1, version: 1 }))).join(),
  'too many deletions',
);
ok('control character', P([n(-1, { name: 'a\u0000b' })]).length, '1');
ok('text direction trick', P([n(-1, { name: 'a\u202Eb' })]).length, '1');
ok('emoji and Sundanese script allowed', P([n(-1, { name: '🚍 ᮘᮔ᮪ᮓᮥᮀ' })]), '[]');
ok('lone emoji half refused', P([n(-1, { name: '\uD83D' })]).length, '1');
const s = seal(C(), { comment: 'x', uid: 7 });
ok('reviewed change passes', open(s, 7).length, '3');
ok(
  'draft edited after review has no effect',
  (() => {
    const d = C(),
      q = seal(d, { uid: 7 });
    d[0].tags.name = 'HACKED';
    return open(q, 7)[0].tags.name;
  })(),
  'Halte Dago',
);
const proxied = (o) =>
  new Proxy(o, { get: (t, k) => (t[k] && typeof t[k] === 'object' ? proxied(t[k]) : t[k]) });
ok('works with Vue reactive objects', open(seal(proxied(C()), { uid: 7 }), 7).length, '3');
ok(
  'tampered tag blocked',
  thrown(() => {
    const q = seal(C(), { uid: 7 });
    q.change[0].tags.name = 'HACKED';
    open(q, 7);
  }),
  'the change differs from what was reviewed',
);
ok(
  'extra element blocked',
  thrown(() => {
    const q = seal(C(), { uid: 7 });
    q.change.push(n(-2));
    open(q, 7);
  }),
  'the change differs from what was reviewed',
);
ok(
  'tampered comment blocked',
  thrown(() => {
    const q = seal(C(), { uid: 7 });
    q.comment = 'spam';
    open(q, 7);
  }),
  'the change differs from what was reviewed',
);
ok(
  'other account blocked',
  thrown(() => open(s, 8)),
  'the logged-in account changed: review again',
);
const ids = new Map([['node/-1', 77]]);
const stored = [
  { type: 'node', id: 77, lat: -6.9, lon: 107.6, tags: { name: 'Halte Dago' } },
  { type: 'way', id: 5, nodes: [1, 77, 2], tags: way.tags },
  {
    type: 'relation',
    id: 9,
    members: [
      { type: 'node', ref: 77, role: 'stop' },
      { type: 'way', ref: 5, role: '' },
    ],
    tags: rel.tags,
  },
];
ok('OSM stored what was reviewed', D(C(), stored, ids), '[]');
ok(
  'something else was stored',
  D(
    C(),
    [
      { ...stored[0], tags: { name: 'HACKED' } },
      stored[1],
      stored[2],
      { type: 'node', id: 99, lat: 0, lon: 0, tags: {} },
    ],
    ids,
  ),
  '["node/77","node/99 (never reviewed)"]',
);
const del = [{ action: 'delete', type: 'node', id: 4, version: 2 }];
ok(
  'deletion done / silently skipped',
  [D(del, [{ type: 'node', id: 4, visible: false }]), D(del, [])],
  '[[],["node/4 (not deleted)"]]',
);
ok(
  'links',
  [
    L('https://kai.id/'),
    L('javascript:alert(1)'),
    L(' JaVaScRiPt:alert(1)'),
    L('data:text/html,x'),
    L('https://a:b@evil.com'),
  ],
  '["https://kai.id/",null,null,null,null]',
);
console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
