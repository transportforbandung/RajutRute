// Indonesian words for OSM values and hints in Facilities mode (rule 11). Shown as plain text only (rule 13).
export const VALUE = {
  yes: 'Ya',
  no: 'Tidak',
  limited: 'Terbatas',
  designated: 'Khusus',
  realtime: 'Waktu nyata',
  timetable: 'Jadwal tercetak',
  surface: 'Di permukaan',
  'multi-storey': 'Bertingkat',
  underground: 'Bawah tanah',
  rooftop: 'Di atap',
};
/** Per key, where the same value means something else. */
const BY_KEY = {
  entrance: { main: 'Utama', yes: 'Biasa', entrance: 'Hanya masuk', exit: 'Hanya keluar', emergency: 'Darurat' },
};
/** The label of one answer: the field's own Indonesian text, else this list, else the raw value. */
export const answerLabel = (field, value) =>
  field.answers?.find((a) => a.value === value)?.id || BY_KEY[field.key]?.[value] || VALUE[value] || value;

export const PLACE_KIND = { station: 'Stasiun', bus: 'Halte bus', platform: 'Platform kereta' };

/** facilityHints() and entranceHints() types. */
export function hintText(h, name = (k) => k) {
  switch (h.type) {
    case 'pole_no_and_type':
      return 'Tiang: "tidak ada" ditulis bersama jenis tiang.';
    case 'pole_type_missing':
      return 'Ada tiang, tetapi jenisnya belum diisi.';
    case 'old_flag_tag':
      return 'Masih memakai tag lama flag=*. Isi jenis tiang di bawah.';
    case 'station_accessible_but_no_platform':
      return 'Stasiun ditandai bisa dengan kursi roda, tetapi semua platformnya tidak.';
    case 'belongs_on_platform':
      return `Tag ${h.key} ada di stasiun. Biasanya tag ini ditulis di platform.`;
    case 'ref_already_used':
      return `Kode ${h.ref} sudah dipakai pintu lain yang sejenis${name(`node/${h.by}`) ? ` (${name(`node/${h.by}`)})` : ''}. Periksa apakah kodenya benar.`;
    case 'name_is_station_name':
      return 'Nama pintu sama dengan nama stasiun. Biasanya kosongkan saja.';
    case 'name_looks_like_ref':
      return `Nama ini tampak seperti kode pintu. Isi kode "${h.ref}" saja?`;
    default:
      return h.type;
  }
}
/** places.js applyAnswer() errors. */
export const ERROR = {
  other: 'Nilai ini tidak dikenali formulir. Ubah lewat tabel tag.',
  value: 'Pilihan ini tidak tersedia.',
  number: 'Isi dengan angka.',
  long: 'Terlalu panjang: paling banyak 255 karakter.',
  key: 'Kunci tidak boleh kosong atau diawali spasi.',
  empty: 'Nilai tidak boleh kosong.',
  rate: 'Tarif tidak masuk akal. Periksa angkanya.',
  missing: 'Objek ini tidak ada lagi di draf.',
};

/** stop-routes.js addToRoute() reasons and checks (step 10b). */
export const STOP_ROUTE = {
  'already in this route': 'Sudah ada di rute ini.',
  'load the whole route first': 'Rute belum termuat lengkap.',
  'the route does not pass this stop': 'Rute ini tidak lewat titik henti ini. Pilih titik henti lain, atau "Nanti saja".',
  'which visit': 'Rute ini lewat di sini lebih dari sekali: pilih yang mana.',
  'listed with an unusual role: open the route': 'Halte ini tercatat dengan peran yang tidak biasa. Buka rutenya di mode Rute.',
  'roads have a gap or are out of order': 'Jalan rute ini terputus atau tidak berurutan, jadi posisinya bisa salah.',
  'existing stops are out of order': 'Halte yang sudah ada di rute ini tidak berurutan.',
  'stop is on the right-hand side': 'Halte ada di sisi kanan arah rute ini (misalnya halte di median).',
};
/** placeStopPosition() warnings and reasons. */
export const STOP_FIX = {
  'platform is on the right-hand side of the route': 'Halte ada di sisi kanan jalan.',
  'moved away from a junction or crossing': 'Digeser menjauhi simpang atau penyeberangan.',
  'too far from the route': 'Tidak ada jalan untuk bus dalam 40 m.',
  'road piece too short next to a junction': 'Potongan jalan terlalu pendek di dekat simpang.',
  'chosen road is not near': 'Jalan yang dipilih tidak ada dalam 40 m dari halte.',
};
const ROAD_TYPE = { motorway: 'tol', trunk: 'arteri utama', primary: 'primer', secondary: 'sekunder', tertiary: 'tersier', residential: 'permukiman', service: 'jalan servis', unclassified: 'lokal', living_street: 'lingkungan', busway: 'jalur bus' };
/** One road a new stop position could go on (roadChoices() in app-state.js): title and subtitle. */
export const roadTitle = (r) => r.name || `Jalan tanpa nama (way/${r.way})`;
export const roadSub = (r) =>
  [
    `${Math.round(r.distance)} m`,
    r.left ? 'sisi kiri' : 'sisi kanan',
    r.highway ? ROAD_TYPE[r.highway.replace(/_link$/, '')] || r.highway : null,
    r.routes ? `dilewati ${r.routes} rute bus` : 'belum ada rute bus',
  ]
    .filter(Boolean)
    .join(', ');

/** Why logging in or out did not work (state.account.error). */
export const LOGIN_ERRORS = {
  'not-allowed': 'Masuk ke server OSM utama tidak diizinkan dari alamat ini.',
  setup: 'Aplikasi belum didaftarkan untuk server ini.',
  revoke: 'Izin login belum dicabut di OSM. Cabut lewat Pengaturan → Aplikasi OAuth 2 di situs OSM.',
};
export const loginErrorText = (kind) => (kind ? LOGIN_ERRORS[kind] ?? 'Gagal masuk. Coba lagi.' : '');
