// SPLIT DIRECTIONS: one relation holds both directions -> one route per direction under a route_master.
// 1. suggestEnds()  2. planSplit(): proposal for the user to check  3. buildSplit(): the changes, only when nothing is left undecided
import { hav, oneway } from './route-editing.js';
import { readMembers, writeMembers, lostMembers } from './route-members.js';
import { passesOf, visitsOf } from './stop-routes.js';
import { suggestName } from './route-details.js';

export const SPLIT = { nearEnd: 150, jump: 1500, jumpFactor: 15, maxJump: 1500, fresh: 0.4, sameStop: 20 };
// When a relation looks like it holds both directions (`sure`). Measured on live routes (step 8b): relations with both directions
// in Jogja, Solo and Bandung have about as much road used by one direction only as by the other (ratio 0.55-0.99) and small gaps;
// one-direction routes have almost no road for the return (ratio 0-0.13), and the return needs kilometres of jumps.
export const TWO_WAY = { ratio: 0.3, minLength: 500, gapShare: 0.25 };
const isRing = (w) => w.nodes[0] === w.nodes.at(-1);
const key = (m) => `${m.type}/${m.ref ?? m.id}`;
const at = (n) => [n.lat, n.lon];

/** The two road ends farthest apart. Only a suggestion: the user confirms or picks other points. */
export function suggestEnds(wayIds, getWay, nodes) {
  const ends = [...new Set(wayIds.flatMap((i) => [getWay(i).nodes[0], getWay(i).nodes.at(-1)]))];
  let best = { d: -1 };
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const d = hav(at(nodes.get(ends[i])), at(nodes.get(ends[j])));
      if (d > best.d) best = { d, a: ends[i], b: ends[j] };
    }
  return [best.a, best.b].map((n) => ({ lat: nodes.get(n).lat, lon: nodes.get(n).lon }));
}

