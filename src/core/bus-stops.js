// BUS STOPS: platform and stop position pairing, missing parts, stop areas. Nothing is applied until the user accepts it.

// ===== 1. Pairing =====
// Pairs each bus platform with every stop position it could use.
// 1) stop_area; without one: 2) same name nearby, plus 3) unnamed ones very near.  Which one a route uses is decided later.
export const PAIRING = { nameRadius: 100, unnamedRadius: 30, similar: 0.85 };
const ABBR = {
  jl: 'jalan',
  jln: 'jalan',
  st: 'stasiun',
  sta: 'stasiun',
  rs: 'rumah sakit',
  smpn: 'smp negeri',
  sman: 'sma negeri',
  sdn: 'sd negeri',
  univ: 'universitas',
  tmn: 'taman',
  gd: 'gedung',
};
const DROP = new Set(['halte', 'shelter', 'bus', 'stop', 'pemberhentian', 'tpb']); // words that don't identify a place
const SIDE = new Set(['utara', 'selatan', 'timur', 'barat', 'north', 'south', 'east', 'west']); // words that tell twins apart
// "Cikoko Arah Timur", "Cikoko Menuju Kampung Melayu": what follows is the direction, one mark, not part of the place name
const TOWARD = new Set(['arah', 'menuju']);
const metres = (a, b) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111320;
export function parseName(t = {}) {
  const raw = (t.name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const base = [],
    mark = new Set(),
    toward = [];
  let dir = false;
  for (const w0 of raw.split(/\s+/).filter(Boolean))
    for (const w of (ABBR[w0] || w0).split(' ')) {
      if (DROP.has(w)) continue;
      if (TOWARD.has(w) && base.length && !dir) {
        dir = true;
        continue;
      }
      if (dir) toward.push(/^\d+$/.test(w) ? String(+w) : w);
      else if (/^\d+$/.test(w)) mark.add(String(+w));
      else if (/^[a-h]$/.test(w) || SIDE.has(w)) mark.add(w);
      else base.push(w);
    }
  if (toward.length) mark.add(toward.join(' ')); // "arah timur" gives the same mark as "timur"
  if (t.local_ref)
    for (const r of t.local_ref.toLowerCase().split(';'))
      mark.add(/^\d+$/.test(r.trim()) ? String(+r) : r.trim());
  return { base: base.sort().join(' '), mark, named: !!raw.trim() };
}
function ratio(a, b) {
  if (a === b) return 1;
  const p = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    let d = p[0];
    p[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = p[j];
      p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] !== b[j - 1]));
      d = t;
    }
  }
  return 1 - p[b.length] / Math.max(a.length, b.length);
}
// 'same' | 'open' (no number/side given, fits every twin) | 'twin' (same place, other number/side) | 'other'
export function compare(s, p) {
  if (!s.named) return 'open';
  if (ratio(s.base, p.base) < PAIRING.similar) return 'other';
  if (!s.mark.size) return 'open';
  if (!p.mark.size) return 'open';
  return [...s.mark].some((x) => p.mark.has(x)) ? 'same' : 'twin';
}
const isBus = (t) =>
  t.bus === 'yes' ||
  t.share_taxi === 'yes' ||
  t.minibus === 'yes' ||
  (!['train', 'tram', 'subway', 'light_rail', 'monorail', 'ferry'].some((k) => t[k] === 'yes') && !t.railway);
