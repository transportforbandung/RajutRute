// PLACES: Facilities mode (DEBRIEF 6), organised by place. Which loaded elements are stops and stations, what belongs to each
// one, which points can be added there, and how one answer becomes tags. Pure: no Vue, map, network or storage.
// Unknown always writes nothing (rule 8); a value the form does not understand is shown and never rewritten by it (rule 7).
import { isBusPlatform, asPoint } from './bus-route-stops.js';
import { isTrainPlatform, asStation } from './train-stops.js';
import { isEntrance } from './stations.js';
import { hav } from './route-editing.js';
import {
  FIELDS,
  POLES,
  ENTRANCE_FIELDS,
  WATER_FIELDS,
  PAYMENTS,
  fieldsFor,
  fieldsForParking,
  setField,
  togglePole,
  poleState,
  cleanRef,
  waterAnswer,
  setWater,
  setFee,
  setRate,
  setOperator,
  setEmoney,
  emoneyState,
} from './facilities.js';

/** Distances in metres. maxArea: largest map view, in square degrees, that "Muat area ini" loads (about zoom 15 at 1366 x 768). */
export const PLACE = { stationRadius: 300, busRadius: 30, shopRadius: 100, stationLoad: 300, busLoad: 60, similar: 20, near: 60, maxArea: 0.0016 };
export const MAX_TEXT = 255; // OSM's limit for keys and values

const key = (e) => `${e.type}/${e.id}`;
const dist = (a, b) => hav([a.lat, a.lon], [b.lat, b.lon]);
const isStation = (t = {}) => ['station', 'halt'].includes(t.railway);

/** 'station' (a train station or halt), 'bus' (a bus platform), 'platform' (a train platform) or null. */
export function placeKind(tags = {}) {
  if (isStation(tags)) return 'station';
  if (isTrainPlatform(tags)) return 'platform';
  if (isBusPlatform(tags)) return 'bus';
  return null;
}
/** Which checklist applies (facilities.js fieldsFor): target and mode. */
export const checklistOf = (kind) =>
  kind === 'station' ? { target: 'station', mode: 'train' } : { target: 'platform', mode: kind === 'bus' ? 'bus' : 'train' };
/** MRT stations get subway_entrance (DEBRIEF 6.2). */
export const entranceKind = (stationTags = {}) =>
  stationTags.station === 'subway' || stationTags.subway === 'yes' ? 'subway' : 'train';

// ===== Points that can be added (DEBRIEF 6.2, first set) =====
const has = (t, k, v) => (t[k] || '').split(';').map((x) => x.trim()).includes(v);
/** at: the places that offer it. form: which questions it gets. match: is an existing element of this type. */
export const POINT_TYPES = [
  { id: 'entrance', label: 'Pintu masuk', at: ['station'], form: 'entrance', match: (t) => isEntrance(t) },
  { id: 'toilet', label: 'Toilet', at: ['station'], form: 'preset', tags: { amenity: 'toilets' } },
  {
    id: 'musala',
    label: 'Musala',
    at: ['station'],
    form: 'basic',
    tags: { amenity: 'place_of_worship', religion: 'muslim', place_of_worship: 'musalla' },
    match: (t) => t.amenity === 'place_of_worship' && t.place_of_worship === 'musalla',
  },
  { id: 'ticket', label: 'Loket tiket', at: ['station'], form: 'ticket', tags: { shop: 'ticket', 'tickets:public_transport': 'yes' }, match: (t) => t.shop === 'ticket' },
  {
    id: 'ticket_machine',
    label: 'Mesin tiket',
    at: ['station', 'bus'],
    form: 'ticket',
    tags: { amenity: 'vending_machine', vending: 'public_transport_tickets' },
    match: (t) => t.amenity === 'vending_machine' && has(t, 'vending', 'public_transport_tickets'),
  },
  { id: 'water', label: 'Air minum', at: ['station'], form: 'water', tags: { amenity: 'drinking_water' } },
  { id: 'parking', label: 'Parkir mobil', at: ['station', 'bus'], form: 'parking', tags: { amenity: 'parking' } },
  { id: 'motorcycle_parking', label: 'Parkir motor', at: ['station', 'bus'], form: 'parking', tags: { amenity: 'motorcycle_parking' } },
  // not amenity=motorcycle_taxi (DEBRIEF 6.2)
  { id: 'ojek', label: 'Pangkalan ojek', at: ['station', 'bus'], form: 'basic', tags: { amenity: 'taxi', taxi_vehicle: 'motorcycle' } },
  {
    id: 'board',
    label: 'Papan informasi',
    at: ['bus'],
    form: 'basic',
    tags: { tourism: 'information', information: 'board', board_type: 'public_transport' },
    match: (t) => t.tourism === 'information' && t.information === 'board',
  },
];
const matches = (p, t) => (p.match ? p.match(t) : Object.entries(p.tags).every(([k, v]) => t[k] === v));
/** The point type of existing tags, or null. */
export const pointType = (tags = {}) => POINT_TYPES.find((p) => matches(p, tags)) || null;
/** Types offered at a place kind. A train platform has no list of its own: points belong to its station. */
export const typesAt = (kind) => POINT_TYPES.filter((p) => p.at.includes(kind));

