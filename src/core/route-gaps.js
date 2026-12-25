// BROKEN ROUTES: when reorder() fails because roads are missing, put what is there into as few connected pieces as possible and list the gaps.
// Only the order changes. No road is added, removed or guessed.
import { hav, oneway } from './route-editing.js';

/** members: road ids (repeats kept), ways: Map id -> {nodes, tags}, pos: Map node -> [lat, lon], start: [lat, lon] of the first stop, if known.
 *  Returns {pieces: [[{id, reversed}]], gaps: [{after, from, to, metres}], ways}. gap `after` = index in `ways` of the last road before the gap. */
export function orderWithGaps(members, ways, pos, { start, rail = false } = {}) {
  const isRing = (w) => w.nodes[0] === w.nodes.at(-1);
  const uniq = [...new Set(members)];
  // a roundabout counts as one junction: every point on it belongs together
  const up = new Map();
  const find = (n) => {
    while (up.has(n)) n = up.get(n);
    return n;
  };
  for (const id of uniq) {
    const w = ways.get(id);
    if (isRing(w))
      for (const n of w.nodes) {
        const [a, b] = [find(w.nodes[0]), find(n)];
        if (a !== b) up.set(b, a);
      }
  }
  const rings = members.filter((id) => isRing(ways.get(id)));
  const arcs = members
    .filter((id) => !isRing(ways.get(id)))
    .map((id) => {
      const w = ways.get(id);
      const o = rail ? 0 : oneway(w.tags);
      return { id, w, fixed: o !== 0, reversed: o < 0 };
    });
  const tail = (a) => find(a.reversed ? a.w.nodes.at(-1) : a.w.nodes[0]);
  const head = (a) => find(a.reversed ? a.w.nodes[0] : a.w.nodes.at(-1));
  const at = new Map();
  for (const a of arcs)
    for (const n of new Set([tail(a), head(a)])) (at.get(n) || at.set(n, []).get(n)).push(a);

  // 1. Choose the direction of two-way roads so that as few pieces as possible are needed
  const diff = (n) => at.get(n).reduce((s, a) => s + (tail(a) === n) - (head(a) === n), 0);
  for (let again = true; again;) {
    again = false;
    for (const u of at.keys()) {
      const du = diff(u);
      if (du < 1) continue;
      const via = new Map([[u, null]]);
      const queue = [u];
      let hit = null;
      for (const n of queue) {
        const dn = n === u ? 0 : diff(n);
        if (dn < 0 && (du > 1 || dn < -1)) {
          hit = n;
          break;
        }
        for (const a of at.get(n))
          if (!a.fixed && tail(a) === n && !via.has(head(a))) {
            via.set(head(a), a);
            queue.push(head(a));
          }
      }
      if (hit === null) continue;
      for (let n = hit; via.get(n);) {
        const a = via.get(n);
        n = tail(a);
        a.reversed = !a.reversed;
      }
      again = true;
    }
  }

  // 2. Walk: go straight on where possible, then splice leftover loops in
  const left = new Set(arcs);
  const angle = (p, q) => {
    const [a, b] = [pos.get(p), pos.get(q)];
    return Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]);
  };
  const seq = (a) => (a.reversed ? [...a.w.nodes].reverse() : a.w.nodes);
  const turn = (a, b) => {
    if (a.id === b.id) return 10;
    const [p, q] = [seq(a), seq(b)];
    const t = Math.abs(angle(p.at(-2), p.at(-1)) - angle(q[0], q[1]));
    return t > Math.PI ? 2 * Math.PI - t : t;
  };
  const walk = (n, before) => {
    const out = [];
    for (let last = before; ;) {
      const next = at.get(n).filter((a) => left.has(a) && tail(a) === n);
      if (!next.length) return out;
      if (last) next.sort((a, b) => turn(last, a) - turn(last, b));
      last = next[0];
      left.delete(last);
      out.push(last);
      n = head(last);
    }
  };
  const pieces = [];
  for (const n of at.keys()) for (let k = diff(n); k > 0; k--) pieces.push(walk(n));
  for (let again = true; again;) {
    again = false;
    for (const p of pieces)
      for (let i = 0; i <= p.length; i++) {
        const n = i < p.length ? tail(p[i]) : head(p[i - 1]);
        const loop = walk(n, p[i - 1]);
        if (loop.length) {
          p.splice(i, 0, ...loop);
          again = true;
        }
      }
    if (!again && left.size) {
      const first = arcs.find((a) => left.has(a));
      pieces.push(walk(tail(first), null));
      again = true;
    }
  }

  // 3. Put roundabouts back where a piece enters and leaves them
  const solo = [];
  for (const id of rings) {
    const on = new Set(ways.get(id).nodes);
    let done = false;
    for (const p of pieces) {
      const i = p.findIndex(
        (a, j) => j && p[j - 1].w && a.w && on.has(seq(p[j - 1]).at(-1)) && on.has(seq(a)[0]),
      );
      const ring = { id, w: null, reversed: false, ring: ways.get(id) };
      if (i > 0) p.splice(i, 0, ring);
      else if (p.at(-1).w && on.has(seq(p.at(-1)).at(-1))) p.push(ring);
      else if (p[0].w && on.has(seq(p[0])[0])) p.unshift(ring);
      else continue;
      done = true;
      break;
    }
    if (!done) solo.push([{ id, w: null, reversed: false, ring: ways.get(id) }]);
  }
  pieces.push(...solo);

  // 4. Order the pieces: begin near the first stop, then always the nearest next piece
  const nodesOf = (x) => (x.w ? seq(x) : x.ring.nodes);
  const from = (p) => nodesOf(p[0])[0];
  const to = (p) => nodesOf(p.at(-1)).at(-1);
  const rest = [...pieces];
  const sorted = [];
  let here = start || (members.length ? pos.get(ways.get(members[0]).nodes[0]) : null);
  while (rest.length) {
    rest.sort((a, b) => hav(here, pos.get(from(a))) - hav(here, pos.get(from(b))));
    sorted.push(rest.shift());
    here = pos.get(to(sorted.at(-1)));
  }
  const gaps = [];
  let count = 0;
  sorted.forEach((p, i) => {
    count += p.length;
    if (!sorted[i + 1]) return;
    const [a, b] = [to(p), from(sorted[i + 1])];
    gaps.push({ after: count - 1, from: a, to: b, metres: Math.round(hav(pos.get(a), pos.get(b))) });
  });
  return {
    pieces: sorted.map((p) => p.map(({ id, reversed }) => ({ id, reversed }))),
    gaps,
    ways: sorted.flat().map((a) => a.id),
  };
}
