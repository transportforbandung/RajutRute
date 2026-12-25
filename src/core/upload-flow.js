// UPLOAD FLOW: the decisions around client.upload() (ARCHITECTURE.md section 5, DEBRIEF 4 "Upload"). Pure: no network, no Vue.
// The store asks OSM, then lets these functions decide what the screen shows.

const key = (type, id) => `${type}/${id}`;

/**
 * DEBRIEF 4 "Upload" 3: roads that were ADDED to a route, but are not themselves in the change. OSM checks the version of
 * everything it receives, but not of these: if one was split meanwhile, the upload succeeds and the route gets a gap.
 * change: toChange() list. original(key) -> the element as loaded, or undefined. Returns way ids, sorted.
 */
export function addedWays(change, original) {
  const inChange = new Set(change.map((e) => key(e.type, e.id)));
  const out = new Set();
  for (const e of change) {
    if (e.type !== 'relation' || e.action === 'delete') continue;
    const before = new Set((original(key(e.type, e.id))?.members ?? []).filter((m) => m.type === 'way').map((m) => m.ref));
    for (const m of e.members ?? [])
      if (m.type === 'way' && m.ref > 0 && !before.has(m.ref) && !inChange.has(key('way', m.ref))) out.add(m.ref);
  }
  return [...out].sort((a, b) => a - b);
}

/** fresh: elements just fetched from OSM. Returns the keys whose version is newer than the one loaded (or that are gone). */
export function newerThanLoaded(fresh, original) {
  const out = [];
  for (const e of fresh) {
    const o = original(key(e.type, e.id));
    if (o && (e.version > o.version || e.visible === false)) out.push(key(e.type, e.id));
  }
  return out.sort();
}

/** After a conflict (409 or 412): which elements to fetch again to find the newer versions. { node: [ids], way, relation } */
export function toRecheck(change) {
  const out = { node: [], way: [], relation: [] };
  for (const e of change) if (e.action !== 'create' && e.id > 0) out[e.type].push(e.id);
  return out;
}

/**
 * What the screen shows after client.upload(). ARCHITECTURE.md section 5, table "By result".
 * Returns { status, changeset?, different?, uploadId?, uid?, message?, clear }: clear = empty the draft, it is on OSM now.
 */
export function outcome(result, error) {
  if (!error) {
    const { changeset, different } = result;
    if (different === null) return { status: 'unchecked', changeset, clear: true };
    if (different.length) return { status: 'different', changeset, different: [...different], clear: true };
    return { status: 'done', changeset, clear: true };
  }
  const message = String(error.message ?? '').slice(0, 300);
  switch (error.kind) {
    case 'already-saved':
      return { status: 'done', changeset: error.changeset, clear: true, late: true };
    case 'unknown-result':
    case 'network':
      // the connection was lost while sending: never send again by itself, ask OSM later
      return error.uploadId
        ? { status: 'unknown', uploadId: error.uploadId, uid: error.uid, clear: false }
        : { status: 'failed', kind: 'network', message, clear: false };
    case 'conflict':
      return { status: 'conflict', message, clear: false };
    default:
      return { status: 'failed', kind: error.kind || 'error', message, clear: false };
  }
}

/** After 'unknown': the answer of findUpload(). null or 0 changes = nothing was saved, the user may upload again. */
export function afterSearch(found) {
  if (found?.changes > 0) return { status: 'done', changeset: found.changeset, clear: true, late: true };
  return { status: 'not-saved', clear: false };
}

/** "Stay logged in on this device" (SECURITY.md 3, token storage 4): off by default, at most 7 days. */
export const KEEP_DAYS = 7;
export const keepUntil = (now) => now + KEEP_DAYS * 24 * 3600 * 1000;
/** stored: the saved time (number or text from storage) or null. True when the login must be revoked now. */
export const loginExpired = (stored, now) => !(Number(stored) > now);