/** Cheapest legal drive over the listed roads. Bridges a gap only where there is no road. `cheap` = roads to prefer. */
function drive(ids, getWay, nodes, from, to, cheap) {
  const arcs = new Map();
  const add = (n, a) => (arcs.get(n) || arcs.set(n, []).get(n)).push(a);
  const ends = new Set();
  for (const id of ids) if (!isRing(getWay(id))) [0, -1].forEach((k) => ends.add(getWay(id).nodes.at(k)));
  const len = (n) => n.slice(1).reduce((s, x, i) => s + hav(at(nodes.get(n[i])), at(nodes.get(x))), 0);
  for (const id of ids) {
    const w = getWay(id);
    const o = oneway(w.tags);
    const f = cheap?.has(id) ? SPLIT.fresh : 1;
    if (isRing(w)) {
      const ring = w.nodes.slice(0, -1);
      for (const x of ring.filter((n) => ends.has(n)))
        for (const y of ring.filter((n) => ends.has(n) && n !== x)) add(x, { to: y, from: x, id, cost: 20 });
      continue;
    }
    const old = cheap?.roles?.get(id); // an old forward/backward role says in which direction the road is used
    // another road may join in the middle: drive to that point and report that the road must be split there
    const stops = w.nodes.flatMap((n, i) => (i === 0 || i === w.nodes.length - 1 || ends.has(n) ? [i] : []));
    for (let i = 1; i < stops.length; i++) {
      const part = w.nodes.slice(stops[i - 1], stops[i] + 1);
      const [x, y, cost] = [part[0], part.at(-1), len(part) * f];
      if (o >= 0 && old !== 'backward') add(x, { to: y, from: x, id, cost });
      if (o <= 0 && old !== 'forward') add(y, { to: x, from: y, id, cost });
    }
  }
  const all = [...ends];
  const near = (p) =>
    all
      .map((n) => [n, hav(at(p), at(nodes.get(n)))])
      .sort((x, y) => x[1] - y[1])
      .filter(([, d], i) => i === 0 || d <= SPLIT.nearEnd);
  const goal = new Map(near(to));
  const cost = new Map();
  const back = new Map();
  const open = new Map(near(from).map(([n, d]) => [n, d * 3]));
  for (const [n, d] of open) cost.set(n, d);
  const done = new Set();
  let best = { c: Infinity, n: null };
  while (open.size) {
    let u = null;
    for (const [n, c] of open) if (u === null || c < open.get(u)) u = n;
    const cu = open.get(u);
    open.delete(u);
    if (cu >= best.c) break;
    done.add(u);
    if (goal.has(u) && cu + goal.get(u) * 3 < best.c) best = { c: cu + goal.get(u) * 3, n: u };
    const go = (a) => {
      const c = cu + a.cost;
      if (!done.has(a.to) && c < (cost.get(a.to) ?? Infinity)) {
        cost.set(a.to, c);
        back.set(a.to, { n: u, a });
        open.set(a.to, c);
      }
    };
    (arcs.get(u) || []).forEach(go);
    for (const n of all) {
      const d = n === u ? Infinity : hav(at(nodes.get(u)), at(nodes.get(n)));
      if (d <= SPLIT.maxJump)
        go({ to: n, gap: Math.round(d), from: u, cost: SPLIT.jump + d * SPLIT.jumpFactor });
    }
  }
  if (best.n === null) return null;
  const path = [];
  for (let n = best.n; back.has(n); n = back.get(n).n) path.unshift(back.get(n).a);
  const gaps = [];
  const wayIds = [];
  const runs = [];
  for (const a of path) {
    if (a.gap !== undefined) gaps.push({ after: wayIds.length - 1, from: a.from, to: a.to, metres: a.gap });
    else if (wayIds.at(-1) !== a.id || gaps.at(-1)?.after === wayIds.length - 1) {
      wayIds.push(a.id);
      runs.push({ id: a.id, from: a.from, to: a.to });
    } else runs.at(-1).to = a.to;
  }
  // roads used only in part
  const splits = runs.flatMap(({ id, from: x, to: y }) => {
    const w = getWay(id);
    return isRing(w)
      ? []
      : [x, y].filter((n) => n !== w.nodes[0] && n !== w.nodes.at(-1)).map((node) => ({ way: id, node }));
  });
  return { wayIds, gaps, splits };
}

/** a, b: {lat, lon} of both terminals.
 *  Returns {ok, how, out, back, unused, ask, sure, read}. read = readMembers() of the old relation: pass the plan on to buildSplit() with it. out / back = {wayIds, gaps, splits, stops}; splits = roads to split first, because only a part is used.
 *  unused = roads in neither direction, ask = members the user must place. Nothing from the old relation is ever dropped silently.
 *  sure false = no road is used by one direction only, so the relation may hold just one direction. */
