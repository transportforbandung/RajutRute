// ROUTE ON THE MAP: one route relation -> GeoJSON for MapView. Pure: no map library here, only plain data.
// Every feature carries `key` ('way/123', 'node/45'), which is what MapView reports back on a tap.
import { readMembers } from './route-members.js';
import { passesOf } from './stop-routes.js';

const ll = (n) => [n.lon, n.lat];

/** relation: {members, tags}; getElement(type, id) gives loaded elements (nodes {lat, lon, tags}, ways {nodes, tags}).
 *  Returns {lines, stops, bounds, missing}. lines: one LineString per pass in driving order, `known` = direction is known,
 *  `piece` = which connected piece it belongs to (0 = the first one, from the start of the list). stops: platforms and stop positions as points, `kind` 'platform' | 'stop', `n` = place in the list.
 *  bounds: [west, south, east, north] or null. missing: members that are not loaded. */
export function routeFeatures(relation, getElement) {
  const read = readMembers(relation.members, getElement);
  const getWay = (id) => getElement('way', id);
  const node = (id) => getElement('node', id);
  const missing = [];
  const lines = [];
  let piece = 0;
  passesOf(
    read.ways.map((m) => m.ref),
    getWay,
  ).forEach((p, i) => {
    const ref = read.ways[i].ref;
    if (i > 0 && !p.joined) piece++;
    const pts = p.way?.nodes.map(node);
    if (!pts || pts.some((n) => !n)) return missing.push(`way/${ref}`);
    const coords = pts.map(ll);
    if (p.reversed) coords.reverse();
    lines.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { key: `way/${ref}`, pass: i, known: p.reversed !== null, piece },
    });
  });
  const stops = [];
  read.stops.forEach((m, n) => {
    const kind = /^stop/.test(m.role) ? 'stop' : 'platform';
    let at = null;
    if (m.type === 'node') at = node(m.ref);
    else if (m.type === 'way') {
      const pts = (getWay(m.ref)?.nodes || []).map(node);
      if (pts.length && pts.every(Boolean))
        at = {
          lat: pts.reduce((s, x) => s + x.lat, 0) / pts.length,
          lon: pts.reduce((s, x) => s + x.lon, 0) / pts.length,
        };
    }
    if (!at) return missing.push(`${m.type}/${m.ref}`);
    stops.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: ll(at) },
      properties: { key: `${m.type}/${m.ref}`, kind, n },
    });
  });
  let bounds = null;
  for (const f of [...lines, ...stops]) {
    const cs = f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const [x, y] of cs)
      bounds = bounds
        ? [Math.min(bounds[0], x), Math.min(bounds[1], y), Math.max(bounds[2], x), Math.max(bounds[3], y)]
        : [x, y, x, y];
  }
  return {
    lines: { type: 'FeatureCollection', features: lines },
    stops: { type: 'FeatureCollection', features: stops },
    bounds,
    missing,
  };
}

/** Breaks from gapsOf() -> the two ends of each gap as points (no line across: it crowds the map). key = 'gap/<n>'. */
export function gapFeatures(gaps, getElement) {
  const features = [];
  gaps.forEach((g, n) => {
    for (const [end, id] of [
      ['from', g.from],
      ['to', g.to],
    ]) {
      const p = getElement('node', id);
      if (!p || (end === 'to' && g.to === g.from)) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: ll(p) },
        properties: { key: `gap/${n}`, n, end, metres: g.metres },
      });
    }
  });
  return { type: 'FeatureCollection', features };
}

/** Roads that may be added: ways (loaded, not in the route) -> lines. key = 'way/<id>'. Ways with unloaded nodes are left out. */
export function roadFeatures(ways, getElement) {
  const features = [];
  for (const w of ways) {
    const pts = w.nodes.map((id) => getElement('node', id));
    if (pts.length < 2 || pts.some((p) => !p)) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pts.map(ll) },
      properties: { key: `way/${w.id}`, name: w.tags?.name ?? '' },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Station buttons -> points. key = 'station/<type>/<id>'; status: 'both' | 'part' (only one of stop and platform) | 'none' | 'again'. */
export function stationFeatures(buttons, picks, chooseAgain = []) {
  const again = new Set(chooseAgain);
  return {
    type: 'FeatureCollection',
    features: buttons.map(({ station: s }) => {
      const k = `${s.type}/${s.id}`;
      const p = picks.get(k);
      const status = again.has(k) ? 'again' : p?.stop && p?.platform ? 'both' : p?.stop || p?.platform ? 'part' : 'none';
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { key: `station/${k}`, name: s.tags?.name ?? '', status },
      };
    }),
  };
}

/** What an open station offers -> points (stop positions) and lines or points (platforms).
 *  kind: 'stop' (on the route's track), 'other' (another track: shown grey, not chosen), 'platform'; chosen = picked now. */
