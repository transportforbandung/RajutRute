// SHARED DRAFT: everything loaded from OSM (original) plus the user's changes on top. Spec: docs/ARCHITECTURE.md section 3.
// Plain JavaScript on purpose: no Vue, no map, no network. Screens wrap it (shallowRef + subscribe) and never change elements directly.
// Every element is frozen, so a screen that tries to change one directly fails loudly.

export const FORMAT = 1; // number of the saved draft format; raise it when the shape below changes
const TYPES = ['node', 'way', 'relation'];
const DELETED = Symbol('deleted');

export class DraftError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    Object.assign(this, { kind }, extra);
  }
}

export const keyOf = (type, id) => `${type}/${id}`;
const parse = (key) => {
  const [type, id] = String(key).split('/');
  return { type, id: Number(id) };
};
const sortedTags = (t) =>
  Object.fromEntries(Object.entries(t || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Only these fields are kept. Anything else (library extras, a token by mistake) never enters the draft. */
function clean(e, withVersion) {
  if (!e || !TYPES.includes(e.type) || !Number.isSafeInteger(e.id) || e.id === 0)
    throw new DraftError('invalid', `invalid element ${e?.type}/${e?.id}`);
  const tags = {};
  for (const [k, v] of Object.entries(e.tags || {})) {
    if (typeof v !== 'string') throw new DraftError('invalid', `${e.type}/${e.id}: tag "${k}" is not text`);
    tags[k] = v;
  }
  const out = { type: e.type, id: e.id };
  if (withVersion) {
    if (!Number.isSafeInteger(e.version) || e.version <= 0)
      throw new DraftError('invalid', `${e.type}/${e.id}: version missing`);
    out.version = e.version;
  }
  if (e.type === 'node') {
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon))
      throw new DraftError('invalid', `node/${e.id}: position missing`);
    Object.assign(out, { lat: e.lat, lon: e.lon });
  }
  if (e.type === 'way') {
    if (!Array.isArray(e.nodes) || !e.nodes.every(Number.isSafeInteger))
      throw new DraftError('invalid', `way/${e.id}: invalid nodes`);
    out.nodes = Object.freeze([...e.nodes]);
  }
  if (e.type === 'relation') {
    if (!Array.isArray(e.members)) throw new DraftError('invalid', `relation/${e.id}: invalid members`);
    out.members = Object.freeze(
      e.members.map((m) => {
        if (!TYPES.includes(m?.type) || !Number.isSafeInteger(m.ref) || typeof m.role !== 'string')
          throw new DraftError('invalid', `relation/${e.id}: invalid member`);
        return Object.freeze({ type: m.type, ref: m.ref, role: m.role });
      }),
    );
  }
  out.tags = Object.freeze(tags);
  return Object.freeze(out);
}

/** Same content, ignoring version and tag order. */
export function sameContent(a, b) {
  const body = (e) =>
    JSON.stringify([
      e.type,
      e.id,
      e.lat ?? null,
      e.lon ?? null,
      e.nodes ?? null,
      e.members?.map((m) => [m.type, m.ref, m.role]) ?? null,
      sortedTags(e.tags),
    ]);
  return body(a) === body(b);
}

/** Elements that point at `key`: ways through a node, relations listing it. */
function usersIn(elements, key) {
  const { type, id } = parse(key);
  const out = [];
  for (const e of elements) {
    if (type === 'node' && e.type === 'way' && e.nodes.includes(id)) out.push(keyOf(e.type, e.id));
    if (e.type === 'relation' && e.members.some((m) => m.type === type && m.ref === id))
      out.push(keyOf(e.type, e.id));
  }
  return out;
}

/** One draft per browser tab. id: the tab's own draft id.
 *  readOnly: for data that did not come from OSM with real versions, such as the bundled sample route. Nothing can be changed or uploaded. */
export const createDraft = ({ id = globalThis.crypto.randomUUID(), readOnly = false } = {}) =>
  make(id, null, readOnly);

