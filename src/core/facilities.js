// FACILITIES: questions, and how answers become OSM tags. Unknown always means: write nothing.

// ===== Checklist, poles, entrances =====
// Facilities checklist: which tags exist, where they are written, and how answers become tags. Leaving an item unknown writes nothing.
export const POLES = [
  { value: 'traffic_sign', id: 'Rambu halte', en: 'Traffic sign' },
  { value: 'flag', id: 'Papan bendera', en: 'Flag' },
  { value: 'totem', id: 'Totem', en: 'Totem' },
  { value: 'stop_pole', id: 'Tiang sederhana', en: 'Simple stop pole' },
];
const YN = ['yes', 'no'],
  WH = ['yes', 'limited', 'no'];
export const FIELDS = [
  // on: where it may be written. Amenities always go on the platform, never on the station.
  {
    key: 'pole',
    type: 'multi',
    options: POLES.map((p) => p.value),
    on: ['platform'],
    modes: ['bus'],
    id: 'Tiang halte',
    en: 'Pole',
  },
  { key: 'shelter', values: YN, on: ['platform'], id: 'Peneduh', en: 'Shelter' },
  { key: 'bench', values: YN, on: ['platform'], id: 'Tempat duduk', en: 'Bench' },
  { key: 'bin', values: YN, on: ['platform'], id: 'Tempat sampah', en: 'Bin' },
  { key: 'lit', values: YN, on: ['platform'], id: 'Penerangan', en: 'Lighting' },
  {
    key: 'departures_board',
    values: ['realtime', 'timetable', 'no'],
    on: ['platform'],
    id: 'Papan jadwal',
    en: 'Departure board',
  },
  {
    key: 'tactile_paving',
    values: YN,
    on: ['platform', 'station'],
    group: 'access',
    id: 'Ubin pemandu',
    en: 'Tactile paving',
  },
  {
    key: 'wheelchair',
    values: WH,
    on: ['platform', 'station'],
    group: 'access',
    id: 'Akses kursi roda',
    en: 'Wheelchair access',
  },
  // lifts and escalators are not created or edited here: one optional line of text, never counted as missing
  {
    key: 'wheelchair:description',
    type: 'text',
    maxLength: 255,
    optional: true,
    on: ['station'],
    group: 'access',
    id: 'Catatan lift / eskalator',
    en: 'Lift / escalator note',
  },
];
/** target: 'platform' | 'station'; mode: 'bus' | 'train'. Station accessibility is only offered for trains. */
export const fieldsFor = (target, mode) =>
  FIELDS.filter(
    (f) =>
      f.on.includes(target) &&
      (!f.modes || f.modes.includes(mode)) &&
      !(target === 'station' && mode !== 'train'),
  );
