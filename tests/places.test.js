// Facilities mode (DEBRIEF 6): places, their parts, answers to tags, points to add, entrances on walls into the .osc file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  placeKind,
  pointType,
  typesAt,
  answerOf,
  applyAnswer,
  checklist,
  checkTags,
  partsOf,
  stationNear,
  similarNear,
  snapInput,
  wallsOf,
  paymentsOf,
  entranceKind,
  formFields,
  sameTags,
} from '../src/core/places.js';
import { snapEntrance } from '../src/core/stations.js';
import { FIELDS, ENTRANCE_FIELDS } from '../src/core/facilities.js';
import { presetFor, presetFields, readPresetField, writePresetField } from '../src/core/presets.js';
import { levelOf, placeFeatures, iconOf } from '../src/core/place-map.js';
import { kindOf } from '../src/core/review.js';
import { createDraft } from '../src/store/draft.js';
import { insertIntoWays, addNode } from '../src/store/steps.js';
import { toOsc } from '../src/osm/client.js';
import { seal } from '../src/core/upload-guard.js';

let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const C = Math.cos((6.9 * Math.PI) / 180);
// x, y in metres from a point in Bandung
const N = (id, x, y, tags) => ({ type: 'node', id, lat: -6.9 + y / 111320, lon: 107.6 + x / (111320 * C), tags, version: 1 });
const W = (id, nodes, tags) => ({ type: 'way', id, nodes, tags, version: 1 });
const getter = (els) => {
  const m = new Map(els.map((e) => [`${e.type}/${e.id}`, e]));
  return (type, id) => m.get(`${type}/${id}`);
};

// ===== kinds and types =====
ok(
  'place kinds',
  [
    placeKind({ railway: 'station' }),
    placeKind({ railway: 'halt' }),
    placeKind({ highway: 'bus_stop' }),
    placeKind({ public_transport: 'platform', railway: 'platform' }),
    placeKind({ public_transport: 'platform', bus: 'yes' }),
    placeKind({ amenity: 'toilets' }),
  ],
  '["station","station","bus","platform","bus",null]',
);
ok(
  'point types',
  [
    { railway: 'train_station_entrance' },
    { amenity: 'toilets' },
    { amenity: 'place_of_worship', religion: 'muslim', place_of_worship: 'musalla' },
    { shop: 'ticket' },
    { amenity: 'vending_machine', vending: 'drinks;public_transport_tickets' },
    { amenity: 'taxi', taxi_vehicle: 'motorcycle' },
    { amenity: 'motorcycle_taxi' },
    { tourism: 'information', information: 'board' },
    { amenity: 'motorcycle_parking' },
  ].map((t) => pointType(t)?.id ?? null),
  '["entrance","toilet","musala","ticket","ticket_machine","ojek",null,"board","motorcycle_parking"]',
);
ok('station offers (DEBRIEF 6.2)', typesAt('station').map((p) => p.id), '["entrance","toilet","musala","ticket","ticket_machine","water","parking","motorcycle_parking","ojek"]');
ok('bus stop offers (DEBRIEF 6.2)', typesAt('bus').map((p) => p.id), '["ticket_machine","parking","motorcycle_parking","ojek","board"]');
ok('a train platform has no list of its own', typesAt('platform').length, '0');
ok('MRT entrances', [entranceKind({ station: 'subway' }), entranceKind({ railway: 'station' })], '["subway","train"]');
ok('the ticket counter asks what it sells, the machine not', [formFields('ticket', 'ticket').length, formFields('ticket', 'ticket_machine').length], '[6,5]');

// ===== answers =====
const bench = FIELDS.find((f) => f.key === 'bench');
ok('unknown', answerOf({}, bench), '{"value":null}');
ok('known', answerOf({ bench: 'no' }, bench), '{"value":"no"}');
ok('a value the form does not offer is shown as other', answerOf({ bench: 'wood' }, bench), '{"value":null,"other":"wood"}');
ok('pole type outside the list is other', answerOf({ pole: 'totem;lamp' }, { key: 'pole' }).other, 'totem;lamp');
ok('checklist of a bus stop', checklist({ shelter: 'yes' }, 'bus').map((x) => x.field.key + '=' + (x.value ?? '?')).join(' '), 'pole=? shelter=yes bench=? bin=? lit=? departures_board=? tactile_paving=? wheelchair=?');
ok('checklist of a station', checklist({}, 'station').map((x) => x.field.key).join(), 'tactile_paving,wheelchair,wheelchair:description');

