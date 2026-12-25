// STATIONS: train stops on a route, and station entrances that stick to building walls.

// ===== 1. Train stops =====
// Train routes: station buttons, what each station offers, adding a stop position, and cleaning up after a reroute.
// The user always makes the choice. Nothing here picks a stop or platform by itself.
export const STATION = { stationRadius: 300, platformNear: 10, sameStop: 150, clear: 8 };
const R = 111320,
  rad = Math.PI / 180,
  k = (e) => e.type + '/' + (e.id ?? e.ref);
const plane = (o) => ({
  x: (p) => [(p.lon - o.lon) * Math.cos(o.lat * rad) * R, (p.lat - o.lat) * R],
  ll: ([x, y]) => ({ lat: o.lat + y / R, lon: o.lon + x / (Math.cos(o.lat * rad) * R) }),
});
const seg = (a, b) => {
  const v = [b[0] - a[0], b[1] - a[1]],
    q = v[0] ** 2 + v[1] ** 2,
    t = q ? Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / q)) : 0,
    p = [a[0] + t * v[0], a[1] + t * v[1]];
  return { d: Math.hypot(...p), t, p, len: Math.sqrt(q) };
}; // from origin
const cross = (a, b, c, d) => {
  const f = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return f(a, b, c) * f(a, b, d) < 0 && f(c, d, a) * f(c, d, b) < 0;
};
/** route: [{way:{id,nodes},reversed}], nodes: Map id->{id,lat,lon,tags}. Returns node ids in travel order. */
export const pathOf = (route) =>
  route.flatMap(({ way, reversed }, i) => {
    const n = reversed ? [...way.nodes].reverse() : way.nodes;
    return i ? n.slice(1) : n;
  });
