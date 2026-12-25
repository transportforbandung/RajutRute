<script setup>
// Halte tab of a train route: every station within 300 m of the route, in travel order, with what is picked there (DEBRIEF 5.5).
import { computed } from 'vue';
import { mdiTrain, mdiMapSearch } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';

const again = computed(() => new Set(state.chooseAgain.value));
const rows = fromDraft((d) =>
  state.buttons.value.map(({ station: s, distance }) => {
    const k = `${s.type}/${s.id}`;
    const p = state.picks.value.picks.get(k);
    const nameOf = (m) => (m ? d.get(`${m.type}/${m.ref}`)?.tags?.name || `${m.type}/${m.ref}` : '');
    let status = 'Belum dipilih';
    if (again.value.has(k)) status = 'Pilih lagi: jalur di sini berubah';
    else if (p?.stop && p?.platform) status = `Titik henti dan platform dipilih`;
    else if (p?.stop) status = 'Hanya titik henti, platform belum dipilih';
    else if (p?.platform) status = 'Hanya platform, titik henti belum dipilih';
    return {
      key: k,
      name: s.tags?.name || 'Stasiun tanpa nama',
      status,
      warn: again.value.has(k),
      done: !!(p?.stop && p?.platform),
      detail: [nameOf(p?.stop), nameOf(p?.platform)].filter(Boolean).join(', '),
      distance: Math.round(distance),
    };
  }),
);
const AREA = {
  loading: 'Memuat stasiun di area peta…',
  'too-big': 'Area peta terlalu luas. Perbesar peta dulu.',
  error: 'Stasiun di area ini gagal dimuat.',
  done: 'Stasiun di area ini sudah dimuat.',
};
const fileMissing = computed(() => Array.isArray(state.stationsFile.value) && !state.stationsFile.value.length);
</script>

<template>
  <v-list density="compact" :selected="[state.station.value?.key]" color="primary">
    <v-list-subheader>{{ rows.length }} stasiun dalam 300 m dari rute</v-list-subheader>
    <v-list-item
      v-for="r in rows"
      :key="r.key"
      :value="r.key"
      :prepend-icon="mdiTrain"
      :base-color="r.warn ? 'warning' : undefined"
      @click="actions.openStation(r.key)"
    >
      <v-list-item-title class="text-wrap">{{ r.name }}</v-list-item-title>
      <v-list-item-subtitle class="text-wrap">{{ r.status }}</v-list-item-subtitle>
      <v-list-item-subtitle v-if="r.detail" class="text-wrap">{{ r.detail }}</v-list-item-subtitle>
    </v-list-item>
    <v-list-item v-if="!rows.length" class="text-medium-emphasis">Belum ada stasiun yang diketahui di dekat rute.</v-list-item>
  </v-list>
  <div class="px-4 pb-2">
    <p v-if="fileMissing" class="text-caption text-medium-emphasis mb-2">
      Daftar stasiun mingguan belum tersedia. Muat stasiun dari OSM untuk area yang tampil di peta.
    </p>
    <v-btn
      :prepend-icon="mdiMapSearch"
      size="small"
      variant="tonal"
      :loading="state.areaLoad.value === 'loading'"
      @click="actions.loadAreaHere()"
    >
      Muat stasiun di area ini
    </v-btn>
    <p v-if="state.areaLoad.value && state.areaLoad.value !== 'loading'" class="text-caption mt-1">{{ AREA[state.areaLoad.value] }}</p>
  </div>
  <v-divider />
</template>
