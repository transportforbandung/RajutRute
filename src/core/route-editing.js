// ROUTE EDITING: automatic order, tapping roads, splitting roads. Pure functions, no map or network code.

// ===== 1. Automatic order =====
// Reorder itinerary ways keeping how often each is listed. A* over (place,last way,remaining copies).
export const hav = (a, b) => {
  const r = Math.PI / 180,
    k = Math.cos(((a[0] + b[0]) / 2) * r);
  return Math.hypot(a[0] - b[0], (a[1] - b[1]) * k) * 111320;
};
/** 1 = one-way in node order, -1 = against it, 0 = both ways. Bus exceptions win over the general tag. */
export const oneway = (t) => {
  const o = t?.['oneway:bus'] ?? t?.['oneway:psv'] ?? t?.['bus:oneway'] ?? t?.oneway;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'yes' || o === '1' || o === 'true') return 1;
  if (o === 'no') return 0;
  return ['roundabout', 'circular'].includes(t?.junction) || t?.highway === 'motorway' ? 1 : 0;
};
const closed = (w) => w.nodes[0] === w.nodes.at(-1);
// members: list of way ids (any order, repeats kept). ways: Map id->{nodes,tags}; pos: Map node->[lat,lon]
export function reorder(
  members,
  ways,
  pos,
  {
    start,
    end,
    maxIter = 300000,
    extra = 2,
    rail = false,
    maxTurn = rail ? Math.PI / 3 : Infinity,
    turnBackAt = new Set(),
  } = {},
) {
  const cnt = new Map();
  for (const m of members) cnt.set(m, (cnt.get(m) || 0) + 1);
  const ids = [...cnt.keys()],
    ix = new Map(ids.map((d, i) => [d, i]));
  // junction nodes: ends of all ways; closed ways split where others touch
  const ends = new Set();
  for (const d of ids) {
    const n = ways.get(d).nodes;
    if (n[0] !== n.at(-1)) {
      ends.add(n[0]);
      ends.add(n.at(-1));
    }
  }
  const arcs = new Map();
  const add = (u, a) => {
    (arcs.get(u) || arcs.set(u, []).get(u)).push(a);
  };
  const len = (n) => {
    let s = 0;
    for (let i = 1; i < n.length; i++) s += hav(pos.get(n[i - 1]), pos.get(n[i]));
    return s;
  };
  const L = ids.map((d) => len(ways.get(d).nodes));
  for (const d of ids) {
    const w = ways.get(d),
      n = w.nodes,
      o = rail ? 0 : oneway(w.tags),
      i = ix.get(d);
    if (n[0] === n.at(-1)) {
      const c = n.slice(0, -1),
        N = c.length,
        t = c.map((x, k) => k).filter((k) => ends.has(c[k]));
      for (const a of t)
        for (const b of t) {
          if (a === b && t.length > 1) continue;
          for (const dir of o ? [o] : [1, -1]) {
            const p = [c[a]];
            let k = a;
            do {
              k = (k + dir + N) % N;
              p.push(c[k]);
            } while (k !== b);
            add(c[a], { i, to: c[b], p, len: len(p) });
          }
        }
    } else {
      if (o >= 0) add(n[0], { i, to: n.at(-1), p: n, len: L[i], d: 1 });
      if (o <= 0) add(n.at(-1), { i, to: n[0], p: [...n].reverse(), len: L[i], d: -1 });
    }
  }
  const brg = (a, b) => {
    a = pos.get(a);
    b = pos.get(b);
    return Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]);
  };
  const turn = (p, q) => {
    let x = Math.abs(brg(p.at(-2), p.at(-1)) - brg(q[0], q[1]));
    if (x > Math.PI) x = 2 * Math.PI - x;
    return x;
  };
  const total = ids.reduce((s, d, i) => s + cnt.get(d), 0);
  const h0 = ids.reduce(
    (s, d) => s + (ways.get(d).nodes[0] === ways.get(d).nodes.at(-1) ? 0 : L[ix.get(d)] * cnt.get(d)),
    0,
  );
  const heap = [];
  const push = (x) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const r = heap[0],
      x = heap.pop();
    if (heap.length) {
      heap[0] = x;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++;
        if (heap[i].f <= heap[c].f) break;
        [heap[i], heap[c]] = [heap[c], heap[i]];
        i = c;
      }
    }
    return r;
  };
  const starts = start != null ? [start] : [...arcs.keys()];
  for (const s of starts)
    push({
      g: 0,
      f: h0,
      u: s,
      rem: ids.map((d) => cnt.get(d)),
      left: total,
      h: h0,
      a: null,
      prev: null,
      x: 0,
    });
  const seen = new Map();
  let it = 0;
  while (heap.length && it++ < maxIter) {
    const s = pop();
    if (!s.left && (end == null || s.u === end)) {
      const path = [];
      for (let q = s; q.a; q = q.prev) path.push(q.a);
      path.reverse();
      return {
        ok: true,
        iter: it,
        extra: s.x,
        ways: path.map((a) => ids[a.i]),
        path: path.flatMap((a, k) => (k ? a.p.slice(1) : a.p)),
        arcs: path,
      };
    }
    const key = s.u + '|' + (s.a ? s.a.i + ',' + (s.a.d || 0) : '') + '|' + s.rem.join('');
    if (seen.has(key) && seen.get(key) <= s.g) continue;
    seen.set(key, s.g);
    for (const a of arcs.get(s.u) || []) {
      const used = s.rem[a.i] <= 0;
      if (used && s.x >= extra) continue;
      const t = s.a ? turn(s.a.p, a.p) : 0;
      const uturn = s.a && s.a.i === a.i;
      if (t > maxTurn && !(uturn && turnBackAt.has(s.u))) continue; // trains cannot take a sharp turn at a switch
      const g = s.g + a.len * (used ? 4 : 1) + (used ? 200 : 0) + t * t * 4 + (uturn ? 400 : 0);
      const rem = used ? s.rem : s.rem.slice();
      let h = s.h;
      if (!used) {
        rem[a.i]--;
        const n = ways.get(ids[a.i]).nodes;
        if (n[0] !== n.at(-1)) h -= L[a.i];
      }
      push({
        g,
        f: g + h,
        u: a.to,
        rem,
        left: s.left - (used ? 0 : 1),
        h,
        a,
        prev: s,
        x: s.x + (used ? 1 : 0),
      });
    }
  }
  return { ok: false, iter: it };
}
// order platforms along the walk; on roads used twice the kerb side picks the pass. Picks stop position per route.
export function orderStops(path, pos, facilities, left = true) {
  const P = path.map((n) => pos.get(n)),
    out = [];
  for (const f of facilities) {
    let best = null,
      acc = 0;
    const k = Math.cos((f.at[0] * Math.PI) / 180);
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1],
        b = P[i],
        vx = (b[1] - a[1]) * k,
        vy = b[0] - a[0],
        wx = (f.at[1] - a[1]) * k,
        wy = f.at[0] - a[0],
        q = vx * vx + vy * vy,
        t = q ? Math.max(0, Math.min(1, (vx * wx + vy * wy) / q)) : 0;
      const d = Math.hypot(wx - t * vx, wy - t * vy) * 111320,
        onLeft = vx * wy - vy * wx > 0,
        c = d + (onLeft === left ? 0 : 25);
      if (!best || c < best.c - 1e-6) best = { c, d, at: acc + t * Math.sqrt(q) * 111320, i };
      acc += Math.sqrt(q) * 111320;
    }
    // stop position: must be a node on this route, nearest to the platform *along the chosen pass*
    let sp = null,
      m = 0,
      ac = 0;
    const on = new Map();
    for (let i = 0; i < P.length; i++) {
      if (i) ac += hav(P[i - 1], P[i]);
      for (const s of f.stops || [])
        if (path[i] === s) {
          const d = Math.abs(ac - best.at);
          if (!on.has(s) || on.get(s) > d) on.set(s, d);
        }
    }
    for (const [s, d] of on)
      if (sp == null || d < m) {
        sp = s;
        m = d;
      }
    out.push({ ...f, at_m: best.at, stop: sp });
  }
  return out.sort((a, b) => a.at_m - b.at_m);
}

