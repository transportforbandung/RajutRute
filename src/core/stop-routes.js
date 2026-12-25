// STOP TO ROUTES: start from one bus stop and add it to several routes at once. Pure functions; nothing is applied until the user accepts it.
import { hav, oneway } from './route-editing.js';
import { readMembers, writeMembers } from './route-members.js';
import { carRoad } from './road-access.js';

export const STOP_ROUTES = { loadBox: 200, nearRoad: 40, sameVisit: 80, farther: 15 };
const ROAD_MODES = ['bus', 'trolleybus', 'share_taxi', 'minibus'];
const key = (e) => `${e.type}/${e.id ?? e.ref}`;
const closed = (w) => w.nodes[0] === w.nodes.at(-1);

/** Box [west, south, east, north] to load around the stop. A road without a node in the box is not returned by OSM, so it must not be tiny. */
export function boxAround(p, metres = STOP_ROUTES.loadBox) {
  const y = metres / 111320;
  const x = y / Math.cos((p.lat * Math.PI) / 180);
  return [p.lon - x, p.lat - y, p.lon + x, p.lat + y];
}
/** Roads near a stop as passes, for placeStopPosition() when no route is open. A two-way road gives one pass per direction.
 *  Only roads the routes' vehicle may use (road-access.js); routeTags: route=bus unless given. */
export const roadPasses = (ways, routeTags = { route: 'bus' }) =>
  ways
    .filter((w) => carRoad(w.tags, routeTags))
    .flatMap((way) => {
      const o = oneway(way.tags);
      return o ? [{ way, reversed: o < 0 }] : [false, true].map((reversed) => ({ way, reversed }));
    });

/** Roads in member order -> passes. reversed is null when the direction is unknown; joined = connected to the road before it. */
export function passesOf(wayIds, getWay) {
  const W = wayIds.map(getWay);
  const meet = (a, b) => {
    if (!a || !b || a === b) return null;
    const ends = (w) => (closed(w) ? w.nodes : [w.nodes[0], w.nodes.at(-1)]);
    return ends(a).filter((n) => ends(b).includes(n));
  };
  const out = W.map((way, i) => {
    if (!way) return { way, reversed: null, joined: false };
    const before = meet(W[i - 1], way) || [];
    const after = meet(way, W[i + 1]) || [];
    const o = oneway(way.tags);
    let reversed = o ? o < 0 : null;
    if (reversed === null && !closed(way)) {
      const [first, last] = [way.nodes[0], way.nodes.at(-1)];
      const one = (l) => (l.includes(first) !== l.includes(last) ? l.includes(first) : null);
      const a = one(before);
      const b = one(after);
      if (a !== null) reversed = !a;
      else if (b !== null) reversed = b;
    }
    return { way, reversed, joined: i === 0 || before.length > 0 || W[i - 1] === way };
  });
  // the same road twice in a row: the bus turns back at its end
  for (let i = 1; i < out.length; i++)
    if (
      out[i].way &&
      out[i].way === out[i - 1].way &&
      out[i - 1].reversed !== null &&
      !oneway(out[i].way.tags)
    )
      out[i].reversed = !out[i - 1].reversed;
  // a dead-end spur listed once: "A, spur, B" where B leaves from the spur's foot, the same point the bus entered the spur.
  // The road back along the spur is missing, so this is a break even though the spur and B share an end. Only where the bus
  // is known to have entered the two-way spur from the road before it. (A stretch listed against its one-way direction is a
  // different problem and is not judged here.)
  const entry = (p) => (p.reversed ? p.way.nodes.at(-1) : p.way.nodes[0]);
  const exit = (p) => (p.reversed ? p.way.nodes[0] : p.way.nodes.at(-1));
  const known = (p) => !!p?.way && p.reversed !== null && !closed(p.way);
  for (let i = 2; i < out.length; i++) {
    const [z, a, b] = [out[i - 2], out[i - 1], out[i]];
    if (!b.joined || !known(z) || !known(a) || !known(b) || oneway(a.way.tags) || a.way === b.way) continue;
    if (exit(z) === entry(a) && entry(b) === entry(a) && exit(a) !== entry(b)) b.joined = false;
  }
  return out;
}

const point = (e, getWay, nodes) => {
  if (e.lat != null) return e;
  if ((e.type ?? '') === 'node') return nodes.get(e.ref ?? e.id);
  if (e.type !== 'way') return undefined;
  const n = (e.nodes || getWay(e.ref ?? e.id)?.nodes || []).map((x) => nodes.get(x)).filter(Boolean);
  if (!n.length) return undefined;
  return {
    lat: n.reduce((s, x) => s + x.lat, 0) / n.length,
    lon: n.reduce((s, x) => s + x.lon, 0) / n.length,
  };
};