const split = (v) =>
  (v || '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);
/** answer: value, null = unknown (removes the tag). Other tags are never touched. */
export function setField(tags, key, answer) {
  const t = { ...tags };
  if (answer == null || answer === '') delete t[key];
  else t[key] = answer;
  return t;
}
/** Pole: 'yes' | 'no' | null, or toggle one type. Several types are joined: totem;flag. Unknown existing values are kept. */
export function togglePole(tags, type) {
  const cur = split(tags.pole).filter((x) => x !== 'yes' && x !== 'no'),
    next = cur.includes(type) ? cur.filter((x) => x !== type) : [...cur, type];
  return setField(tags, 'pole', next.length ? next.join(';') : null);
}
export function poleState(tags) {
  const v = split(tags.pole);
  return {
    types: v.filter((x) => x !== 'yes' && x !== 'no'),
    exists: !v.length ? null : v.includes('no') && v.length === 1 ? false : true,
    needsType: v.length === 1 && v[0] === 'yes',
  };
}
export function completeness(tags, target, mode) {
  const f = fieldsFor(target, mode).filter((x) => !x.optional),
    done = f.filter((x) => tags[x.key] != null && !(x.key === 'pole' && tags.pole === 'yes'));
  return {
    done: done.length,
    total: f.length,
    missing: f.filter((x) => !done.includes(x)).map((x) => x.key),
  };
}
/** Small contradictions worth showing, never fixed automatically. */
export function facilityHints({ platforms = [], station = null }) {
  const out = [];
  for (const p of platforms) {
    const v = split(p.tags.pole);
    if (v.includes('no') && v.length > 1) out.push({ on: p.id, type: 'pole_no_and_type' });
    if (poleState(p.tags).needsType) out.push({ on: p.id, type: 'pole_type_missing' });
    if (p.tags.flag && !p.tags.pole) out.push({ on: p.id, type: 'old_flag_tag' });
  }
  const w = platforms.map((p) => p.tags.wheelchair).filter(Boolean);
  if (
    station?.tags.wheelchair === 'yes' &&
    w.length === platforms.length &&
    w.length &&
    w.every((x) => x === 'no')
  )
    out.push({ on: station.id, type: 'station_accessible_but_no_platform' });
  if (station)
    for (const f of FIELDS)
      if (!f.on.includes('station') && station.tags[f.key] != null)
        out.push({ on: station.id, type: 'belongs_on_platform', key: f.key });
  return out;
}
/** Station entrance form. Only the first three are shown at once; 'more' ones are folded away. */
export const ENTRANCE_FIELDS = [
  { key: 'ref', type: 'text', maxLength: 10, id: 'Kode pintu', en: 'Entrance code', hint: 'A, B, A1, B2' },
  { key: 'wheelchair', values: WH, id: 'Akses kursi roda', en: 'Wheelchair access' },
  { key: 'name', type: 'text', maxLength: 255, id: 'Nama pintu', en: 'Entrance name', hint: 'Pintu Utara' },
  {
    key: 'entrance',
    values: ['main', 'yes', 'entrance', 'exit', 'emergency'],
    more: true,
    wallOnly: true,
    id: 'Jenis pintu',
    en: 'Type',
  },
  { key: 'opening_hours', type: 'hours', more: true, id: 'Jam buka', en: 'Opening hours' },
  { key: 'level', type: 'text', maxLength: 10, more: true, id: 'Lantai', en: 'Level' },
  { key: 'description', type: 'text', maxLength: 255, more: true, id: 'Keterangan', en: 'Description' },
];
/** " a 1 " -> "A1". Several codes stay separated: "a1; a2" -> "A1;A2" */
export const cleanRef = (s) =>
  [
    ...new Set(
      (s || '')
        .split(/[;,]/)
        .map((x) => x.replace(/\s+/g, '').toUpperCase())
        .filter(Boolean),
    ),
  ].join(';');
/** entrance: {id,tags}; others: the station's other entrances. Warnings only, never blocks. */
export function entranceHints(entrance, others = [], stationName = '') {
  const out = [],
    own = cleanRef(entrance.tags.ref).split(';').filter(Boolean),
    n = (s) =>
      (s || '')
        .toLowerCase()
        .replace(/^stasiun\s+/, '')
        .trim();
  const kind = (t) => (t.railway || '') + '|' + (t.entrance || 'yes'); // the same code on a different type (e.g. entry-only A and exit-only A) is normal
  for (const o of others)
    if (o.id !== entrance.id && kind(o.tags) === kind(entrance.tags)) {
      const d = cleanRef(o.tags.ref)
        .split(';')
        .filter((x) => own.includes(x));
      if (d.length) out.push({ type: 'ref_already_used', ref: d.join(';'), by: o.id });
    }
  if (entrance.tags.name && stationName && n(entrance.tags.name) === n(stationName))
    out.push({ type: 'name_is_station_name' });
  if (
    entrance.tags.name &&
    /^(pintu|gate|exit|entrance)?\s*(?=[a-z\d])[a-z]?\d{0,2}$/i.test(entrance.tags.name.trim()) &&
    !entrance.tags.ref
  )
    out.push({
      type: 'name_looks_like_ref',
      ref: cleanRef(entrance.tags.name.replace(/^(pintu|gate|exit|entrance)\s*/i, '')),
    });
  return out;
}

// ===== Payment (ticketing, paid drinking water) =====
// Payment buttons for ticket counters and machines. E-money is one button that writes every card.
const EM = ['payment:ep_mandiri_emoney', 'payment:ep_flazz', 'payment:ep_brizzi', 'payment:ep_tapcash'],
  JAK = 'payment:ep_jakcard',
  ANY = 'payment:electronic_purses';
export const JAKARTA = { south: -6.38, north: -6.08, west: 106.68, east: 106.98 }; // rough box, easy to adjust
export const inJakarta = (p) =>
  !!p && p.lat >= JAKARTA.south && p.lat <= JAKARTA.north && p.lon >= JAKARTA.west && p.lon <= JAKARTA.east;
export const emoneyCards = (place) => (inJakarta(place) ? [...EM, JAK] : EM);
export const PAYMENTS = [
  { key: 'payment:cash', id: 'Tunai', en: 'Cash' },
  { key: 'payment:gpn_qris', id: 'QRIS', en: 'QRIS' },
  { key: 'emoney', group: true, id: 'Uang elektronik (e-money)', en: 'E-money cards' },
  { key: 'payment:debit_cards', id: 'Kartu debit', en: 'Debit card' },
  { key: 'payment:credit_cards', id: 'Kartu kredit', en: 'Credit card' },
];
/** 'yes' all accepted | 'partial' some | 'no' | null unknown */
export function emoneyState(tags, place) {
  const v = emoneyCards(place).map((k) => tags[k]);
  if (v.every((x) => x === 'yes')) return 'yes';
  if (v.some((x) => x === 'yes')) return 'partial';
  if (tags[ANY] === 'yes') return 'partial';
  return tags[ANY] === 'no' || v.every((x) => x === 'no') ? 'no' : null;
}
/** answer: 'yes' | 'no' | null. A card someone already recorded as "no" is kept. */
export function setEmoney(tags, answer, place) {
  const t = { ...tags };
  if (answer === 'yes') {
    for (const k of emoneyCards(place)) if (t[k] !== 'no') t[k] = 'yes';
    delete t[ANY];
    return t;
  }
  for (const k of [...EM, JAK]) delete t[k];
  if (answer === 'no') t[ANY] = 'no';
  else delete t[ANY];
  return t;
}

// ===== Drinking water =====
// Drinking water point. "Paid area" (who can reach it) and "Paid water" (does the water cost money) are separate questions.
export const WATER_FIELDS = [
  {
    key: 'access',
    id: 'Di dalam area berbayar?',
    en: 'Inside the paid area?',
    answers: [
      { value: 'customers', id: 'Ya, perlu tiket', en: 'Yes, ticket needed' },
      { value: 'yes', id: 'Tidak, untuk umum', en: 'No, open to everyone' },
    ],
  },
  {
    key: 'fee',
    id: 'Airnya berbayar?',
    en: 'Is the water paid?',
    answers: [
      { value: 'yes', id: 'Berbayar', en: 'Paid' },
      { value: 'no', id: 'Gratis', en: 'Free' },
    ],
  },
  {
    key: 'bottle',
    id: 'Bisa isi ulang botol?',
    en: 'Can you refill a bottle?',
    answers: [
      { value: 'yes', id: 'Ya', en: 'Yes' },
      { value: 'no', id: 'Tidak', en: 'No' },
    ],
  },
  {
    key: 'hot_water',
    id: 'Ada air panas?',
    en: 'Hot water?',
    answers: [
      { value: 'yes', id: 'Ya', en: 'Yes' },
      { value: 'no', id: 'Tidak', en: 'No' },
    ],
  },
  {
    key: 'cold_water',
    id: 'Ada air dingin?',
    en: 'Chilled water?',
    answers: [
      { value: 'yes', id: 'Ya', en: 'Yes' },
      { value: 'no', id: 'Tidak', en: 'No' },
    ],
  },
  { key: 'operator', type: 'text', suggest: 'station', id: 'Pengelola', en: 'Operator' },
  {
    key: 'wheelchair',
    id: 'Akses kursi roda',
    en: 'Wheelchair access',
    more: true,
    answers: ['yes', 'limited', 'no'].map((value) => ({ value })),
  },
  { key: 'level', type: 'text', id: 'Lantai', en: 'Level', more: true },
];
/** Which answer to highlight. Other mappers' equivalents are understood; anything else is shown as-is and never overwritten silently. */
export function waterAnswer(tags, key) {
  const v = tags[key];
  if (v == null) return { value: null };
  if (key === 'access') {
    if (['yes', 'public', 'permissive'].includes(v)) return { value: 'yes' };
    if (v === 'customers') return { value: 'customers' };
  }
  const f = WATER_FIELDS.find((x) => x.key === key);
  return f.answers?.some((a) => a.value === v) || f.type === 'text'
    ? { value: v }
    : { value: null, other: v };
}
export function setWater(tags, key, value) {
  const t = { ...tags };
  if (value == null || value === '') delete t[key];
  else if (waterAnswer(t, key).value !== value || !(key in t)) t[key] = value;
  if (key === 'fee' && value === 'no') delete t.charge;
  return t;
}
export const showPayment = (tags) => tags.fee === 'yes'; // then offer the same payment buttons as ticketing
/** The only Indonesian drinking water operator in the name suggestion index (checked in version 9.0.20261121). */
export const KNOWN_OPERATORS = [
  {
    name: 'Kereta Api Indonesia',
    tags: { operator: 'Kereta Api Indonesia', 'operator:wikidata': 'Q2745027' },
    rail: true,
  },
];
/** nearby = {operator name: times used around here}; rail = the point belongs to a train station */
export function suggestOperators(text = '', { nearby = {}, rail = false } = {}) {
  const q = text.trim().toLowerCase(),
    m = new Map();
  for (const o of KNOWN_OPERATORS) if (!o.rail || rail) m.set(o.name.toLowerCase(), { ...o, used: 0 });
  for (const [name, used] of Object.entries(nearby)) {
    const k = name.toLowerCase(),
      x = m.get(k);
    if (x) x.used += used;
    else m.set(k, { name, tags: { operator: name }, used });
  }
  return [...m.values()]
    .filter((o) => o.name.toLowerCase().includes(q))
    .sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
}
export function setOperator(tags, choice) {
  const t = { ...tags };
  delete t.operator;
  delete t['operator:wikidata'];
  return choice ? { ...t, ...(typeof choice === 'string' ? { operator: choice } : choice.tags) } : t;
}

// ===== Parking =====
// Car, motorcycle and bicycle parking. Simple questions first; the rate builder turns plain numbers into OSM's charge tags.
const yn = [
  { value: 'yes', id: 'Ya', en: 'Yes' },
  { value: 'no', id: 'Tidak', en: 'No' },
];
export const PARKING_FIELDS = [
  { key: 'covered', id: 'Beratap?', en: 'Covered?', answers: yn },
  {
    key: 'access',
    id: 'Siapa yang boleh parkir?',
    en: 'Who can park?',
    answers: [
      { value: 'yes', id: 'Umum', en: 'Everyone' },
      { value: 'customers', id: 'Penumpang / pelanggan', en: 'Passengers / customers' },
      { value: 'private', id: 'Petugas saja', en: 'Staff only' },
    ],
  },
  {
    key: 'fee',
    id: 'Berbayar?',
    en: 'Paid?',
    answers: [
      { value: 'yes', id: 'Berbayar', en: 'Paid' },
      { value: 'no', id: 'Gratis', en: 'Free' },
    ],
  },
  { key: 'charge', type: 'rate', onlyIf: { fee: 'yes' }, id: 'Tarif', en: 'Rate' },
  { key: 'capacity', type: 'number', more: true, id: 'Kapasitas', en: 'Capacity' },
  { key: 'operator', type: 'text', more: true, id: 'Pengelola', en: 'Operator' },
  {
    key: 'park_ride',
    only: ['parking'],
    more: true,
    id: 'Park and ride?',
    en: 'Park and ride?',
    answers: yn,
  },
  {
    key: 'parking',
    only: ['parking'],
    more: true,
    id: 'Jenis',
    en: 'Type',
    answers: ['surface', 'multi-storey', 'underground', 'rooftop'].map((value) => ({ value })),
  },
];
export const fieldsForParking = (amenity) =>
  PARKING_FIELDS.filter((f) => !f.only || f.only.includes(amenity));
const num = (v) => Number.isInteger(v) && v >= 0,
  hours = (n) => n + (n === 1 ? ' hour' : ' hours');
/** rate: {type:'flat',amount} | {type:'hourly',first,next?,max?}  (whole rupiah) -> {charge, 'charge:conditional'?} */
export function rateToTags(r) {
  if (r.type === 'flat') return num(r.amount) ? { charge: r.amount + ' IDR' } : null;
  if (r.type !== 'hourly' || !num(r.first)) return null;
  const next = r.next ?? r.first,
    c = [];
  if (!num(next) || (r.max != null && (!num(r.max) || r.max < r.first))) return null;
  if (next !== r.first) c.push(next + ' IDR/hour @ (stay > 1 hour)');
  if (r.max != null && next > 0)
    c.push(r.max + ' IDR @ (stay > ' + hours(1 + Math.floor((r.max - r.first) / next)) + ')'); // last full hour still under the cap
  return { charge: r.first + ' IDR/hour', ...(c.length ? { 'charge:conditional': c.join('; ') } : {}) };
}
/** Reads tags back into the form. Returns null for empty, {type:'other'} for anything it does not fully understand. */
export function tagsToRate(t) {
  if (!t.charge && !t['charge:conditional']) return null;
  const other = { type: 'other' },
    n = (s) => +s;
  const flat = /^(\d+)(?:\.00)? IDR$/.exec(t.charge || ''),
    hr = /^(\d+)(?:\.00)? IDR ?\/ ?(?:1 )?hour$/.exec(t.charge || '');
  if (flat) return t['charge:conditional'] ? other : { type: 'flat', amount: n(flat[1]) };
  if (!hr) return other;
  const r = { type: 'hourly', first: n(hr[1]) };
  for (const p of (t['charge:conditional'] || '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)) {
    const a = /^(\d+) IDR\/hour @ \(stay > 1 hour\)$/.exec(p),
      b = /^(\d+) IDR @ \(stay > \d+ hours?\)$/.exec(p);
    if (a && r.next == null) r.next = n(a[1]);
    else if (b && r.max == null) r.max = n(b[1]);
    else return other;
  }
  const again = rateToTags(r);
  return again && (again['charge:conditional'] || '') === (t['charge:conditional'] || '') ? r : other;
}
export function setRate(tags, r) {
  const t = { ...tags };
  delete t.charge;
  delete t['charge:conditional'];
  if (!r) return t;
  const x = rateToTags(r);
  return x ? { ...t, fee: 'yes', ...x } : tags;
}
export function setFee(tags, v) {
  const t = { ...tags };
  if (v == null) delete t.fee;
  else t.fee = v;
  if (v !== 'yes') {
    delete t.charge;
    delete t['charge:conditional'];
  }
  return t;
}
/** Example shown under the form so the user can check it: cost of parking n hours */
export function costOf(r, h) {
  if (r.type === 'flat') return r.amount;
  const c = r.first + Math.max(0, Math.ceil(h) - 1) * (r.next ?? r.first);
  return r.max != null ? Math.min(c, r.max) : c;
}