// ===== 2. Tapping a road or track =====
// What tapping a road or track does. Normally a plain on/off toggle, like Relatify.
// It only asks when an open point of the route (start, end or gap) can really continue onto a road that is already used.
const first = (p) => (p.reversed ? p.way.nodes.at(-1) : p.way.nodes[0]),
  last = (p) => (p.reversed ? p.way.nodes[0] : p.way.nodes.at(-1));
const touches = (a, b) =>
  last(a) === first(b) ||
  (closed(a.way) && a.way.nodes.includes(first(b))) ||
  (closed(b.way) && b.way.nodes.includes(last(a)));
/** Open points: where each connected piece begins and ends. A finished round trip has none. */
export function openPoints(route) {
  const pieces = [];
  route.forEach((p, i) => {
    const q = pieces.at(-1);
    q && touches(route[i - 1], p) ? q.push(i) : pieces.push([i]);
  });
  const out = [];
  pieces.forEach((q, n) => {
    const a = route[q[0]],
      b = route[q.at(-1)];
    if (pieces.length === 1 && route.length > 1 && first(a) === last(b)) return;
    out.push(
      { kind: n ? 'gap' : 'start', side: 'before', node: first(a), pass: q[0] },
      { kind: n < pieces.length - 1 ? 'gap' : 'end', side: 'after', node: last(b), pass: q.at(-1) },
    );
  });
  return out;
}
/** route: [{way:{id,nodes,tags},reversed}]; opts.rail ignores one-way; opts.canTurnBack(node) e.g. turning circle or train station */
export function tapWay(way, route, { rail = false, canTurnBack = () => false } = {}) {
  const used = route.map((p, i) => (p.way.id === way.id ? i : -1)).filter((i) => i >= 0);
  if (!used.length) return { action: 'add' };
  const o = rail ? 0 : oneway(way.tags),
    A = way.nodes[0],
    Z = way.nodes.at(-1),
    again = [];
  for (const p of openPoints(route)) {
    if (route[p.pass].way.id === way.id && !canTurnBack(p.node)) continue; // the road that forms the open point: just remove it
    for (const [from, to, rev] of [
      [A, Z, false],
      [Z, A, true],
    ]) {
      if ((o === 1 && rev) || (o === -1 && !rev) || closed(way)) continue;
      if ((p.side === 'after' ? from : to) !== p.node) continue;
      const insert = p.side === 'after' ? p.pass + 1 : p.pass,
        same = again.find((x) => x.insert === insert && x.reversed === rev);
      if (same) same.closesGap = true;
      else again.push({ at: p.kind, node: p.node, insert, reversed: rev, closesGap: false });
    }
  }
  if (again.length) return { action: 'ask', passes: used, useAgain: again };
  return used.length > 1 ? { action: 'ask-which', passes: used } : { action: 'remove', passes: used };
}