export function partFeatures(opts, choice = {}) {
  if (!opts) return { type: 'FeatureCollection', features: [] };
  const f = [];
  const point = (e, kind) => {
    const k = `node/${e.id}`;
    f.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: ll(e) },
      properties: { key: k, kind, chosen: choice.stop === k },
    });
  };
  opts.stops.forEach((e) => point(e, 'stop'));
  opts.otherTracks.forEach((e) => point(e, 'other'));
  for (const p of opts.platforms) {
    const k = `${p.type}/${p.id}`;
    const g = p.geometry;
    f.push({
      type: 'Feature',
      geometry: g.length > 1 ? { type: 'LineString', coordinates: g.map(ll) } : { type: 'Point', coordinates: ll(g[0]) },
      properties: { key: k, kind: 'platform', chosen: choice.platform === k, near: !!p.nextToRoute },
    });
  }
  return { type: 'FeatureCollection', features: f };
}

/** Bus platform buttons (DEBRIEF 5.4) -> points, plus dots linked to a platform when it has several stop positions.
 *  buttons: platformButtons(); visits: visitsOf(); pairs: pairStops() Map. Platform: key = its own key, kind 'platform',
 *  status 'in' (in the route with a stop position) | 'part' (in the route, no stop position) | 'out' (not in the route).
 *  Dots: kind 'position', key = the stop position; links: LineStrings, kind 'link'. With one stop position nothing extra is drawn. */
export function busStopFeatures(buttons, visits, pairs) {
  const withStop = new Set(visits.filter((v) => v.platform && v.stop).map((v) => `${v.platform.type}/${v.platform.ref}`));
  const used = new Set(visits.filter((v) => v.stop).map((v) => `${v.stop.type}/${v.stop.ref}`));
  const f = [];
  const dots = new Set();
  for (const { platform: p, inRoute } of buttons) {
    const k = `${p.type}/${p.id}`;
    const list = pairs.get(k) || [];
    if (list.length > 1)
      for (const { stop: s } of list) {
        const sk = `${s.type}/${s.id}`;
        f.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [ll(p), ll(s)] },
          properties: { key: k, kind: 'link' },
        });
        if (dots.has(sk)) continue;
        dots.add(sk);
        f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(s) }, properties: { key: sk, kind: 'position', used: used.has(sk) } });
      }
    f.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: ll(p) },
      properties: { key: k, kind: 'platform', name: p.tags?.name ?? '', status: !inRoute ? 'out' : withStop.has(k) ? 'in' : 'part' },
    });
  }
  return { type: 'FeatureCollection', features: f };
}

/** The open bus stop: its stop positions (kind 'stop' on the route, 'other' on another road), the platform, and a proposed
 *  new point (kind 'new') shown before the user adds it. chosen = picked now. */
export function busPartFeatures(open) {
  if (!open) return { type: 'FeatureCollection', features: [] };
  const f = [];
  const point = (e, kind, chosen) =>
    f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(e) }, properties: { key: `${e.type}/${e.id}`, kind, chosen } });
  for (const c of open.choices) point(c.stop, c.onRoute ? 'stop' : 'other', c.key === open.choice);
  if (open.platform) point(open.platform, 'platform', open.platformChosen ?? false);
  for (const p of open.platforms ?? []) point(p, 'platform', p.key === open.platformChoice);
  if (open.preview) f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: ll(open.preview) }, properties: { key: 'new', kind: 'new', chosen: true } });
  return { type: 'FeatureCollection', features: f };
}

/** Split mode (DEBRIEF 5.3): splitPoints() -> dots. key = 'split/<node>'; kind 'junction' | 'stop_position';
 *  loop = it lies on a roundabout or other closed loop (two taps); first = the first point already tapped on a loop. */
export function splitFeatures(points, getElement, first = null) {
  const features = [];
  for (const p of points) {
    const n = getElement('node', p.node);
    if (!n) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: ll(n) },
      properties: { key: `split/${p.node}`, kind: p.kind, loop: p.loops.length > 0, first: p.node === first },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Split directions (DEBRIEF 5.8): the roads of the old relation that the shown direction does not use, and both ends.
 *  side: Map wayId -> 'out' | 'back' | 'both' | 'none'; open: Set of roads still to decide; show: 'out' | 'back'.
 *  Lines: key 'way/<id>', side 'other' (the other direction only), 'none' (in neither) or 'open' (to decide).
 *  Points: key 'end/a' and 'end/b', label 'A' and 'B'. */
export function directionFeatures(side, open, show, ends, getElement) {
  const features = [];
  for (const [id, s] of side) {
    if (!open.has(id) && (s === show || s === 'both')) continue; // drawn as the route itself
    const w = getElement('way', id);
    const pts = w?.nodes.map((n) => getElement('node', n));
    if (!pts || pts.length < 2 || pts.some((p) => !p)) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pts.map(ll) },
      properties: { key: `way/${id}`, side: open.has(id) ? 'open' : s === 'none' ? 'none' : 'other' },
    });
  }
  for (const [k, p] of Object.entries(ends || {}))
    if (p)
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: ll(p) },
        properties: { key: `end/${k}`, label: k.toUpperCase() },
      });
  return { type: 'FeatureCollection', features };
}
