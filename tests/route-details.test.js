import fs from 'fs';
import { suggestName as N, suggestNetworks as S, applyNetwork as A, editTags, modeKey, nearbyNetworks, familyOf, looksLikeColour, LOCKED_KEYS } from '../src/core/route-details.js';
const L = JSON.parse(fs.readFileSync(new URL('../src/data/networks-id.json', import.meta.url)));
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
ok('name', N({ ref: '05', from: 'Cicaheum', to: 'Cibaduyut' }), '05: Cicaheum → Cibaduyut');
ok('no ref', N({ from: 'A', to: 'B' }), 'A → B');
ok('no to', N({ from: 'A' }), 'null');
ok(
  'type "trans m"',
  S('trans m', 'bus', L).map((x) => x.name),
  'Trans Metro Bandung',
);
ok(
  'type "jabar"',
  S('jabar', 'bus', L).map((x) => x.name),
  'Metro Jabar Trans',
);
ok(
  'empty: nearby first',
  S('', 'bus', L, { 'Angkot Kota Bandung': 20, 'Metro Jabar Trans': 6 })
    .slice(0, 2)
    .map((x) => x.name),
  'Angkot Kota Bandung,Metro Jabar Trans',
);
ok(
  'spelling variant merges',
  S('kota bandung', 'bus', L, { 'angkot kota bandung': 2 })
    .filter((x) => x.used)
    .map((x) => x.name),
  'Angkot Kota Bandung',
);
ok(
  'train list',
  S('', 'train', L).map((x) => x.name),
  'KAI,KAI Bandara,KAI Commuter',
);
ok(
  'switch network clears old id',
  JSON.stringify(
    A(
      { network: 'X', 'network:wikidata': 'Q1', operator: 'Dishub', ref: '5' },
      S('angkot kota b', 'bus', L)[0],
    ),
  ),
  '{"network":"Angkot Kota Bandung","operator":"Dishub","ref":"5"}',
);

// --- editing tags in the Details tab ---
const base = { type: 'route', route: 'bus', ref: '05', name: 'Lama', 'note:id': 'tidak dikenal' };
const J = (x) => JSON.stringify(x);
ok('a value is set and trimmed', J(editTags(base, { from: '  Cicaheum ' }).tags.from), '"Cicaheum"');
ok('a cleared field removes the key', 'ref' in editTags(base, { ref: '' }).tags, 'false');
ok('tags not mentioned stay as they are', editTags(base, { name: 'Baru' }).tags['note:id'], 'tidak dikenal');
ok('the same value again is no change', editTags(base, { ref: ' 05 ' }).changed, 'false');
ok('a real change', editTags(base, { ref: '06' }).changed, 'true');
ok('type and route are locked', J([editTags(base, { route: 'train' }).error, editTags(base, { type: 'x' }).error]), '["locked","locked"]');
ok('locked list', J(LOCKED_KEYS), '["type","route"]');
ok('over 255 characters is refused', editTags(base, { name: 'x'.repeat(256) }).error, 'long');
ok('255 characters are fine', editTags(base, { name: 'é'.repeat(255) }).changed, 'true');
ok('odd keys are refused', editTags(base, { 'a b': '1' }).error, 'key');
ok('angkot uses the bus networks', modeKey({ route: 'share_taxi' }), 'bus');
ok('trains', modeKey({ route: 'train' }), 'train');
const rels = [
  { id: 1, tags: { type: 'route', route: 'bus', network: 'Trans Metro Bandung' } },
  { id: 2, tags: { type: 'route', route: 'share_taxi', network: 'Angkot Kota Bandung' } },
  { id: 3, tags: { type: 'route', route: 'bus', network: 'Trans Metro Bandung' } },
  { id: 4, tags: { type: 'route', route: 'train', network: 'KAI Commuter' } },
  { id: 5, tags: { type: 'route_master', route_master: 'bus', network: 'X' } },
];
ok('networks of loaded routes of the same mode', J(nearbyNetworks(rels, { route: 'bus' }, 3)), '{"Trans Metro Bandung":1,"Angkot Kota Bandung":1}');
ok('nearby networks come first', S('', 'bus', L, nearbyNetworks(rels, { route: 'bus' }, 0))[0].name, 'Trans Metro Bandung');
const m = { id: 50, tags: { type: 'route_master' }, members: [{ type: 'relation', ref: 10 }, { type: 'relation', ref: 11 }, { type: 'relation', ref: 12 }] };
const other = { id: 60, tags: { type: 'route_master' }, members: [{ type: 'relation', ref: 99 }] };
const fam = familyOf(10, [m, other, { id: 70, tags: { type: 'disused' }, members: [{ type: 'relation', ref: 10 }] }], (id) => (id === 11 ? { id: 11 } : undefined));
ok('family: the route_master that holds the route', J(fam.masters.map((x) => x.id)), '[50]');
ok('family: the other direction', J(fam.siblings.map((x) => x.id)), '[11]');
ok('family: routes not loaded yet', J(fam.missing), '[12]');
ok('colour words and hex are fine', J(['#ff0000', '#F00', 'red', '', 'merah muda'].map(looksLikeColour)), '[true,true,true,true,false]');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
