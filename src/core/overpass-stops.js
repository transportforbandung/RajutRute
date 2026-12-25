// BUS STOPS ALONG A ROUTE FROM OVERPASS. [Owner, 2026-12-26] An exception to "never use Overpass", for "Muat semua halte di
// sepanjang rute" only: Overpass is asked which stops lie within 15 m of the route's roads, and only their ids are taken from
// the answer. The elements themselves are then loaded from the OSM API, so versions are OSM's current ones (Overpass can lag)
// and no Overpass text is ever shown. Overpass knows the live server only. Pure: the query and the reading of the answer.
import { ALONG } from './stops-along.js';

export const OVERPASS = {
  url: 'https://overpass-api.de/api/interpreter',
  tries: 4,
  waits: [5, 15, 30], // seconds before try 2, 3 and 4
  timeout: 90, // seconds Overpass may work on the query
  maxWays: 3000,
};

const TYPES = ['node', 'way', 'relation'];
const okId = (v) => Number.isSafeInteger(v) && v > 0;

/** The query: bus platforms and stop positions within margin metres of the given roads, and the stop_areas holding them.
 *  Ids only. Returns null when there is nothing valid to ask about. */
export function stopsQuery(wayIds, margin = ALONG.margin) {
  const ids = [...new Set((wayIds || []).filter(okId))];
  if (!ids.length || ids.length > OVERPASS.maxWays || !(margin > 0)) return null;
  return [
    `[out:json][timeout:${OVERPASS.timeout}];`,
    `way(id:${ids.join(',')})->.r;`,
    '(',
    `  nw(around.r:${margin})["public_transport"="platform"];`,
    `  nw(around.r:${margin})["highway"="bus_stop"];`,
    `  node(around.r:${margin})["public_transport"="stop_position"];`,
    ')->.s;',
    '(rel(bn.s)["public_transport"="stop_area"];rel(bw.s)["public_transport"="stop_area"];)->.a;',
    '(.s;.a;);',
    'out ids;',
  ].join('\n');
}

/** Overpass's answer -> { ok: true, ids: { node, way, relation }, count } or { ok: false, why: 'invalid' | 'remark' | 'empty' }.
 *  A "remark" means Overpass stopped early (a timeout, out of memory): its list may be incomplete, so it counts as a failure.
 *  Anything that is not a plain type and a positive whole number is ignored. */
export function readIds(answer) {
  if (!answer || typeof answer !== 'object' || !Array.isArray(answer.elements)) return { ok: false, why: 'invalid' };
  if (typeof answer.remark === 'string' && answer.remark.trim()) return { ok: false, why: 'remark' };
  const ids = { node: new Set(), way: new Set(), relation: new Set() };
  for (const e of answer.elements) if (TYPES.includes(e?.type) && okId(e?.id)) ids[e.type].add(e.id);
  const out = Object.fromEntries(TYPES.map((t) => [t, [...ids[t]].sort((a, b) => a - b)]));
  const count = TYPES.reduce((s, t) => s + out[t].length, 0);
  return count ? { ok: true, ids: out, count } : { ok: false, why: 'empty' };
}
