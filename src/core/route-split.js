// SPLIT MODE (DEBRIEF 5.3): what to load before a split, and running it. Pure. The splits themselves are splitWay() and
// splitLoop() in route-editing.js; this file only prepares their input and sums up their result for the screen.
import { splitWay, splitLoop, hav } from './route-editing.js';

export const SPLIT = { minZoom: 16, tile: 0.01 }; // dots from this zoom (below it they crowd the map); tiles of 0.01 degrees (about 1.1 km) to load roads

const closed = (w) => w.nodes.length > 2 && w.nodes[0] === w.nodes.at(-1);
const uses = (r, wayId) => r.members.map((m, i) => (m.type === 'way' && m.ref === wayId ? i : -1)).filter((i) => i >= 0);
const isTurn = (r) => /^restriction/.test(r.tags?.type || '');

/** Length in metres of a list of node ids. getNode(id) -> {lat, lon}. Unknown nodes count as 0. */
export function lengthOf(ids, getNode) {
  let s = 0;
  for (let i = 1; i < ids.length; i++) {
    const a = getNode(ids[i - 1]),
      b = getNode(ids[i]);
    if (a && b) s += hav([a.lat, a.lon], [b.lat, b.lon]);
  }
  return s;
}

/** Ways the split needs to know (their node lists): in routes the members next to each use of the road, which tell the
 *  direction; in turn restrictions every way member (the via way). Returns way ids, without wayId itself. */
export function neighbourWays(relations, wayId) {
  const out = new Set();
  for (const r of relations) {
    const at = uses(r, wayId);
    if (!at.length) continue;
    if (isTurn(r)) {
      for (const m of r.members) if (m.type === 'way') out.add(m.ref);
      continue;
    }
    for (const i of at)
      for (const j of [i - 1, i + 1]) {
        const m = r.members[j];
        if (m?.type === 'way') out.add(m.ref);
      }
  }
  out.delete(wayId);
  return [...out];
}

/** Relations that use the road: the ones OSM named, as the draft has them now, plus new ones that exist only in the draft. */
export function relationsUsing(wayId, fromOsm, draftRelations, getRelation) {
  const out = new Map();
  for (const r of fromOsm) {
    const now = getRelation(r.id);
    if (now && uses(now, wayId).length) out.set(now.id, now);
  }
  for (const r of draftRelations) if (!out.has(r.id) && uses(r, wayId).length) out.set(r.id, r);
  return [...out.values()];
}

/** One split. nodes: [node] for a road, [first, second] for a roundabout or other closed loop. newId() gives new ids.
 *  Returns splitWay/splitLoop's answer: { ok, pieces, relations, unsure, extraPoints? } or { ok: false, why }. */
export function runSplit(way, nodes, relations, getWay, getNode, newId) {
  const length = (ids) => lengthOf(ids, getNode);
  if (closed(way)) {
    if (nodes.length !== 2) return { ok: false, why: 'a roundabout needs two points: use splitLoop' };
    return splitLoop(way, nodes[0], nodes[1], relations, getWay, length, newId);
  }
  if (nodes.length !== 1) return { ok: false, why: 'one point splits a road' };
  return splitWay(way, nodes[0], relations, getWay, length, newId());
}

/** For the screen: which other relations changed, and which ones need their order checked. routeId = the open route. */
export function splitSummary(result, routeId) {
  if (!result?.ok) return null;
  return {
    pieces: result.pieces.length,
    others: result.relations.map((r) => r.id).filter((id) => id !== routeId),
    unsure: result.unsure,
    extra: result.extraPoints ?? 0,
  };
}

/** The ways at a split point that still contain it (the draft may have changed since the dots were drawn). */
export function waysAt(point, getWay) {
  return point.ways.filter((id) => getWay(id)?.nodes.includes(point.node));
}

export const isLoop = closed;

/** Tiles to load in split mode: fixed squares of `size` degrees that touch the view and hold a point of the route.
 *  view: [west, south, east, north]; points: [{lat, lon}] (the route's nodes). Returns [{key, box}] in a stable order;
 *  a fixed grid means every tile is loaded at most once. */
export function splitTiles(view, points, size = SPLIT.tile) {
  const ix = (x) => Math.floor(x / size);
  const want = new Set();
  for (const p of points) {
    if (p.lon < view[0] || p.lon > view[2] || p.lat < view[1] || p.lat > view[3]) continue;
    want.add(`${ix(p.lon)}/${ix(p.lat)}`);
  }
  return [...want].sort().map((key) => {
    const [x, y] = key.split('/').map(Number);
    return { key, box: [x * size, y * size, (x + 1) * size, (y + 1) * size] };
  });
}

/** The four quarters of a box: used when OSM says a tile holds too many nodes. */
export const quarters = ([w, s, e, n]) => {
  const x = (w + e) / 2,
    y = (s + n) / 2;
  return [
    [w, s, x, y],
    [x, s, e, y],
    [w, y, x, n],
    [x, y, e, n],
  ];
};
