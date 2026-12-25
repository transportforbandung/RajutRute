// The only file that talks to OSM. A thin layer over the "osm-api" library: the library does the requests, XML and login,
// this file adds what the library does not check. Never import "osm-api" anywhere else.
import * as ns from 'osm-api';
import { open, differences } from '../core/upload-guard.js';
import { writeAllowed } from './server.js';
export { writeAllowed };

const library = ns.getFeature ? ns : ns.default; // bundlers expose it in different ways
export const SERVERS = {
  dev: 'https://master.apis.dev.openstreetmap.org',
  live: 'https://api.openstreetmap.org',
};
const WEB = { dev: SERVERS.dev, live: 'https://www.openstreetmap.org' };
const SAFE = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' };
const PUBLIC = { ...SAFE, headers: { Authorization: '' } }; // reading the map never needs the token

export class OsmError extends Error {
  constructor(kind, message, status) {
    super(message);
    Object.assign(this, { kind, status });
  }
}
const KIND = {
  401: 'login',
  403: 'forbidden',
  404: 'missing',
  409: 'conflict',
  410: 'deleted',
  412: 'conflict',
  429: 'rate-limit', // too many requests, or (on upload) the account's hourly change limit
  509: 'busy',
};
const wrap = (e, fallback) => {
  if (e instanceof OsmError) return e;
  const status = typeof e?.cause === 'number' ? e.cause : undefined;
  return new OsmError(
    status ? KIND[status] || 'error' : fallback,
    String(e?.message || e).slice(0, 500),
    status,
  );
};
const id = (v) => {
  if (!Number.isSafeInteger(v) || v <= 0) throw new Error('invalid id');
  return v;
};
const sections = (change) => {
  const pick = (a) =>
    change.filter((e) => e.action === a).map(({ action, ...e }) => ({ ...e, tags: e.tags || {} }));
  return { create: pick('create'), modify: pick('modify'), delete: pick('delete') };
};
/** File for JOSM. Needs no login and no upload. */
export const toOsc = (change) => library.createOsmChangeXml(undefined, sections(change));


