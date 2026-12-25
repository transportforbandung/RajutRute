<script setup>
// Routes mode: one open route. Tabs Halte (stops) · Masalah (issues) · Detail. Roads are added and removed on the map (step 3);
// this panel shows gaps, ordering and the state of the changes. Edits stay in this browser: nothing can be uploaded yet.
import { WEB } from '../osm/server.js';
import { ref, computed } from 'vue';
import { mdiAlertCircleOutline, mdiInformationOutline, mdiClose, mdiOpenInNew, mdiSort, mdiMapMarkerDistance, mdiContentCut, mdiClipboardCheckOutline } from '@mdi/js';
import { SPLIT } from '../core/route-split.js';
import { readMembers } from '../core/route-members.js';
import { state, actions, fromDraft } from '../store/app-state.js';
import TrainStations from './TrainStations.vue';
import BusStops from './BusStops.vue';
import RouteDetails from './RouteDetails.vue';

const props = defineProps({ missing: { type: Array, default: () => [] } });
const tab = ref('stops');

const members = fromDraft((d) => {
  const r = state.route.value;
  if (!r) return null;
  const get = (type, id) => d.get(`${type}/${id}`);
  const read = readMembers(r.members, get);
  const label = (m) => get(m.type, m.ref)?.tags?.name || 'Tanpa nama';
  return {
    stops: read.stops.map((m, i) => ({
      key: `${m.type}/${m.ref}`,
      id: `${i}-${m.type}/${m.ref}`,
      name: label(m),
      kind: /^stop/.test(m.role) ? 'Titik henti' : 'Platform',
      only: /_entry_only$/.test(m.role) ? 'naik saja' : /_exit_only$/.test(m.role) ? 'turun saja' : '',
    })),
    others: read.others.map(({ member: m }, i) => ({
      key: `${m.type}/${m.ref}`,
      id: `${i}-${m.type}/${m.ref}`,
      name: label(m),
      role: m.role,
    })),
    flags: read.flags,
    hailAndRide: read.ways.some((m) => m.role === 'hail_and_ride'),
    roads: read.ways.length,
  };
});

const FLAGS = {
  station_as_member: 'Stasiun tercantum sebagai anggota rute',
  platform_without_role: 'Platform tanpa peran (role)',
  old_role: 'Jalan dengan peran lama',
  unknown_member: 'Anggota yang tidak dikenali',
};
const roadName = (id) => {
  const w = state.getter()('way', id);
  return w?.tags?.name || `way/${id}`;
};
const gaps = fromDraft(() =>
  state.repair.value.gaps.map((g, n) => ({ n, metres: g.metres, after: roadName(state.routeWays.value[g.after]) })),
);
const issues = computed(() => {
  const m = members.value;
  if (!m) return [];
  const out = [];
  for (const k of state.chooseAgain.value) {
    const b = state.buttons.value.find((x) => `${x.station.type}/${x.station.id}` === k);
    out.push({ level: 'warning', text: `Pilih lagi halte di ${b?.station.tags?.name || 'stasiun'}`, detail: 'Jalur di dekat stasiun berubah', station: k });
  }
  const BUS = {
    'no-stop': ['warning', 'Platform tanpa titik henti'],
    'no-platform': ['warning', 'Titik henti tanpa platform'],
    'off-route': ['warning', 'Titik henti tidak di jalan rute'],
    'no-area': ['info', 'Platform dan titik henti belum satu stop_area'],
  };
  for (const b of state.busIssues.value)
    out.push({ level: BUS[b.kind][0], text: BUS[b.kind][1], detail: b.name, busStop: b.open });
  for (const id of state.splitChecks.value)
    out.push({ level: 'warning', text: 'Periksa urutan jalan setelah dipotong', detail: relName.value(id), key: null });
  for (const g of gaps.value)
    out.push({
      level: 'warning',
      text: g.metres ? `Celah ${g.metres} m` : 'Arah tidak menyambung',
      detail: `setelah ${g.after}`,
      gap: g.n,
    });
  if (state.route.value.tags?.['public_transport:version'] === undefined)
    out.push({ level: 'info', text: 'Tag public_transport:version=2 belum ada', key: null });
  if (props.missing.length)
    out.push({ level: 'warning', text: `${props.missing.length} anggota belum dimuat`, key: null });
  if (!m.stops.length && !m.hailAndRide)
    out.push({ level: 'info', text: 'Belum ada halte. Apakah rute ini berhenti di suatu tempat?', key: null });
  for (const f of m.flags)
    out.push({ level: 'info', text: FLAGS[f.type], detail: `${f.member}${f.role ? ', ' + f.role : ''}`, key: f.member });
  return out;
});