/** Every time the route passes a point: [{pass, at (metres along the route), d, left}]. stopId limits it to roads through that node. */
export function visitsOf(p, passes, nodes, stopId) {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111320;
  const xy = (n) => [(n.lon - p.lon) * kx, (n.lat - p.lat) * 111320];
  const found = [];
  let start = 0;
  passes.forEach((ps, pass) => {
    if (!ps.way) return;
    const ids = ps.reversed ? [...ps.way.nodes].reverse() : ps.way.nodes;
    let best = null;
    let run = start;
    for (let i = 1; i < ids.length; i++) {
      const [A, B] = [nodes.get(ids[i - 1]), nodes.get(ids[i])];
      if (!A || !B) continue;
      const a = xy(A);
      const b = xy(B);
      const v = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(...v);
      if (l) {
        const t = Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / (l * l)));
        const d = Math.hypot(a[0] + t * v[0], a[1] + t * v[1]);
        if (!best || d < best.d - 1e-6)
          best = {
            pass,
            at: run + t * l,
            d,
            left: ps.reversed === null ? null : v[1] * a[0] - v[0] * a[1] > 0,
          };
      }
      run += l;
    }
    start = run;
    const on = stopId == null || ps.way.nodes.includes(stopId);
    if (best && on && best.d <= STOP_ROUTES.nearRoad) found.push(best);
  });
  const least = Math.min(...found.map((v) => v.d));
  // a roundabout next to the stop's own road is not another visit, even when the route uses it twice
  const ring = (x) => ['roundabout', 'circular'].includes(passes[x.pass].way.tags?.junction);
  const out = [];
  for (const v of found.filter((x) => x.d <= least + (ring(x) ? 0 : STOP_ROUTES.farther))) {
    const last = out.at(-1);
    if (last && last.left === v.left && v.at - last.at < STOP_ROUTES.sameVisit) {
      if (v.d < last.d) out[out.length - 1] = v;
    } else out.push(v);
  }
  return out;
}

const held = (relation, platform, stop) => {
  const has = (e) => !!e && relation.members.some((m) => key(m) === key(e));
  const [p, s] = [has(platform), has(stop)];
  if (p && (s || !stop)) return 'complete';
  if (s && !platform) return 'complete';
  return p ? 'platform only' : s ? 'stop only' : 'no';
};
const roadsHere = (relation, at, getWay, nodes, stopId) => {
  const ids = readMembers(relation.members).ways.map((m) => m.ref);
  return { ids, visits: visitsOf(at, passesOf(ids, getWay), nodes, stopId) };
};
const isRoute = (r) => r.tags?.type === 'route' && ROAD_MODES.includes(r.tags.route);

/** Neighbour roads to load (one call) so that the direction of each route at this stop is known. */
export function roadsToLoad(platform, relations, getWay, nodes, stop) {
  const need = new Set();
  for (const r of relations.filter(isRoute)) {
    const { ids, visits } = roadsHere(r, point(platform || stop, getWay, nodes), getWay, nodes, stop?.id);
    for (const v of visits)
      if (v.left === null)
        for (const i of [v.pass - 1, v.pass + 1]) if (ids[i] && !getWay(ids[i])) need.add(ids[i]);
  }
  return [...need];
}
/** Routes that drive past this stop. side: 'left' (normal in Indonesia), 'right' (other direction or a median platform), 'unknown'. ticked: the stop is already in the route; never tick others for the user. */
export function routesAtStop(platform, stop, relations, getWay, nodes) {
  const rank = { left: 0, unknown: 1, right: 2 };
  return relations
    .filter(isRoute)
    .flatMap((r) => {
      const { visits } = roadsHere(r, point(platform || stop, getWay, nodes), getWay, nodes, stop?.id);
      const has = held(r, platform, stop);
      if (!visits.length && has === 'no') return [];
      const side = visits.some((v) => v.left)
        ? 'left'
        : visits.some((v) => v.left === false)
          ? 'right'
          : 'unknown';
      return [{ id: r.id, tags: r.tags, side, has, ticked: has !== 'no' }];
    })
    .sort(
      (a, b) =>
        rank[a.side] - rank[b.side] ||
        (a.tags.ref || '').localeCompare(b.tags.ref || '', 'id', { numeric: true }),
    );
}

/** Adds the stop to one fully loaded route. Existing stops keep their order. visit: index from a 'which visit' answer.
 *  Returns {ok, members, after, check} or {ok:false, why, visits?}. check lists reasons to look at the position. */