export function planSplit(relation, { a, b }, getWay, nodes) {
  const read = readMembers(relation.members, (t, i) => (t === 'way' ? getWay(i) : nodes.get(i)));
  const listed = read.ways.map((m) => m.ref);
  if (!listed.length) return { ok: false, why: 'the route has no roads' };
  if (listed.some((i) => !getWay(i))) return { ok: false, why: 'load the whole route first' };
  const ids = [...new Set(listed)];
  const close = (n, p) => hav(at(nodes.get(n)), at(p)) <= SPLIT.nearEnd;
  const passes = passesOf(listed, getWay);
  const startOf = (p) => (p.reversed ? p.way.nodes.at(-1) : p.way.nodes[0]);
  const endOf = (p) => (p.reversed ? p.way.nodes[0] : p.way.nodes.at(-1));
  let out;
  let back;
  let how = 'map';
  // the list is already a complete round trip in order: cut it where it turns around
  const toEnd = passes.map((p) => (p.reversed === null ? Infinity : hav(at(nodes.get(endOf(p))), at(b))));
  const least = Math.min(...toEnd);
  const turn = least <= SPLIT.nearEnd ? toEnd.indexOf(least) : -1;
  if (
    turn > 0 &&
    turn < passes.length - 1 &&
    passes.every((p) => p.joined && p.reversed !== null) &&
    close(startOf(passes[0]), a) &&
    close(endOf(passes.at(-1)), a)
  ) {
    how = 'order';
    out = { wayIds: listed.slice(0, turn + 1), gaps: [], splits: [] };
    back = { wayIds: listed.slice(turn + 1), gaps: [], splits: [] };
  } else {
    const roles = new Map(
      read.ways.filter((m) => /^(forward|backward)$/.test(m.role)).map((m) => [m.ref, m.role]),
    );
    const prefer = (set) => Object.assign(new Set(set), { roles });
    const missing = (x) => ids.filter((i) => !x.wayIds.includes(i));
    out = drive(ids, getWay, nodes, a, b, prefer([]));
    back = out && drive(ids, getWay, nodes, b, a, prefer(missing(out)));
    // try once more the other way round, and keep the result that uses more of the listed roads
    const back2 = drive(ids, getWay, nodes, b, a, prefer([]));
    const out2 = back2 && drive(ids, getWay, nodes, a, b, prefer(missing(back2)));
    if (!out || !back) return { ok: false, why: 'no drive between these two ends' };
    const score = (x, y) => new Set([...x.wayIds, ...y.wayIds]).size - 3 * (x.gaps.length + y.gaps.length);
    if (out2 && score(out2, back2) > score(out, back)) [out, back] = [out2, back2];
  }
  const ask = read.others.map((o) => ({ member: o.member, why: 'unusual member' }));
  const sides = [out, back].map((d) => ({ d, passes: passesOf(d.wayIds, getWay), stops: [] }));
  for (const m of read.stops) {
    const el = m.type === 'node' ? nodes.get(m.ref) : centre(getWay(m.ref), nodes);
    if (!el) {
      ask.push({ member: m, why: 'position unknown' });
      continue;
    }
    const isStop = /^stop/.test(m.role);
    const hits = sides.map((s) => {
      const on = isStop && s.passes.some((p) => p.way.nodes.includes(m.ref));
      if (isStop && !on) return null;
      const v = visitsOf(el, s.passes, nodes, on ? m.ref : null);
      return (isStop ? v[0] : v.find((x) => x.left)) || null;
    });
    const found = hits.filter(Boolean).length;
    if (found === 1) hits.forEach((h, i) => h && sides[i].stops.push({ m, at: h.at }));
    else ask.push({ member: m, why: found ? 'both directions pass here' : 'not beside either direction' });
  }
  for (const s of sides) s.d.stops = sortStops(s.stops);
  const used = [new Set(out.wayIds), new Set(back.wayIds)];
  const length = (list) =>
    list.reduce((sum, i) => sum + getWay(i).nodes.slice(1).reduce((t, n, j) => t + hav(at(nodes.get(getWay(i).nodes[j])), at(nodes.get(n))), 0), 0);
  const only = [0, 1].map((k) => length(ids.filter((i) => used[k].has(i) && !used[1 - k].has(i))));
  const total = length(ids);
  const jumps = [out, back].map((d) => d.gaps.reduce((sum, g) => sum + g.metres, 0));
  const sure =
    how === 'order' ||
    (Math.min(...only) >= TWO_WAY.minLength &&
      Math.min(...only) >= TWO_WAY.ratio * Math.max(...only) &&
      Math.max(...jumps) <= TWO_WAY.gapShare * total);
  return {
    ok: true,
    how,
    out,
    back,
    unused: ids.filter((i) => !used[0].has(i) && !used[1].has(i)),
    ask,
    sure,
    read,
  };
}
// along a direction, by distance; a platform just before its own stop position goes after it
function sortStops(list) {
  const s = [...list].sort((x, y) => x.at - y.at);
  for (let i = 1; i < s.length; i++) {
    const [x, y] = [s[i - 1], s[i]];
    if (/^platform/.test(x.m.role) && /^stop/.test(y.m.role) && y.at - x.at < SPLIT.sameStop && !(i > 1 && /^stop/.test(s[i - 2].m.role)))
      [s[i - 1], s[i]] = [y, x];
  }
  return s.map((x) => x.m);
}