const tags = computed(() => state.route.value?.tags || {});
const osmLink = computed(() => (state.source.value === 'osm' && state.route.value.id > 0 ? `${WEB}/relation/${state.route.value.id}` : ''));
const readOnlyLabel = computed(() => (state.source.value === 'sample' ? 'Contoh, hanya baca' : 'Hanya baca'));
const version = fromDraft((d) => d.original(state.routeKey.value)?.version);
const ask = ref(''); // '' | 'discard' | 'close': which confirmation is open
function close() {
  if (state.hasChanges.value) ask.value = 'close';
  else actions.closeRoute();
}
function confirm() {
  actions.discardChanges();
  if (ask.value === 'close') actions.closeRoute();
  ask.value = '';
}
const orderResult = computed(() => (state.ordering.value?.status === 'done' ? state.ordering.value : null));
const roadsText = computed(() => {
  const r = state.roads.value;
  if (r.loading) return 'Memuat jalan di sekitar ujung rute…';
  return r.failed ? `${r.failed} titik gagal dimuat` : '';
});
function tapIssue(i) {
  if (i.station) actions.openStation(i.station);
  else if (i.busStop) actions.openBusStop(i.busStop);
  else if (i.gap !== undefined) actions.focusGap(i.gap);
  else if (i.key) pick(i.key);
}
const pick = (key) => actions.select(key);
const busEdit = computed(() => state.isBus.value && state.editable.value);
// split mode (DEBRIEF 5.3)
const relName = fromDraft((d) => (id) => {
  const t = d.get(`relation/${id}`)?.tags || {};
  return `${t.name || t.ref || (t.type === 'restriction' ? 'Larangan belok' : 'Relasi')} (relation/${id})`;
});
const splitText = computed(() => {
  const s = state.splitting.value;
  if (!s) return null;
  if (s.status === 'loading') return { type: 'info', text: 'Memuat relasi yang memakai jalan ini…' };
  if (s.status === 'loop') return { type: 'info', text: 'Bundaran: ketuk titik kedua di bundaran yang sama.', cancel: true };
  if (s.status !== 'error') return null;
  const turn = /^turn restriction (-?\d+) is unclear$/.exec(s.why || '');
  const WHY = {
    load: 'Relasi yang memakai jalan ini gagal dimuat. Ketuk titiknya lagi.',
    changed: 'Jalan berubah sejak titik ditampilkan. Ketuk titiknya lagi.',
    'already the end of this road': 'Titik ini sudah ujung jalan, tidak perlu dipotong.',
    'choose two different points on the loop': 'Pilih dua titik yang berbeda di bundaran.',
  };
  const text = turn ? `Larangan belok relation/${turn[1]} di sini tidak jelas setelah dipotong. Potong jalan ini di editor lain.` : WHY[s.why] || `Tidak bisa dipotong: ${s.why}`;
  return { type: 'warning', text, cancel: true };
});
const note = computed(() => state.splitNote.value);
// after splitting directions (DEBRIEF 5.8)
const dirNote = computed(() => state.dirNote.value);
const DIR_WARN = [
  [/^no ref/, () => 'Tanpa ref: route_master sebaiknya punya ref.'],
  [/^the route_master already has other routes/, () => 'route_master sudah punya rute lain: periksa arah ini belum ada di sana.'],
  [/^other relations contain this route: (.*)$/, (m) => `Relasi lain memuat rute ini: ${m[1]}. Periksa relasi itu.`],
];
const dirWarn = computed(() =>
  (dirNote.value?.warn ?? []).map((w) => {
    for (const [re, say] of DIR_WARN) {
      const m = re.exec(w);
      if (m) return say(m);
    }
    return w;
  }),
);
const hover = (key) => (state.hovered.value = key);
</script>

