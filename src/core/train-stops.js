// TRAIN STOPS (DEBRIEF 5.5): which stations the route passes, what the user picked at each, and the stop list after a change.
// Pure. Builds on stations.js; the user makes every choice, nothing here pairs a stop with a platform by itself.
import { STATION, pathOf } from './stations.js';
import { hav } from './route-editing.js';

const key = (e) => `${e.type}/${e.id ?? e.ref}`;
const isStopRole = (r) => /^stop(_entry_only|_exit_only)?$/.test(r);
const isPlatformRole = (r) => /^platform(_entry_only|_exit_only)?$/.test(r);

/** Points of an element: a node, the nodes of a way, or the ways of a relation (e.g. a platform multipolygon). [] if not loaded. */
export function pointsOf(e, getElement, depth = 0) {
  if (!e) return [];
  if (e.type === 'node') return Number.isFinite(e.lat) ? [{ lat: e.lat, lon: e.lon }] : [];
  if (e.type === 'way') {
    const pts = e.nodes.map((n) => getElement('node', n));
    return pts.every(Boolean) ? pts.map((p) => ({ lat: p.lat, lon: p.lon })) : [];
  }
  if (e.type === 'relation' && depth < 1)
    return e.members.flatMap((m) => (m.type === 'way' ? pointsOf(getElement('way', m.ref), getElement, depth + 1) : []));
  return [];
}
/** A station as stationButtons() wants it: centre for areas. null if it cannot be placed or is not a station. */
export function asStation(e, getElement) {
  if (!['station', 'halt'].includes(e?.tags?.railway)) return null;
  if (e.type === 'node') return { type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: e.tags };
  const pts = pointsOf(e, getElement);
  if (!pts.length) return null;
  const lat = (Math.min(...pts.map((p) => p.lat)) + Math.max(...pts.map((p) => p.lat))) / 2;
  const lon = (Math.min(...pts.map((p) => p.lon)) + Math.max(...pts.map((p) => p.lon))) / 2;
  return { type: e.type, id: e.id, lat, lon, tags: e.tags };
}
/** Stations from the weekly file and from live loads; live wins, because it is newer. */
export function mergeStations(fromFile, live) {
  const out = new Map(fromFile.map((s) => [key(s), s]));
  for (const s of live) out.set(key(s), s);
  return [...out.values()];
}

const near = (p, q) => hav([p.lat, p.lon], [q.lat, q.lon]);
const centre = (pts) =>
  pts.length ? { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length } : null;

/**
 * Which stop list members belong to which station button. A member goes to the nearest station within stationRadius.
 * stops: stop list members [{type, ref, role}]; buttons: from stationButtons(). Returns Map stationKey -> { stop, platform, extra: [] }
 * (stop/platform = first member of that kind; extra = any more of them), plus `none`: members near no station.
 */
export function picksByStation(stops, buttons, getElement) {
  const picks = new Map(buttons.map((b) => [key(b.station), { stop: null, platform: null, extra: [] }]));
  const none = [];
  for (const m of stops) {
    const at = centre(pointsOf(getElement(m.type, m.ref), getElement));
    let best = null;
    if (at)
      for (const b of buttons) {
        const d = near(at, b.station);
        if (d <= STATION.stationRadius && (!best || d < best.d)) best = { d, k: key(b.station) };
      }
    if (!best) {
      none.push(m);
      continue;
    }
    const p = picks.get(best.k);
    const slot = isStopRole(m.role) ? 'stop' : isPlatformRole(m.role) ? 'platform' : null;
    if (slot && !p[slot]) p[slot] = m;
    else p.extra.push(m);
  }
  return { picks, none };
}

/**
 * New stop list after the user saves a choice at one station: the old members of that station go, the new stop position
 * and platform go in at the place that fits the travel order. Role suffixes (_entry_only, _exit_only) of what they replace stay.
 * stops: current members; old: members of this station (from picksByStation); stop/platform: {type, ref} or null.
 * route: passes [{way, reversed}] for pathOf().
 */
export function placePick(stops, old, { stop, platform }, route, getElement) {
  const gone = new Set(old.map(key));
  const suffix = (kind) => {
    const r = old.find((m) => (kind === 'stop' ? isStopRole(m.role) : isPlatformRole(m.role)))?.role ?? '';
    return r.replace(/^(stop|platform)/, '');
  };
  const add = [];
  if (stop) add.push({ type: stop.type, ref: stop.ref, role: 'stop' + suffix('stop') });
  if (platform) add.push({ type: platform.type, ref: platform.ref, role: 'platform' + suffix('platform') });
  const rest = stops.filter((m) => !gone.has(key(m)));
  if (!add.length) return rest;
  // travel order: place along the route of the new stop position (or the platform's nearest track point)
  const path = pathOf(route);
  const along = new Map();
  path.forEach((n, i) => along.has(n) || along.set(n, i));
  const pts = path.map((n) => getElement('node', n));
  const placeOf = (m) => {
    if (m.type === 'node' && along.has(m.ref)) return along.get(m.ref);
    const at = centre(pointsOf(getElement(m.type, m.ref), getElement));
    if (!at) return null;
    let best = null;
    pts.forEach((p, i) => {
      if (!p) return;
      const d = near(at, p);
      if (!best || d < best.d) best = { d, i };
    });
    return best?.i ?? null;
  };
  const mine = placeOf(add[0]) ?? Infinity;
  let at = rest.length;
  for (let i = 0; i < rest.length; i++) {
    const p = placeOf(rest[i]);
    if (p !== null && p > mine) {
      at = i;
      break;
    }
  }
  return [...rest.slice(0, at), ...add, ...rest.slice(at)];
}

/**
 * Step 6: after the track changed, which picks are cleared. A stop position no longer on the route goes, with the platform
 * picked at the same station. Returns { stops: new list, cleared: [stationKey] }.
 */
export function clearOffTrack(stops, buttons, route, getElement) {
  const on = new Set(pathOf(route));
  const { picks } = picksByStation(stops, buttons, getElement);
  const gone = new Set();
  const cleared = [];
  for (const [k, p] of picks) {
    if (p.stop && p.stop.type === 'node' && !on.has(p.stop.ref)) {
      for (const m of [p.stop, p.platform, ...p.extra]) if (m) gone.add(key(m));
      cleared.push(k);
    }
  }
  return { stops: stops.filter((m) => !gone.has(key(m))), cleared };
}

/** A train platform: railway=platform, or public_transport=platform that is not a bus stop. */
export const isTrainPlatform = (t = {}) =>
  t.railway === 'platform' ||
  (t.public_transport === 'platform' && (t.train === 'yes' || (!t.highway && t.bus !== 'yes' && t.amenity !== 'bus_station')));

/** Ways per node among loaded ways: newStopPosition() keeps away from switches. */
export function useCountOf(ways) {
  const c = new Map();
  for (const w of ways) for (const n of new Set(w.nodes)) c.set(n, (c.get(n) || 0) + 1);
  return c;
}
