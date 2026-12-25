// The shared draft and its step builders: every test in docs/ARCHITECTURE.md section 7, plus the rules of section 3.
import { createDraft, restoreDraft, DraftError } from '../src/store/draft.js';
import { applySplit, insertNode, insertIntoWays, mergeTags, applyArea, applyChanges, setRouteMembers } from '../src/store/steps.js';
import { splitWay } from '../src/core/route-editing.js';
import { areaStep } from '../src/core/bus-stops.js';
import { buildSplit } from '../src/core/split-directions.js';
import { seal } from '../src/core/upload-guard.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const fails = (fn) => {
  try {
    fn();
    return 'no error';
  } catch (e) {
    return e instanceof DraftError ? e.kind : 'other: ' + e.message;
  }
};
const sealOk = (d) => seal(d.toChange(), { comment: 'test', uid: 7 }).ok;
const actions = (d) =>
  d
    .toChange()
    .map((c) => `${c.action} ${c.type}/${c.id}${c.version ? ' v' + c.version : ''}`)
    .sort()
    .join(', ');

const node = (id, lat = 0, lon = 0, tags = {}, version = 1) => ({ type: 'node', id, lat, lon, tags, version });
const way = (id, nodes, tags = { highway: 'primary' }, version = 1) => ({ type: 'way', id, nodes, tags, version });
const rel = (id, members, tags = { type: 'route', route: 'bus' }, version = 1) => ({
  type: 'relation',
  id,
  version,
  tags,
  members: members.map((m) => (typeof m === 'number' ? { type: 'way', ref: m, role: '' } : m)),
});
const world = () => {
  const d = createDraft({ id: 'tab-1' });
  d.load([
    ...[1, 2, 3, 4, 5, 6].map((i) => node(i, -6.9, 107.6 + i / 1000)),
    way(10, [1, 2]),
    way(11, [2, 3, 4, 5]),
    way(12, [5, 6]),
    rel(100, [10, 11, 12]),
    rel(101, [12, 11, 10]),
    rel(102, [{ type: 'node', ref: 3, role: 'stop' }, 10, 11, 12, { type: 'node', ref: 99, role: 'odd' }]),
  ]);
  return d;
};

// ---- basics
{
  const d = world();
  ok('fresh draft has no changes', d.toChange(), '[]');
  ok('get gives the original', d.get('way/11').nodes, '[2,3,4,5]');
  ok('elements are frozen', fails(() => d.get('way/11').nodes.push(9)), 'other: Cannot add property 4, object is not extensible');
  ok('version is not part of a change', d.apply('x', (tx) => tx.set({ ...tx.get('node/1'), tags: { a: 'b' } })), 'true');
  ok('modify keeps the loaded version', actions(d), 'modify node/1 v1');
  ok('a step that changes nothing is not a step', d.apply('same', (tx) => tx.set(tx.get('node/1'))), 'false');
  ok('undo label', d.undoLabel(), 'x');
  ok('cannot create a positive id', fails(() => d.apply('x', (tx) => tx.set(node(77)))), 'invalid');
  ok('cannot invent a negative id', fails(() => d.apply('x', (tx) => tx.set(node(-50)))), 'invalid');
  ok('a waiting step is refused', fails(() => d.apply('x', async () => {})), 'invalid');
  ok('ids count down', [d.newId(), d.newId()], '[-1,-2]');
}

// ---- all or nothing
{
  const d = world();
  const r = fails(() =>
    d.apply('half', (tx) => {
      tx.set({ ...tx.get('node/1'), tags: { a: 'b' } });
      throw new DraftError('stale', 'boom');
    }),
  );
  ok('a failing step changes nothing', r + ' ' + d.toChange().length + ' ' + d.canUndo(), 'stale 0 false');
}