/** Simple form for types without their own questions. */
export const BASIC_FIELDS = [
  { key: 'name', type: 'text', id: 'Nama', en: 'Name' },
  { key: 'operator', type: 'text', id: 'Pengelola', en: 'Operator' },
  { key: 'opening_hours', type: 'hours', id: 'Jam buka', en: 'Opening hours', hint: 'Contoh: Mo-Su 05:00-22:00' },
  { key: 'level', type: 'text', id: 'Lantai', en: 'Level', more: true },
  { key: 'description', type: 'text', id: 'Keterangan', en: 'Description', more: true },
];
/** Ticket counters and machines: what they sell, then the payment buttons (facilities.js PAYMENTS). */
export const TICKET_FIELDS = [
  {
    key: 'tickets:public_transport',
    only: ['ticket'],
    id: 'Yang dijual',
    en: 'What it sells',
    answers: [
      { value: 'only', id: 'Hanya tiket angkutan' },
      { value: 'yes', id: 'Juga barang lain' },
    ],
  },
  {
    key: 'tickets:public_transport_subscription',
    id: 'Bisa isi ulang kartu?',
    en: 'Card top-up?',
    answers: [
      { value: 'yes', id: 'Ya' },
      { value: 'no', id: 'Tidak' },
    ],
  },
  { key: 'name', type: 'text', id: 'Nama', en: 'Name' },
  { key: 'operator', type: 'text', id: 'Pengelola', en: 'Operator' },
  { key: 'opening_hours', type: 'hours', id: 'Jam buka', en: 'Opening hours', hint: 'Contoh: Mo-Su 05:00-22:00', more: true },
  { key: 'level', type: 'text', id: 'Lantai', en: 'Level', more: true },
];
/** The questions of a point form. form: a POINT_TYPES form; typeId for the ones that differ by type. */
export function formFields(form, typeId) {
  if (form === 'entrance') return ENTRANCE_FIELDS;
  if (form === 'water') return WATER_FIELDS;
  if (form === 'parking') return fieldsForParking(typeId === 'motorcycle_parking' ? 'motorcycle_parking' : 'parking');
  if (form === 'ticket') return TICKET_FIELDS.filter((f) => !f.only || f.only.includes(typeId));
  return BASIC_FIELDS;
}
const choicesOf = (f) => f.values || f.answers?.map((a) => a.value) || null;

/**
 * What a field shows: { value } (null = unknown) or { value: null, other } when the tag has a value the field does not offer.
 * Then the field only shows it; it is changed in the tag table (rule 7).
 */
export function answerOf(tags, f, form) {
  const v = tags[f.key];
  if (form === 'water' && f.answers) return waterAnswer(tags, f.key);
  if (f.key === 'pole') {
    const s = poleState(tags);
    const odd = s.types.filter((x) => !POLES.some((p) => p.value === x));
    return { value: tags.pole ?? null, pole: s, ...(odd.length || (s.exists === false && s.types.length) ? { other: tags.pole } : {}) };
  }
  if (v == null) return { value: null };
  const c = choicesOf(f);
  if (!c || f.type === 'text' || f.type === 'hours' || f.type === 'number') return { value: v };
  return c.includes(v) ? { value: v } : { value: null, other: v };
}
/** The checklist of a place, with answers. */
export function checklist(tags, kind) {
  const { target, mode } = checklistOf(kind);
  return fieldsFor(target, mode).map((f) => ({ field: f, ...answerOf(tags, f) }));
}

/** Every key and value within OSM's limits, no empty key. Returns null or { error, key }. */
export function checkTags(tags) {
  for (const [k, v] of Object.entries(tags)) {
    if (!k.trim() || k !== k.trim()) return { error: 'key', key: k };
    if ([...k].length > MAX_TEXT) return { error: 'long', key: k };
    if (typeof v !== 'string' || [...v].length > MAX_TEXT) return { error: 'long', key: k };
    if (!v.trim()) return { error: 'empty', key: k };
  }
  return null;
}
/** The tag table: { key: value }, '' removes the key. Trimmed. Any key may be edited here: the user sees exactly what changes. */
export function editAnyTags(tags, changes) {
  const t = { ...tags };
  for (const [k0, v0] of Object.entries(changes)) {
    const k = String(k0).trim();
    if (!k) return { error: 'key', key: k0 };
    const v = String(v0 ?? '').trim();
    if (v) t[k] = v;
    else delete t[k];
  }
  return t;
}

