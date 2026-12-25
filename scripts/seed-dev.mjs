// Test data for the OSM test server (build order step 9). READS the live API only, and writes an .osc file of NEW elements
// (negative ids) for small areas: everything inside the boxes, routes and stop areas clipped to what is inside.
// It never uploads anything. Upload the file to https://master.apis.dev.openstreetmap.org only (CLAUDE.md rule 3).
//
//   node scripts/seed-dev.mjs --box west,south,east,north [--box ...] --out seed.osc [--lean --routes 02,4 --way 123]
//
// --lean keeps only what the upload tests need: roads for vehicles, railway tracks, stops and stations, the buildings given with --way and any
// building sharing a wall with them, stop areas, route_masters of kept routes, and (with --routes) only the routes with these refs. New test accounts may make
// only about 1000 changes an hour.
//
// The data is © OpenStreetMap contributors (ODbL); the test server is run by the OSMF for testing.
import { writeFileSync } from 'node:fs';

const LIVE = 'https://api.openstreetmap.org/api/0.6';
const UA = 'RajutRute-seed/0.0.1 (test data for the OSM test server)';
const KEEP_RELATIONS = new Set(['route', 'route_master', 'public_transport', 'multipolygon', 'restriction']);

const args = process.argv.slice(2);
const boxes = [];
let out = 'seed-dev.osc';
let lean = false;
const routeRefs = new Set();
const keepWays = new Set();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--box') boxes.push(args[++i].split(',').map(Number));
  else if (args[i] === '--out') out = args[++i];
  else if (args[i] === '--lean') lean = true;
  else if (args[i] === '--routes') args[++i].split(',').forEach((r) => routeRefs.add(r));
  else if (args[i] === '--way') keepWays.add(Number(args[++i]));
}
if (!boxes.length || boxes.some((b) => b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]))
  throw new Error('give at least one --box west,south,east,north');
for (const [w, s, e, n] of boxes) if ((e - w) * (n - s) > 0.0004) throw new Error('a box is too big: keep each under about 2 x 2 km');

const all = new Map(); // 'type/id' -> element
for (const b of boxes) {
  const r = await fetch(`${LIVE}/map.json?bbox=${b.join(',')}`, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`OSM answered ${r.status} for box ${b.join(',')}`);
  for (const e of (await r.json()).elements) all.set(`${e.type}/${e.id}`, e);
  await new Promise((z) => setTimeout(z, 1000)); // gently: one request a second
}

if (lean) {
  const RAILS = new Set(['rail', 'light_rail', 'subway', 'tram', 'narrow_gauge', 'monorail']);
  const NOT_FOR_VEHICLES = new Set(['footway', 'path', 'steps', 'track', 'cycleway', 'pedestrian', 'bridleway', 'corridor', 'construction', 'proposed']);
  const stopish = (t = {}) =>
    !!(t.public_transport || t.highway === 'bus_stop' || ['station', 'halt', 'stop', 'platform'].includes(t.railway) || t.entrance);
  const way = new Set();
  for (const e of all.values())
    if (e.type === 'way' && ((e.tags?.highway && !NOT_FOR_VEHICLES.has(e.tags.highway)) || RAILS.has(e.tags?.railway) || keepWays.has(e.id) || (stopish(e.tags) && !e.tags.building)))
      way.add(e.id);
  for (const id of keepWays) {
    const ns = new Set(all.get(`way/${id}`)?.nodes ?? []);
    for (const e of all.values()) if (e.type === 'way' && e.tags?.building && e.nodes.some((n) => ns.has(n))) way.add(e.id);
  }
  const node = new Set([...way].flatMap((id) => all.get(`way/${id}`).nodes));
  for (const [k, e] of [...all]) {
    if (e.type === 'way' && !way.has(e.id)) all.delete(k);
    if (e.type === 'node' && !node.has(e.id) && !stopish(e.tags)) all.delete(k);
    if (e.type === 'relation') {
      const t = e.tags ?? {};
      // a route_master stays; the clip below drops it when none of its routes are kept
      const keep = t.type === 'route' ? !routeRefs.size || routeRefs.has(t.ref) : t.type === 'route_master' || t.public_transport === 'stop_area' || t.type === 'restriction';
      if (!keep) all.delete(k);
    }
  }
}

// clip: ways keep only loaded nodes (map.json gives all nodes of its ways), relations only loaded members
const relations = [...all.values()].filter((e) => e.type === 'relation');
for (const r of relations) if (!KEEP_RELATIONS.has(r.tags?.type)) all.delete(`relation/${r.id}`);
let changed = true;
while (changed) {
  changed = false;
  for (const r of [...all.values()].filter((e) => e.type === 'relation')) {
    const members = r.members.filter((m) => all.has(`${m.type}/${m.ref}`));
    if (members.length !== r.members.length) {
      r.members = members;
      changed = true;
    }
    if (!members.length) {
      all.delete(`relation/${r.id}`);
      changed = true;
    }
  }
}

// new ids: nodes, then ways, then relations (those holding relations last, so every reference is to something created before)
const order = { node: 0, way: 1, relation: 2 };
const holdsRelations = (e) => e.type === 'relation' && e.members.some((m) => m.type === 'relation');
const list = [...all.values()].sort((a, b) => order[a.type] - order[b.type] || holdsRelations(a) - holdsRelations(b));
const newId = new Map();
list.forEach((e, i) => newId.set(`${e.type}/${e.id}`, -(i + 1)));
const id = (type, ref) => newId.get(`${type}/${ref}`);

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const tags = (t = {}) => Object.entries(t).map(([k, v]) => `   <tag k="${esc(k)}" v="${esc(v)}"/>`).join('\n');
const xml = list.map((e) => {
  const head = `  <${e.type} id="${id(e.type, e.id)}" version="0" changeset="0"${e.type === 'node' ? ` lat="${e.lat}" lon="${e.lon}"` : ''}>`;
  const body =
    e.type === 'way'
      ? e.nodes.map((n) => `   <nd ref="${id('node', n)}"/>`).join('\n')
      : e.type === 'relation'
        ? e.members.map((m) => `   <member type="${m.type}" ref="${id(m.type, m.ref)}" role="${esc(m.role)}"/>`).join('\n')
        : '';
  return [head, body, tags(e.tags), `  </${e.type}>`].filter(Boolean).join('\n');
});
writeFileSync(out, `<?xml version="1.0" encoding="UTF-8"?>\n<osmChange version="0.6" generator="${UA}">\n <create>\n${xml.join('\n')}\n </create>\n</osmChange>\n`);

// which live element became which new one, so tests can find them after the upload gives them real ids
writeFileSync(out.replace(/\.osc$/, '') + '.ids.json', JSON.stringify(Object.fromEntries(newId), null, 0));

const count = (t) => list.filter((e) => e.type === t).length;
const routes = list.filter((e) => e.tags?.type === 'route').map((e) => `${e.tags.ref || e.tags.name || e.id} (live ${e.id})`);
console.log(`${out}: ${count('node')} nodes, ${count('way')} ways, ${count('relation')} relations`);
console.log(`routes: ${routes.join(', ') || 'none'}`);