// ===== 3. Splitting =====
// Split mode: which points can be tapped, and what a split does to every relation that uses the road.
/** Points to show for the given roads. useCount: node -> number of different roads/tracks through it. */
export function splitPoints(ways, nodes, useCount) {
  const out = new Map();
  for (const w of ways) {
    const loop = closed(w),
      ns = loop ? w.nodes.slice(0, -1) : w.nodes.slice(1, -1);
    for (const n of ns) {
      if (ns.filter((x) => x === n).length > 1) continue;
      const stop = nodes.get(n)?.tags?.public_transport === 'stop_position',
        junction = (useCount.get(n) || 1) > 1;
      if (stop || junction) {
        const p = out.get(n) || { node: n, kind: stop ? 'stop_position' : 'junction', ways: [], loops: [] };
        p.ways.push(w.id);
        if (loop) p.loops.push(w.id);
        out.set(n, p);
      }
    }
  }
  return [...out.values()];
} // more than one way = ask which road; a way in loops needs two points: splitLoop
const meets = (w, n) => w && (closed(w) ? w.nodes.includes(n) : w.nodes[0] === n || w.nodes.at(-1) === n);
// travel direction of each use of the road, read from its neighbours in the member list: 1, -1 or 0 (unknown)
function directions(ms, uses, way, get) {
  const A = way.nodes[0],
    Z = way.nodes.at(-1),
    dir = new Map();
  const nb = (i, s) => {
    const m = ms[i + s];
    return m?.type === 'way' ? m : null;
  };
  for (const i of uses) {
    const p = nb(i, -1),
      q = nb(i, 1),
      P = p && p.ref !== way.id ? get(p.ref) : null,
      Q = q && q.ref !== way.id ? get(q.ref) : null;
    const pa = meets(P, A),
      pz = meets(P, Z),
      qa = meets(Q, A),
      qz = meets(Q, Z),
      f = +(pa && !pz) + +(qz && !qa),
      r = +(pz && !pa) + +(qa && !qz);
    dir.set(i, f > r ? 1 : r > f ? -1 : 0);
  }
  for (let k = 0; k < uses.length; k++)
    for (const i of uses)
      if (!dir.get(i))
        for (const s of [-1, 1]) if (nb(i, s)?.ref === way.id && dir.get(i + s)) dir.set(i, -dir.get(i + s));
  return dir;
}
/** A split via way of a turn restriction: its pieces must run from -> via -> to, whichever way the road is drawn.
 *  1 = [one, two], -1 = [two, one]. The piece touching a 'to' way goes last; else the piece touching a 'from' way goes first. */
