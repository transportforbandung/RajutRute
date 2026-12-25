// STEP BUILDERS: turn what core functions propose into edits of the draft. Spec: docs/ARCHITECTURE.md section 4.
// Each takes the `tx` that draft.apply() passes in, so several can be combined into ONE step, e.g.
//   draft.apply('Tambah titik henti', (tx) => { const k = insertNode(tx, fix); applyArea(tx, fix.area, { new: k }); setRouteMembers(tx, ...); });
// They throw DraftError when the proposal does not fit the draft any more; apply() then changes nothing.
import { DraftError, keyOf } from './draft.js';
import { readMembers, writeMembers, lostMembers } from '../core/route-members.js';

const need = (tx, key) => {
  const e = tx.get(key);
  if (!e) throw new DraftError('missing', `${key} is not loaded`);
  return e;
};
const splitKey = (key) => {
  const [type, id] = key.split('/');
  return { type, ref: Number(id) };
};

/** splitWay / splitLoop result. Pieces keep the old id (modify, original version) or are new; relations are stored as they come.
 *  Give splitWay tx.newId() and splitLoop tx.newId, so the new ids belong to this draft. Returns `unsure` for the review screen. */
export function applySplit(tx, result) {
  if (!result?.ok) throw new DraftError('invalid', result?.why || 'split failed');
  for (const p of result.pieces) tx.set({ type: 'way', id: p.id, nodes: p.nodes, tags: p.tags });
  for (const r of result.relations) tx.set({ type: 'relation', id: r.id, members: r.members, tags: r.tags });
  return result.unsure || [];
}

/** findIssues fix 'insert-node', placeStopPosition or newStopPosition: a new point inside `way` at `index`. Returns its key. */
export function insertNode(tx, { lat, lon, tags, way, index }) {
  return insertIntoWays(tx, { lat, lon, tags, inserts: [{ way, index }] });
}

/** snapEntrance 'insert': the same new point goes into EVERY listed road or building (shared walls). Returns its key. */
export function insertIntoWays(tx, { lat, lon, tags, inserts }) {
  if (!inserts?.length) throw new DraftError('invalid', 'nowhere to insert the point');
  const id = tx.newId();
  tx.set({ type: 'node', id, lat, lon, tags });
  const byWay = new Map();
  for (const { way, index } of inserts) (byWay.get(way) || byWay.set(way, []).get(way)).push(index);
  for (const [wayId, list] of byWay) {
    const w = need(tx, keyOf('way', wayId));
    const nodes = [...w.nodes];
    for (const i of [...list].sort((a, b) => b - a)) {
      if (!(i > 0 && i < nodes.length)) throw new DraftError('stale', `way/${wayId} changed: place the point again`);
      nodes.splice(i, 0, id);
    }
    tx.set({ ...w, nodes });
  }
  return keyOf('node', id);
}

/** findIssues fix 'tag-existing-node', snapEntrance 'tag-node': tags are merged in. Tags not mentioned stay as they are. */
export function mergeTags(tx, key, tags) {
  const e = need(tx, key);
  tx.set({ ...e, tags: { ...e.tags, ...tags } });
  return key;
}

/** A free new point, e.g. snapEntrance 'free' or a facility. Returns its key. */
export function addNode(tx, { lat, lon, tags }) {
  const id = tx.newId();
  tx.set({ type: 'node', id, lat, lon, tags });
  return keyOf('node', id);
}

/** areaStep() or a findIssues stop_area fix. names.new = key that replaces the word 'new'.
 *  For 'ask-area', names.area = the area id the user chose, or 'create' when orCreate allowed it. Returns the area key, or null. */
export function applyArea(tx, step, names = {}) {
  const real = (k) => {
    if (k !== 'new') return k;
    if (!names.new) throw new DraftError('invalid', "areaStep needs the key of the 'new' element");
    return names.new;
  };
  const member = ([k, role]) => ({ ...splitKey(real(k)), role });
  const append = (areaId, pairs) => {
    const key = keyOf('relation', areaId);
    const a = need(tx, key);
    const have = new Set(a.members.map((m) => keyOf(m.type, m.ref)));
    const extra = pairs.map(member).filter((m) => !have.has(keyOf(m.type, m.ref)));
    tx.set({ ...a, members: [...a.members, ...extra] });
    return key;
  };
  const create = (pairs, tags) => {
    const id = tx.newId();
    tx.set({ type: 'relation', id, members: pairs.map(member), tags });
    return keyOf('relation', id);
  };
  const areaTags = { type: 'public_transport', public_transport: 'stop_area' };
  switch (step?.action) {
    case 'none':
      return null;
    case 'add-to-area':
      // areaStep gives `add: [[key, role]]`; findIssues gives `member: key` (role from the element's kind)
      return append(step.area, step.add || [[step.member, names.role ?? areaRole(tx, step.member)]]);
    case 'create-area':
      return create(step.members, step.tags || areaTags);
    case 'ask-area':
      if (names.area === 'create' && step.orCreate) return create(step.add, { ...areaTags, ...(names.tags || {}) });
      if (!step.areas.includes(names.area)) throw new DraftError('ask', 'choose a stop area');
      return append(names.area, step.add || [[names.new, names.role || '']]);
    default:
      throw new DraftError('invalid', `unknown stop area step ${step?.action}`);
  }
}

/** Role of a stop_area member, from its own tags. */
function areaRole(tx, key) {
  const t = need(tx, key).tags;
  if (t.public_transport === 'platform' || t.railway === 'platform' || t.highway === 'bus_stop') return 'platform';
  if (t.public_transport === 'stop_position') return 'stop';
  return '';
}

/** buildSplit() result (and any other list of {action, type, id, ...}). Ids must come from tx.newId. Returns the warnings. */
export function applyChanges(tx, result) {
  if (!result?.ok) throw new DraftError('invalid', result?.why || 'nothing to apply');
  for (const { action, ...e } of result.changes) {
    if (action === 'delete') tx.delete(keyOf(e.type, e.id), { checked: true });
    else tx.set(e);
  }
  return result.warn || [];
}

/** New stops and roads of a route, through writeMembers() only. Members the app does not understand stay where they were.
 *  stops: [{type, ref, role}], wayIds in driving order (repeats allowed), removedByUser: keys the user removed on purpose.
 *  Throws 'lost' if any member would disappear otherwise. Writing the same list again changes nothing. */
export function setRouteMembers(tx, relationId, { stops, wayIds, removedByUser = [] }, getElement) {
  const key = keyOf('relation', relationId);
  const r = need(tx, key);
  const look = getElement || ((type, id) => tx.get(keyOf(type, id)));
  const before = readMembers(r.members, look);
  // a member the user removed on purpose must not come back through `others`
  const gone = new Set(removedByUser);
  const kept = { ...before, others: before.others.filter((o) => !gone.has(keyOf(o.member.type, o.member.ref))) };
  const next = writeMembers(kept, { stops, wayIds });
  const lost = lostMembers(r.members, next, removedByUser);
  if (lost.length) throw new DraftError('lost', `members would disappear: ${lost.join(', ')}`, { lost });
  tx.set({ ...r, members: next });
  return key;
}