/** server is required on purpose: the library itself starts on the LIVE server. */
export function createClient({
  server,
  clientId,
  redirectUrl,
  app = 'RajutRute',
  lib = library,
  host,
  production,
} = {}) {
  if (!SERVERS[server]) throw new Error('choose a server: dev or live');
  lib.configure({ apiUrl: SERVERS[server], userAgent: app });
  const canWrite = () => writeAllowed(server, { host, production });
  const mustWrite = () => {
    if (!canWrite()) throw new OsmError('not-allowed', `logging in and uploading to the ${server} server is not allowed here`);
  };

  let running = 0;
  const waiting = [];
  const read = async (job) => {
    if (running >= 2)
      await new Promise((r) => waiting.push(r)); // OSM allows two downloads at a time
    else running++;
    try {
      const list = await job();
      // the library returns undefined, not an error, when OSM refuses with a JSON message
      if (!Array.isArray(list)) throw new OsmError('error', 'unexpected answer from OSM');
      return list;
    } catch (e) {
      throw wrap(e, 'network');
    } finally {
      if (waiting.length) waiting.shift()();
      else running--;
    }
  };
  const full = (type) => async (i) => {
    id(i);
    return read(() => lib.getFeature(type, i, true, PUBLIC));
  };
  const many = (type) => async (l) => {
    const ids = l.map(id);
    return ids.length ? read(() => lib.getFeatures(type, ids, PUBLIC)) : [];
  };

  async function me() {
    let u;
    try {
      u = await lib.getUser('me', SAFE);
    } catch (e) {
      throw wrap(e, 'network');
    }
    if (!Number.isSafeInteger(u?.id)) throw new OsmError('login', 'not logged in');
    return { uid: u.id, name: u.display_name };
  }
  /** Close a changeset the library left open: the empty one of a refused upload, or one OSM saved while its answer was lost
   *  (an upload is saved whole, so nothing more is coming). Not left open in the user's history; errors are ignored. */
  async function closeChangeset(cs) {
    const token = lib.getAuthToken();
    if (!token || !Number.isSafeInteger(cs)) return;
    await fetch(`${SERVERS[server]}/api/0.6/changeset/${cs}/close`, { ...SAFE, method: 'PUT', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  }
  async function logout() {
    const token = lib.getAuthToken();
    lib.logout(); // only deletes the local copy
    if (!token) return true;
    try {
      const body = new URLSearchParams({ token, client_id: clientId });
      return (await fetch(`${WEB[server]}/oauth2/revoke`, { ...SAFE, method: 'POST', body })).ok;
    } catch {
      return false; // tell the user to remove the app at WEB/oauth2/authorized_applications
    }
  }

  return {
    server,
    relationFull: full('relation'),
    wayFull: full('way'),
    nodes: many('node'),
    ways: many('way'),
    relations: many('relation'),
    waysAtNode: async (i) => {
      id(i);
      return read(() => lib.getWaysForNode(i, PUBLIC));
    },
    relationsOf: async (type, i) => {
      id(i);
      return read(() => lib.getRelationsForElement(type, i, PUBLIC));
    },
    area: async ({ west, south, east, north }) => {
      const b = [west, south, east, north];
      if (!b.every(Number.isFinite) || west >= east || south >= north) throw new Error('invalid area');
      if ((east - west) * (north - south) > 0.01) throw new Error('zoom in first'); // our own limit, far below OSM's
      return read(() => lib.getMapData(b.map((x) => x.toFixed(6)).join(','), PUBLIC));
    },

    /** Popup only: with a redirect the library sends the code to the live server before configure() can run. */
    canWrite,
    login: async () => {
      mustWrite();
      if (!clientId || !redirectUrl) throw new OsmError('setup', 'no app is registered for this server');
      try {
        // No check of popup.closed: OSM's pages send Cross-Origin-Opener-Policy, so the window reads as closed while it is open.
        // A popup closed without finishing never answers; the review screen offers Batal for that.
        await lib.login({ mode: 'popup', clientId, redirectUrl, scopes: ['read_prefs', 'write_api'] });
      } catch (e) {
        throw wrap(e, 'login');
      }
      return me();
    },
    loggedIn: () => !!lib.getAuthToken(),
    logout,
    me,

    /** Only a sealed, reviewed change is accepted. Returns {changeset, ids, different}. `different` must be empty.
     *  uploadId: the caller's own id for this upload (stored first, to find it again after a lost answer); new by default. */
    async upload(sealed, { keepLogin = false, uploadId = crypto.randomUUID() } = {}) {
      mustWrite();
      const user = await me(); // asks OSM who is logged in, right now
      const change = open(sealed, user.uid);
      const tags = {
        created_by: app,
        ...(sealed.comment && { comment: sealed.comment }),
        upload_id: uploadId,
      };
      try {
        let result;
        try {
          result = await lib.uploadChangeset(tags, sections(change), SAFE);
        } catch (e) {
          const err = Object.assign(wrap(e, 'unknown-result'), { uploadId, uid: user.uid });
          // The library also fails when only closing the changeset failed, although everything was saved.
          const found = await this.findUpload(uploadId, user.uid).catch(() => undefined);
          if (found?.changes) {
            Object.assign(err, { kind: 'already-saved', changeset: found.changeset });
            await closeChangeset(found.changeset);
          }
          // empty: only when OSM answered (a conflict, the hourly limit); after a lost connection the upload may still be running
          else if (found && typeof err.status === 'number') await closeChangeset(found.changeset);
          throw err; // never retry by itself
        }
        const [[cs, r]] = Object.entries(result);
        const ids = new Map();
        for (const [type, l] of Object.entries(r.diffResult))
          for (const [old, x] of Object.entries(l)) if (x.newId) ids.set(`${type}/${old}`, x.newId);
        return { changeset: Number(cs), ids, different: await this.verify(Number(cs), change, ids) };
      } finally {
        if (!keepLogin) await logout();
      }
    },
    /** Compares what OSM stored with what was reviewed. Also finds deletions OSM skipped. null = could not check. */
    async verify(cs, change, ids) {
      try {
        const d = await lib.getChangesetDiff(id(cs), PUBLIC);
        return differences(
          change,
          [...d.create, ...d.modify, ...d.delete.map((e) => ({ ...e, visible: false }))],
          ids,
        );
      } catch {
        return null;
      }
    },
    /** After 'unknown-result': wait a minute, then ask again. Did it arrive? Returns the changeset, or null. */
    async findUpload(uploadId, uid) {
      const l = await read(() => lib.listChangesets({ user: id(uid) }, PUBLIC));
      const c = l.find((x) => x.tags?.upload_id === uploadId);
      return c ? { changeset: c.id, changes: c.changes_count } : null; // 0 changes = nothing saved
    },
  };
}