const A = (tags, op, ctx) => applyAnswer(tags, op, ctx);
ok('yes', A({ highway: 'bus_stop' }, { op: 'field', key: 'bench', value: 'yes' }), '{"highway":"bus_stop","bench":"yes"}');
ok('unknown removes only that tag', A({ highway: 'bus_stop', bench: 'yes', odd: 'x' }, { op: 'field', key: 'bench', value: null }), '{"highway":"bus_stop","odd":"x"}');
ok('unknown on an empty tag writes nothing (rule 8)', A({ highway: 'bus_stop' }, { op: 'field', key: 'bench', value: null }), '{"highway":"bus_stop"}');
ok('a value the form does not understand is not rewritten (rule 7)', A({ bench: 'wood' }, { op: 'field', key: 'bench', value: 'yes' }), '{"error":"other","key":"bench"}');
ok('a value the field does not offer is refused', A({}, { op: 'field', key: 'bench', value: 'maybe' }), '{"error":"value","key":"bench"}');
ok('lift note is text', A({}, { op: 'field', key: 'wheelchair:description', value: '  Lift di peron 1  ' }), '{"wheelchair:description":"Lift di peron 1"}');
ok('entrance code cleaned', A({ railway: 'train_station_entrance' }, { op: 'field', key: 'ref', value: ' a 1 ' }, { form: 'entrance' }), '{"railway":"train_station_entrance","ref":"A1"}');
ok('entrance type', A({ railway: 'train_station_entrance' }, { op: 'field', key: 'entrance', value: 'main' }, { form: 'entrance' }).entrance, 'main');
ok('free water removes its charge', A({ amenity: 'drinking_water', fee: 'yes', charge: '2000 IDR' }, { op: 'field', key: 'fee', value: 'no' }, { form: 'water' }), '{"amenity":"drinking_water","fee":"no"}');
ok('water: public counts as open to everyone', answerOf({ access: 'public' }, formFields('water').find((f) => f.key === 'access'), 'water'), '{"value":"yes"}');
ok('free parking removes the rate', A({ amenity: 'parking', fee: 'yes', charge: '5000 IDR/hour' }, { op: 'field', key: 'fee', value: 'no' }, { form: 'parking' }), '{"amenity":"parking","fee":"no"}');
ok('parking capacity is a number', A({ amenity: 'parking' }, { op: 'field', key: 'capacity', value: 'banyak' }, { form: 'parking' }), '{"error":"number","key":"capacity"}');
ok('parking rate', A({ amenity: 'parking' }, { op: 'rate', rate: { type: 'hourly', first: 5000, next: 3000 } }, { form: 'parking' }), '{"amenity":"parking","fee":"yes","charge":"5000 IDR/hour","charge:conditional":"3000 IDR/hour @ (stay > 1 hour)"}');
ok('a rate that makes no sense is refused', A({}, { op: 'rate', rate: { type: 'hourly', first: -1 } }), '{"error":"rate","key":"charge"}');
ok('ticket counter sells only tickets', A({ shop: 'ticket' }, { op: 'field', key: 'tickets:public_transport', value: 'only', typeId: 'ticket' }, { form: 'ticket' })['tickets:public_transport'], 'only');
ok('pole type', A({ highway: 'bus_stop' }, { op: 'pole', type: 'totem' }).pole, 'totem');
ok('second pole type joins', A({ pole: 'totem' }, { op: 'pole', type: 'flag' }).pole, 'totem;flag');
ok('pole type replaces "yes"', A({ pole: 'yes' }, { op: 'pole', type: 'flag' }).pole, 'flag');
ok('pole without type', A({}, { op: 'pole-exists', value: true }).pole, 'yes');
ok('"there is a pole" keeps its types', A({ pole: 'totem' }, { op: 'pole-exists', value: true }).pole, 'totem');
ok('no pole', A({ pole: 'yes' }, { op: 'pole-exists', value: false }).pole, 'no');
ok('pole unknown removes it', A({ pole: 'no', x: '1' }, { op: 'pole-exists', value: null }), '{"x":"1"}');
ok('a pole value the form does not know is left alone', A({ pole: 'lamp' }, { op: 'pole', type: 'flag' }), '{"error":"other","key":"pole"}');
ok('not a pole type', A({}, { op: 'pole', type: 'tree' }), '{"error":"value","key":"pole"}');
const bdg = { lat: -6.9, lon: 107.6 };
const jkt = { lat: -6.2, lon: 106.8 };
ok('e-money in Bandung: four cards', Object.keys(A({}, { op: 'payment', key: 'emoney', value: 'yes' }, { place: bdg })).length, '4');
ok('e-money in Jakarta: JakCard too', Object.keys(A({}, { op: 'payment', key: 'emoney', value: 'yes' }, { place: jkt })).includes('payment:ep_jakcard'), 'true');
ok('QRIS', A({}, { op: 'payment', key: 'payment:gpn_qris', value: 'yes' }), '{"payment:gpn_qris":"yes"}');
ok('not a payment button', A({}, { op: 'payment', key: 'payment:bitcoin', value: 'yes' }), '{"error":"key","key":"payment:bitcoin"}');
ok('payment states', paymentsOf({ 'payment:cash': 'yes', 'payment:ep_flazz': 'yes', 'payment:credit_cards': 'only' }, bdg).map((p) => p.value + (p.other ? '/' + p.other : '')).join(), 'yes,null,partial,null,null/only');
ok('operator', A({ operator: 'x', 'operator:wikidata': 'Q1' }, { op: 'operator', choice: 'PT KAI' }), '{"operator":"PT KAI"}');
ok('tag table: change, add and remove in one answer', A({ a: '1', b: '2' }, { op: 'raw', changes: { a: '3', c: ' 4 ', b: '' } }), '{"a":"3","c":"4"}');
ok('tag table: empty key refused', A({}, { op: 'raw', changes: { ' ': 'x' } }), '{"error":"key","key":" "}');
ok('tag table: 256 characters refused', A({}, { op: 'raw', changes: { note: 'x'.repeat(256) } }), '{"error":"long","key":"note"}');
ok('tag table: 255 characters allowed', A({}, { op: 'raw', changes: { note: 'x'.repeat(255) } }).note.length, '255');
ok('unknown answer', A({}, { op: 'nope' }), '{"error":"op","key":"nope"}');
ok('checkTags', [checkTags({ a: 'b' }), checkTags({ ' a': 'b' })], '[null,{"error":"key","key":" a"}]');
ok('same tags in another order', sameTags({ a: '1', b: '2' }, { b: '2', a: '1' }), 'true');

