// SAVED DRAFTS: which drafts kept in browser storage to offer at the start (ARCHITECTURE.md section 3, "Browser storage").
// Pure functions: the storage itself is in src/store/draft-store.js.

/**
 * entries: [{ id, server, savedAt, count }] as stored. open: draft ids that a tab still has open (held locks).
 * Returns the ones to offer, newest first: same server as this build, not open in another tab, not this tab's own draft,
 * and with changes. A draft from another server is never offered: its ids and versions mean nothing here.
 */
export function offerable(entries, { server, open = new Set(), current = null } = {}) {
  return (entries ?? [])
    .filter((e) => e && e.server === server && e.id !== current && !open.has(e.id) && e.count > 0)
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
}

/** change: a toChange() list. Returns { create, modify, delete } counts for the restore dialog. */
export function changeCounts(change) {
  const out = { create: 0, modify: 0, delete: 0 };
  for (const c of change ?? []) if (c?.action in out) out[c.action]++;
  return out;
}
