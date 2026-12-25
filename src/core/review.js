// REVIEW: what a change list does, in a form the review screen can say in plain words (DEBRIEF 4, "Upload" 6). Pure.
// It reads only the change list and the originals; it never changes either.
import { pointType, placeKind } from './places.js';
import { isEntrance } from './stations.js';

const key = (e) => `${e.type}/${e.id ?? e.ref}`;
const isStop = (r) => /^(stop|platform)(_entry_only|_exit_only)?$/.test(r);

export const REVIEW = { warnAbove: 100 }; // SECURITY.md 5: warn above this many changed elements

/** Tags before and after: { added: [[k, v]], changed: [[k, old, new]], removed: [[k, old]] } */
export function tagDiff(before = {}, after = {}) {
  const added = [],
    changed = [],
    removed = [];
  for (const [k, v] of Object.entries(after))
    if (!(k in before)) added.push([k, v]);
    else if (before[k] !== v) changed.push([k, before[k], v]);
  for (const [k, v] of Object.entries(before)) if (!(k in after)) removed.push([k, v]);
  const by = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return { added: added.sort(by), changed: changed.sort(by), removed: removed.sort(by) };
}

// how often each key appears in a list: repeated roads count
const counts = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
const minus = (a, b) => {
  const out = [];
  for (const [k, n] of a) for (let i = 0; i < n - (b.get(k) || 0); i++) out.push(k);
  return out;
};

/** Members before and after: roads and stops added and removed (keys, repeats counted), others added and removed,
 *  and whether the order changed while the same members stayed. */
export function memberDiff(before = [], after = []) {
  const ways = (l) => l.filter((m) => m.type === 'way' && !isStop(m.role)).map(key);
  const stops = (l) => l.filter((m) => isStop(m.role)).map(key);
  const rest = (l) => l.filter((m) => !(m.type === 'way' && !isStop(m.role)) && !isStop(m.role)).map(key);
  const [wb, wa, sb, sa, ob, oa] = [ways(before), ways(after), stops(before), stops(after), rest(before), rest(after)].map(counts);
  const sig = (l) => JSON.stringify(l.map((m) => [m.type, m.ref, m.role]));
  const sameSet = (l1, l2) => JSON.stringify([...l1.map((m) => `${key(m)}|${m.role}`)].sort()) === JSON.stringify([...l2.map((m) => `${key(m)}|${m.role}`)].sort());
  return {
    roadsAdded: minus(wa, wb),
    roadsRemoved: minus(wb, wa),
    stopsAdded: minus(sa, sb),
    stopsRemoved: minus(sb, sa),
    othersAdded: minus(oa, ob),
    othersRemoved: minus(ob, oa),
    roles: before.length === after.length && !sameSet(before, after) && before.every((m, i) => key(m) === key(after[i])),
    reordered: sig(before) !== sig(after) && sameSet(before, after),
  };
}

/** What kind of element this is, for grouping on the review screen. routeKey: one key, or a list (both directions after a split). */
export function kindOf(e, routeKey) {
  const t = e.tags || {};
  if (Array.isArray(routeKey) ? routeKey.includes(key(e)) : key(e) === routeKey) return 'route';
  if (e.type === 'relation') {
    if (t.type === 'route') return 'other-route';
    if (t.type === 'route_master') return 'master';
    if (t.public_transport === 'stop_area') return 'stop-area';
    if (/^restriction/.test(t.type || '')) return 'restriction';
    return 'relation';
  }
  if (t.public_transport === 'stop_position') return 'stop-position';
  if (t.public_transport === 'platform' || t.highway === 'bus_stop' || t.railway === 'platform') return 'platform';
  if (placeKind(t) === 'station') return 'station';
  // Facilities mode (step 10): an entrance on a wall changes the building outline
  if (e.type === 'way' && (t.building || t['building:part'])) return 'building';
  if (isEntrance(t) || pointType(t) || (e.type === 'node' && (t.amenity || t.shop))) return 'facility';
  if (e.type === 'way') return 'road';
  return 'node';
}
const ORDER = ['route', 'other-route', 'master', 'stop-area', 'restriction', 'relation', 'road', 'stop-position', 'platform', 'station', 'facility', 'building', 'node'];

/**
 * change: draft.toChange() (or a sealed copy); original(key) -> the element as loaded from OSM, or undefined for new ones.
 * Returns { items: [{ key, action, type, id, kind, name, version, tags: tagDiff, members?: memberDiff, nodes?: { before, after, split } }],
 *           counts: { create, modify, delete }, big: more than REVIEW.warnAbove elements }. Items are grouped by kind.
 */
export function summarize(change, original, routeKey) {
  const items = change.map((e) => {
    const k = key(e);
    const o = e.action === 'create' ? undefined : original(k);
    const now = e.action === 'delete' ? o : e;
    const item = {
      key: k,
      action: e.action,
      type: e.type,
      id: e.id,
      version: e.version ?? null,
      kind: kindOf(now || e, routeKey),
      name: now?.tags?.name || now?.tags?.ref || '',
      tags: e.action === 'delete' ? tagDiff(o?.tags, {}) : tagDiff(o?.tags, e.tags),
    };
    if (e.type === 'relation' && e.action !== 'delete') item.members = memberDiff(o?.members ?? [], e.members);
    if (e.type === 'way' && e.action !== 'delete') {
      const b = o?.nodes ?? [];
      // the old id keeps one piece: fewer points, both ends still in the old list
      const split = !!o && e.nodes.length < b.length && b.includes(e.nodes[0]) && b.includes(e.nodes.at(-1));
      item.nodes = { before: b.length, after: e.nodes.length, split };
    }
    if (e.type === 'node' && e.action !== 'delete' && o) item.moved = o.lat !== e.lat || o.lon !== e.lon;
    return item;
  });
  items.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.action < b.action ? -1 : a.action > b.action ? 1 : 0) || a.id - b.id);
  const n = { create: 0, modify: 0, delete: 0 };
  for (const e of change) n[e.action]++;
  return { items, counts: n, big: change.length > REVIEW.warnAbove };
}

/** File name for the .osc export: rajutrute-relation-123-2026-12-24.osc */
export function oscName(routeKey, date = new Date()) {
  const d = date.toISOString().slice(0, 10);
  return `rajutrute-${String(routeKey || 'perubahan').replace(/[^\w-]/g, '-')}-${d}.osc`;
}