// ===== what belongs to a place =====
const station = N(1, 0, 0, { railway: 'station', name: 'Bandung', public_transport: 'station' });
const other = N(2, 400, 0, { railway: 'station', name: 'Ciroyom' });
const els = [
  station,
  other,
  N(10, 50, 20, { railway: 'platform', public_transport: 'platform', ref: '1' }),
  N(11, 30, -10, { railway: 'train_station_entrance', ref: 'A' }),
  N(12, -60, 40, { amenity: 'toilets' }),
  N(13, 250, 0, { amenity: 'toilets' }), // nearer to Ciroyom
  N(14, 500, 500, { amenity: 'parking' }), // far, but in the stop_area
  N(15, 20, 20, { shop: 'bakery' }),
  N(16, 10, 10, { amenity: 'bench' }), // not a facility the app knows: not a part
  N(17, 150, 0, { shop: 'car_repair' }), // a shop 150 m away is not the station's own
  N(18, 0, 150, { amenity: 'parking' }), // a parking 150 m away may be
  { type: 'relation', id: 20, members: [{ type: 'node', ref: 1, role: '' }, { type: 'node', ref: 14, role: '' }], tags: { public_transport: 'stop_area' } },
];
const get = getter(els);
const isFacility = (t) => !!(t.amenity === 'toilets' || t.shop);
const parts = partsOf(station, els, get, isFacility);
ok('station platforms', parts.platforms.map((p) => p.key), '["node/10"]');
ok('station entrances', parts.entrances.map((p) => p.key), '["node/11"]');
ok('station points: nearest station only, shops within 100 m, stop_area members too', parts.points.map((p) => `${p.key}:${p.point}`), '["node/15:null","node/12:toilet","node/18:parking","node/14:parking"]');
const stop = N(30, 1000, 0, { highway: 'bus_stop', name: 'Halte A' });
const stop2 = N(31, 1040, 0, { highway: 'bus_stop', name: 'Halte B' });
const busEls = [stop, stop2, N(32, 1010, 5, { amenity: 'vending_machine', vending: 'public_transport_tickets' }), N(33, 1030, 0, { amenity: 'taxi', taxi_vehicle: 'motorcycle' }), N(34, 1005, 0, { railway: 'train_station_entrance' })];
ok('bus stop: points within 30 m that are nearest to it, no entrances', partsOf(stop, busEls, getter(busEls)).points.map((p) => p.key), '["node/32"]');
ok('a train platform opens its station', stationNear(N(0, 40, 30), els, get), 'node/1');
ok('no station close by', stationNear(N(0, 900, 900), els, get), 'null');
ok('a toilet 10 m from the new one', similarNear('toilet', N(0, -55, 45), els, get).map((x) => x.key), '["node/12"]');
ok('nothing similar', similarNear('musala', N(0, -55, 45), els, get).length, '0');

