<script setup>
// Halte tab of a bus route (DEBRIEF 5.4): the stop list as visits (platform with its stop position), and platforms near the
// route that are not in it yet. Tapping a row opens the stop. Bus stops near the route are loaded only when asked.
import { computed } from 'vue';
import { mdiBusStop, mdiMapSearch, mdiAlertCircleOutline, mdiMapMarkerPath } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { ALONG } from '../core/stops-along.js';

const k = (m) => (m ? `${m.type}/${m.ref}` : null);
const rows = fromDraft((d) => {
  const name = (m, fallback) => (m ? d.get(k(m))?.tags?.name || fallback : '');
  return state.visits.value.map((v, i) => {
    const pk = k(v.platform);
    const sk = k(v.stop);
    const many = pk && (state.pairs.value.get(pk)?.length ?? 0) > 1;
    let status = 'Platform dan titik henti';
    if (!v.stop) status = 'Belum ada titik henti';
    else if (!v.platform) status = 'Belum ada platform';
    else if (many) status = `Titik henti: ${name(v.stop, sk)}, ada ${state.pairs.value.get(pk).length} pilihan`;
    else status = `Titik henti: ${name(v.stop, sk)}`;
    const only = /_entry_only$/.test(v.platform?.role ?? v.stop?.role) ? 'naik saja' : /_exit_only$/.test(v.platform?.role ?? v.stop?.role) ? 'turun saja' : '';
    return { id: `${i}-${pk || sk}`, key: pk || sk, name: v.platform ? name(v.platform, 'Platform tanpa nama') : name(v.stop, 'Titik henti tanpa nama'), status, only, warn: !v.stop || !v.platform };
  });
});
const outside = computed(() => state.busButtons.value.filter((b) => !b.inRoute));
const AREA = {
  loading: 'Memuat halte di area peta…',
  'too-big': 'Area peta terlalu luas. Perbesar peta dulu.',
  error: 'Halte di area ini gagal dimuat.',
  done: 'Halte di area ini sudah dimuat.',
};
const hover = (key) => (state.hovered.value = key);
// "Muat semua halte di sepanjang rute": only for a route read from OSM (not the sample)
const canAlong = computed(() => state.source.value === 'osm');
const STOPPED = {
  'rate-limit': 'OSM meminta jeda. Coba lagi beberapa menit lagi.',
  busy: 'Server OSM sedang sibuk. Coba lagi nanti.',
  network: 'Koneksi terputus.',
};
const BUSY = ['loading', 'overpass', 'fetching', 'ask'];
// the fallback dialog: Overpass gave nothing after its tries, or loading what it found failed
const WHY = {
  empty: 'Overpass tidak mengembalikan halte apa pun.',
  remark: 'Overpass berhenti sebelum selesai.',
  invalid: 'Jawaban Overpass tidak bisa dibaca.',
  network: 'Overpass tidak bisa dihubungi.',
  'no-roads': 'Rute ini belum punya jalan yang ada di OSM.',
};
const fallback = computed(() => (state.along.value?.status === 'fallback' ? state.along.value : null));
const fallbackText = computed(() => {
  const a = fallback.value;
  if (!a) return '';
  if (typeof a.why === 'number' || ['empty', 'remark', 'invalid', 'network'].includes(a.why)) {
    const why = typeof a.why === 'number' ? `Overpass menjawab dengan kode ${a.why}.` : WHY[a.why];
    return `Setelah ${a.tries} percobaan, Overpass tidak memberi data. ${why}`;
  }
  return WHY[a.why] || 'Halte yang ditemukan Overpass gagal dimuat dari OSM.';
});
const alongText = computed(() => {
  const a = state.along.value;
  if (!a) return '';
  if (a.status === 'ask') return `Rute ini dimuat dalam ${a.count} bagian kecil, satu per satu. Hanya halte sampai 15 m dari jalan rute yang dicari.`;
  if (a.status === 'too-long') return `Rute ini terlalu panjang untuk dimuat sekaligus (${a.count} bagian). Muat per area peta dengan tombol di bawah.`;
  if (a.status === 'loading') return `Memuat bagian ${a.done + 1} dari ${a.total}…`;
  if (a.status === 'overpass') return a.wait ? `Overpass belum memberi data. Mencoba lagi dalam ${a.wait} detik (percobaan ${a.attempt + 1} dari ${a.tries})…` : `Mencari halte lewat Overpass, percobaan ${a.attempt} dari ${a.tries}…`;
  if (a.status === 'fetching') return 'Memuat halte yang ditemukan dari OSM…';
  if (a.status === 'done') return a.all ? 'Halte di sepanjang rute sudah dimuat.' : a.found ? `Selesai. ${a.found} platform baru ditemukan di sepanjang rute.` : 'Selesai. Tidak ada platform baru di sepanjang rute.';
  if (a.status === 'stopped') return `Berhenti setelah ${a.done} dari ${a.total} bagian. ${STOPPED[a.kind] || 'OSM menolak permintaan ini.'} Yang sudah dimuat tetap dipakai, tekan lagi untuk melanjutkan.`;
  if (a.status === 'cancelled') return `Dibatalkan setelah ${a.done} dari ${a.total} bagian. Yang sudah dimuat tetap dipakai.`;
  return '';
});
</script>