/** platforms/stops: [{type,id,lat,lon,tags}], areas: [{id,members:[{type,ref}]}] -> Map platformKey -> [{stop,via,match,auto}] */
export function pairStops(platforms, stops, areas) {
  const key = (e) => e.type + '/' + (e.id ?? e.ref);
  stops = stops.filter((s) => isBus(s.tags || {}));
  const N = new Map([...platforms, ...stops].map((e) => [key(e), parseName(e.tags)])),
    pk = new Set(platforms.map(key)),
    sk = new Map(stops.map((s) => [key(s), s]));
  const of = new Map(),
    claimed = new Set();
  for (const a of areas) {
    const ks = a.members.map(key),
      P = ks.filter((k) => pk.has(k)),
      S = ks.filter((k) => sk.has(k));
    if (!P.length) continue;
    for (const s of S) {
      claimed.add(s);
      const c = P.map((p) => compare(N.get(s), N.get(p))),
        bound = c.includes('same'),
        // a stop_area can hold two halte: a stop position named for one of them is not offered to the other
        fits = c.some((x) => x !== 'other');
      P.forEach((p, i) => {
        if (bound && c[i] !== 'same') return; // "Halte X 2" belongs to platform 2 only
        if (fits && c[i] === 'other') return; // "Toko Mas ABC" is not a stop position of "Dalem Kaum"
        const list = of.get(p) || of.set(p, new Map()).get(p);
        if (!list.has(s))
          list.set(s, {
            stop: sk.get(s),
            via: 'stop_area',
            match: c[i],
            auto: c[i] === 'same' || c[i] === 'open',
          });
      });
    }
  }
  const out = new Map();
  for (const p of platforms) {
    const k = key(p);
    let l = [...(of.get(k)?.values() || [])];
    // the stop_area gave nothing that fits by name (only twins or others): search nearby by name as well, so
    // "Cawang Sentral 1" still finds its own stop position mapped outside the stop_area
    if (!l.some((x) => x.auto)) {
      const own = stops
        .filter((s) => !claimed.has(key(s)) && N.get(key(s)).named && N.get(k).named && metres(p, s) <= PAIRING.nameRadius)
        .filter((s) => ['same', 'open'].includes(compare(N.get(key(s)), N.get(k))));
      if (l.length) l = [...own.map((s) => ({ stop: s, via: 'name', match: compare(N.get(key(s)), N.get(k)), auto: true })), ...l];
    }
    if (!l.length) {
      const near = stops
        .filter((s) => !claimed.has(key(s)))
        .map((s) => ({ s, d: metres(p, s), c: compare(N.get(key(s)), N.get(k)) }));
      const named = (x) => N.get(key(x.s)).named,
        pn = N.get(k).named;
      l = near
        .filter((x) => named(x) && ['same', 'open'].includes(x.c) && x.d <= PAIRING.nameRadius)
        .map((x) => ({ stop: x.s, via: 'name', match: x.c, auto: true }));
      const hit = l.length > 0; // unnamed ones stay open to every platform close by, but a name match is picked first
      l.push(
        ...near
          .filter((x) => (!named(x) || !pn) && x.d <= PAIRING.unnamedRadius)
          .map((x) => ({ stop: x.s, via: 'nearby', match: 'open', auto: !hit })),
      );
    }
    const r = { same: 0, open: 1, twin: 2, other: 3 };
    out.set(
      k,
      l.sort((a, b) => r[a.match] - r[b.match] || metres(p, a.stop) - metres(p, b.stop)),
    );
  }
  return out;
}

// ===== 2. Issues and fixes =====
// Finds stop problems on one route and proposes a fix for each. Nothing is applied until the user accepts it.
export const FIXES = {
  searchOnRoad: 50,
  areaTwin: 100,
  nearRoad: 40,
  junctionGap: 8,
  reuseNode: 5,
  similarNear: 15,
  lane: 3.25,
  kerb: 1.5,
};
const R = 111320,
  rad = Math.PI / 180;
const plane = (o) => ({
  x: (p) => [(p.lon - o.lon) * Math.cos(o.lat * rad) * R, (p.lat - o.lat) * R],
  ll: ([x, y]) => ({ lat: o.lat + y / R, lon: o.lon + x / (Math.cos(o.lat * rad) * R) }),
});
const dist = (a, b) => Math.hypot(...plane(a).x(b));
const k = (e) => e.type + '/' + (e.id ?? e.ref);
const lanes = (t) =>
  +t.lanes ||
  ({ motorway: 3, trunk: 4, primary: 4, secondary: 2, tertiary: 2 }[t.highway] ??
    (t.highway === 'service' ? 1 : 2)) /
    (t.oneway === 'yes' && !t.lanes && /trunk|primary/.test(t.highway) ? 2 : 1);
