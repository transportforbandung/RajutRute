// Which saved drafts are offered at the start, and their counts.
import { offerable, changeCounts } from '../src/core/saved-drafts.js';
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};

const E = [
  { id: 'a', server: 'dev', savedAt: 1, count: 2 },
  { id: 'b', server: 'dev', savedAt: 3, count: 1 },
  { id: 'c', server: 'live', savedAt: 5, count: 4 },
  { id: 'd', server: 'dev', savedAt: 4, count: 0 },
  { id: 'e', server: 'dev', savedAt: 2, count: 3 },
];
const ids = (l) => l.map((e) => e.id).join(',');
ok('same server only, newest first, none without changes', ids(offerable(E, { server: 'dev' })), 'b,e,a');
ok('a draft open in another tab is not offered', ids(offerable(E, { server: 'dev', open: new Set(['e']) })), 'b,a');
ok('this tab\'s own draft is not offered', ids(offerable(E, { server: 'dev', current: 'b' })), 'e,a');
ok('live drafts stay on live', ids(offerable(E, { server: 'live' })), 'c');
ok('nothing stored', ids(offerable(undefined, { server: 'dev' })), '');
ok('counts', JSON.stringify(changeCounts([{ action: 'create' }, { action: 'modify' }, { action: 'modify' }, { action: 'delete' }, null])), '{"create":1,"modify":2,"delete":1}');

console.log(bad ? `# fail ${bad}` : '# all passed');
if (bad) process.exit(1);