// ===== entrances on walls: snapInput -> snapEntrance -> draft -> .osc (build order step 10) =====
// two buildings that share the wall 3-4, a footpath through the south wall, and a building far away
const walls = [
  N(101, 0, 0),
  N(102, 40, 0),
  N(103, 40, 20),
  N(104, 0, 20),
  N(105, 40, 40),
  N(106, 0, 40),
  N(107, 20, -10, {}),
  N(108, 20, 10, {}),
  N(109, 500, 500),
  N(110, 510, 500),
  N(111, 510, 510),
];
const bA = W(201, [101, 102, 103, 104, 101], { building: 'train_station', name: 'Stasiun' });
const bB = W(202, [104, 103, 105, 106, 104], { building: 'yes' });
const far = W(203, [109, 110, 111, 109], { building: 'yes' });
const foot = W(204, [107, 108], { highway: 'footway' });
const all = [...walls, bA, bB, far, foot];
const g2 = getter(all);
const tap = N(0, 10, 21); // on the shared wall, 1 m off
const input = snapInput(tap, all, g2);
ok('outlines near the tap only', input.outlines.map((w) => w.id), '[201,202]');
ok('paths', input.paths.map((w) => w.id), '[204]');
ok('nodes of those ways', [...input.nodes.keys()].sort().join(), '101,102,103,104,105,106,107,108');
const mp = [...all, { type: 'relation', id: 300, members: [{ type: 'way', ref: 203, role: 'outer' }], tags: { type: 'multipolygon', building: 'yes' } }];
const W2 = W(203, [109, 110, 111, 109], {}); // the outline is untagged, the multipolygon is the building
const mpEls = mp.map((e) => (e.type === 'way' && e.id === 203 ? W2 : e));
ok('outer way of a building multipolygon counts', snapInput(N(0, 505, 499), mpEls, getter(mpEls)).outlines.map((w) => w.id), '[203]');