// ---- section 7: edit, then edit back
{
  const d = world();
  d.apply('rename', (tx) => tx.set({ ...tx.get('relation/100'), tags: { type: 'route', route: 'bus', name: 'X' } }));
  d.apply('rename back', (tx) => tx.set({ ...tx.get('relation/100'), tags: { route: 'bus', type: 'route' } }));
  ok('edit then edit back: nothing to upload', d.toChange(), '[]');
  ok('... but both steps can be undone', d.canUndo() && d.undo() && d.toChange().length, '1');
}

// ---- section 7: create, then delete
{
  const d = world();
  let k;
  d.apply('add', (tx) => (k = insertNode(tx, { lat: -6.9, lon: 107.6025, tags: { a: 'b' }, way: 11, index: 2 })));
  ok('created point is in the way', d.get('way/11').nodes, '[2,3,-1,4,5]');
  ok('cannot delete a point a way uses', fails(() => d.apply('del', (tx) => tx.delete(k))), 'in-use');
  d.apply('del', (tx) => {
    tx.set({ ...tx.get('way/11'), nodes: [2, 3, 4, 5] });
    tx.delete(k);
  });
  ok('create then delete: nothing to upload', d.toChange(), '[]');
  ok('ids are never reused, even after undo', (d.undo(), d.undo(), d.newId()), '-2');
}

// ---- deleting existing points
{
  const d = world();
  ok('existing point: ask OSM first', fails(() => d.apply('del', (tx) => tx.delete('node/6'))), 'ask-osm');
  ok('used by a loaded way: refused', fails(() => d.apply('del', (tx) => tx.delete('node/6', { checked: true }))), 'in-use');
  d.load([node(50)]);
  d.apply('del', (tx) => tx.delete('node/50', { checked: true }));
  ok('unused point: deleted with its version', actions(d), 'delete node/50 v1');
  ok('deleted gives nothing', String(d.get('node/50')), 'undefined');
  ok('no way may point at a deleted node', fails(() => d.apply('x', (tx) => tx.set({ ...tx.get('way/12'), nodes: [5, 50] }))), 'invalid');
  ok('seal accepts it', sealOk(d), 'true');
}

// ---- section 7: undo and redo a split that changed several routes
{
  const d = world();
  const len = (n) => n.length;
  const get = (id) => d.get('way/' + id);
  const rels = [100, 101, 102].map((i) => d.get('relation/' + i));
  let unsure;
  d.apply('Potong jalan', (tx) => {
    unsure = applySplit(tx, splitWay(tx.get('way/11'), 4, rels, get, len, tx.newId()));
  });
  ok('split: changes', actions(d), 'create way/-1, modify relation/100 v1, modify relation/101 v1, modify relation/102 v1, modify way/11 v1');
  ok('split: route in order', d.get('relation/100').members.map((m) => m.ref), '[10,11,-1,12]');
  ok('split: reverse route', d.get('relation/101').members.map((m) => m.ref), '[12,-1,11,10]');
  ok('split: odd member kept', d.get('relation/102').members.map((m) => m.ref), '[3,10,11,-1,12,99]');
  ok('split: nothing unsure', unsure, '[]');
  ok('split: seal accepts it', sealOk(d), 'true');
  d.undo();
  ok('undo split: everything back', d.toChange().length + ' ' + d.get('way/11').nodes + ' ' + String(d.get('way/-1')), '0 2,3,4,5 undefined');
  d.redo();
  ok('redo split', actions(d).split(', ').length + ' ' + d.get('relation/101').members.map((m) => m.ref), '5 12,-1,11,10');
  d.undo();
  d.apply('other', (tx) => mergeTags(tx, 'node/1', { a: 'b' }));
  ok('a new step clears redo', d.canRedo(), 'false');
}

