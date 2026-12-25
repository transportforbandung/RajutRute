// Review screen: what a change list does, in plain parts.
import { tagDiff, memberDiff, kindOf, summarize, oscName, REVIEW } from '../src/core/review.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const w = (ref, role = '') => ({ type: 'way', ref, role });
const n = (ref, role) => ({ type: 'node', ref, role });

// --- tags ---
const d = tagDiff({ name: 'A', ref: '1', note: 'x' }, { name: 'B', ref: '1', colour: 'red' });
ok('tag changed', d.changed, '[["name","A","B"]]');
ok('tag added', d.added, '[["colour","red"]]');
ok('tag removed', d.removed, '[["note","x"]]');
ok('nothing changed', tagDiff({ a: '1' }, { a: '1' }), '{"added":[],"changed":[],"removed":[]}');

// --- members ---
const before = [n(1, 'stop'), n(2, 'platform'), w(10), w(11), w(12)];
const m = memberDiff(before, [n(1, 'stop'), n(2, 'platform'), n(3, 'stop'), w(10), w(13), w(11), w(11)]);
ok('roads added, a repeat counts', m.roadsAdded, '["way/13","way/11"]');
ok('roads removed', m.roadsRemoved, '["way/12"]');
ok('stops added', m.stopsAdded, '["node/3"]');
ok('not just a new order', m.reordered, 'false');
ok('only the order changed', memberDiff(before, [n(1, 'stop'), n(2, 'platform'), w(12), w(10), w(11)]).reordered, 'true');
const o = memberDiff([w(10), { type: 'relation', ref: 5, role: '' }], [w(10)]);
ok('other members are counted apart', o.othersRemoved, '["relation/5"]');
ok('only a role changed', memberDiff([n(1, 'stop')], [n(1, 'stop_entry_only')]).roles, 'true');

// --- kinds ---
ok('the open route', kindOf({ type: 'relation', id: 9, tags: { type: 'route' } }, 'relation/9'), 'route');
ok('another route', kindOf({ type: 'relation', id: 8, tags: { type: 'route' } }, 'relation/9'), 'other-route');
ok('stop area', kindOf({ type: 'relation', id: 7, tags: { type: 'public_transport', public_transport: 'stop_area' } }), 'stop-area');
ok('turn restriction', kindOf({ type: 'relation', id: 6, tags: { type: 'restriction' } }), 'restriction');
ok('route master', kindOf({ type: 'relation', id: 5, tags: { type: 'route_master' } }), 'master');
ok('stop position', kindOf({ type: 'node', id: -1, tags: { public_transport: 'stop_position' } }), 'stop-position');
ok('old style bus stop', kindOf({ type: 'node', id: -2, tags: { highway: 'bus_stop' } }), 'platform');

// --- the whole list ---
const orig = new Map([
  ['relation/9', { type: 'relation', id: 9, version: 3, tags: { type: 'route', name: 'R' }, members: before }],
  ['way/11', { type: 'way', id: 11, version: 2, nodes: [100, 101, 102, 103], tags: { highway: 'primary', name: 'Jalan' } }],
  ['relation/8', { type: 'relation', id: 8, version: 1, tags: { type: 'route', name: 'Lain' }, members: [w(11)] }],
  ['node/50', { type: 'node', id: 50, version: 4, lat: 1, lon: 2, tags: {} }],
]);
const change = [
  { action: 'modify', type: 'way', id: 11, version: 2, nodes: [100, 101], tags: { highway: 'primary', name: 'Jalan' } },
  { action: 'create', type: 'way', id: -1, nodes: [101, 102, 103], tags: { highway: 'primary', name: 'Jalan' } },
  { action: 'modify', type: 'relation', id: 8, version: 1, tags: { type: 'route', name: 'Lain' }, members: [w(11), w(-1)] },
  { action: 'modify', type: 'relation', id: 9, version: 3, tags: { type: 'route', name: 'R baru' }, members: [...before, w(-1)] },
  { action: 'create', type: 'node', id: -2, lat: 1, lon: 2, tags: { public_transport: 'stop_position', bus: 'yes' } },
  { action: 'modify', type: 'node', id: 50, version: 4, lat: 1, lon: 2, tags: { public_transport: 'stop_position' } },
];
const s = summarize(change, (k) => orig.get(k), 'relation/9');
ok('grouped: route first, then other routes, roads, points', s.items.map((i) => i.key), '["relation/9","relation/8","way/-1","way/11","node/-2","node/50"]');
ok('counts', s.counts, '{"create":2,"modify":4,"delete":0}');
ok('route: name changed', s.items[0].tags.changed, '[["name","R","R baru"]]');
ok('route: new piece added', s.items[0].members.roadsAdded, '["way/-1"]');
ok('the other route takes the new piece too', s.items[1].members.roadsAdded, '["way/-1"]');
ok('the old road was split', s.items[3].nodes, '{"before":4,"after":2,"split":true}');
ok('the new piece is new', [s.items[2].action, s.items[2].nodes.split], '["create",false]');
ok('version is the one loaded', s.items[3].version, '2');
ok('tags put on an existing point', s.items[5].tags.added, '[["public_transport","stop_position"]]');
ok('the point did not move', s.items[5].moved, 'false');
ok('small change: no size warning', s.big, 'false');
const many = Array.from({ length: REVIEW.warnAbove + 1 }, (_, i) => ({ action: 'create', type: 'node', id: -i - 1, lat: 0, lon: 0, tags: {} }));
ok('big change: warning', summarize(many, () => undefined, null).big, 'true');
const del = summarize([{ action: 'delete', type: 'node', id: 50, version: 4 }], (k) => orig.get(k), null).items[0];
ok('a deletion lists the tags it removes', [del.action, del.tags.removed.length], '["delete",0]');

// --- file name ---
ok('file name', oscName('relation/15520324', new Date('2026-12-24T10:00:00Z')), 'rajutrute-relation-15520324-2026-12-24.osc');
ok('file name without a route', oscName(null, new Date('2026-12-24T10:00:00Z')), 'rajutrute-perubahan-2026-12-24.osc');

process.exitCode = bad ? 1 : 0;
ok('both directions after a split count as this route', [kindOf({ type: 'relation', id: -3, tags: { type: 'route' } }, ['relation/-2', 'relation/-3']), kindOf({ type: 'relation', id: 8, tags: { type: 'route' } }, ['relation/-2'])], '["route","other-route"]');
process.exitCode = bad ? 1 : 0;