/** 1+2. Stations within 300 m of the route, in travel order. station: {type,id,lat,lon,tags} (centre for areas) */
export function stationButtons(stations, route, nodes) {
  const P = pathOf(route).map((i) => nodes.get(i)),
    out = [],
    cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(...plane(P[i - 1]).x(P[i])));
  const LAT = (STATION.stationRadius / R) * 1.05;
  for (const s of stations) {
    if (!['station', 'halt'].includes(s.tags?.railway)) continue;
    const pl = plane(s),
      LON = LAT / Math.cos(s.lat * rad);
    let b = null;
    for (let i = 1; i < P.length; i++) {
      const A = P[i - 1],
        B = P[i];
      if (
        Math.min(A.lat, B.lat) > s.lat + LAT ||
        Math.max(A.lat, B.lat) < s.lat - LAT ||
        Math.min(A.lon, B.lon) > s.lon + LON ||
        Math.max(A.lon, B.lon) < s.lon - LON
      )
        continue;
      const g = seg(pl.x(A), pl.x(B));
      if (!b || g.d < b.d) b = { d: g.d, at: cum[i - 1] + g.t * g.len };
    }
    if (b && b.d <= STATION.stationRadius) out.push({ station: s, distance: b.d, at: b.at });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** 3. What to show after tapping a station. data = small area loaded live around it. geometry: platform -> [{lat,lon}...] */
export function stationOptions({ stops, platforms }, route) {
  const on = new Map();
  pathOf(route).forEach((n, i) => {
    if (!on.has(n)) on.set(n, i);
  });
  const isTrain = (t) =>
    t?.public_transport === 'stop_position' &&
    (t.train === 'yes' ||
      t.railway === 'stop' ||
      !['bus', 'tram', 'subway', 'light_rail', 'monorail'].some((x) => t[x] === 'yes'));
  const S = stops
    .filter((s) => isTrain(s.tags))
    .map((s) => ({ ...s, onRoute: on.has(s.id), order: on.get(s.id) ?? Infinity }))
    .sort((a, b) => a.order - b.order);
  return {
    stops: S.filter((s) => s.onRoute),
    otherTracks: S.filter((s) => !s.onRoute),
    platforms: (nodes) => {
      const P = pathOf(route).map((i) => nodes.get(i));
      return platforms
        .map((p) => {
          const g = p.geometry,
            o = g[0],
            pl = plane(o),
            G = g.map(pl.x);
          let d = Infinity;
          for (let i = 1; i < P.length; i++) {
            const a = pl.x(P[i - 1]),
              b = pl.x(P[i]);
            if (
              Math.min(Math.hypot(...a), Math.hypot(...b)) > 2000 &&
              Math.hypot(b[0] - a[0], b[1] - a[1]) < 1000
            )
              continue;
            for (const q of G) d = Math.min(d, seg([a[0] - q[0], a[1] - q[1]], [b[0] - q[0], b[1] - q[1]]).d);
            for (let j = 1; j < G.length; j++) {
              if (cross(a, b, G[j - 1], G[j])) d = 0;
              for (const q of [a, b])
                d = Math.min(
                  d,
                  seg([G[j - 1][0] - q[0], G[j - 1][1] - q[1]], [G[j][0] - q[0], G[j][1] - q[1]]).d,
                );
            }
          }
          return { ...p, distance: d, nextToRoute: d <= STATION.platformNear };
        })
        .sort((a, b) => a.distance - b.distance);
    },
  };
}
/** 5. User taps a point on the route's track. Offers stops already on that same track first; they may still add their own (other direction). */
export function newStopPosition(tap, station, route, nodes, useCount) {
  const pl = plane(tap);
  let b = null;
  for (const r of route) {
    const w = r.way.nodes;
    for (let i = 1; i < w.length; i++) {
      const g = seg(pl.x(nodes.get(w[i - 1])), pl.x(nodes.get(w[i])));
      if (!b || g.d < b.d) b = { ...g, w: r.way, i };
    }
  }
  if (!b || b.d > 25) return { ok: false, why: 'tap closer to the track' };
  const W = b.w.nodes.map((n) => pl.x(nodes.get(n))),
    at = b.p;
  const bad = b.w.nodes.find(
    (n, i) =>
      Math.hypot(W[i][0] - at[0], W[i][1] - at[1]) < STATION.clear &&
      ((useCount.get(n) || 1) > 1 || nodes.get(n).tags?.railway),
  );
  if (bad) return { ok: false, why: 'too close to a switch, crossing or another stop' };
  const same = b.w.nodes
    .filter((n) => nodes.get(n).tags?.public_transport === 'stop_position')
    .map((n) => nodes.get(n))
    .filter((n) => Math.hypot(...plane(pl.ll(at)).x(n)) <= STATION.sameStop);
  return {
    ok: true,
    ...pl.ll(at),
    way: b.w.id,
    index: b.i,
    existing: same.map(k),
    tags: {
      public_transport: 'stop_position',
      railway: 'stop',
      train: 'yes',
      ...(station.tags?.name ? { name: station.tags.name } : {}),
    },
  };
}
/** 6. After any track change: drop picks whose stop position is no longer on the route. Checks the point, not the way id, so a split keeps the pick. */
export function syncPicks(picks, route, nodes, platformDistance) {
  const on = new Set(pathOf(route)),
    keep = [],
    dropped = [];
  for (const p of picks) {
    const ok = p.stop
      ? on.has(p.stop.id)
      : p.platform
        ? platformDistance(p.platform) <= STATION.platformNear
        : true;
    (ok ? keep : dropped).push(p);
  }
  return { keep, dropped };
}

// ===== 2. Entrances =====
// Places a station entrance. Close to a building outline it sticks to the wall; otherwise it stays a free point.
export const ENTRANCE = { stick: 8, corner: 1, reuse: 2, door: 3, twin: 10 };
const H = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a, b) => {
  const v = [b[0] - a[0], b[1] - a[1]],
    q = v[0] ** 2 + v[1] ** 2,
    t = q ? Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / q)) : 0;
  return [a[0] + t * v[0], a[1] + t * v[1]];
};
const meet = (a, b, c, d) => {
  const r = [b[0] - a[0], b[1] - a[1]],
    s = [d[0] - c[0], d[1] - c[1]],
    k = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(k) < 1e-9) return null;
  const q = [c[0] - a[0], c[1] - a[1]],
    t = (q[0] * s[1] - q[1] * s[0]) / k,
    u = (q[0] * r[1] - q[1] * r[0]) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
};
export const isEntrance = (t) =>
  !!t && (t.railway === 'train_station_entrance' || t.railway === 'subway_entrance');
