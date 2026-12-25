// Route name and network helpers for the Details tab.
/** "05: Cicaheum → Cibaduyut". The network never goes in the name. */
export function suggestName({ ref, from, to, via } = {}, { withVia = false } = {}) {
  if (!from || !to) return null;
  const mid =
    withVia && via
      ? via
          .split(';')
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
  return (ref ? ref.trim() + ': ' : '') + [from.trim(), ...mid, to.trim()].join(' → ');
}
const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '');
/** networks = networks-id.json; nearby = {network name: times used on loaded routes}. Nearby ones first, then the index. */
export function suggestNetworks(text, mode, networks, nearby = {}) {
  const q = norm(text || ''),
    m = new Map();
  for (const n of networks)
    if (n.mode === mode)
      m.set(norm(n.name), { name: n.tags.network || n.name, tags: n.tags, known: true, used: 0 });
  for (const [name, used] of Object.entries(nearby)) {
    const k = norm(name),
      x = m.get(k);
    if (x) x.used += used;
    else m.set(k, { name, tags: { network: name }, known: false, used });
  }
  const rank = (x) => {
    const n = norm(x.name);
    return n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2;
  };
  return [...m.values()]
    .filter((x) => !q || rank(x) < 2)
    .sort(
      (a, b) => rank(a) - rank(b) || b.used - a.used || b.known - a.known || a.name.localeCompare(b.name),
    );
}
/** Sets the chosen network and its linked tags; clears leftovers from the old one. Operator is only touched if the index gives one. */
export function applyNetwork(tags, choice) {
  const t = { ...tags };
  for (const k of ['network:wikidata', 'network:short', 'network:wikipedia']) delete t[k];
  if (choice.tags.operator && t.operator && t.operator !== choice.tags.operator)
    delete t['operator:wikidata'];
  return { ...t, ...choice.tags };
}
/** "Jenis layanan". Trains write service + passenger (both documented for trains). Buses write bus=*, which some mappers use for this. */
/** Bus has no agreed scheme yet: keep the question hidden until the Indonesian community decides. */
export const SERVICE_TYPE_ENABLED = { train: true, bus: false };
export const SERVICE_TYPES = {
  train: [
    {
      id: 'Komuter / perkotaan',
      en: 'Commuter (metropolitan)',
      tags: { service: 'commuter', passenger: 'suburban' },
    },
    { id: 'Lokal / regional', en: 'Local or regional', tags: { service: 'regional', passenger: 'regional' } },
    { id: 'Antarkota', en: 'Intercity', tags: { service: 'long_distance', passenger: 'national' } },
    { id: 'Kereta cepat', en: 'High speed', tags: { service: 'high_speed', passenger: 'national' } },
  ],
  bus: [
    { id: 'Dalam kota', en: 'Urban', tags: { bus: 'urban' } },
    { id: 'Perkotaan / metropolitan', en: 'Metropolitan', tags: { bus: 'suburban' } },
    { id: 'Antarkota (AKDP, AKAP)', en: 'Intercity', tags: { bus: 'intercity' } },
  ],
};
const BUS_TYPES = new Set(['urban', 'suburban', 'interurban', 'intercity']);
/** {index} of the matching choice, {other:'key=value'} when something else is there, {} when empty */
export function serviceType(tags, mode) {
  const L = SERVICE_TYPES[mode];
  if (!L) return {};
  if (mode === 'bus') {
    const v = tags.bus;
    if (!v) return {};
    if (v === 'interurban') return { index: 2 };
    const i = L.findIndex((x) => x.tags.bus === v);
    return i >= 0 ? { index: i } : { other: 'bus=' + v };
  }
  if (!tags.service && !tags.passenger) return {};
  const i = L.findIndex((x) =>
    tags.service ? x.tags.service === tags.service : x.tags.passenger === tags.passenger,
  );
  return i >= 0
    ? { index: i }
    : {
        other: ['service', 'passenger']
          .filter((k) => tags[k])
          .map((k) => k + '=' + tags[k])
          .join(', '),
      };
}
/** index or null. bus=minibus (a vehicle type) and other unrelated values are never replaced: returns {blocked}. */
export function setServiceType(tags, mode, index) {
  const L = SERVICE_TYPES[mode];
  if (!L) return { tags };
  if (mode === 'bus' && tags.bus && !BUS_TYPES.has(tags.bus)) return { tags, blocked: 'bus=' + tags.bus };
  const t = { ...tags };
  for (const k of mode === 'bus' ? ['bus'] : ['service', 'passenger']) delete t[k];
  return { tags: index == null ? t : { ...t, ...L[index].tags } };
}

// ===== Editing the route's own tags (Details tab) =====
/** Never changed by the form: what the relation is. */
export const LOCKED_KEYS = ['type', 'route'];
/** Tags a route usually shares with its route_master and its other direction. Offered there only when the user ticks it. */
export const SHARED_KEYS = ['ref', 'network', 'operator', 'colour'];
export const MAX_VALUE = 255; // OSM's limit for a tag value

/** changes: { key: value }. A value is trimmed; '' removes the key (the user cleared the field). Keys not given stay as
 *  they are, so tags the form does not understand are never touched. Returns { tags, changed } or { error, key }. */
export function editTags(tags, changes) {
  const t = { ...tags };
  for (const [k, v0] of Object.entries(changes)) {
    if (LOCKED_KEYS.includes(k)) return { error: 'locked', key: k };
    if (!/^[\w:.-]+$/.test(k)) return { error: 'key', key: k };
    const v = String(v0 ?? '').trim();
    if ([...v].length > MAX_VALUE) return { error: 'long', key: k };
    if (v) t[k] = v;
    else delete t[k];
  }
  const changed = JSON.stringify(Object.entries(t).sort()) !== JSON.stringify(Object.entries(tags).sort());
  return { tags: t, changed };
}

/** The `mode` of networks-id.json for a route: buses and angkot share 'bus'. */
export function modeKey(routeTags = {}) {
  const r = routeTags.route;
  if (['bus', 'share_taxi', 'minibus', 'trolleybus', 'coach'].includes(r)) return 'bus';
  return r || 'bus';
}

/** Networks of other loaded routes of the same mode: { name: times used }. For "nearby ones first". */
export function nearbyNetworks(relations, routeTags, ownId) {
  const mode = modeKey(routeTags);
  const out = {};
  for (const r of relations) {
    if (r.id === ownId || r.tags?.type !== 'route' || !r.tags.network || modeKey(r.tags) !== mode) continue;
    out[r.tags.network] = (out[r.tags.network] || 0) + 1;
  }
  return out;
}

/** The route's family: route_masters it belongs to, and the other routes in them (the other direction, variants).
 *  parents: relations that contain the route; getRelation(id). Returns { masters: [relation], siblings: [relation], missing: [id] }. */
export function familyOf(routeId, parents, getRelation) {
  const masters = parents.filter((p) => p.tags?.type === 'route_master' && p.members.some((m) => m.type === 'relation' && m.ref === routeId));
  const siblings = [];
  const missing = [];
  for (const m of masters)
    for (const x of m.members) {
      if (x.type !== 'relation' || x.ref === routeId || siblings.some((s) => s.id === x.ref) || missing.includes(x.ref)) continue;
      const r = getRelation(x.ref);
      if (r) siblings.push(r);
      else missing.push(x.ref);
    }
  return { masters, siblings, missing };
}

/** "#ff0000", "#f00" or a CSS colour word: what renderers understand. Anything else gets a hint, and is still allowed. */
export const looksLikeColour = (v) => !v || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) || /^[a-z]+$/.test(v);