// ---- section 7: create a stop position, add it to a road and a route, then undo all of it at once
{
  const d = world();
  d.load([node(7, -6.9001, 107.603, { public_transport: 'platform', highway: 'bus_stop', name: 'Halte A' })]);
  const platform = d.get('node/7');
  const fix = { ok: true, action: 'insert-node', lat: -6.9, lon: 107.603, index: 2, way: 11, tags: { public_transport: 'stop_position', bus: 'yes', name: 'Halte A' } };
  const area = areaStep(platform, 'new', 'stop', [], []);
  d.apply('Tambah titik henti', (tx) => {
    const k = insertNode(tx, fix);
    applyArea(tx, area, { new: k });
    const r = tx.get('relation/100');
    setRouteMembers(tx, 100, {
      stops: [
        { type: 'node', ref: -1, role: 'stop' },
        { type: 'node', ref: 7, role: 'platform' },
      ],
      wayIds: r.members.map((m) => m.ref),
    });
  });
  ok('one step: point, road, stop area, route', actions(d), 'create node/-1, create relation/-2, modify relation/100 v1, modify way/11 v1');
  ok('stop area members', d.get('relation/-2').members.map((m) => m.type[0] + m.ref + ':' + m.role), '["n7:platform","n-1:stop"]');
  ok('route members', d.get('relation/100').members.map((m) => m.ref + ':' + m.role), '["-1:stop","7:platform","10:","11:","12:"]');
  ok('seal accepts it', sealOk(d), 'true');
  d.load([node(9, -6.9, 107.6031, { public_transport: 'platform' })]);
  d.apply('Gabung ke area', (tx) => applyArea(tx, { ok: true, action: 'add-to-area', area: -2, member: 'node/9' }));
  ok('area fix without a role: role from the tags', d.get('relation/-2').members.at(-1).role, 'platform');
  d.undo();
  d.undo();
  ok('one undo removes all of it', d.toChange().length + ' ' + d.canUndo(), '0 false');
}

// ---- section 7: a route with unusual members: change one stop, everything else is still there
{
  const d = world();
  d.load([node(8, -6.9, 107.604, { public_transport: 'platform' })]);
  d.apply('Tambah halte', (tx) =>
    setRouteMembers(tx, 102, {
      stops: [
        { type: 'node', ref: 3, role: 'stop' },
        { type: 'node', ref: 8, role: 'platform' },
      ],
      wayIds: [10, 11, 12],
    }),
  );
  ok('unknown member kept in place', d.get('relation/102').members.map((m) => m.ref + ':' + m.role), '["3:stop","8:platform","10:","11:","12:","99:odd"]');
  ok('dropping it by accident is refused', fails(() => d.apply('x', (tx) => setRouteMembers(tx, 102, { stops: [], wayIds: [10, 11, 12] }))), 'lost');
  d.apply('Hapus anggota', (tx) =>
    setRouteMembers(tx, 102, { stops: [{ type: 'node', ref: 3, role: 'stop' }], wayIds: [10, 11, 12], removedByUser: ['node/8', 'node/99'] }),
  );
  ok('removed only when the user removes it', d.get('relation/102').members.map((m) => m.ref), '[3,10,11,12]');
  const e = createDraft();
  e.load(world().all().map((x) => ({ ...x, version: 1 })));
  e.apply('same list', (tx) => setRouteMembers(tx, 100, { stops: [], wayIds: [10, 11, 12] }));
  ok('same member list: route not written', e.toChange(), '[]');
}

// ---- entrance on a shared wall
{
  const d = world();
  d.load([way(20, [1, 2, 3, 1], { building: 'yes' }), way(21, [2, 1, 4, 2], { building: 'yes' })]);
  d.apply('Pintu masuk', (tx) =>
    insertIntoWays(tx, { lat: -6.9, lon: 107.6015, tags: { railway: 'train_station_entrance' }, inserts: [{ way: 20, index: 1 }, { way: 21, index: 1 }] }),
  );
  ok('same point in both buildings', [d.get('way/20').nodes, d.get('way/21').nodes], '[[1,-1,2,3,1],[2,-1,1,4,2]]');
  ok('outdated index refused', fails(() => d.apply('x', (tx) => insertNode(tx, { lat: 0, lon: 0, tags: {}, way: 12, index: 5 }))), 'stale');
}