const s = snapEntrance(tap, input, { kind: 'train' });
ok('shared wall: the point goes into both buildings', [s.action, s.inserts.map((i) => `${i.way}@${i.index}`).join()], '["insert","201@3,202@1"]');
const d = createDraft();
d.load(all);
let made;
d.apply('Tambah pintu masuk: Bandung', (tx) => (made = insertIntoWays(tx, s)));
const ch = d.toChange();
ok('one new node and two buildings changed, nothing else', ch.map((c) => `${c.action} ${c.type}/${c.id}`).sort().join(), 'create node/-1,modify way/201,modify way/202');
ok('wall A keeps its shape: the point sits between 103 and 104', d.get('way/201').nodes.join(), '101,102,103,-1,104,101');
ok('wall B too, in its own direction', d.get('way/202').nodes.join(), '104,-1,103,105,106,104');
ok('new entrance tags', d.get(made).tags, '{"railway":"train_station_entrance","entrance":"yes"}');
ok('it is on a wall', wallsOf(-1, d.all()), '[201,202]');
const p = d.get(made);
const along = (p.lon - 107.6) * 111320 * C;
const up = (p.lat + 6.9) * 111320;
ok('on the wall line (y = 20 m)', [along.toFixed(1), up.toFixed(1)], '["10.0","20.0"]');
ok('the change list passes the upload guard', seal(ch, { comment: 'test', uid: 7 }).ok, 'true');
const osc = toOsc(ch);
ok(
  '.osc: the new node, and both ways refer to it with their loaded versions',
  [
    /<create>\s*<node id="-1"/.test(osc),
    /<way id="201" version="1"[^>]*>(\s*<nd ref="[-\d]+"\s*\/>)*/.test(osc) && osc.includes('<nd ref="-1"'),
    (osc.match(/<nd ref="-1"/g) || []).length,
    osc.includes('train_station_entrance'),
  ],
  '[true,true,2,true]',
);
fs.writeFileSync(path.join(os.tmpdir(), 'rajutrute-entrance-on-wall.osc'), osc); // for reading back with osmium; not in the project
d.undo();
ok('one undo removes the point from both walls', [d.toChange().length, d.get('way/201').nodes.length, d.get('way/202').nodes.length], '[0,5,5]');

const free = snapEntrance(N(0, 300, 300), snapInput(N(0, 300, 300), all, g2), { kind: 'subway' });
ok('far from any wall: a free MRT entrance', [free.action, free.tags.railway], '["free","subway_entrance"]');
const off = snapEntrance(tap, input, { stick: false });
ok('stick switched off: free point at the tap', off.action, 'free');
const d2 = createDraft();
d2.load(all);
d2.apply('Tambah toilet', (tx) => addNode(tx, { lat: -6.9, lon: 107.6, tags: { amenity: 'toilets' } }));
ok('a facility point is one created node', d2.toChange().map((c) => `${c.action} ${c.type}/${c.id}`).join(), 'create node/-1');

// ===== review groups =====
ok(
  'review groups for Facilities mode',
  [
    kindOf({ type: 'way', id: 201, tags: { building: 'yes' } }),
    kindOf({ type: 'node', id: -1, tags: { railway: 'train_station_entrance' } }),
    kindOf({ type: 'node', id: -2, tags: { amenity: 'toilets' } }),
    kindOf({ type: 'node', id: 1, tags: { railway: 'station' } }),
    kindOf({ type: 'node', id: 2, tags: { railway: 'platform' } }),
    kindOf({ type: 'way', id: 3, tags: { highway: 'footway' } }),
    kindOf({ type: 'node', id: 4, tags: {} }),
  ],
  '["building","facility","facility","station","platform","road","node"]',
);