export function addToRoute(relation, { platform, stop }, getWay, nodes, { visit } = {}) {
  const now = held(relation, platform, stop);
  if (now === 'complete') return { ok: false, why: 'already in this route' };
  const parts = [
    stop && { type: 'node', ref: stop.id, role: 'stop' },
    platform && { type: platform.type, ref: platform.id, role: 'platform' },
  ].filter(Boolean);
  const read = readMembers(relation.members, (type, id) => (type === 'way' ? getWay(id) : nodes.get(id)));
  const wayIds = read.ways.map((m) => m.ref);
  const done = (stops, rest) => ({ ok: true, members: writeMembers(read, { stops, wayIds }), ...rest });
  if (now !== 'no') {
    const mate = now === 'platform only' ? platform : stop;
    const i = read.stops.findIndex((m) => key(m) === key(mate));
    if (i < 0) return { ok: false, why: 'listed with an unusual role: open the route' };
    const part = parts.find((m) => key(m) !== key(mate));
    const stops = [...read.stops];
    stops.splice(now === 'platform only' ? i : i + 1, 0, part);
    return done(stops, { after: i ? read.stops[i - 1] : null, check: [] });
  }
  if (wayIds.some((id) => !getWay(id))) return { ok: false, why: 'load the whole route first' };
  const passes = passesOf(wayIds, getWay);
  const all = visitsOf(platform ? point(platform, getWay, nodes) : stop, passes, nodes, stop?.id);
  if (!all.length) return { ok: false, why: 'the route does not pass this stop' };
  const left = all.filter((v) => v.left);
  const options = left.length ? left : all;
  if (options.length > 1 && visit == null) return { ok: false, why: 'which visit', visits: options };
  const me = options[visit ?? 0];
  // where is every existing stop along the route? On a road used twice, take the first place after the stop before it
  let from = 0;
  const at = read.stops.map((m) => {
    const e = m.type === 'node' ? nodes.get(m.ref) : undefined;
    const p = point(m, getWay, nodes);
    if (!p) return null;
    const onRoad = e && passes.some((x) => x.way.nodes.includes(m.ref));
    let v = visitsOf(p, passes, nodes, onRoad ? m.ref : null);
    if (!onRoad && v.some((x) => x.left)) v = v.filter((x) => x.left);
    if (!v.length) return null;
    const next = v.find((x) => x.at >= from - STOP_ROUTES.sameVisit) || v.at(-1);
    from = Math.max(from, next.at);
    return next.at;
  });
  // place with the fewest stops on the wrong side of the new one
  let best = { wrong: Infinity, i: 0 };
  for (let i = 0; i <= at.length; i++) {
    const wrong = at.filter((x, j) => x !== null && (j < i ? x > me.at + 1 : x < me.at - 1)).length;
    if (wrong < best.wrong) best = { wrong, i };
  }
  // never between the two halves of one stop
  let { i } = best;
  const half = (m) => m?.role.split('_')[0];
  const splitsPair = i && i < at.length && half(read.stops[i - 1]) !== half(read.stops[i]);
  if (
    splitsPair &&
    at[i] !== null &&
    at[i - 1] !== null &&
    Math.abs(at[i] - at[i - 1]) < STOP_ROUTES.nearRoad / 2
  )
    i += at[i - 1] < me.at ? 1 : -1;
  const check = [];
  if (read.stops.length && passes.some((p) => !p.joined)) check.push('roads have a gap or are out of order');
  if (best.wrong) check.push('existing stops are out of order');
  if (me.left === false) check.push('stop is on the right-hand side');
  const stops = [...read.stops];
  stops.splice(i, 0, ...parts);
  return done(stops, { after: i ? read.stops[i - 1] : null, check });
}

/** Ids of a stop that is planned but not in the draft yet. Only for showing addToRoute() results before the step. */
export const PLANNED = { platform: 'planned-platform', stop: 'planned-stop' };
/** Getters that also see a planned stop: a new platform { lat, lon, tags } and a placeStopPosition() result
 *  ('insert-node' adds a node inside its road, 'tag-existing-node' adds tags to that node). Returns
 *  { platform, stop, getWay, nodes } with the planned elements under PLANNED ids. Nothing is changed. */
export function withPlanned(getWay, nodes, { platform = null, stop = null, fix = null } = {}) {
  const extra = new Map();
  let road = null;
  const p = platform && platform.id == null ? { type: 'node', id: PLANNED.platform, ...platform } : platform;
  if (p?.id === PLANNED.platform) extra.set(p.id, p);
  let s = stop;
  if (fix?.action === 'insert-node') {
    s = { type: 'node', id: PLANNED.stop, lat: fix.lat, lon: fix.lon, tags: fix.tags };
    extra.set(s.id, s);
    const w = getWay(fix.way);
    if (w) road = { ...w, nodes: [...w.nodes.slice(0, fix.index), s.id, ...w.nodes.slice(fix.index)] };
  } else if (fix?.action === 'tag-existing-node') {
    const n = nodes.get(fix.node);
    if (n) {
      s = { ...n, tags: { ...n.tags, ...fix.tags } };
      extra.set(n.id, s);
    }
  }
  return {
    platform: p,
    stop: s,
    getWay: (id) => (road && id === road.id ? road : getWay(id)),
    nodes: { get: (id) => extra.get(id) ?? nodes.get(id) },
  };
}
/** routesAtStop() list -> { ours, unknown, other } in the panel's order. */
export const routeGroups = (list) => ({
  ours: list.filter((r) => r.side === 'left'),
  unknown: list.filter((r) => r.side === 'unknown'),
  other: list.filter((r) => r.side === 'right'),
});