/** Stop members in the order one direction passes them, after the user changed its roads or placed a member.
 *  A stop position must lie on the direction's roads; a platform goes where it is beside the road (left side first).
 *  Returns { stops, off }: off = members this direction does not pass, kept at the end of `stops` so nothing is lost. */
export function stopsAlong(members, wayIds, getWay, nodes) {
  const passes = passesOf(wayIds, getWay);
  const found = [];
  const off = [];
  for (const m of members) {
    const el = m.type === 'node' ? nodes.get(m.ref) : centre(getWay(m.ref), nodes);
    const isStop = /^stop/.test(m.role);
    const on = isStop && m.type === 'node' && passes.some((p) => p.way.nodes.includes(m.ref));
    const v = el && (!isStop || on) ? visitsOf(el, passes, nodes, on ? m.ref : null) : [];
    const hit = isStop ? v[0] : v.find((x) => x.left) || v[0];
    if (hit) found.push({ m, at: hit.at });
    else off.push(m);
  }
  return { stops: [...sortStops(found), ...off], off };
}

function centre(w, nodes) {
  const n = (w?.nodes || []).map((x) => nodes.get(x)).filter(Boolean);
  return n.length
    ? { lat: n.reduce((s, x) => s + x.lat, 0) / n.length, lon: n.reduce((s, x) => s + x.lon, 0) / n.length }
    : null;
}

// about the whole line or about the old object: only on the route_master
const LINE_ONLY =
  /^(wikidata|wikipedia|website|url|source|note|fixme|description|start_date|check_date)(:|$)/;
const DIRECTION_ONLY = /^(type|route|from|to|via|roundtrip|distance|duration|public_transport:version)$/;

/** plan: the user's checked version of planSplit(): {out, back} with {wayIds, stops}, every asked member placed or listed in `removed`.
 *  An unusual member (planSplit's `ask`) is placed by listing it in that direction's `stops`; it is then written next to the member
 *  it followed before, as writeMembers() does. Roads keep their old roles.
 *  parents: every relation that contains this one. ends: {from, to}. Rule from the owner:
 *  no route_master -> the old relation becomes it and both directions are new; route_master exists -> the old relation keeps one direction (`keep`), one is new.
 *  Returns {ok, changes: [{action, ...element}], warn} or {ok: false, why}. */