<template>
  <div v-if="state.route.value" class="d-flex flex-column h-100">
    <div class="pa-4 pb-2 flex-shrink-0">
      <div class="d-flex align-center">
        <div class="text-overline flex-grow-1">{{ tags.ref || 'Tanpa nomor' }}</div>
        <v-btn
          v-if="osmLink"
          :href="osmLink"
          target="_blank"
          rel="noopener noreferrer"
          :icon="mdiOpenInNew"
          size="small"
          variant="text"
          aria-label="Lihat di OSM"
          title="Lihat di OSM"
        />
        <v-btn :icon="mdiClose" size="small" variant="text" aria-label="Tutup rute" title="Tutup rute" @click="close()" />
      </div>
      <div class="text-h6 text-wrap">{{ tags.name || 'Rute tanpa nama' }}</div>
      <div class="d-flex flex-wrap ga-1 mt-1">
        <v-chip v-if="tags.network" size="small" label>{{ tags.network }}</v-chip>
        <v-chip v-if="state.readOnly.value" size="small" label color="secondary">{{ readOnlyLabel }}</v-chip>
        <v-chip v-if="state.source.value === 'osm'" size="small" label variant="text">
          <template v-if="state.route.value.id > 0">relation/{{ state.route.value.id }}, versi {{ version }}</template>
          <template v-else>Rute baru, belum diunggah</template>
        </v-chip>
        <v-chip v-if="state.hasChanges.value" size="small" label color="warning">Belum diunggah</v-chip>
      </div>
      <template v-if="state.editable.value">
        <p class="text-caption text-medium-emphasis mt-2">
          Ketuk jalan abu-abu untuk menambahkannya, ketuk jalan biru untuk menghapusnya.<template v-if="state.isBus.value"> Ketuk platform untuk memilih titik hentinya.</template> Perubahan hanya ada di peramban ini.
          Tinjau perubahan untuk mengunduh berkas .osc.
        </p>
        <div class="d-flex flex-wrap align-center ga-2 mt-2">
          <v-btn :prepend-icon="mdiSort" size="small" variant="tonal" color="primary" :disabled="state.splitMode.value" @click="actions.startOrder()">
            Urutkan jalan
          </v-btn>
          <v-btn
            :prepend-icon="mdiContentCut"
            size="small"
            :variant="state.splitMode.value ? 'flat' : 'tonal'"
            color="primary"
            :aria-pressed="state.splitMode.value"
            @click="actions.toggleSplit()"
          >
            {{ state.splitMode.value ? 'Selesai memotong' : 'Potong jalan' }}
          </v-btn>
          <v-btn v-if="state.hasChanges.value" :prepend-icon="mdiClipboardCheckOutline" size="small" variant="flat" color="primary" @click="actions.openReview()">
            Tinjau perubahan
          </v-btn>
          <v-btn v-if="state.hasChanges.value" size="small" variant="text" color="error" @click="ask = 'discard'">Buang perubahan</v-btn>
        </div>
        <div v-if="roadsText" class="d-flex align-center ga-2 mt-2 text-caption">
          <v-progress-circular v-if="state.roads.value.loading" indeterminate size="14" width="2" />
          {{ roadsText }}
          <v-btn v-if="!state.roads.value.loading && state.roads.value.failed" size="x-small" variant="text" @click="actions.retryRoads()">
            Coba lagi
          </v-btn>
        </div>
        <v-alert v-if="state.splitMode.value" type="info" variant="tonal" density="compact" class="mt-2" :icon="mdiContentCut">
          Mode potong: ketuk titik di simpang atau titik henti untuk memotong jalan. Ketuk jalan tidak berpengaruh. Setelah dipotong,
          kedua bagian tetap di rute; hapus bagian yang tidak dilewati dengan mode biasa.
          <div v-if="state.zoom.value < SPLIT.minZoom" class="text-caption mt-1">Perbesar peta untuk melihat titik potong.</div>
          <div v-else-if="state.splitArea.value === 'loading'" class="text-caption mt-1">Memuat jalan di layar untuk mencari simpang…</div>
          <div v-else-if="state.splitArea.value === 'error'" class="text-caption mt-1">Jalan di layar gagal dimuat. Geser peta sedikit untuk mencoba lagi.</div>
        </v-alert>
        <v-alert v-if="splitText" :type="splitText.type" variant="tonal" density="compact" class="mt-2">
          {{ splitText.text }}
          <template v-if="splitText.cancel" #append>
            <v-btn size="small" variant="text" @click="actions.cancelSplit()">Tutup</v-btn>
          </template>
        </v-alert>
        <v-alert v-if="note && !splitText" type="success" variant="tonal" density="compact" class="mt-2">
          {{ note.name }} dipotong menjadi {{ note.pieces }} bagian.
          <div v-if="note.extra" class="text-caption">
            {{ note.extra }} titik potong tambahan, di tempat rute lain masuk atau keluar bundaran.
          </div>
          <div v-if="note.others.length" class="text-caption">Ikut diubah: {{ note.others.map(relName).join(', ') }}.</div>
          <div v-if="note.unsure.length" class="text-caption">Periksa urutannya: {{ note.unsure.map(relName).join(', ') }}.</div>
        </v-alert>
        <v-alert v-if="dirNote" type="success" variant="tonal" density="compact" class="mt-2">
          <template v-if="dirNote.master">
            Dipisah menjadi dua rute. {{ dirNote.old }} sekarang route_master; nomornya tidak lagi membuka rute.
          </template>
          <template v-else>Rute untuk arah lain dibuat dan ditambahkan ke route_master.</template>
          <div v-for="w in dirWarn" :key="w" class="text-caption">{{ w }}</div>
          <div class="d-flex flex-wrap ga-1 mt-2">
            <v-btn
              v-for="(k, n) in dirNote.routes"
              :key="k"
              size="small"
              :variant="k === state.routeKey.value ? 'flat' : 'tonal'"
              color="primary"
              class="text-none"
              @click="actions.showRoute(k)"
            >
              Arah {{ n + 1 }}
            </v-btn>
            <v-btn size="small" variant="text" @click="actions.closeDirNote()">Tutup</v-btn>
          </div>
        </v-alert>
        <v-alert v-if="orderResult" :type="orderResult.ok ? 'success' : 'warning'" variant="tonal" density="compact" class="mt-2">
          <template v-if="orderResult.ok">
            Urutan lengkap tanpa celah<template v-if="orderResult.extra">, {{ orderResult.extra }} jalan dipakai ulang</template>.
          </template>
          <template v-else>
            Belum tersambung penuh: {{ orderResult.pieces }} bagian (sebelumnya {{ orderResult.before }}). Tutup celahnya dengan
            menambah jalan.
          </template>
          <div class="text-caption">Usulan tampil di peta. Terapkan?</div>
          <div class="d-flex ga-2 mt-2">
            <v-btn size="small" color="primary" variant="flat" @click="actions.applyOrder()">Terapkan</v-btn>
            <v-btn size="small" variant="text" @click="actions.cancelOrder()">Batal</v-btn>
          </div>
        </v-alert>
      </template>
    </div>
    <v-dialog :model-value="!!ask" max-width="420" @update:model-value="(v) => !v && (ask = '')">
      <v-card :title="ask === 'close' ? 'Tutup rute?' : 'Buang perubahan?'">
        <v-card-text>Semua perubahan pada rute ini akan hilang. Perubahan belum pernah diunggah.</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn @click="ask = ''">Batal</v-btn>
          <v-btn color="error" variant="flat" @click="confirm()">{{ ask === 'close' ? 'Buang dan tutup' : 'Buang' }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-tabs v-model="tab" density="compact" grow class="flex-grow-0 flex-shrink-0 border-b">
      <v-tab value="stops">Halte</v-tab>
      <v-tab value="issues">
        Masalah
        <v-badge v-if="issues.length" :content="issues.length" inline color="warning" />
      </v-tab>
      <v-tab value="details">Detail</v-tab>
    </v-tabs>
    <div class="flex-grow-1 overflow-y-auto">
      <v-tabs-window v-model="tab">
        <v-tabs-window-item value="stops">
          <TrainStations v-if="state.isTrain.value && state.editable.value" />
          <BusStops v-if="busEdit" />
          <v-list density="compact" :selected="[state.selected.value]" color="primary">
            <template v-if="!busEdit">
            <v-list-subheader>
              {{ members.stops.length }} halte, {{ members.roads }} jalan<template v-if="gaps.length">, {{ gaps.length }} celah</template>
            </v-list-subheader>
            <v-list-item
              v-for="s in members.stops"
              :key="s.id"
              :value="s.key"
              @click="pick(s.key)"
              @mouseenter="hover(s.key)"
              @mouseleave="hover(null)"
            >
              <v-list-item-title class="text-wrap">{{ s.name }}</v-list-item-title>
              <v-list-item-subtitle>{{ s.kind }}{{ s.only ? ', ' + s.only : '' }}</v-list-item-subtitle>
            </v-list-item>
            <v-list-item v-if="!members.stops.length" class="text-medium-emphasis">Belum ada halte</v-list-item>
            </template>
            <template v-if="members.others.length">
              <v-list-subheader>Anggota lain</v-list-subheader>
              <v-list-item
                v-for="o in members.others"
                :key="o.id"
                :value="o.key"
                @click="pick(o.key)"
                @mouseenter="hover(o.key)"
                @mouseleave="hover(null)"
              >
                <v-list-item-title class="text-wrap">{{ o.name }}</v-list-item-title>
                <v-list-item-subtitle>{{ o.key }}{{ o.role ? ', ' + o.role : '' }}</v-list-item-subtitle>
              </v-list-item>
            </template>
          </v-list>
        </v-tabs-window-item>
        <v-tabs-window-item value="issues">
          <v-list density="compact">
            <v-list-item
              v-for="(i, n) in issues"
              :key="n"
              :prepend-icon="i.gap !== undefined ? mdiMapMarkerDistance : i.level === 'warning' ? mdiAlertCircleOutline : mdiInformationOutline"
              :base-color="i.level === 'warning' ? 'warning' : undefined"
              @click="tapIssue(i)"
            >
              <v-list-item-title class="text-wrap">{{ i.text }}</v-list-item-title>
              <v-list-item-subtitle v-if="i.detail">{{ i.detail }}</v-list-item-subtitle>
            </v-list-item>
            <v-list-item v-if="!issues.length" class="text-medium-emphasis">Tidak ada masalah yang ditemukan</v-list-item>
          </v-list>
        </v-tabs-window-item>
        <v-tabs-window-item value="details">
          <RouteDetails v-if="tab === 'details'" />
        </v-tabs-window-item>
      </v-tabs-window>
    </div>
  </div>
</template>