/**
 * One answer to tags. op:
 *   { op: 'field', key, value }      a question of the checklist or a form (null or '' = unknown: the tag is removed)
 *   { op: 'pole', type }             add or remove one pole type
 *   { op: 'pole-exists', value }     true, false or null
 *   { op: 'payment', key, value }    a payment button; key 'emoney' writes every card (setEmoney)
 *   { op: 'rate', rate }             parking rate (rateToTags), null removes
 *   { op: 'operator', choice }       a suggested operator or typed text
 *   { op: 'raw', changes }           the tag table
 * ctx: { form, place } (place = {lat, lon} for the e-money cards). Returns the new tags, or { error, key }.
 * Fields that show an `other` value are refused: only the tag table may change them.
 */
export function applyAnswer(tags, op, { form, place } = {}) {
  let t;
  switch (op?.op) {
    case 'field': {
      const f = (form ? formFields(form, op.typeId) : FIELDS).find((x) => x.key === op.key);
      if (f && answerOf(tags, f, form).other !== undefined) return { error: 'other', key: op.key };
      const v = typeof op.value === 'string' ? op.value.trim() : op.value;
      const value = op.key === 'ref' && form === 'entrance' ? cleanRef(v) || null : v === '' ? null : v;
      if (f && value != null && choicesOf(f) && !['text', 'hours', 'number'].includes(f.type) && !choicesOf(f).includes(value))
        return { error: 'value', key: op.key };
      if (f?.type === 'number' && value != null && !/^\d+$/.test(String(value))) return { error: 'number', key: op.key };
      if (form === 'water') t = setWater(tags, op.key, value);
      else if (form === 'parking' && op.key === 'fee') t = setFee(tags, value);
      else t = setField(tags, op.key, value == null ? null : String(value));
      break;
    }
    case 'pole': {
      if (!POLES.some((p) => p.value === op.type)) return { error: 'value', key: 'pole' };
      if (answerOf(tags, { key: 'pole' }).other !== undefined) return { error: 'other', key: 'pole' };
      t = togglePole(tags, op.type);
      break;
    }
    case 'pole-exists': {
      const s = poleState(tags);
      if (answerOf(tags, { key: 'pole' }).other !== undefined) return { error: 'other', key: 'pole' };
      if (op.value === true) t = s.types.length ? tags : setField(tags, 'pole', 'yes');
      else t = setField(tags, 'pole', op.value === false ? 'no' : null);
      break;
    }
    case 'payment': {
      if (op.key === 'emoney') t = setEmoney(tags, op.value, place);
      else if (PAYMENTS.some((p) => p.key === op.key && !p.group)) t = setField(tags, op.key, op.value);
      else return { error: 'key', key: op.key };
      break;
    }
    case 'rate': {
      t = setRate(tags, op.rate);
      if (op.rate && t === tags) return { error: 'rate', key: 'charge' };
      break;
    }
    case 'operator':
      t = setOperator(tags, op.choice);
      break;
    case 'raw':
      t = editAnyTags(tags, op.changes || {});
      if (t.error) return t;
      break;
    default:
      return { error: 'op', key: String(op?.op) };
  }
  return checkTags(t) || t;
}
/** Payment buttons with their state: 'yes' | 'no' | 'partial' (some cards) | null. */
export const paymentsOf = (tags, place) =>
  PAYMENTS.map((p) => {
    if (p.group) return { ...p, value: emoneyState(tags, place) };
    const v = tags[p.key] ?? null;
    return v == null || ['yes', 'no'].includes(v) ? { ...p, value: v } : { ...p, value: null, other: v };
  });

/** Same tags, ignoring order. */
export const sameTags = (a = {}, b = {}) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// ===== What belongs to a place =====
/**
 * elements: every loaded element; get(type, id). Parts of a station: train platforms, entrances and facility points within
 * PLACE.stationRadius whose nearest station is this one, plus every member of a stop_area that holds the station. Shops and other
 * points with only iD's forms count within PLACE.shopRadius: a station is surrounded by shops that are not its own. Parts of a bus
 * platform: facility points within PLACE.busRadius whose nearest bus platform is this one. isFacility(tags) adds other points
 * (shops, toilets: the iD forms). Returns { platforms, entrances, points }, each sorted by distance: { key, ..., distance, type }.
 */