export const halfWidth = (t) => (parseFloat(t.width) || lanes(t) * FIXES.lane) / 2;
/** Closest point of each pass to the platform. cost = distance, plus 25 m on the right-hand side (Indonesia drives on the left). */
function closestOnPasses(pl, passes, nodes, keep) {
  const out = [];
  passes.forEach((ps, pi) => {
    if (!keep(ps, pi)) return;
    let best = null;
    const ids = ps.way.nodes;
    for (let i = 1; i < ids.length; i++) {
      const a = pl.x(nodes.get(ids[i - 1])),
        b = pl.x(nodes.get(ids[i])),
        v = [b[0] - a[0], b[1] - a[1]],
        q = v[0] ** 2 + v[1] ** 2;
      if (!q) continue;
      const t = Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / q)),
        p = [a[0] + t * v[0], a[1] + t * v[1]],
        d = Math.hypot(...p);
      let left = v[0] * -a[1] - v[1] * -a[0] > 0;
      if (ps.reversed) left = !left;
      const c = d + (left ? 0 : 25);
      if (!best || c < best.c - 1e-6) best = { c, d, left, p, i, pi, ps, t, len: Math.sqrt(q) };
    }
    if (best) out.push(best);
  });
  return out.sort((a, b) => a.c - b.c);
}
/** Roads a new stop position could go on, best first: one entry per way within FIXES.nearRoad, { way, distance, left }.
 *  The first one is what placeStopPosition() picks when no way is given. */
export function stopRoads(platform, passes, nodes, { visit = null } = {}) {
  const seen = new Set();
  return closestOnPasses(plane(platform), passes, nodes, (ps, pi) => visit == null || pi === visit)
    .filter((b) => b.d <= FIXES.nearRoad && !seen.has(b.ps.way.id) && seen.add(b.ps.way.id))
    .map((b) => ({ way: b.ps.way.id, distance: b.d, left: b.left }));
}
/** passes: route in order [{way:{id,nodes,tags},reversed}] ; nodes: Map id->{id,lat,lon,tags}; useCount: node id -> number of ways using it.
 *  way: only this way id (the user's choice from stopRoads()); otherwise the closest road, preferring the left-hand side. */
export function placeStopPosition(platform, passes, nodes, useCount, { mode = 'bus', visit = null, way = null } = {}) {
  const pl = plane(platform);
  const [best] = closestOnPasses(pl, passes, nodes, (ps, pi) => (visit == null || pi === visit) && (way == null || ps.way.id === way));
  if (way != null && !best) return { ok: false, why: 'chosen road is not near' };
  if (!best || best.d > FIXES.nearRoad) return { ok: false, why: 'too far from the route' };
  const w = best.ps.way,
    warn = [];
  if (!best.left) warn.push('platform is on the right-hand side of the route');
  // move off junctions, way ends and tagged nodes (crossings, signals), along the way, staying inside this way
  const pts = w.nodes.map((n) => pl.x(nodes.get(n))),
    cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum.at(-1);
  let s = cum[best.i - 1] + best.t * best.len;
  const J = w.nodes
    .map((n, i) => i)
    .filter(
      (i) =>
        i === 0 ||
        i === pts.length - 1 ||
        (useCount.get(w.nodes[i]) || 1) > 1 ||
        Object.keys(nodes.get(w.nodes[i]).tags || {}).length,
    )
    .map((i) => cum[i]);
  const clear = (x) => J.every((j) => Math.abs(x - j) >= FIXES.junctionGap - 1e-6);
  if (!clear(s)) {
    const c = J.flatMap((j) => [j - FIXES.junctionGap, j + FIXES.junctionGap])
      .filter((x) => x > 0 && x < L && clear(x))
      .sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0];
    if (c == null) return { ok: false, why: 'road piece too short next to a junction' };
    s = c;
    warn.push('moved away from a junction or crossing');
  }
  // an existing plain node of this way within FIXES.reuseNode along the road: the closest one, still clear of junctions
  let near = -1;
  cum.forEach((c, i) => {
    if (Math.abs(c - s) > FIXES.reuseNode || J.includes(c) || !clear(c) || Object.keys(nodes.get(w.nodes[i]).tags || {}).length) return;
    if (near < 0 || Math.abs(c - s) < Math.abs(cum[near] - s)) near = i;
  });
  const tags = {
    public_transport: 'stop_position',
    [mode]: 'yes',
    ...(platform.tags?.name ? { name: platform.tags.name } : {}),
  };
  if (near >= 0)
    return {
      ok: true,
      action: 'tag-existing-node',
      node: w.nodes[near],
      tags,
      way: w.id,
      pass: best.pi,
      warn,
    };
  let i = cum.findIndex((c) => c > s);
  const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1]),
    p = [0, 1].map((z) => pts[i - 1][z] + f * (pts[i][z] - pts[i - 1][z]));
  return { ok: true, action: 'insert-node', ...pl.ll(p), index: i, tags, way: w.id, pass: best.pi, warn };
}
export function placePlatform(stop, passes, nodes, { mode = 'bus', visit = null } = {}) {
  const hits = passes
    .map((p, i) => ({ p, i, at: p.way.nodes.indexOf(stop.id) }))
    .filter((h) => h.at >= 0 && (visit == null || h.i === visit));
  if (!hits.length) return { ok: false, why: 'stop position is not on the route' };
  if (new Set(hits.map((h) => h.p.reversed)).size > 1)
    return { ok: false, why: 'road is used in both directions: ask which visit' };
  const { p, at, i } = hits[0],
    pl = plane(stop),
    n = p.way.nodes,
    a = pl.x(nodes.get(n[Math.max(0, at - 1)])),
    b = pl.x(nodes.get(n[Math.min(n.length - 1, at + 1)]));
  let v = [b[0] - a[0], b[1] - a[1]];
  if (p.reversed) v = [-v[0], -v[1]];
  const l = Math.hypot(...v),
    o = halfWidth(p.way.tags) + FIXES.kerb;
  return {
    ok: true,
    action: 'create-node',
    ...pl.ll([(-v[1] / l) * o, (v[0] / l) * o]),
    offset: o,
    pass: i,
    tags: {
      public_transport: 'platform',
      highway: 'bus_stop',
      [mode]: 'yes',
      ...(stop.tags?.name ? { name: stop.tags.name } : {}),
    },
    warn: ['position is estimated: check it before adding'],
  };
}
/** visits: route stops in order [{platform|null,stop|null,pass?}] */
const trainOnly = (t) =>
  (['train', 'tram', 'subway', 'light_rail', 'monorail'].some((x) => t[x] === 'yes') && t.bus !== 'yes') ||
  !!t.railway;
