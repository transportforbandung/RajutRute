// PRESETS: iD's standard forms for toilets and shops (DEBRIEF 2, "Shops, toilets"; data from src/data/presets-id.json, ISC).
// Pure: the caller passes the data in. A field shows what the tags say; a value it does not offer is shown and left alone.

/** The preset of an element: the most specific one whose tags all match ('*' = any value). null if none. */
export function presetFor(tags = {}, data) {
  let best = null;
  for (const [id, p] of Object.entries(data?.presets || {})) {
    const t = Object.entries(p.tags);
    if (!t.every(([k, v]) => (v === '*' ? tags[k] != null : tags[k] === v))) continue;
    const score = t.filter(([, v]) => v !== '*').length * 10 + t.length;
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}
/** Field types this form can show; the others ('address', for example) stay in the tag table. */
const SHOWN = ['text', 'number', 'url', 'tel', 'email', 'identifier', 'schedule', 'localized', 'combo', 'typeCombo', 'radio', 'check', 'manyCombo', 'multiCombo', 'semiCombo'];
/** The fields of a preset: [{ id, key, keys, type, options, label, more }]. Fields whose prerequisite is not met are left out. */
export function presetFields(presetId, tags = {}, data) {
  const p = data?.presets?.[presetId];
  if (!p) return [];
  const all = [...p.fields.map((id) => [id, false]), ...p.moreFields.map((id) => [id, true])];
  return all
    .map(([id, more]) => ({ id, ...data.fields[id], more }))
    .filter((f) => SHOWN.includes(f.type) && (f.key || f.keys?.length))
    .filter((f) => !(f.type === 'manyCombo' && !f.keys?.length))
    .filter((f) => prerequisiteMet(f.prerequisiteTag, tags));
}
function prerequisiteMet(q, tags) {
  if (!q) return true;
  if (q.keyNot) return tags[q.keyNot] == null;
  if (q.valueNot !== undefined) return tags[q.key] != null && tags[q.key] !== q.valueNot;
  if (q.value !== undefined) return tags[q.key] === q.value;
  return tags[q.key] != null;
}
const list = (v) =>
  (v || '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);
/** multiCombo keys end with ':' ('payment:'): each option is a key of its own with the value yes or no. */
const subKeys = (f, tags) => {
  const known = (f.options || []).map((o) => f.key + o);
  const seen = Object.keys(tags).filter((k) => k.startsWith(f.key) && k.length > f.key.length);
  return [...new Set([...known, ...seen])];
};

/**
 * What a field shows: { value } where value is a string, a list (manyCombo, multiCombo, semiCombo: the options that are yes), or null;
 * plus { other } when a tag holds something the field cannot show (the form then leaves the field alone, rule 7).
 */
export function readPresetField(f, tags = {}) {
  if (f.type === 'manyCombo') {
    const v = f.keys.filter((k) => tags[k] === 'yes');
    const odd = f.keys.filter((k) => tags[k] != null && !['yes', 'no'].includes(tags[k]));
    return odd.length ? { value: v, other: odd.map((k) => `${k}=${tags[k]}`).join(', ') } : { value: v };
  }
  if (f.type === 'multiCombo') {
    const ks = subKeys(f, tags);
    const v = ks.filter((k) => tags[k] === 'yes').map((k) => k.slice(f.key.length));
    const odd = ks.filter((k) => tags[k] != null && !['yes', 'no'].includes(tags[k]));
    return odd.length ? { value: v, other: odd.map((k) => `${k}=${tags[k]}`).join(', ') } : { value: v };
  }
  const v = tags[f.key];
  if (f.type === 'semiCombo') return { value: list(v) };
  if (v == null) return { value: null };
  if (f.type === 'check') return ['yes', 'no'].includes(v) ? { value: v } : { value: null, other: v };
  if (f.type === 'radio') return (f.options || []).includes(v) ? { value: v } : { value: null, other: v };
  return { value: v }; // text and combo: iD allows typed values, so any value is shown as it is
}
/**
 * One answer: the new tags, or { error, key }. value: as readPresetField gives it ('' or null = unknown, the tag is removed).
 * Lists write only the options the form knows: a sub-key it shows as `other` is never touched.
 */
export function writePresetField(f, tags = {}, value) {
  const t = { ...tags };
  const read = readPresetField(f, tags);
  if (read.other !== undefined && !['manyCombo', 'multiCombo'].includes(f.type)) return { error: 'other', key: f.key };
  if (f.type === 'manyCombo' || f.type === 'multiCombo') {
    const want = new Set(value || []);
    const keys = f.type === 'manyCombo' ? f.keys : subKeys(f, tags);
    for (const k of keys) {
      if (tags[k] != null && !['yes', 'no'].includes(tags[k])) continue; // shown as other: left alone
      const o = f.type === 'manyCombo' ? k : k.slice(f.key.length);
      if (want.has(o)) t[k] = 'yes';
      else if (t[k] === 'yes') delete t[k]; // unticked: unknown again ("no" is never written by unticking)
    }
    for (const o of want) if (f.type === 'multiCombo' && !keys.includes(f.key + o)) return { error: 'value', key: f.key };
    return t;
  }
  if (f.type === 'semiCombo') {
    const v = [...new Set((value || []).map((x) => String(x).trim()).filter(Boolean))];
    if (v.length) t[f.key] = v.join(';');
    else delete t[f.key];
    return t;
  }
  const v = value == null ? '' : String(value).trim();
  if (!v) {
    delete t[f.key];
    return t;
  }
  if (f.type === 'check' && !['yes', 'no'].includes(v)) return { error: 'value', key: f.key };
  if (f.type === 'radio' && !(f.options || []).includes(v)) return { error: 'value', key: f.key };
  if (f.type === 'number' && !/^-?\d+(\.\d+)?$/.test(v)) return { error: 'number', key: f.key };
  t[f.key] = v;
  return t;
}

/** Indonesian names for option values the data has no translation for (DEBRIEF 8, gap 10). Shown next to the value. */
export const OPTION_LABELS = {
  flush: 'Siram',
  pitlatrine: 'Lubang',
  chemical: 'Kimia',
  bucket: 'Ember',
  yes: 'Ya',
  no: 'Tidak',
  private: 'Pribadi',
  permissive: 'Diizinkan',
  customers: 'Pelanggan',
  permit: 'Dengan izin',
  unknown: 'Tidak diketahui',
  male: 'Pria',
  female: 'Wanita',
  unisex: 'Uniseks',
  designated: 'Khusus',
  limited: 'Terbatas',
  electric_hand_dryer: 'Pengering listrik',
  paper_towel: 'Tisu',
  towel: 'Handuk',
  towel_cabinet: 'Handuk gulung',
  cash: 'Tunai',
  debit_cards: 'Kartu debit',
  credit_cards: 'Kartu kredit',
  electronic_purses: 'Uang elektronik',
  app: 'Aplikasi',
  contactless: 'Nirsentuh',
};