export function partsOf(place, elements, get, isFacility = () => false) {
  const out = { platforms: [], entrances: [], points: [] };
  if (!place) return out;
  const kind = placeKind(place.tags);
  const homes = [];
  const pts = [];
  const areas = [];
  for (const e of elements) {
    const t = e.tags || {};
    if (e.type === 'relation' && t.public_transport === 'stop_area') areas.push(e);
    if (kind === 'station' ? isStation(t) : kind === 'bus' && isBusPlatform(t)) {
      const s = kind === 'station' ? asStation(e, get) : asPoint(e, get);
      if (s) homes.push(s);
      continue;
    }
    const what = isEntrance(t) ? 'entrance' : isTrainPlatform(t) ? 'platform' : pointType(t) || isFacility(t) ? 'point' : null;
    if (!what || (kind === 'bus' && what !== 'point')) continue;
    if (e.type === 'relation') continue;
    const p = asPoint(e, get);
    if (p) pts.push({ ...p, what });
  }
  const own = key(place);
  const inArea = new Set(
    areas.filter((a) => a.members.some((m) => `${m.type}/${m.ref}` === own)).flatMap((a) => a.members.map((m) => `${m.type}/${m.ref}`)),
  );
  const radius = kind === 'station' ? PLACE.stationRadius : PLACE.busRadius;
  for (const p of pts) {
    const d = dist(place, p);
    const r = p.what === 'point' && !pointType(p.tags) ? Math.min(radius, PLACE.shopRadius) : radius;
    const mine = inArea.has(key(p)) || (d <= r && !homes.some((h) => key(h) !== own && dist(h, p) < d));
    if (!mine) continue;
    const item = { key: key(p), type: p.type, id: p.id, lat: p.lat, lon: p.lon, tags: p.tags, distance: Math.round(d), point: pointType(p.tags)?.id ?? null };
    (p.what === 'entrance' ? out.entrances : p.what === 'platform' ? out.platforms : out.points).push(item);
  }
  for (const l of Object.values(out)) l.sort((a, b) => a.distance - b.distance || a.id - b.id);
  return out;
}
/** The nearest station within PLACE.stationRadius of a point (a tapped train platform opens its station). */
export function stationNear(p, elements, get) {
  let best = null;
  for (const e of elements) {
    if (!isStation(e.tags)) continue;
    const s = asStation(e, get);
    const d = s && dist(s, p);
    if (s && d <= PLACE.stationRadius && (!best || d < best.d)) best = { s, d };
  }
  return best ? key(best.s) : null;
}
/** Points of the same type close to `at`: shown before a new one is added, so it is not mapped twice (DEBRIEF 6.6 step 1). */
export function similarNear(typeId, at, elements, get) {
  const p = POINT_TYPES.find((x) => x.id === typeId);
  if (!p) return [];
  return elements
    .filter((e) => e.type !== 'relation' && matches(p, e.tags || {}))
    .map((e) => asPoint(e, get))
    .filter((x) => x && dist(x, at) <= PLACE.similar)
    .map((x) => ({ key: key(x), distance: Math.round(dist(x, at)), tags: x.tags }))
    .sort((a, b) => a.distance - b.distance);
}

/**
 * What snapEntrance() needs around a tap: building outlines (ways tagged building, and outer ways of building multipolygons),
 * paths, and a Map of their nodes plus entrances close by. Only ways with a point within PLACE.near metres count.
 */
export function snapInput(tap, elements, get) {
  const m = PLACE.near / 111320;
  const x = m / Math.cos((tap.lat * Math.PI) / 180);
  const inBox = (n) => n && Math.abs(n.lat - tap.lat) <= m && Math.abs(n.lon - tap.lon) <= x;
  const outer = new Set();
  for (const e of elements)
    if (e.type === 'relation' && e.tags?.type === 'multipolygon' && e.tags.building)
      for (const mb of e.members) if (mb.type === 'way' && (mb.role === 'outer' || mb.role === '')) outer.add(mb.ref);
  const outlines = [];
  const paths = [];
  const nodes = new Map();
  for (const e of elements) {
    if (e.type !== 'way') continue;
    const building = !!e.tags?.building || outer.has(e.id);
    if (!building && !e.tags?.highway) continue;
    const ns = e.nodes.map((n) => get('node', n));
    if (!ns.every(Boolean) || !ns.some(inBox)) continue;
    (building ? outlines : paths).push({ id: e.id, nodes: e.nodes, tags: e.tags || {} });
    for (const n of ns) nodes.set(n.id, n);
  }
  for (const e of elements) if (e.type === 'node' && isEntrance(e.tags) && inBox(e)) nodes.set(e.id, e);
  return { outlines, paths, nodes, points: [] };
}
/** The building outlines a node is part of (an entrance on a wall). */
export const wallsOf = (nodeId, elements) =>
  elements.filter((e) => e.type === 'way' && e.tags?.building && e.nodes.includes(nodeId)).map((e) => e.id);
