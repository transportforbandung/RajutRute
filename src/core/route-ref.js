// OPEN A ROUTE: what the user typed -> a relation id, and what the loaded relation is.
// Pure: no network. Ids from input or the address are digits only (SECURITY.md 4).

const MAX = Number.MAX_SAFE_INTEGER;

/** Public transport route types this app edits. */
export const TRANSIT = [
  'bus',
  'trolleybus',
  'minibus',
  'share_taxi',
  'train',
  'light_rail',
  'subway',
  'monorail',
  'tram',
  'ferry',
];

const digits = (s) => {
  if (!/^[0-9]{1,16}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= MAX ? n : null;
};

/**
 * "123", "r123", "relation/123", "relation 123" or an openstreetmap.org link to a relation.
 * Returns { id } or { error }: 'empty', 'not-relation' (a node or way), 'invalid'. A link also gives its server,
 * { id, server: 'live' | 'dev' }: ids only mean something on the server they came from.
 */
export function parseRelationRef(text) {
  const s = String(text ?? '').trim();
  if (!s) return { error: 'empty' };
  let m = /^(?:r|relation)?[\s/]*([0-9]+)$/i.exec(s);
  if (m) {
    const id = digits(m[1]);
    return id ? { id } : { error: 'invalid' };
  }
  if (/^(?:n|w|node|way)[\s/]*[0-9]+$/i.test(s)) return { error: 'not-relation' };

  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
  } catch {
    return { error: 'invalid' };
  }
  const host = url.hostname.toLowerCase();
  const osm = /^(?:www\.)?(?:openstreetmap\.org|osm\.org)$/.test(host) || host === 'master.apis.dev.openstreetmap.org';
  if (!osm || !/^https?:$/.test(url.protocol)) return { error: 'invalid' };
  m = /^\/(node|way|relation)\/([0-9]+)(?:\/[a-z]*)?\/?$/i.exec(url.pathname);
  if (!m) return { error: 'invalid' };
  if (m[1].toLowerCase() !== 'relation') return { error: 'not-relation' };
  const id = digits(m[2]);
  return id ? { id, server: host === 'master.apis.dev.openstreetmap.org' ? 'dev' : 'live' } : { error: 'invalid' };
}

/**
 * What a loaded relation is.
 * Only public transport routes in the PTv2 scheme open (owner's decision):
 * { kind: 'route' } (public_transport:version=2) | { kind: 'route', noVersion: true } (tag missing: opens, shown as an issue) |
 * { kind: 'not-ptv2', version } (any other version) | { kind: 'no-mode' } (route= missing; such routes are often inactive) |
 * { kind: 'other-route', route } (a hiking, road or railway route) |
 * { kind: 'master', routes: [{ id, name, ref }] } | { kind: 'other', type }
 */
export function relationKind(relation, getElement = () => undefined) {
  const t = relation?.tags || {};
  if (t.type === 'route') {
    if (!t.route) return { kind: 'no-mode' };
    if (!TRANSIT.includes(t.route)) return { kind: 'other-route', route: t.route };
    const v = t['public_transport:version'];
    if (v === undefined) return { kind: 'route', noVersion: true };
    return v === '2' ? { kind: 'route' } : { kind: 'not-ptv2', version: v };
  }
  if (t.type === 'route_master') {
    const routes = (relation.members || [])
      .filter((m) => m.type === 'relation')
      .map((m) => {
        const tags = getElement('relation', m.ref)?.tags || {};
        return { id: m.ref, name: tags.name ?? '', ref: tags.ref ?? '' };
      });
    return { kind: 'master', routes };
  }
  return { kind: 'other', type: t.type ?? '' };
}