const isStopPos = (e, onRoad) =>
  e.type === 'node' &&
  !trainOnly(e.tags || {}) &&
  (e.tags?.public_transport === 'stop_position' || (onRoad && e.tags?.highway === 'bus_stop'));
/** Does this platform really have no stop position? 'found' | 'ask' | 'none'. Looks at everything loaded, plus this draft. */
export function searchStopPosition(platform, at, passes, nodes, { stops = [], platforms = [], areas = [] }) {
  const road = new Set(passes.flatMap((p) => p.way.nodes)),
    all = new Map(stops.map((x) => [x.id, x]));
  for (const id of road) {
    const n = nodes.get(id);
    if (n) all.set(id, n);
  }
  const cand = [...all.values()].filter((x) => k(x) !== k(platform) && isStopPos(x, road.has(x.id)));
  const others = platforms.some((x) => k(x) === k(platform)) ? platforms : [platform, ...platforms];
  const pairs = pairStops(others, cand, areas).get(k(platform)),
    hit = pairs.filter((x) => road.has(x.stop.id));
  const sure = hit.filter((x) => x.auto).map((x) => x.stop);
  if (sure.length) return { status: 'found', options: sure.map(k) };
  const near = cand.filter((x) => road.has(x.id) && dist(at || platform, x) <= FIXES.searchOnRoad);
  const maybe = [...new Set([...hit.map((x) => x.stop), ...near])].sort(
    (a, b) => dist(platform, a) - dist(platform, b),
  );
  if (maybe.length) return { status: 'ask', options: maybe.map(k) };
  return { status: 'none', elsewhere: pairs.map((x) => k(x.stop)) };
}
/** stop_area step that goes with a new or newly linked pair. member = key of the element, or 'new' */
export function areaStep(anchor, member, role, areas = [], platforms = []) {
  const mine = areas.filter((a) => a.members.some((x) => k(x) === k(anchor)));
  if (member !== 'new' && mine.some((a) => a.members.some((x) => k(x) === member))) return { action: 'none' };
  if (mine.length === 1) return { action: 'add-to-area', area: mine[0].id, add: [[member, role]] };
  if (mine.length > 1) return { action: 'ask-area', areas: mine.map((a) => a.id) };
  const me = [k(anchor), role === 'stop' ? 'platform' : 'stop'],
    n = parseName(anchor.tags);
  const twin = n.named
    ? areas.filter((a) =>
        platforms.some(
          (p) =>
            k(p) !== k(anchor) &&
            a.members.some((x) => k(x) === k(p)) &&
            dist(p, anchor) <= FIXES.areaTwin &&
            compare(parseName(p.tags), n) !== 'other' &&
            parseName(p.tags).named,
        ),
      )
    : [];
  if (twin.length)
    return { action: 'ask-area', areas: twin.map((a) => a.id), orCreate: true, add: [me, [member, role]] };
  return {
    action: 'create-area',
    members: [me, [member, role]],
    tags: {
      type: 'public_transport',
      public_transport: 'stop_area',
      ...(anchor.tags?.name ? { name: anchor.tags.name } : {}),
    },
  };
}
export function findIssues({
  visits,
  passes,
  nodes,
  useCount,
  areas = [],
  allStops = [],
  allPlatforms = [],
  mode = 'bus',
}) {
  const out = [],
    seen = new Set(),
    inArea = (e) => areas.filter((a) => a.members.some((x) => k(x) === k(e)));
  visits.forEach((v, i) => {
    const { platform: p, stop: s } = v,
      opt = { mode, visit: v.pass ?? null };
    if (p && s) {
      const key = k(p) + k(s);
      if (seen.has(key)) return;
      seen.add(key);
      const A = inArea(p),
        B = inArea(s);
      if (A.some((a) => B.includes(a))) return;
      const one = A.length + B.length === 1 ? A[0] || B[0] : null,
        both = A.length && B.length;
      out.push({
        type: 'pair_without_stop_area',
        level: 'info',
        visit: i,
        fix:
          both || A.length + B.length > 1
            ? { ok: false, why: 'already in different stop areas' }
            : one
              ? { ok: true, action: 'add-to-area', area: one.id, member: A.length ? k(s) : k(p) }
              : {
                  ok: true,
                  action: 'create-area',
                  members: [
                    [k(p), 'platform'],
                    [k(s), 'stop'],
                  ],
                  tags: {
                    type: 'public_transport',
                    public_transport: 'stop_area',
                    ...(p.tags?.name ? { name: p.tags.name } : {}),
                  },
                },
      });
    } else if (p) {
      const fix = placeStopPosition(p, passes, nodes, useCount, opt),
        at = fix.ok ? (fix.node ? nodes.get(fix.node) : fix) : null;
      const f = searchStopPosition(p, at, passes, nodes, { stops: allStops, platforms: allPlatforms, areas });
      if (f.status === 'found')
        out.push({
          type: 'stop_position_not_linked',
          level: 'warning',
          visit: i,
          fix: {
            ok: true,
            action: 'use-existing',
            options: f.options,
            area: areaStep(p, f.options[0], 'stop', areas, allPlatforms),
          },
        });
      else if (f.status === 'ask')
        out.push({
          type: 'maybe_has_stop_position',
          level: 'warning',
          visit: i,
          fix: {
            ok: true,
            action: 'ask-same',
            options: f.options,
            ifNone: fix.ok ? { ...fix, area: areaStep(p, 'new', 'stop', areas, allPlatforms) } : fix,
          },
        });
      else {
        if (fix.ok && f.elsewhere.length)
          fix.warn.push(
            'this stop has a stop position on a road the route does not use: ' + f.elsewhere.join(', '),
          );
        out.push({
          type: 'no_stop_position',
          level: 'warning',
          visit: i,
          fix: fix.ok ? { ...fix, area: areaStep(p, 'new', 'stop', areas, allPlatforms) } : fix,
        });
      }
    } else if (s) {
      const fix = placePlatform(s, passes, nodes, opt),
        use =
          fix.ok &&
          allPlatforms
            .filter((x) => dist(fix, x) <= FIXES.similarNear)
            .sort((a, b) => dist(fix, a) - dist(fix, b))[0];
      out.push({
        type: 'no_platform',
        level: 'warning',
        visit: i,
        fix: use
          ? { ok: true, action: 'use-existing', element: k(use) }
          : fix.ok
            ? { ...fix, area: areaStep(s, 'new', 'platform', areas, allPlatforms) }
            : fix,
      });
    }
  });
  return out;
}
