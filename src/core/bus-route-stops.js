// BUS STOPS ON A ROUTE (DEBRIEF 5.4 and 5.6): platform buttons near the route, which stop position each platform can use on
// this route, and how the route's stop list splits into visits. Pure. Pairing itself is pairStops() in bus-stops.js;
// writing a choice into the stop list is placePick() in train-stops.js. Nothing here changes anything by itself.
import { PAIRING, FIXES } from './bus-stops.js';
import { pathOf } from './stations.js';
import { pointsOf } from './train-stops.js';

const R = 111320,
  rad = Math.PI / 180;
const key = (e) => `${e.type}/${e.id ?? e.ref}`;
const isStopRole = (r) => /^stop(_entry_only|_exit_only)?$/.test(r);
const isPlatformRole = (r) => /^platform(_entry_only|_exit_only)?$/.test(r);
const RAIL = ['train', 'subway', 'light_rail', 'tram', 'monorail'];
const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * rad)) * R;

/** A bus platform: public_transport=platform or highway=bus_stop, not one for trains only. */
export const isBusPlatform = (t = {}) =>
  (t.public_transport === 'platform' || t.highway === 'bus_stop') &&
  t.railway !== 'platform' &&
  (t.bus === 'yes' || t.share_taxi === 'yes' || t.minibus === 'yes' || !RAIL.some((x) => t[x] === 'yes'));

/** A bus stop position: public_transport=stop_position, not one for trains only. */
export const isBusStopPosition = (t = {}) =>
  t.public_transport === 'stop_position' &&
  !t.railway &&
  (t.bus === 'yes' || t.share_taxi === 'yes' || t.minibus === 'yes' || !RAIL.some((x) => t[x] === 'yes'));

/** The value for `[mode]=yes` on new stops: the route's own mode when it is a road mode, else bus. */
export const modeOf = (routeTags = {}) =>
  ['bus', 'share_taxi', 'minibus', 'trolleybus', 'coach'].includes(routeTags.route) ? routeTags.route : 'bus';

/** An element as pairStops() wants it: {type, id, lat, lon, tags}, the centre for ways and areas. null if it cannot be placed. */
export function asPoint(e, getElement) {
  if (!e) return null;
  if (e.type === 'node') return Number.isFinite(e.lat) ? { type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: e.tags || {} } : null;
  const pts = pointsOf(e, getElement);
  if (!pts.length) return null;
  const lat = (Math.min(...pts.map((p) => p.lat)) + Math.max(...pts.map((p) => p.lat))) / 2;
  const lon = (Math.min(...pts.map((p) => p.lon)) + Math.max(...pts.map((p) => p.lon))) / 2;
  return { type: e.type, id: e.id, lat, lon, tags: e.tags || {} };
}

// distance from p to the route's path, and how far along the path that is
function along(p, P, cum) {
  const c = Math.cos(p.lat * rad);
  let best = null;
  for (let i = 1; i < P.length; i++) {
    const a = [(P[i - 1].lon - p.lon) * c * R, (P[i - 1].lat - p.lat) * R];
    const b = [(P[i].lon - p.lon) * c * R, (P[i].lat - p.lat) * R];
    const v = [b[0] - a[0], b[1] - a[1]];
    const q = v[0] ** 2 + v[1] ** 2;
    const t = q ? Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / q)) : 0;
    const d = Math.hypot(a[0] + t * v[0], a[1] + t * v[1]);
    if (!best || d < best.d) best = { d, at: cum[i - 1] + t * Math.sqrt(q) };
  }
  return best;
}

/**
 * Platform buttons (DEBRIEF 5.4): every bus platform within `radius` of the route, plus every platform already in its stop
 * list, in travel order. platforms: [{type,id,lat,lon,tags}]; route: passes [{way, reversed}]; nodes: {get(id)}.
 * inRoute: Set of keys of the stop list. Returns [{platform, distance, at, inRoute}].
 */
export function platformButtons(platforms, route, nodes, inRoute = new Set(), radius = FIXES.nearRoad) {
  const P = pathOf(route)
    .map((i) => nodes.get(i))
    .filter(Boolean);
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + metres(P[i - 1], P[i]));
  const out = [];
  for (const p of platforms) {
    const mine = inRoute.has(key(p));
    const a = P.length > 1 ? along(p, P, cum) : null;
    if (!mine && (!a || a.d > radius)) continue;
    out.push({ platform: p, distance: a?.d ?? null, at: a?.at ?? Infinity, inRoute: mine });
  }
  return out.sort((x, y) => x.at - y.at);
}