function make(id, saved, readOnly = false) {
  const original = new Map(); // key -> frozen element with version
  const changes = new Map(); // key -> frozen element without version, or DELETED
  const conflicts = new Map(); // key -> newer frozen element from OSM
  let done = []; // steps: {label, before: Map(key -> entry|undefined), after: Map, base?: Map(key -> {before, after: {original, conflict}})}
  let undone = [];
  let issued = 0; // newId() has given -1 .. -issued
  const listeners = new Set();

  const emit = (why) => listeners.forEach((fn) => fn(why));
  // edited = changed now, in conflict, or part of a step that undo or redo could bring back
  const touched = (key) =>
    changes.has(key) || conflicts.has(key) || [...done, ...undone].some((s) => s.before.has(key));
  const resolve = (key, entry) => (entry === DELETED ? undefined : (entry ?? original.get(key)));
  const visible = (key) => resolve(key, changes.get(key));
  function* everything(entries = changes) {
    for (const [k, e] of entries) if (e !== DELETED) yield e;
    for (const [k, e] of original) if (!entries.has(k)) yield e;
  }

  function setEntry(key, entry) {
    // no false changes, and created-then-deleted is nothing
    const o = original.get(key);
    if (entry === undefined || (entry === DELETED && !o) || (entry !== DELETED && o && sameContent(entry, o)))
      changes.delete(key);
    else changes.set(key, entry);
  }

  const draft = {
    id,
    readOnly,
    /** Changed version, else original, else undefined. Deleted gives undefined. Frozen. */
    get: (key) => visible(key),
    /** The element as loaded from OSM, with its version. */
    original: (key) => original.get(key),
    isChanged: (key) => changes.has(key),
    isDeleted: (key) => changes.get(key) === DELETED,
    /** Everything the user sees. Order: changed first. */
    all: () => [...everything()],
    /** Elements in the draft that use `key`. Elements that are not loaded are unknown: ask OSM. */
    usedBy: (key) => usersIn(everything(), key),

    /** Add elements from OSM. Not edited: replace. Edited, same version: keep the change. Edited, newer on OSM: conflict, keep both. */
    load(elements) {
      let n = 0;
      for (const raw of elements) {
        const e = clean(raw, true);
        const key = keyOf(e.type, e.id);
        const o = original.get(key);
        if (o && e.version < o.version) continue; // an old copy, e.g. from a slow request
        if (!o || !touched(key)) original.set(key, e);
        else if (e.version > (conflicts.get(key) ?? o).version) conflicts.set(key, e);
        else continue;
        n++;
      }
      if (n) emit('load');
      return n;
    },

    newId: () => -++issued,

    /** One user action = one step. build(tx) changes elements through tx; if it throws, nothing changes. Returns false when nothing changed. */
    apply(label, build) {
      if (readOnly) throw new DraftError('read-only', 'this draft is read only');
      if (typeof label !== 'string' || !label) throw new DraftError('invalid', 'a step needs a label');
      const staged = new Map(); // key -> entry
      const checkedDeletes = new Set();
      const seen = (key) => (staged.has(key) ? resolve(key, staged.get(key)) : visible(key));
      const tx = {
        get: seen,
        newId: draft.newId,
        /** Whole new state of one element. A negative id creates it; it must come from newId(). */
        set(element) {
          const e = clean(element, false);
          const key = keyOf(e.type, e.id);
          if (e.id < 0 && -e.id > issued) throw new DraftError('invalid', `${key} was not given by newId()`);
          if (e.id > 0 && !original.has(key)) throw new DraftError('invalid', `${key} is not loaded`);
          if (e.id > 0 && changes.get(key) === DELETED && !staged.has(key))
            throw new DraftError('invalid', `${key} is deleted`);
          staged.set(key, e);
          return e;
        },
        /** checked: the caller asked OSM which ways and relations use this element (it exists on OSM). */
        delete(key, { checked = false } = {}) {
          if (!seen(key)) throw new DraftError('invalid', `${key} does not exist`);
          if (parse(key).id > 0 && !checked)
            throw new DraftError('ask-osm', `${key}: ask OSM first which ways and relations use it`);
          staged.set(key, DELETED);
          checkedDeletes.add(key);
        },
      };
      const result = build(tx);
      if (result && typeof result.then === 'function')
        throw new DraftError('invalid', 'a step must not wait: load data first, then apply');

      // deleting is refused while anything in the draft still uses it, and nothing may point at a deleted element
      const merged = new Map([...changes, ...staged]);
      for (const [key, e] of staged) {
        if (e === DELETED || e.type === 'node') continue;
        const refs = e.type === 'way' ? e.nodes.map((n) => keyOf('node', n)) : e.members.map((m) => keyOf(m.type, m.ref));
        const gone = refs.find((r) => merged.get(r) === DELETED);
        if (gone) throw new DraftError('invalid', `${key} uses ${gone}, which is deleted`);
      }
      for (const key of checkedDeletes) {
        if (staged.get(key) !== DELETED) continue;
        const users = usersIn(everything(merged), key);
        if (users.length) throw new DraftError('in-use', `${key} is used by ${users.join(', ')}`, { users });
      }
      const before = new Map();
      const after = new Map();
      for (const [key, entry] of staged) {
        const old = changes.get(key);
        setEntry(key, entry);
        const now = changes.get(key);
        const same = now === old || (now && old && now !== DELETED && old !== DELETED && sameContent(now, old));
        if (same && now !== old) changes.set(key, old); // keep the stored object when nothing really changed
        if (!same) {
          before.set(key, old);
          after.set(key, changes.get(key));
        }
      }
      if (!after.size) return false;
      done.push({ label, before, after });
      undone = [];
      emit('apply');
      return true;
    },

    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
    undoLabel: () => done.at(-1)?.label ?? null,
    redoLabel: () => undone.at(-1)?.label ?? null,
    undo() {
      const s = done.pop();
      if (!s) return false;
      setBase(s, 'before');
      for (const [key, entry] of s.before) setEntry(key, entry);
      undone.push(s);
      emit('undo');
      return true;
    },
    redo() {
      const s = undone.pop();
      if (!s) return false;
      setBase(s, 'after');
      for (const [key, entry] of s.after) setEntry(key, entry);
      done.push(s);
      emit('redo');
      return true;
    },

    /** [{key, mine, theirs}] Newer versions on OSM of elements the user changed. */
    conflicts: () =>
      [...conflicts].map(([key, theirs]) => ({ key, mine: visible(key) ?? null, theirs, original: original.get(key) })),
    /** The only way out of a conflict in version 1: take OSM's version and drop the user's change; the user redoes it by hand.
     *  This is a step like any other: undo brings back the user's change and the conflict, with the old version. */
    acceptTheirs(key, label = 'Pakai versi OSM') {
      const theirs = conflicts.get(key);
      if (!theirs) return false;
      const step = {
        label,
        before: new Map([[key, changes.get(key)]]),
        after: new Map([[key, undefined]]),
        base: new Map([[key, { before: { original: original.get(key), conflict: theirs }, after: { original: theirs } }]]),
      };
      setBase(step, 'after');
      setEntry(key, undefined);
      done.push(step);
      undone = [];
      emit('conflict');
      return true;
    },

    hasChanges: () => changes.size > 0,
    /** The list for seal(). Versions always come from the original. Refuses while there are conflicts. */
    toChange() {
      if (readOnly) throw new DraftError('read-only', 'this draft is read only');
      if (conflicts.size) throw new DraftError('conflict', 'solve the conflicts first');
      return changeList();
    },
    /** After a successful upload. Ids from newId() keep counting. */
    clear() {
      original.clear();
      changes.clear();
      conflicts.clear();
      done = [];
      undone = [];
      emit('clear');
    },

    /** Plain data for browser storage: originals + the toChange() list. The undo history is not saved.
     *  slim: only the originals the change list needs (changed and conflicting elements, what they refer to, and the nodes of
     *  ways they refer to), not everything loaded; the rest is loaded from OSM again after a restore. */
    save({ slim = false } = {}) {
      let kept = [...original.values()];
      if (slim) {
        const need = new Set([...changes.keys(), ...conflicts.keys()]);
        for (const e of changes.values()) {
          if (e === DELETED) continue;
          for (const n of e.nodes ?? []) need.add(keyOf('node', n));
          for (const m of e.members ?? []) need.add(keyOf(m.type, m.ref));
        }
        for (const k of [...need]) for (const n of visible(k)?.nodes ?? original.get(k)?.nodes ?? []) need.add(keyOf('node', n));
        kept = kept.filter((e) => need.has(keyOf(e.type, e.id)));
      }
      return {
        format: FORMAT,
        app: 'RajutRute',
        id,
        issued,
        original: kept,
        change: changeList(),
        conflicts: [...conflicts.values()],
      };
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  // the loaded version and conflict that a step like acceptTheirs() changes
  function setBase(step, side) {
    for (const [key, b] of step.base || []) {
      const { original: o, conflict: c } = b[side];
      original.set(key, o);
      const now = conflicts.get(key);
      // a version loaded after this step is newer still: keep it as the conflict
      if (now && now.version > o.version && (!c || now.version > c.version)) continue;
      if (c) conflicts.set(key, c);
      else conflicts.delete(key);
    }
  }

  function changeList() {
    const out = [];
    for (const [key, entry] of changes) {
      const o = original.get(key);
      const { type, id: eid } = parse(key);
      if (entry === DELETED) out.push({ action: 'delete', type, id: eid, version: o.version });
      else if (!o) out.push({ action: 'create', ...structuredClone(entry) });
      else out.push({ action: 'modify', ...structuredClone(entry), version: o.version });
    }
    return out;
  }

  if (saved) {
    const data = saved;
    issued = data.issued;
    for (const e of data.original) {
      const c = clean(e, true);
      original.set(keyOf(c.type, c.id), c);
    }
    for (const c of data.change) {
      const key = keyOf(c.type, c.id);
      if (c.action === 'delete') {
        if (!original.has(key)) throw new DraftError('format', `${key}: deleted but never loaded`);
        changes.set(key, DELETED);
      } else {
        if ((c.action === 'create') !== c.id < 0) throw new DraftError('format', `${key}: wrong action`);
        if (c.action === 'modify' && !original.has(key)) throw new DraftError('format', `${key}: never loaded`);
        if (c.id < 0 && -c.id > issued) throw new DraftError('format', `${key}: id was never given`);
        setEntry(key, clean(c, false));
      }
    }
    for (const e of data.conflicts || []) {
      const c = clean(e, true);
      conflicts.set(keyOf(c.type, c.id), c);
    }
  }
  return draft;
}

/** A saved draft back into a working one. Throws DraftError 'format' when this version of the app cannot read it:
 *  then offer the saved `change` as an .osc file, never delete it silently. */
export function restoreDraft(data) {
  if (data?.format !== FORMAT || data.app !== 'RajutRute')
    throw new DraftError('format', `unknown draft format ${data?.format}`);
  if (!Array.isArray(data.original) || !Array.isArray(data.change) || !Number.isSafeInteger(data.issued))
    throw new DraftError('format', 'damaged draft');
  return make(data.id, data);
}
