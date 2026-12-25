<script setup>
// One station of a train route (DEBRIEF 5.5 steps 3 to 5): the user picks the stop position on the route's track and the platform.
// No automatic pairing. Stop positions on other tracks are shown grey and cannot be picked. Saving is one draft step.
import { computed } from 'vue';
import { mdiArrowLeft, mdiPlus } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';

const s = computed(() => state.station.value);
const opts = computed(() => state.stationOpts.value);
const button = computed(() => state.buttons.value.find((b) => `${b.station.type}/${b.station.id}` === s.value?.key));
const name = computed(() => button.value?.station.tags?.name || 'Stasiun tanpa nama');
const kind = computed(() => (button.value?.station.tags?.railway === 'halt' ? 'Halte kereta' : 'Stasiun'));
const label = fromDraft((d) => (key, fallback) => d.get(key)?.tags?.name || d.get(key)?.tags?.ref || fallback);
const current = computed(() => {
  const p = state.picks.value.picks.get(s.value?.key);
  const k = (m) => (m ? `${m.type}/${m.ref}` : null);
  return { stop: k(p?.stop), platform: k(p?.platform) };
});
const changed = computed(() => s.value && (s.value.choice.stop !== current.value.stop || s.value.choice.platform !== current.value.platform));
const removing = computed(() => !s.value?.choice.stop && !s.value?.choice.platform && (current.value.stop || current.value.platform));
const NOTES = {
  far: 'Ketuk lebih dekat ke jalur rel rute ini.',
  switch: 'Terlalu dekat dengan wesel, perlintasan, atau titik henti lain. Ketuk sedikit lebih jauh.',
  existing: 'Sudah ada titik henti di jalur ini (dalam 150 m). Pilih dari daftar, atau tetap buat baru, misalnya untuk arah lain.',
};
const hover = (key) => (state.hovered.value = key);
const metres = (d) => (d < 1 ? 'di jalur' : `${Math.round(d)} m dari jalur`);
</script>

<template>
  <div v-if="s" class="d-flex flex-column h-100">
    <div class="pa-4 pb-2 flex-shrink-0">
      <v-btn :prepend-icon="mdiArrowLeft" size="small" variant="text" class="mb-2" @click="actions.closeStation()">Kembali ke rute</v-btn>
      <div class="text-overline">{{ kind }}</div>
      <div class="text-h6 text-wrap">{{ name }}</div>
      <p class="text-caption text-medium-emphasis">Pilih sendiri titik henti dan platformnya. Tombol stasiun tidak masuk ke rute.</p>
    </div>
    <div class="flex-grow-1 overflow-y-auto">
      <div v-if="s.status === 'loading'" class="d-flex align-center ga-3 pa-4">
        <v-progress-circular indeterminate size="20" width="2" />
        Memuat data di sekitar stasiun…
      </div>
      <v-alert v-else-if="s.status === 'error'" type="error" variant="tonal" density="compact" class="ma-4">
        Data di sekitar stasiun gagal dimuat.
        <template #append>
          <v-btn size="small" variant="text" @click="actions.openStation(s.key)">Coba lagi</v-btn>
        </template>
      </v-alert>
      <template v-else-if="opts">
        <v-list density="compact" :selected="[s.choice.stop]" color="primary">
          <v-list-subheader>Titik henti di jalur rute</v-list-subheader>
          <v-list-item
            v-for="e in opts.stops"
            :key="e.id"
            :value="`node/${e.id}`"
            :title="label(`node/${e.id}`, `Titik henti ${e.id}`)"
            :subtitle="`node/${e.id}`"
            @click="actions.choose('stop', `node/${e.id}`)"
            @mouseenter="hover(`node/${e.id}`)"
            @mouseleave="hover(null)"
          />
          <v-list-item v-if="!opts.stops.length" class="text-medium-emphasis">Belum ada titik henti di jalur rute.</v-list-item>
        </v-list>
        <div class="px-4">
          <v-btn
            v-if="state.addingStop.value !== s.key"
            :prepend-icon="mdiPlus"
            size="small"
            variant="tonal"
            :disabled="!state.editable.value"
            @click="actions.startAddStop()"
          >
            Tambah titik henti
          </v-btn>
          <v-alert v-else type="info" variant="tonal" density="compact">
            Ketuk jalur rel rute ini di peta, dekat stasiun.
            <template #append>
              <v-btn size="small" variant="text" @click="actions.cancelAddStop()">Batal</v-btn>
            </template>
          </v-alert>
          <v-alert v-if="s.note" :type="s.note === 'existing' ? 'warning' : 'info'" variant="tonal" density="compact" class="mt-2">
            {{ NOTES[s.note] }}
            <div v-if="s.note === 'existing'" class="mt-2">
              <v-btn size="small" variant="text" @click="actions.placeStopAt(s.pending, { force: true })">Tetap buat baru</v-btn>
            </div>
          </v-alert>
        </div>
        <v-list v-if="opts.otherTracks.length" density="compact">
          <v-list-subheader>Titik henti di jalur lain (tidak bisa dipilih)</v-list-subheader>
          <v-list-item
            v-for="e in opts.otherTracks"
            :key="e.id"
            :title="label(`node/${e.id}`, `Titik henti ${e.id}`)"
            :subtitle="`node/${e.id}`"
            disabled
          />
        </v-list>
        <v-list density="compact" :selected="[s.choice.platform]" color="primary">
          <v-list-subheader>Platform</v-list-subheader>
          <v-list-item
            v-for="p in opts.platforms"
            :key="`${p.type}/${p.id}`"
            :value="`${p.type}/${p.id}`"
            :title="label(`${p.type}/${p.id}`, `Platform ${p.type}/${p.id}`)"
            :subtitle="`${p.type}/${p.id}, ${metres(p.distance)}`"
            @click="actions.choose('platform', `${p.type}/${p.id}`)"
            @mouseenter="hover(`${p.type}/${p.id}`)"
            @mouseleave="hover(null)"
          >
            <template v-if="p.nextToRoute" #append>
              <v-chip size="x-small" label>di samping jalur</v-chip>
            </template>
          </v-list-item>
          <v-list-item v-if="!opts.platforms.length" class="text-medium-emphasis">Tidak ada platform di sekitar stasiun.</v-list-item>
        </v-list>
      </template>
    </div>
    <div class="d-flex ga-2 pa-4 border-t flex-shrink-0">
      <v-btn
        color="primary"
        variant="flat"
        :disabled="!changed || !state.editable.value || s.status !== 'ready'"
        @click="actions.saveStation()"
      >
        {{ removing ? 'Hapus dari rute' : 'Simpan pilihan' }}
      </v-btn>
      <v-btn variant="text" @click="actions.closeStation()">Batal</v-btn>
    </div>
  </div>
</template>
