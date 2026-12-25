// STOPS ALONG A ROUTE: the small boxes to load so that every bus stop near the whole route is known, and what to keep from
// each answer. [Owner, 2026-12-26] A stop more than 15 m from the route's roads does not need to be found this way, and large
// squares download too much, so the boxes follow the route: pieces of about 200 m, each padded by 15 m. Which loaded
// platforms get a button is still decided by platformButtons (40 m). Pure.
import { isBusPlatform, isBusStopPosition } from './bus-route-stops.js';

export const ALONG = { margin: 15, piece: 200, maxBoxes: 300 };

const R = 111320,
  rad = Math.PI / 180;
const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * rad)) * R;
const same = (a, b) => !!a && !!b && a.lat === b.lat && a.lon === b.lon;
const between = (a, b, t) => ({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });

/** lines: the route's roads in member order, each a list of {lat, lon} (each road once). A road is joined to the piece before
 *  it when it starts or ends where that piece ended, so short roads do not each cost a request.
 *  Returns [{ key, box: [west, south, east, north] }], no box inside another one. */
export function alongBoxes(lines, { margin = ALONG.margin, piece = ALONG.piece } = {}) {
  const pieces = [];
  let cur = null; // { pts, length }
  const close = () => {
    if (cur?.pts.length) pieces.push(cur.pts);
    cur = null;
  };
  for (const raw of lines) {
    let line = (raw || []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon));
    if (!line.length) continue;
    const end = cur?.pts.at(-1);
    if (end && same(line.at(-1), end) && !same(line[0], end)) line = [...line].reverse();
    if (!end || !same(line[0], end)) {
      close();
      cur = { pts: [line[0]], length: 0 };
    }
    for (let i = 1; i < line.length; i++) {
      let a = line[i - 1];
      const b = line[i];
      let d = metres(a, b);
      // a long straight stretch is cut where the piece is full
      while (cur.length + d > piece && d > 0) {
        const p = between(a, b, (piece - cur.length) / d);
        cur.pts.push(p);
        close();
        cur = { pts: [p], length: 0 };
        d = metres(p, b);
        a = p;
      }
      cur.pts.push(b);
      cur.length += d;
    }
  }
  close();
  const boxes = pieces.map((pts) => {
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const dy = margin / R;
    const dx = margin / (R * Math.cos(lat * rad));
    const b = [Math.min(...pts.map((p) => p.lon)) - dx, Math.min(...pts.map((p) => p.lat)) - dy, Math.max(...pts.map((p) => p.lon)) + dx, Math.max(...pts.map((p) => p.lat)) + dy];
    return b.map((x) => Math.round(x * 1e6) / 1e6);
  });
  const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
  const out = [];
  boxes.forEach((b, i) => {
    // drop a box that another one covers (a road driven both ways, a piece folded back on itself); of two equal ones keep the first
    if (boxes.some((o, j) => j !== i && inside(b, o) && (!inside(o, b) || j < i))) return;
    out.push({ key: b.join(','), box: b });
  });
  return out;
}

/** What to keep from a downloaded box: bus platforms and stop positions, stop_area relations, and the nodes of kept ways (so a
 *  platform drawn as an area has a place). Buildings, shops and roads are dropped. */
export function keepStops(elements) {
  const kept = (elements || []).filter(
    (e) => (e.type === 'relation' && e.tags?.public_transport === 'stop_area') || (e.type === 'node' && isBusStopPosition(e.tags)) || (e.type !== 'relation' && isBusPlatform(e.tags)),
  );
  const need = new Set(kept.filter((e) => e.type === 'way').flatMap((w) => w.nodes || []));
  const have = new Set(kept.filter((e) => e.type === 'node').map((e) => e.id));
  return [...kept, ...(elements || []).filter((e) => e.type === 'node' && need.has(e.id) && !have.has(e.id))];
}