// ===== iD presets (toilets, shops) =====
const data = JSON.parse(fs.readFileSync(new URL('../src/data/presets-id.json', import.meta.url)));
ok('preset: toilets', presetFor({ amenity: 'toilets' }, data), 'amenity/toilets');
ok('preset: the most specific shop', presetFor({ shop: 'bakery' }, data), 'shop/bakery');
ok('preset: unknown shop type falls back to shop', presetFor({ shop: 'zzz' }, data), 'shop');
ok('preset: none', presetFor({ amenity: 'bench' }, data), 'null');
const tf = presetFields('amenity/toilets', {}, data);
ok('toilet fields, charge only when there is a fee', [tf.some((f) => f.id === 'gender'), tf.some((f) => f.id === 'charge_fee'), presetFields('amenity/toilets', { fee: 'yes' }, data).some((f) => f.id === 'charge_fee')], '[true,false,true]');
const F = (id) => tf.find((f) => f.id === id) ?? presetFields('amenity/toilets', { fee: 'yes' }, data).find((f) => f.id === id);
ok('check', readPresetField(F('changing_table'), { changing_table: 'yes' }), '{"value":"yes"}');
ok('check with another value', readPresetField(F('changing_table'), { changing_table: 'limited' }), '{"value":null,"other":"limited"}');
ok('check with another value is not rewritten', writePresetField(F('changing_table'), { changing_table: 'limited' }, 'yes'), '{"error":"other","key":"changing_table"}');
ok('radio value outside the options refused', writePresetField(F('wheelchair'), {}, 'maybe'), '{"error":"value","key":"wheelchair"}');
ok('combo takes typed values (as in iD)', writePresetField(F('toilets/disposal'), {}, 'composting'), '{"toilets:disposal":"composting"}');
ok('manyCombo', writePresetField(F('gender'), { male: 'no' }, ['female', 'unisex']), '{"male":"no","female":"yes","unisex":"yes"}');
ok('manyCombo: unticked is unknown, not "no"', writePresetField(F('gender'), { female: 'yes' }, []), '{}');
ok('manyCombo read', readPresetField(F('gender'), { female: 'yes', male: 'no' }), '{"value":["female"]}');
const pay = F('payment_multi_fee');
ok('multiCombo read keeps odd values as other', readPresetField(pay, { 'payment:cash': 'yes', 'payment:coins': 'only' }), '{"value":["cash"],"other":"payment:coins=only"}');
ok('multiCombo write leaves the odd one alone', writePresetField(pay, { 'payment:cash': 'yes', 'payment:coins': 'only' }, ['notes']), '{"payment:coins":"only","payment:notes":"yes"}');
ok('semiCombo', writePresetField(F('toilets/hands_drying'), {}, ['paper_towel', ' towel ', 'paper_towel']), '{"toilets:hands_drying":"paper_towel;towel"}');
ok('text cleared removes the tag', writePresetField(F('operator'), { operator: 'KAI' }, '  '), '{}');
ok('the entrance form starts with code, wheelchair, name', ENTRANCE_FIELDS.filter((f) => !f.more).map((f) => f.key).join(), 'ref,wheelchair,name');

// ===== map =====
ok('completeness colours', [levelOf({}, 'bus'), levelOf({ shelter: 'yes' }, 'bus'), levelOf({ tactile_paving: 'yes', wheelchair: 'no' }, 'station')], '["none","some","full"]');
const fc = placeFeatures({ places: [station, stop], points: [els[3], els[4]], preview: { lat: -6.9, lon: 107.6 }, walls: [[walls[2], walls[3]]], open: 'node/1' });
ok(
  'map features',
  fc.features.map((f) => `${f.properties.kind}${f.properties.label ? ':' + f.properties.label : ''}`).join(),
  'wall,station,bus,entrance:A,facility:Toilet,new',
);
ok(
  'map icons: places by checklist, points by type',
  fc.features.map((f) => f.properties.image ?? '-').join(),
  '-,rr:train:station,rr:bus-stop:none,rr:door:entrance,rr:toilet:facility,rr:plus:new',
);
ok(
  'icons of point types',
  [{ amenity: 'motorcycle_parking' }, { amenity: 'taxi', taxi_vehicle: 'motorcycle' }, { shop: 'bakery' }, { amenity: 'bench' }, { tourism: 'information', information: 'board' }].map((t) => iconOf(t)),
  '["motorbike","moped","store","marker","information"]',
);
ok('the point being added shows its own icon', placeFeatures({ preview: { lat: 0, lon: 0 }, adding: 'water' }).features[0].properties.image, 'rr:water:new');

console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
