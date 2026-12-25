// REPAIR A ROUTE BY HAND: gaps between roads, where a tapped road goes, what a tap means, and where ordering may start and end.
// Pure: works on way ids and loaded elements only. Every result is a proposal; the store turns the user's choice into one draft step.
import { hav, oneway, tapWay } from './route-editing.js';
import { passesOf } from './stop-routes.js';
import { TRANSIT } from './route-ref.js';
import { carRoad } from './road-access.js';

export const REPAIR = { nearStop: 300 }; // metres: an end point is labelled with a stop this close

const RAIL = ['train', 'light_rail', 'subway', 'monorail', 'tram'];
const TRACKS = {
  train: ['rail', 'narrow_gauge'],
  light_rail: ['light_rail', 'rail'],
  subway: ['subway', 'rail'],
  monorail: ['monorail'],
  tram: ['tram', 'light_rail'],
};

/** Trains and trams: one-way does not apply, sharp turns do (reorder's `rail` option). */
export const isRail = (routeTags) => RAIL.includes(routeTags?.route);

/** Can this route use this way? Roads for road vehicles, tracks for rail, ferry lines for ferries. Nothing for other routes. */
export function usableWay(tags = {}, routeTags = {}) {
  const mode = routeTags.route;
  if (!TRANSIT.includes(mode)) return false;
  if (tags.area === 'yes') return false;
  if (mode === 'ferry') return tags.route === 'ferry';
  if (RAIL.includes(mode)) return (TRACKS[mode] || []).includes(tags.railway);
  return carRoad(tags, routeTags);
}

const isClosed = (w) => w.nodes[0] === w.nodes.at(-1);
// where a pass may end or begin; unknown direction: either end
const endsOf = (p, side) => {
  const w = p.way;
  if (isClosed(w)) return [...new Set(w.nodes)];
  const [a, z] = [w.nodes[0], w.nodes.at(-1)];
  if (p.reversed === null) return [a, z];
  return side === 'end' ? [p.reversed ? a : z] : [p.reversed ? z : a];
};
const closest = (as, bs, node) => {
  let best = null;
  for (const a of as)
    for (const b of bs) {
      const [p, q] = [node(a), node(b)];
      if (!p || !q) continue;
      const m = hav([p.lat, p.lon], [q.lat, q.lon]);
      if (!best || m < best.metres) best = { from: a, to: b, metres: Math.round(m) };
    }
  return best;
};

/**
 * Breaks in the route as listed now. wayIds in member order; getWay(id), node(id) give loaded elements.
 * Returns { gaps: [{ after, from, to, metres }], pieces, ends: [node ids where the route starts or ends, or a gap begins] }.
 * gap `after` = index of the last pass before the break. Unloaded roads count as a break too.
 */
export function gapsOf(wayIds, getWay, node) {
  const passes = passesOf(wayIds, getWay);
  const gaps = [];
  const ends = new Set();
  let pieces = passes.length ? 1 : 0;
  passes.forEach((p, i) => {
    if (!p.way) return;
    if (i === 0) for (const n of endsOf(p, 'start')) ends.add(n);
    if (i === passes.length - 1) for (const n of endsOf(p, 'end')) ends.add(n);
    if (i === 0 || p.joined) return;
    pieces++;
    const before = passes[i - 1];
    if (!before.way) return;
    const g = closest(endsOf(before, 'end'), endsOf(p, 'start'), node);
    if (!g) return;
    gaps.push({ after: i - 1, ...g });
    ends.add(g.from).add(g.to);
  });
  // a route that ends where it starts has no open end there
  if (!gaps.length && passes.length > 1 && passes.every((p) => p.way)) {
    const [s, e] = [endsOf(passes[0], 'start'), endsOf(passes.at(-1), 'end')];
    if (s.length === 1 && e.length === 1 && s[0] === e[0]) ends.clear();
  }
  return { gaps, pieces, ends: [...ends] };
}

/**
 * Where a newly tapped road goes in the list: between two passes it connects (closing a gap), else next to one it touches,
 * else at the end. Never between two passes that already connect. Returns the index to insert at.
 */