const isPath = (t) =>
  ['footway', 'path', 'pedestrian', 'steps', 'corridor', 'service'].includes(t?.highway) &&
  !t.bridge &&
  !t.tunnel &&
  !+t.layer;
/** outlines: building ways (incl. outer ways of multipolygons); paths: highway ways; nodes: Map id->{id,lat,lon,tags}; stick:false = user switched it off.
 *  Returns {action:'use-existing'|'tag-node'|'insert'|'free', ...}. 'insert' lists every way that needs the new point. */
export function snapEntrance(
  tap,
  { outlines = [], paths = [], nodes, points = [] },
  { stick = true, kind = 'train', name } = {},
) {
  const pl = plane(tap),
    X = (id) => pl.x(nodes.get(id)),
    tags = {
      railway: kind === 'subway' ? 'subway_entrance' : 'train_station_entrance',
      ...(name ? { name } : {}),
    };
  let b = null;
  for (const w of stick ? outlines : [])
    for (let i = 1; i < w.nodes.length; i++) {
      const p = near(X(w.nodes[i - 1]), X(w.nodes[i])),
        d = Math.hypot(...p);
      if (d <= ENTRANCE.stick && (!b || d < b.d)) b = { d, p, a: w.nodes[i - 1], z: w.nodes[i], way: w };
    }
  let at = b ? b.p : [0, 0],
    door = null;
  if (b) {
    // a path through the wall close by is the real door
    for (const w of paths.filter((w) => isPath(w.tags)))
      for (let i = 1; i < w.nodes.length; i++) {
        const m = meet(X(b.a), X(b.z), X(w.nodes[i - 1]), X(w.nodes[i]));
        if (m && H(m, at) <= ENTRANCE.door && (!door || H(m, at) < H(door.m, at)))
          door = { m, way: w, a: w.nodes[i - 1], z: w.nodes[i] };
      }
    if (door) at = door.m;
  }
  const known = [...new Map([...nodes.values(), ...points].map((n) => [n.id, n])).values()]
    .filter((n) => isEntrance(n.tags))
    .map((n) => ({ n, d: H(pl.x(n), at) }))
    .filter((x) => x.d <= ENTRANCE.twin)
    .sort((x, y) => x.d - y.d);
  const nearby = known.map((x) => x.n.id);
  if (known[0]?.d <= ENTRANCE.reuse) return { action: 'use-existing', node: known[0].n.id };
  if (!b) return { action: 'free', lat: tap.lat, lon: tap.lon, tags, nearby };
  tags.entrance = 'yes';
  const lim = (id) =>
      nodes.get(id).tags?.entrance || paths.some((w) => w.nodes.includes(id))
        ? ENTRANCE.reuse
        : ENTRANCE.corner,
    v = [b.a, b.z]
      .map((id) => ({ id, d: H(X(id), at) }))
      .filter((x) => x.d <= lim(x.id))
      .sort((x, y) => x.d - y.d)[0];
  if (v) {
    const old = nodes.get(v.id).tags || {};
    return {
      action: 'tag-node',
      node: v.id,
      tags: old.entrance ? { ...tags, entrance: old.entrance } : tags,
      nearby,
    };
  }
  const ins = [],
    pair = (w, a, z) => {
      for (let i = 1; i < w.nodes.length; i++) {
        const p = w.nodes[i - 1],
          q = w.nodes[i];
        if ((p === a && q === z) || (p === z && q === a)) ins.push({ way: w.id, index: i });
      }
    };
  for (const w of outlines) pair(w, b.a, b.z); // both buildings when the wall is shared
  if (door) pair(door.way, door.a, door.z);
  return { action: 'insert', ...pl.ll(at), tags, inserts: ins, nearby, joinsPath: !!door };
}