// ---- split directions (buildSplit) goes in as one step
{
  const d = world();
  d.load([rel(200, [10, 11, 12, 12, 11, 10], { type: 'route', route: 'bus', ref: '05' })]);
  const plan = { out: { wayIds: [10, 11, 12], stops: [] }, back: { wayIds: [12, 11, 10], stops: [] } };
  d.apply('Pisah arah', (tx) =>
    applyChanges(tx, buildSplit(tx.get('relation/200'), plan, { parents: [], ends: { from: 'A', to: 'B' }, newId: tx.newId })),
  );
  ok('two new directions and a master', actions(d), 'create relation/-1, create relation/-2, modify relation/200 v1');
  ok('old relation is the master', d.get('relation/200').tags.type, 'route_master');
  ok('seal accepts it', sealOk(d), 'true');
}

// ---- section 7: reload a newer version of an edited element: conflict, nothing lost
{
  const d = world();
  d.apply('rename', (tx) => mergeTags(tx, 'relation/100', { name: 'Mine' }));
  ok('same version again: my change stays', d.load([rel(100, [10, 11, 12])]) + ' ' + d.get('relation/100').tags.name, '0 Mine');
  d.load([rel(100, [10, 11], { type: 'route', route: 'bus', name: 'Theirs' }, 2)]);
  const c = d.conflicts()[0];
  ok('conflict keeps both', [c.key, c.mine.tags.name, c.theirs.tags.name, c.theirs.version], '["relation/100","Mine","Theirs",2]');
  ok('upload refused while in conflict', fails(() => d.toChange()), 'conflict');
  ok('version stays the original one', d.original('relation/100').version, '1');
  d.load([way(12, [5, 6], { highway: 'secondary' }, 2)]);
  ok('untouched element: simply replaced', d.get('way/12').tags.highway, 'secondary');
  d.load([way(12, [5, 6], { highway: 'primary' }, 1)]);
  ok('an older copy is ignored', d.get('way/12').version, '2');
  d.apply('other', (tx) => mergeTags(tx, 'node/1', { a: 'b' }));
  d.acceptTheirs('relation/100');
  ok('accept theirs: their version, change dropped', d.get('relation/100').tags.name + ' ' + actions(d), 'Theirs modify node/1 v1');
  ok('accept theirs is a step', d.undoLabel(), 'Pakai versi OSM');
  ok('later uploads use their version', d.original('relation/100').version, '2');
  d.undo();
  ok('undo: my change and the conflict are back', [d.get('relation/100').tags.name, d.conflicts().length, d.original('relation/100').version], '["Mine",1,1]');
  d.redo();
  ok('redo: their version again', d.get('relation/100').tags.name + ' ' + d.conflicts().length, 'Theirs 0');
  d.load([rel(100, [10], { type: 'route', route: 'bus', name: 'Newer' }, 3)]);
  ok('still edited by its history: a newer copy is a conflict', d.conflicts()[0]?.theirs.version, '3');
  d.undo();
  ok('undo keeps the newest conflict', d.conflicts()[0].theirs.version + ' ' + d.original('relation/100').version, '3 1');
  d.undo();
  d.undo();
  ok('older steps still undo', d.hasChanges(), 'false');
}
{
  const d = world();
  d.apply('rename', (tx) => mergeTags(tx, 'relation/100', { name: 'Mine' }));
  d.undo();
  d.load([rel(100, [10, 11], { type: 'route', route: 'bus', name: 'Theirs' }, 2)]);
  ok('undone edit still counts as edited: conflict, not replaced', d.conflicts().length + ' ' + d.original('relation/100').version, '1 1');
}

// ---- section 7: two drafts in two tabs do not touch each other
{
  const a = world();
  const b = createDraft({ id: 'tab-2' });
  b.load(a.all().map((e) => ({ ...e, version: 1 })));
  a.apply('a', (tx) => mergeTags(tx, 'node/1', { a: 'yes' }));
  ok('other tab unchanged', b.toChange().length + ' ' + JSON.stringify(b.get('node/1').tags), '0 {}');
  ok('own ids per tab', [a.newId(), b.newId()], '[-1,-1]');
  ok('different draft ids', a.id !== b.id, 'true');
}