export function placeNewRoad(wayIds, way, getWay) {
  const passes = passesOf(wayIds, getWay);
  const mine = isClosed(way) ? new Set(way.nodes) : new Set([way.nodes[0], way.nodes.at(-1)]);
  const touches = (p, side) => !!p?.way && endsOf(p, side).some((n) => mine.has(n));
  let best = { at: passes.length, score: 0 };
  for (let k = 0; k <= passes.length; k++) {
    if (k > 0 && k < passes.length && passes[k].joined) continue; // would break a connected piece
    const score = (touches(passes[k - 1], 'end') ? 1 : 0) + (touches(passes[k], 'start') ? 1 : 0);
    if (score > best.score) best = { at: k, score };
  }
  return best.at;
}

/**
 * What a tap on a road means (DEBRIEF 5.1), through tapWay(). Returns tapWay's answer:
 * { action: 'add' } | { action: 'remove', passes } | { action: 'ask', passes, useAgain } | { action: 'ask-which', passes }.
 */
export function tapRoad(way, wayIds, getWay, { rail = false, canTurnBack } = {}) {
  const route = passesOf(wayIds, getWay)
    .filter((p) => p.way)
    .map((p) => ({ way: p.way, reversed: p.reversed ?? false }));
  // tapWay counts passes among loaded roads; map them back to positions in wayIds
  const loaded = wayIds.map((id, i) => (getWay(id) ? i : -1)).filter((i) => i >= 0);
  const r = tapWay(way, route, { rail, canTurnBack });
  const back = (i) => (i < loaded.length ? loaded[i] : wayIds.length);
  if (r.passes) r.passes = r.passes.map(back);
  if (r.useAgain) r.useAgain = r.useAgain.map((u) => ({ ...u, insert: back(u.insert) }));
  return r;
}

/** wayIds after one change: { insert: index, id } or { remove: index }. */
export function changeWays(wayIds, change) {
  const out = [...wayIds];
  if ('remove' in change) {
    if (!Number.isInteger(change.remove) || change.remove < 0 || change.remove >= out.length) throw new Error('no such pass');
    out.splice(change.remove, 1);
  } else {
    if (!Number.isInteger(change.insert) || change.insert < 0 || change.insert > out.length) throw new Error('bad place');
    out.splice(change.insert, 0, change.id);
  }
  return out;
}

/**
 * Points the user may choose as start and end before ordering (DEBRIEF 5.2: confirmed, never guessed).
 * Road ends where a connected piece starts or stops, each with the nearest stop name if one is within REPAIR.nearStop.
 * stops: [{ name, lat, lon }] in list order. Returns { choices: [{ node, name, stop, metres }], start, end } with suggestions.
 */
export function endChoices(wayIds, getWay, node, stops = []) {
  // roundabouts have no end to start from; leaving them out may add a few extra choices around them
  const ids = wayIds.filter((id) => getWay(id) && !isClosed(getWay(id)));
  const passes = passesOf(ids, getWay);
  const seen = new Set();
  const choices = [];
  const add = (p, side) => {
    for (const n of endsOf(p, side)) {
      if (seen.has(n) || !node(n)) continue;
      seen.add(n);
      const at = node(n);
      let near = null;
      stops.forEach((s, k) => {
        const m = hav([at.lat, at.lon], [s.lat, s.lon]);
        if (m <= REPAIR.nearStop && (!near || m < near.metres)) near = { stop: s.name, index: k, metres: Math.round(m) };
      });
      choices.push({ node: n, name: p.way.tags?.name ?? '', stop: near?.stop ?? '', stopIndex: near?.index ?? -1, metres: near?.metres ?? null });
    }
  };
  passes.forEach((p, i) => {
    if (i === 0 || !p.joined) add(p, 'start');
    if (i === passes.length - 1 || !passes[i + 1].joined) add(p, 'end');
  });
  // suggestions only: the user confirms. Nearest to the first and the last stop, else the current first and last end.
  const byStop = (k) =>
    choices.filter((c) => c.stopIndex === k).sort((a, b) => a.metres - b.metres)[0]?.node;
  const start = (stops.length ? byStop(0) : undefined) ?? choices[0]?.node ?? null;
  const end = (stops.length > 1 ? byStop(stops.length - 1) : undefined) ?? choices.at(-1)?.node ?? null;
  return { choices, start, end };
}