function viaOrder(r, wayId, one, two, getWay) {
  const ends = (role) =>
    new Set(
      r.members
        .filter((m) => m.type === 'way' && m.role === role && m.ref !== wayId)
        .flatMap((m) => {
          const w = getWay(m.ref);
          return w ? [w.nodes[0], w.nodes.at(-1)] : [];
        }),
    );
  const touches = (p, s) => s.has(p.nodes[0]) || s.has(p.nodes.at(-1));
  const to = ends('to');
  if (touches(two, to) && !touches(one, to)) return 1;
  if (touches(one, to) && !touches(two, to)) return -1;
  const from = ends('from');
  if (touches(one, from) && !touches(two, from)) return 1;
  if (touches(two, from) && !touches(one, from)) return -1;
  return 1;
}

/** getWay(id) must give nodes of neighbouring members. length(nodes) in metres. Returns pieces + updated relations, or why not. */
export function splitWay(way, node, relations, getWay, length, newId) {
  const at = way.nodes.indexOf(node);
  if (closed(way)) return { ok: false, why: 'a roundabout needs two points: use splitLoop' };
  if (at <= 0 || at === way.nodes.length - 1) return { ok: false, why: 'already the end of this road' };
  const a = way.nodes.slice(0, at + 1),
    b = way.nodes.slice(at),
    keepA = length(a) >= length(b); // longer piece keeps the id and history
  const one = { id: keepA ? way.id : newId, nodes: a, tags: { ...way.tags } },
    two = { id: keepA ? newId : way.id, nodes: b, tags: { ...way.tags } },
    changed = [],
    unsure = [];
  for (const r of relations) {
    const uses = r.members
      .map((m, i) => (m.type === 'way' && m.ref === way.id ? i : -1))
      .filter((i) => i >= 0);
    if (!uses.length) continue;
    const turn = /^restriction/.test(r.tags?.type || ''),
      ms = [];
    let bad = null;
    const dir = turn ? null : directions(r.members, uses, way, getWay);
    r.members.forEach((m, i) => {
      if (!uses.includes(i)) return ms.push(m);
      if (turn && m.role !== 'via') {
        const via = r.members.filter((x) => x.role === 'via'),
          pts = via.flatMap((v) => {
            if (v.type === 'node') return [v.ref];
            const w = getWay(v.ref);
            return w ? [w.nodes[0], w.nodes.at(-1)] : [];
          });
        const t = [one, two].filter((p) => pts.includes(p.nodes[0]) || pts.includes(p.nodes.at(-1)));
        if (t.length !== 1) {
          bad = 'turn restriction ' + r.id + ' is unclear';
          return;
        }
        return ms.push({ ...m, ref: t[0].id });
      }
      const d = turn ? viaOrder(r, way.id, one, two, getWay) : dir.get(i);
      if (!d && ['route', 'route_master'].includes(r.tags?.type)) unsure.push(r.id);
      for (const p of d === -1 ? [two, one] : [one, two]) ms.push({ ...m, ref: p.id });
    });
    if (bad) return { ok: false, why: bad };
    if (ms.length !== r.members.length || ms.some((m, i) => m !== r.members[i] && m.ref !== r.members[i].ref))
      changed.push({ ...r, members: ms });
  }
  return { ok: true, pieces: [one, two], relations: changed, unsure: [...new Set(unsure)] };
}