<template>
  <v-list density="compact" :selected="[state.busStop.value?.key]" color="primary">
    <v-list-subheader>{{ rows.length }} halte di rute, {{ state.routeWays.value.length }} jalan</v-list-subheader>
    <v-list-item
      v-for="r in rows"
      :key="r.id"
      :value="r.key"
      :prepend-icon="r.warn ? mdiAlertCircleOutline : mdiBusStop"
      :base-color="r.warn ? 'warning' : undefined"
      @click="actions.openBusStop(r.key)"
      @mouseenter="hover(r.key)"
      @mouseleave="hover(null)"
    >
      <v-list-item-title class="text-wrap">{{ r.name }}</v-list-item-title>
      <v-list-item-subtitle class="text-wrap">{{ r.status }}{{ r.only ? ', ' + r.only : '' }}</v-list-item-subtitle>
    </v-list-item>
    <v-list-item v-if="!rows.length" class="text-medium-emphasis">Belum ada halte</v-list-item>
    <template v-if="outside.length">
      <v-list-subheader>Platform di dekat rute, belum masuk ({{ outside.length }})</v-list-subheader>
      <v-list-item
        v-for="b in outside"
        :key="`${b.platform.type}/${b.platform.id}`"
        :value="`${b.platform.type}/${b.platform.id}`"
        :prepend-icon="mdiBusStop"
        class="text-medium-emphasis"
        @click="actions.openBusStop(`${b.platform.type}/${b.platform.id}`)"
        @mouseenter="hover(`${b.platform.type}/${b.platform.id}`)"
        @mouseleave="hover(null)"
      >
        <v-list-item-title class="text-wrap">{{ b.platform.tags?.name || 'Platform tanpa nama' }}</v-list-item-title>
        <v-list-item-subtitle>{{ Math.round(b.distance) }} m dari jalan rute</v-list-item-subtitle>
      </v-list-item>
    </template>
  </v-list>
  <div class="px-4 pb-2">
    <p class="text-caption text-medium-emphasis mb-2">
      Platform yang belum masuk rute baru terlihat setelah halte di sekitarnya dimuat: di sepanjang rute, atau di area peta.
    </p>
    <template v-if="canAlong">
      <v-btn
        :prepend-icon="mdiMapMarkerPath"
        size="small"
        variant="tonal"
        class="mb-2"
        :disabled="BUSY.includes(state.along.value?.status)"
        @click="actions.askAlong()"
      >
        Muat semua halte di sepanjang rute
      </v-btn>
      <template v-if="state.along.value">
        <v-progress-linear
          v-if="state.along.value.status === 'loading'"
          :model-value="(100 * state.along.value.done) / state.along.value.total"
          color="primary"
          class="mb-1"
        />
        <v-progress-linear v-else-if="['overpass', 'fetching'].includes(state.along.value.status)" indeterminate color="primary" class="mb-1" />
        <p v-if="alongText" class="text-caption mb-1">{{ alongText }}</p>
        <div v-if="state.along.value.status === 'ask'" class="d-flex ga-2 mb-2">
          <v-btn size="small" color="primary" variant="flat" @click="actions.loadAlong()">Muat</v-btn>
          <v-btn size="small" variant="text" @click="actions.cancelAlong()">Batal</v-btn>
        </div>
        <v-btn v-else-if="['loading', 'overpass', 'fetching'].includes(state.along.value.status)" size="small" variant="text" class="mb-2" @click="actions.cancelAlong()">Batal</v-btn>
      </template>
    </template>
    <v-dialog :model-value="!!fallback" persistent max-width="440">
      <v-card v-if="fallback">
        <v-card-title class="text-wrap px-6 pt-5">Halte belum bisa dimuat lewat Overpass</v-card-title>
        <v-card-text>
          <p class="mb-3">{{ fallbackText }}</p>
          <p v-if="fallback.count && fallback.count <= ALONG.maxBoxes">
            Bisa dimuat langsung dari API OSM: {{ fallback.count }} bagian kecil, satu per satu. Cara ini lebih lambat dan unduhannya
            besar, sekitar {{ Math.max(1, Math.round(fallback.count * 0.2)) }} MB untuk rute ini, karena OSM mengirim semua data di
            setiap bagian. Hanya halte sampai 15 m dari jalan rute yang dicari.
          </p>
          <p v-else-if="fallback.count">
            Rute ini terlalu panjang untuk dimuat lewat API OSM sekaligus ({{ fallback.count }} bagian). Muat per area peta dengan
            tombol "Muat halte di area ini".
          </p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="actions.cancelAlong()">Batal</v-btn>
          <v-btn v-if="fallback.count && fallback.count <= ALONG.maxBoxes" color="primary" variant="flat" @click="actions.loadAlong()">Pakai API OSM</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-btn :prepend-icon="mdiMapSearch" size="small" variant="tonal" :loading="state.areaLoad.value === 'loading'" @click="actions.loadAreaHere()">
      Muat halte di area ini
    </v-btn>
    <p v-if="state.areaLoad.value && state.areaLoad.value !== 'loading'" class="text-caption mt-1">{{ AREA[state.areaLoad.value] }}</p>
  </div>
  <v-divider />
</template>
