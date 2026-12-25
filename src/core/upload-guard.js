// UPLOAD GUARD: the only way a change may leave the app.
// 1. seal() when the review screen opens  2. the user reads and taps Upload  3. open() refuses anything that differs from what was reviewed
// 4. differences() compares what OSM stored with what was reviewed.
// Limits: this stops bugs, tampered drafts and malformed text. It cannot stop an attacker who replaced the app's own code.
export const LIMITS = { elements: 500, deletes: 20, tag: 255, wayNodes: 2000, members: 32000 };
const TYPES = ['node', 'way', 'relation'];
const ACTIONS = ['create', 'modify', 'delete'];
// characters XML cannot carry, invisible direction marks that can disguise text, and broken emoji halves
const BAD =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\u202A-\u202E\u2066-\u2069]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const int = (v) => Number.isSafeInteger(v);

/** change: [{action, type, id, version?, lat?, lon?, nodes?, members?, tags}] -> list of problems (empty = fine) */
export function problems(change) {
  const out = [];
  const bad = (e, why) => out.push(`${e?.type}/${e?.id}: ${why}`);
  if (!Array.isArray(change) || !change.length) return ['nothing to upload'];
  if (change.length > LIMITS.elements) out.push(`too many changes: ${change.length}`);
  if (change.filter((e) => e.action === 'delete').length > LIMITS.deletes) out.push('too many deletions');
  const seen = new Set();
  const created = new Set(change.filter((e) => e.action === 'create').map((e) => `${e.type}/${e.id}`));
  const ref = (e, type, id) => {
    if (!int(id) || id === 0) bad(e, 'invalid reference');
    else if (id < 0 && !created.has(`${type}/${id}`)) bad(e, `refers to ${type}/${id}, which is not created`);
  };
  for (const e of change) {
    if (!ACTIONS.includes(e.action) || !TYPES.includes(e.type)) {
      bad(e, 'unknown action or type');
      continue;
    }
    const key = `${e.type}/${e.id}`;
    if (seen.has(key)) bad(e, 'listed twice');
    seen.add(key);
    if (!int(e.id) || (e.action === 'create' ? e.id >= 0 : e.id <= 0)) bad(e, 'invalid id');
    if (e.action !== 'create' && !(int(e.version) && e.version > 0)) bad(e, 'original version missing');
    if (e.action === 'delete') continue;
    if (e.type === 'node' && !(Math.abs(e.lat) <= 90 && Math.abs(e.lon) <= 180)) bad(e, 'invalid position');
    if (e.type === 'way') {
      if (!Array.isArray(e.nodes) || e.nodes.length < 2 || e.nodes.length > LIMITS.wayNodes)
        bad(e, 'invalid number of points');
      else e.nodes.forEach((n) => ref(e, 'node', n));
    }
    if (e.type === 'relation') {
      if (!Array.isArray(e.members) || e.members.length > LIMITS.members) bad(e, 'invalid members');
      else
        for (const m of e.members) {
          if (!TYPES.includes(m.type)) bad(e, 'unknown member type');
          else ref(e, m.type, m.ref);
          if (typeof m.role !== 'string' || BAD.test(m.role) || [...m.role].length > LIMITS.tag)
            bad(e, 'invalid role');
        }
    }
    for (const [k, v] of Object.entries(e.tags || {})) {
      if (typeof v !== 'string' || !k || !v) bad(e, `empty or invalid tag "${k}"`);
      else if ([...k].length > LIMITS.tag || [...v].length > LIMITS.tag) bad(e, `tag "${k}" is too long`);
      else if (BAD.test(k) || BAD.test(v)) bad(e, `tag "${k}" has forbidden characters`);
    }
  }
  return out;
}

const sorted = (t) =>
  Object.fromEntries(Object.entries(t || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const body = (e) =>
  e.type === 'node'
    ? { lat: e.lat.toFixed(7), lon: e.lon.toFixed(7), tags: sorted(e.tags) }
    : e.type === 'way'
      ? { nodes: e.nodes, tags: sorted(e.tags) }
      : { members: e.members.map((m) => [m.type, m.ref, m.role]), tags: sorted(e.tags) };
const canonical = (c, comment, uid) =>
  JSON.stringify([
    uid,
    comment,
    c.map((e) => [e.action, e.type, e.id, e.version ?? null, e.action === 'delete' ? null : body(e)]),
  ]);

/** The changeset comment seal() accepts: no characters XML cannot carry or that disguise text, at most 255 characters. */
export const commentOk = (comment) => !BAD.test(comment) && [...comment].length <= LIMITS.tag;

/** Call when the review screen opens. Show the user `sealed.change`, not the live draft. */
export function seal(change, { comment = '', uid } = {}) {
  const list = problems(change);
  if (!uid) list.push('not logged in');
  if (!commentOk(comment)) list.push('invalid comment');
  if (list.length) return { ok: false, problems: list };
  // not structuredClone: it fails on Vue's reactive objects
  const copy = JSON.parse(JSON.stringify(change));
  return { ok: true, change: copy, comment, uid, mark: canonical(copy, comment, uid) };
}
/** Call right before sending. Throws if anything changed since the review, or another account is logged in. */
export function open(sealed, uidNow) {
  if (!sealed?.ok || sealed.uid !== uidNow) throw new Error('the logged-in account changed: review again');
  if (canonical(sealed.change, sealed.comment, sealed.uid) !== sealed.mark || problems(sealed.change).length)
    throw new Error('the change differs from what was reviewed');
  return sealed.change;
}

// the library trims spaces at the ends of tag values when reading XML
const same = (e) =>
  JSON.stringify(
    body({
      ...e,
      tags: Object.fromEntries(Object.entries(e.tags || {}).map(([k, v]) => [k.trim(), v.trim()])),
    }),
  );
/** After uploading: stored = everything in the changeset as OSM recorded it (deleted ones with visible: false), ids = Map('node/-1' -> real id). Returns elements that are not what the user reviewed. */
export function differences(change, stored, ids = new Map()) {
  const real = (t, id) => (id < 0 ? ids.get(`${t}/${id}`) : id);
  const S = new Map(stored.map((e) => [`${e.type}/${e.id}`, e]));
  const out = [];
  const want = new Set();
  for (const e of change) {
    const key = `${e.type}/${real(e.type, e.id)}`;
    const s = S.get(key);
    want.add(key);
    if (e.action === 'delete') {
      if (!s || s.visible !== false) out.push(`${key} (not deleted)`);
      continue;
    }
    const r = { ...e };
    if (e.nodes) r.nodes = e.nodes.map((n) => real('node', n));
    if (e.members) r.members = e.members.map((m) => ({ ...m, ref: real(m.type, m.ref) }));
    if (!s || s.visible === false || same(r) !== same(s)) out.push(key);
  }
  for (const k of S.keys()) if (!want.has(k)) out.push(`${k} (never reviewed)`);
  return out;
}
/** Links made from OSM tags: only real web addresses. Returns null for javascript:, data: and anything else. */
export function safeLink(text) {
  try {
    const u = new URL(String(text).trim());
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
