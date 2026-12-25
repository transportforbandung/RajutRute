// Runs the automatic order away from the screen, so phones do not freeze (DEBRIEF 3). Only calculation, no network.
// In: { ids, ways: [[id, {nodes, tags}]], pos: [[nodeId, [lat, lon]]], start, end, rail }
// Out: { ok: true, ways } (one connected order) or { ok: false, ways, pieces, gaps } (best order with breaks) or { error }
import { reorder } from '../core/route-editing.js';
import { orderWithGaps } from '../core/route-gaps.js';

self.onmessage = ({ data }) => {
  try {
    const ways = new Map(data.ways);
    const pos = new Map(data.pos);
    const r = reorder(data.ids, ways, pos, { start: data.start, end: data.end, rail: data.rail });
    if (r.ok) return self.postMessage({ ok: true, ways: r.ways, extra: r.extra });
    const g = orderWithGaps(data.ids, ways, pos, { start: pos.get(data.start), rail: data.rail });
    self.postMessage({ ok: false, ways: g.ways, pieces: g.pieces.length, gaps: g.gaps.length });
  } catch (e) {
    self.postMessage({ error: String(e?.message || e) });
  }
};