// ---- section 7: restore a saved draft after closing the page; the token is not in it
{
  globalThis.localStorage = { __osmAuth: JSON.stringify({ accessToken: 'SECRET-TOKEN' }) };
  const d = world();
  d.load([{ ...node(60), accessToken: 'SECRET-TOKEN', user: 'someone' }]);
  d.apply('add', (tx) => insertNode(tx, { lat: -6.9, lon: 107.6025, tags: { a: 'b' }, way: 11, index: 2 }));
  d.apply('del', (tx) => tx.delete('node/60', { checked: true }));
  d.apply('rename', (tx) => mergeTags(tx, 'relation/100', { name: 'Mine' }));
  d.load([rel(100, [10], { type: 'route', route: 'bus' }, 3)]);
  const text = JSON.stringify(d.save());
  ok('token not saved', text.includes('SECRET') || text.includes('someone'), 'false');
  const r = restoreDraft(JSON.parse(text));
  ok('restored: same id and conflicts', r.id + ' ' + r.conflicts().length, 'tab-1 1');
  r.acceptTheirs('relation/100');
  ok('restored: same changes', actions(r), 'create node/-1, delete node/60 v1, modify way/11 v1');
  ok('restored: ids continue', r.newId(), '-2');
  ok('restored: seal accepts it', sealOk(r), 'true');
  ok('unknown format refused, not deleted', fails(() => restoreDraft({ ...JSON.parse(text), format: 99 })), 'format');
  ok('damaged draft refused', fails(() => restoreDraft({ ...JSON.parse(text), change: [{ action: 'modify', type: 'node', id: 999, lat: 0, lon: 0, tags: {} }] })), 'format');
  // slim: only what the change list needs
  d.load([node(70), node(71)]);
  const slim = d.save({ slim: true });
  const keys = slim.original.map((e) => `${e.type}/${e.id}`);
  ok('slim: fewer originals', slim.original.length < d.save().original.length, 'true');
  ok('slim: unrelated nodes left out', keys.includes('node/70') || keys.includes('node/71'), 'false');
  ok('slim: changed, deleted and conflicting elements kept', ['way/11', 'node/60', 'relation/100'].every((k) => keys.includes(k)), 'true');
  ok('slim: nodes of a changed road kept', d.get('way/11').nodes.filter((n) => n > 0).every((n) => keys.includes(`node/${n}`)), 'true');
  const rs = restoreDraft(JSON.parse(JSON.stringify(slim)));
  const rf = restoreDraft(JSON.parse(text));
  ok('slim: same conflicts', rs.conflicts().length + ' ' + rf.conflicts().length, '1 1');
  rs.acceptTheirs('relation/100');
  rf.acceptTheirs('relation/100');
  ok('slim: restores with the same changes', actions(rs), actions(rf));
  ok('slim: seal accepts it', sealOk(rs), 'true');
  ok('slim: token not saved', JSON.stringify(slim).includes('SECRET'), 'false');
  delete globalThis.localStorage;
}

// ---- clear and notifications
{
  const d = world();
  const seen = [];
  const stop = d.subscribe((w) => seen.push(w));
  d.apply('a', (tx) => mergeTags(tx, 'node/1', { a: 'b' }));
  d.undo();
  d.redo();
  d.clear();
  stop();
  d.load([node(1)]);
  ok('notifications', seen, '["apply","undo","redo","clear"]');
  ok('clear empties everything', d.hasChanges() + ' ' + d.canUndo(), 'false false');
}

// ---- read only (the bundled sample route)
{
  const d = createDraft({ readOnly: true });
  d.load([node(1)]);
  ok('read only: no steps', fails(() => d.apply('x', (tx) => mergeTags(tx, 'node/1', { a: 'b' }))), 'read-only');
  ok('read only: nothing to upload', fails(() => d.toChange()), 'read-only');
  ok('read only: still shows data', d.get('node/1').id, '1');
}

console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