/** Roundabout or loop: split at two tapped points, plus wherever other routes enter or leave it, so each route keeps exactly the part it drives. newId() gives ids. */
export function splitLoop(way, n1, n2, relations, getWay, length, newId) {
  if (!closed(way)) return { ok: false, why: 'not a loop' };
  const ring = way.nodes.slice(0, -1),
    N = ring.length;
  if (n1 === n2 || !ring.includes(n1) || !ring.includes(n2))
    return { ok: false, why: 'choose two different points on the loop' };
  const one = oneway(way.tags),
    uses = (r) =>
      r.members.map((m, i) => (m.type === 'way' && m.ref === way.id ? i : -1)).filter((i) => i >= 0);
  const near = (r, i, s) => {
    const m = r.members[i + s];
    if (m?.type !== 'way' || m.ref === way.id) return null;
    const w = getWay(m.ref);
    if (!w) return null;
    return (closed(w) ? w.nodes : [w.nodes[0], w.nodes.at(-1)]).find((n) => ring.includes(n)) ?? null;
  };
  const isRoute = (r) => r.tags?.type === 'route',
    isTurn = (r) => /^restriction/.test(r.tags?.type || ''),
    cut = new Set([n1, n2]);
  for (const r of relations) {
    if (isRoute(r))
      for (const i of uses(r))
        for (const s of [-1, 1]) {
          const n = near(r, i, s);
          if (n != null) cut.add(n);
        }
    if (isTurn(r) && uses(r).length)
      for (const m of r.members)
        if (m.role === 'via' && m.type === 'node' && ring.includes(m.ref)) cut.add(m.ref);
  }
  const c = ring.map((n, i) => i).filter((i) => cut.has(ring[i]));
  const pieces = c.map((a, j) => {
    const b = c[(j + 1) % c.length],
      n = [ring[a]];
    for (let i = a; i !== b;) {
      i = (i + 1) % N;
      n.push(ring[i]);
    }
    return { nodes: n, tags: { ...way.tags } };
  });
  const L = pieces.map((p) => length(p.nodes)),
    keep = L.indexOf(Math.max(...L));
  pieces.forEach((p, i) => (p.id = i === keep ? way.id : newId()));
  // pieces driven from a to b; a===b means all the way round
  const run = (a, b, d) => {
    const out = [],
      M = pieces.length;
    let j = pieces.findIndex((p) => (d > 0 ? p.nodes[0] : p.nodes.at(-1)) === a);
    for (let k = 0; k < M; k++) {
      const p = pieces[j];
      out.push(p);
      if ((d > 0 ? p.nodes.at(-1) : p.nodes[0]) === b) break;
      j = (j + d + M) % M;
    }
    return out;
  };
  const len = (x) => x.reduce((s, p) => s + L[pieces.indexOf(p)], 0),
    changed = [],
    unsure = [];
  for (const r of relations) {
    const u = uses(r);
    if (!u.length) continue;
    const ms = [];
    let bad = null;
    r.members.forEach((m, i) => {
      if (!u.includes(i)) return ms.push(m);
      let use = pieces;
      if (isTurn(r)) {
        const via = r.members.find((x) => x.role === 'via' && x.type === 'node')?.ref,
          t = m.role === 'from' ? (one >= 0 ? 'end' : 'start') : one >= 0 ? 'start' : 'end';
        use = pieces.filter((p) => (t === 'end' ? p.nodes.at(-1) : p.nodes[0]) === via);
        if (m.role === 'via' || !one || use.length !== 1) {
          bad = 'turn restriction ' + r.id + ' is unclear';
          return;
        }
      } else if (isRoute(r)) {
        const a = near(r, i, -1),
          b = near(r, i, 1),
          E = a ?? b ?? n1,
          X = b ?? a ?? n1;
        if (a == null || b == null) unsure.push(r.id);
        if (one) use = run(E, X, one);
        else {
          const f = run(E, X, 1),
            g = run(E, X, -1);
          use = len(f) <= len(g) ? f : g;
          if (E !== X) unsure.push(r.id);
        }
      }
      for (const p of use) ms.push({ ...m, ref: p.id });
    });
    if (bad) return { ok: false, why: bad };
    changed.push({ ...r, members: ms });
  }
  return { ok: true, pieces, relations: changed, unsure: [...new Set(unsure)], extraPoints: cut.size - 2 };
}
