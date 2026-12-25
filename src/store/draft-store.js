// Drafts kept in browser storage (ARCHITECTURE.md section 3, "Browser storage"): IndexedDB, one record per tab draft.
// A tab holds a Web Lock named after its draft id while the draft is open, so another tab does not offer it for restoring.
// Only map data and the change list are stored: never the login token (SECURITY.md 1, 4). Nothing here talks to a network.

const DB = 'rajutrute';
const STORE = 'drafts';
const LOCK = 'rajutrute-draft-';

let opening = null;
function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('no IndexedDB'));
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** record: { id, server, savedAt, count, route, mode, name, data } (data = draft.save()). */
export const putDraft = (record) => run('readwrite', (s) => s.put(record));
export const getDraft = (id) => run('readonly', (s) => s.get(id));
export const removeDraft = (id) => run('readwrite', (s) => s.delete(id));
/** Every stored record without its data: enough to list them. */
export async function listDrafts() {
  const all = (await run('readonly', (s) => s.getAll())) ?? [];
  return all.map(({ data, ...rest }) => rest);
}

/** Draft ids that a tab has open now (locks held). Without Web Locks: none known, so every saved draft may be offered. */
export async function openDraftIds() {
  try {
    const q = await globalThis.navigator?.locks?.query();
    return new Set((q?.held ?? []).map((l) => l.name).filter((n) => n?.startsWith(LOCK)).map((n) => n.slice(LOCK.length)));
  } catch {
    return new Set();
  }
}

/** Hold the lock for this tab's draft until release() is called or the tab closes. */
export function holdDraft(id) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return () => {};
  let release;
  const held = new Promise((r) => (release = r));
  locks.request(LOCK + id, () => held).catch(() => {});
  return () => release();
}
