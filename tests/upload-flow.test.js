import { addedWays, newerThanLoaded, toRecheck, outcome, afterSearch, keepUntil, loginExpired } from '../src/core/upload-flow.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  e = JSON.stringify(e);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 120) : g + ' expected ' + e);
};
const W = (ref) => ({ type: 'way', ref, role: '' });
const loaded = new Map([
  ['relation/1', { type: 'relation', id: 1, version: 4, members: [W(10), W(11), { type: 'node', ref: 5, role: 'stop' }] }],
  ['way/10', { type: 'way', id: 10, version: 2 }],
  ['way/12', { type: 'way', id: 12, version: 7 }],
  ['way/13', { type: 'way', id: 13, version: 1 }],
]);
const original = (k) => loaded.get(k);
const route = (members) => ({ action: 'modify', type: 'relation', id: 1, version: 4, members, tags: {} });

ok('a road added to the route is checked', addedWays([route([W(10), W(11), W(12)])], original), [12]);
ok('roads already there are not', addedWays([route([W(11), W(10)])], original), []);
ok(
  'a road that is itself in the change is not (OSM checks its version)',
  addedWays([route([W(10), W(11), W(12), W(13)]), { action: 'modify', type: 'way', id: 13, version: 1, nodes: [1, 2], tags: {} }], original),
  [12],
);
ok('a new road (negative id) is not', addedWays([route([W(10), W(11), W(-1)])], original), []);
ok(
  'a new relation: all its roads count as added',
  addedWays([{ action: 'create', type: 'relation', id: -5, members: [W(12), W(10)], tags: {} }], original),
  [10, 12],
);
ok('a deleted relation adds nothing', addedWays([{ action: 'delete', type: 'relation', id: 1, version: 4 }], original), []);

ok(
  'newer or deleted on OSM',
  newerThanLoaded(
    [
      { type: 'way', id: 10, version: 2 },
      { type: 'way', id: 12, version: 8 },
      { type: 'way', id: 13, version: 1, visible: false },
    ],
    original,
  ),
  ['way/12', 'way/13'],
);
ok(
  'what to fetch after a conflict',
  toRecheck([
    { action: 'create', type: 'node', id: -1 },
    { action: 'modify', type: 'node', id: 5, version: 1 },
    { action: 'delete', type: 'way', id: 9, version: 3 },
    route([]),
  ]),
  { node: [5], way: [9], relation: [1] },
);

ok('success, checked', outcome({ changeset: 3, different: [] }), { status: 'done', changeset: 3, clear: true });
ok('success, differences', outcome({ changeset: 3, different: ['node/1'] }), {
  status: 'different',
  changeset: 3,
  different: ['node/1'],
  clear: true,
});
ok('hourly change limit: failed, draft kept', outcome(null, { kind: 'rate-limit', message: 'blocked' }), { status: 'failed', kind: 'rate-limit', message: 'blocked', clear: false });
ok('success, not checked', outcome({ changeset: 3, different: null }), { status: 'unchecked', changeset: 3, clear: true });
ok('saved, only closing failed: uploaded, never again', outcome(null, { kind: 'already-saved', changeset: 4 }).status, 'done');
ok(
  'connection lost: ask later, keep the draft',
  outcome(null, { kind: 'unknown-result', uploadId: 'u', uid: 7 }),
  { status: 'unknown', uploadId: 'u', uid: 7, clear: false },
);
ok('lost before anything was sent', outcome(null, { kind: 'network', message: 'x' }).status, 'failed');
ok('409 keeps the draft', outcome(null, { kind: 'conflict', message: 'Version mismatch', uploadId: 'u' }), {
  status: 'conflict',
  message: 'Version mismatch',
  clear: false,
});
ok('refused here (rule 3)', outcome(null, { kind: 'not-allowed', message: 'no' }).kind, 'not-allowed');
ok('found later with changes: uploaded', afterSearch({ changeset: 9, changes: 3 }).status, 'done');
ok('found, empty, or not found: not saved', [afterSearch({ changeset: 9, changes: 0 }).status, afterSearch(null).status], [
  'not-saved',
  'not-saved',
]);

const now = 1_000_000;
ok('stay logged in: 7 days', keepUntil(now) - now, 7 * 24 * 3600 * 1000);
ok('expired, missing or broken: log out', [loginExpired(now - 1, now), loginExpired(null, now), loginExpired('x', now)], [true, true, true]);
ok('still valid', loginExpired(String(now + 5), now), false);

console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