/**
 * What other visits of the route already use (the halte panel marks these choices, and asks before using one).
 * visits: visitsOf() list; key: the open platform or stop position, 'type/id'. Returns { stops: Map stopKey -> platformKey,
 * platforms: Map platformKey -> stopKey }: the stop positions paired with another platform, and the platforms paired with
 * another stop position. A visit without a partner is not listed.
 */
export function usedByOthers(visits, key) {
  const k = (m) => (m ? `${m.type}/${m.ref}` : null);
  const stops = new Map(),
    platforms = new Map();
  for (const v of visits ?? []) {
    const p = k(v.platform),
      st = k(v.stop);
    if (!p || !st || p === key || st === key) continue;
    if (!stops.has(st)) stops.set(st, p);
    if (!platforms.has(p)) platforms.set(p, st);
  }
  return { stops, platforms };
}

/**
 * The route's stop list as visits: each platform with its stop position. PTv2 lists the stop position next to its platform,
 * usually just before it. A stop member goes with the platform next to it when pairStops() pairs them, or, without pairing
 * data, when they are within PAIRING.nameRadius. stops: stop list members [{type, ref, role}]; pairs: pairStops() Map;
 * getElement(type, id). Returns [{platform: member | null, stop: member | null}] in list order. Members of other roles are left out.
 */
export function visitsOf(stops, pairs, getElement) {
  const taken = new Set();
  const pt = (m) => asPoint(getElement(m.type, m.ref), getElement);
  const fits = (platform, stop) => {
    const list = pairs.get(key(platform));
    if (list?.some((x) => key(x.stop) === key(stop))) return true;
    const a = pt(platform),
      b = pt(stop);
    return !!(a && b && metres(a, b) <= PAIRING.nameRadius);
  };
  const byPlatform = new Map();
  stops.forEach((m, i) => {
    if (!isPlatformRole(m.role)) return;
    for (const j of [i - 1, i + 1]) {
      const s = stops[j];
      if (s && isStopRole(s.role) && !taken.has(j) && fits(m, s)) {
        taken.add(j);
        byPlatform.set(i, s);
        return;
      }
    }
  });
  const out = [];
  stops.forEach((m, i) => {
    if (isPlatformRole(m.role)) out.push({ platform: m, stop: byPlatform.get(i) ?? null });
    else if (isStopRole(m.role) && !taken.has(i)) out.push({ platform: null, stop: m });
  });
  return out;
}

/**
 * Which stop positions this platform can use on this route (DEBRIEF 5.4: "the route then decides").
 * pairList: pairStops() entries for the platform [{stop, via, match, auto}]; route: passes [{way, reversed}]; nodes: {get(id)}.
 * Only stop positions on the route's roads can be picked. `left`: the platform is on the left of the direction of travel
 * at that point (Indonesia drives on the left). preselect: the nearest pairing on the route, on the left side first.
 * Returns { choices: [{key, stop, via, match, auto, onRoute, left, distance}], preselect: key | null }.
 */
export function stopChoices(platform, pairList = [], route, nodes) {
  const sides = new Map(); // node id -> left on any pass
  for (const { way, reversed } of route) {
    way.nodes.forEach((id, i) => {
      const a = nodes.get(way.nodes[Math.max(0, i - 1)]),
        b = nodes.get(way.nodes[Math.min(way.nodes.length - 1, i + 1)]),
        n = nodes.get(id);
      if (!a || !b || !n || a === b) return;
      const c = Math.cos(n.lat * rad);
      let v = [(b.lon - a.lon) * c, b.lat - a.lat];
      if (reversed) v = [-v[0], -v[1]];
      const w = [(platform.lon - n.lon) * c, platform.lat - n.lat];
      const left = v[0] * w[1] - v[1] * w[0] > 0;
      sides.set(id, (sides.get(id) ?? false) || left);
    });
  }
  const choices = pairList.map((x) => {
    const onRoute = x.stop.type === 'node' && sides.has(x.stop.id);
    return {
      key: key(x.stop),
      stop: x.stop,
      via: x.via,
      match: x.match,
      auto: x.auto,
      onRoute,
      left: onRoute ? sides.get(x.stop.id) : null,
      distance: metres(platform, x.stop),
    };
  });
  const best = choices
    .filter((c) => c.onRoute && c.auto)
    .sort((a, b) => (b.left === true) - (a.left === true) || a.distance - b.distance)[0];
  return { choices, preselect: best?.key ?? null };
}

/** Stop members not on any road of the route (after a road was removed, or mapped beside the road). Keys. */
export function stopsOffRoute(stops, route) {
  const on = new Set(pathOf(route));
  return stops.filter((m) => isStopRole(m.role) && m.type === 'node' && !on.has(m.ref)).map(key);
}