export function buildSplit(relation, plan, { parents, ends, newId, keep = 'out', removed = [] }) {
  if (!parents) return { ok: false, why: 'load the parent relations first' };
  if (relation.tags.type !== 'route') return { ok: false, why: 'not a route' };
  if (!ends?.from || !ends?.to) return { ok: false, why: 'from and to are needed' };
  const masters = parents.filter((p) => p.tags?.type === 'route_master');
  if (masters.length > 1)
    return { ok: false, why: 'in more than one route_master: ask which', masters: masters.map((m) => m.id) };
  if (![plan.out, plan.back].every((d) => d.wayIds.length))
    return { ok: false, why: 'a direction has no roads' };
  const read = plan.read || readMembers(relation.members);
  const unusual = new Set(read.others.map((o) => key(o.member)));
  const members = (d, ways) => {
    const placed = new Set(d.stops.map(key));
    return writeMembers(
      { ways, others: read.others.filter((o) => placed.has(key(o.member))) },
      { stops: d.stops.filter((m) => !unusual.has(key(m))), wayIds: d.wayIds },
    );
  };
  // owner's decision: roles are kept, forward and backward too. A road listed twice with two roles gives
  // the outward direction its first role(s) and the return direction the rest.
  const left = [...read.ways];
  for (const ref of plan.out.wayIds) {
    const i = left.findIndex((m) => m.ref === ref);
    if (i >= 0 && left.some((m, j) => j !== i && m.ref === ref)) left.splice(i, 1);
  }
  const lists = { out: members(plan.out, read.ways), back: members(plan.back, left) };
  const lost = lostMembers(relation.members, [...lists.out, ...lists.back], removed);
  if (lost.length) return { ok: false, why: 'some members have no direction yet', lost };

  const { from, to } = ends;
  const all = Object.entries(relation.tags);
  const shared = Object.fromEntries(
    all.filter(([k]) => !DIRECTION_ONLY.test(k) && !LINE_ONLY.test(k) && k !== 'name'),
  );
  const viaOut = relation.tags.via;
  const tagsFor = (side) => {
    const t = side === 'out' ? { from, to } : { from: to, to: from };
    return {
      ...shared,
      type: 'route',
      route: relation.tags.route,
      'public_transport:version': '2',
      ...t,
      ...(viaOut && {
        via:
          side === 'out'
            ? viaOut
            : viaOut
                .split(';')
                .map((x) => x.trim())
                .reverse()
                .join(';'),
      }),
      name: suggestName({ ref: relation.tags.ref, ...t }),
    };
  };
  const fresh = (side) => ({
    action: 'create',
    type: 'relation',
    id: newId(),
    members: lists[side],
    tags: tagsFor(side),
  });
  const child = (id) => ({ type: 'relation', ref: id, role: '' });
  const warn = [];
  const changes = [];
  if (!masters.length) {
    const [o, b] = [fresh('out'), fresh('back')];
    const tags = Object.fromEntries(all.filter(([k]) => !DIRECTION_ONLY.test(k)));
    changes.push(o, b, {
      ...relation,
      action: 'modify',
      members: [child(o.id), child(b.id)],
      tags: { ...tags, type: 'route_master', route_master: relation.tags.route },
    });
    if (parents.length)
      warn.push('other relations contain this route: ' + parents.map((p) => p.id).join(', '));
  } else {
    const [master] = masters;
    const other = keep === 'out' ? 'back' : 'out';
    const n = fresh(other);
    // the kept relation holds on to its own extra tags
    const extra = Object.fromEntries(all.filter(([k]) => LINE_ONLY.test(k)));
    const i = master.members.findIndex((m) => m.type === 'relation' && m.ref === relation.id);
    if (master.members.some((m) => m.type === 'relation' && m.ref !== relation.id))
      warn.push('the route_master already has other routes: check that this direction is not there yet');
    changes.push(
      n,
      { ...relation, action: 'modify', members: lists[keep], tags: { ...extra, ...tagsFor(keep) } },
      { ...master, action: 'modify', members: master.members.toSpliced(i + 1, 0, child(n.id)) },
    );
  }
  if (!relation.tags.ref) warn.push('no ref: a route_master should have one');
  return { ok: true, changes, warn };
}

/** Which suggested end is A (where `from` is). ends: [p, q] as {lat, lon}; places: [{name, lat, lon}] of the route's stops, in member order.
 *  A stop named like `from` (or like `to`, for B) decides; else the first stop; else the order stays. Returns [a, b]. */
export function orientEnds(ends, { from, to } = {}, places = []) {
  const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const like = (name, want) => {
    const [n, w] = [norm(name), norm(want)];
    return !!n && !!w && (n.includes(w) || w.includes(n));
  };
  const d = (p, x) => hav(at(p), at(x));
  const nearer = (p) => (d(p, ends[0]) <= d(p, ends[1]) ? 0 : 1);
  const f = places.find((p) => like(p.name, from));
  // from = to (common in Jogja and Solo for a relation that goes out and back): only `from` says something
  const t = norm(from) === norm(to) ? null : places.find((p) => like(p.name, to));
  let i = null;
  if (f && t && nearer(f) !== nearer(t)) i = nearer(f);
  else if (f && !t) i = nearer(f);
  else if (t && !f) i = 1 - nearer(t);
  else if (places.length) i = nearer(places[0]);
  return i === 1 ? [ends[1], ends[0]] : [ends[0], ends[1]];
}
