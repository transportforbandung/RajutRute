<script setup>
// Facilities mode (DEBRIEF 6), organised by place: tapping a station or bus stop opens one card with its checklist, its parts
// (platforms, entrances, facility points) and the points that can be added there. Every answer and every new point is one
// draft step, in the same draft as Routes mode. Nothing is uploaded: "Tinjau perubahan" leads to the .osc file.
import { WEB } from '../osm/server.js';
import { computed } from 'vue';
import { mdiArrowLeft, mdiClose, mdiOpenInNew, mdiPlus, mdiMapMarkerPlus, mdiDownload, mdiMagnify, mdiCircle, mdiBusStop, mdiBusMultiple } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { hintText, PLACE_KIND } from './labels.js';
import { POINT_TYPES } from '../core/places.js';
import PlaceChecklist from './PlaceChecklist.vue';
import PointForm from './PointForm.vue';
import TagEditor from './TagEditor.vue';
import StopRoutes from './StopRoutes.vue';

const p = computed(() => state.place.value);
const open = computed(() => state.placeOpen.value);
const part = computed(() => state.partOpen.value);
const adding = computed(() => state.adding.value);
const sr = computed(() => state.stopRoutes.value);
const locked = computed(() => !!state.review.value || !!state.dirSplit.value);
const name = fromDraft((d) => (k) => {
  const t = d.get(k)?.tags || {};
  return t.name || t.ref || '';
});
const link = (e) => (e && e.id > 0 ? `${WEB}/${e.type}/${e.id}` : '');
const countText = (c) => (c.total ? `${c.done}/${c.total} terisi` : '');
const countColor = (c) => (!c.total || c.done === c.total ? 'success' : c.done ? 'warning' : undefined);
const typeLabel = (id) => POINT_TYPES.find((x) => x.id === id)?.label || 'Titik';
const partTitle = computed(() => {
  const x = part.value;
  if (!x) return '';
  if (x.kind !== 'point') return PLACE_KIND[x.kind];
  return x.type?.label || (x.element.tags?.shop ? 'Toko' : 'Fasilitas');
});
const pointLabel = (x) => {
  if (x.point) return typeLabel(x.point);
  return x.tags.shop ? 'Toko' : x.tags.amenity === 'toilets' ? 'Toilet' : 'Fasilitas';
};
const groups = computed(() => {
  const m = new Map();
  for (const x of open.value?.points ?? []) {
    const l = pointLabel(x);
    (m.get(l) || m.set(l, []).get(l)).push(x);
  }
  return [...m].map(([label, items]) => ({ label, items }));
});
const LOAD = {
  'too-big': 'Area terlalu luas. Perbesar peta dulu.',
  error: 'Gagal memuat. Coba lagi.',
  done: 'Halte dan stasiun di area ini sudah dimuat.',
};
const addingType = computed(() => POINT_TYPES.find((x) => x.id === adding.value?.type));
const snapText = computed(() => {
  const s = adding.value?.snap;
  if (!s) return '';
  if (s.action === 'use-existing') return 'Sudah ada pintu masuk di sini.';
  if (s.action === 'tag-node') return 'Memakai titik yang sudah ada di dinding bangunan.';
  if (s.action === 'insert')
    return adding.value.buildings > 1
      ? 'Disisipkan ke dinding bersama: kedua bangunan ikut berubah, bentuknya tetap.'
      : 'Disisipkan ke dinding bangunan. Bentuk bangunan tetap.';
  return adding.value.type === 'entrance' && adding.value.stick ? 'Tidak ada dinding dalam 8 m: pintu berdiri sendiri.' : 'Titik baru berdiri sendiri.';
});
function review() {
  try {
    actions.openReview();
  } catch {
    // locked or read only: the button is hidden then
  }
}
const canReview = computed(() => state.hasChanges.value && state.placeEditable.value && !state.dirSplit.value);
</script>

<template>
  <!-- adding a point: the next tap on the map places it (DEBRIEF 6.2, 6.3; no dragging) -->
  <!-- one stop, many routes (DEBRIEF 6.6): a new bus stop, or routes for an open one -->
  <StopRoutes v-if="sr" />
  <div v-else-if="adding" class="pa-4">
    <div class="text-overline">Tambah titik</div>
    <div class="text-h6 mb-2">{{ addingType?.label }}</div>
    <p v-if="!adding.snap" class="text-body-2 mb-2">
      {{ adding.type === 'entrance' ? 'Ketuk dinding bangunan stasiun di peta, di tempat pintunya.' : 'Ketuk peta di tempat titik ini berada.' }}
    </p>
    <v-switch
      v-if="adding.type === 'entrance'"
      :model-value="adding.stick"
      label="Tempel ke dinding (dalam 8 m)"
      color="primary"
      density="compact"
      hide-details
      @update:model-value="actions.setStick"
    />
    <template v-if="adding.snap">
      <v-alert :type="adding.snap.action === 'use-existing' ? 'info' : 'success'" variant="tonal" density="compact" class="my-2">
        {{ snapText }}
        <div v-if="adding.joinsPath" class="text-caption">Di titik jalan setapak yang menembus dinding.</div>
      </v-alert>
      <v-alert v-if="adding.similar.length" type="warning" variant="tonal" density="compact" class="mb-2">
        Sudah ada {{ addingType?.label.toLowerCase() }} dalam 20 m. Periksa dulu agar tidak dobel.
        <div class="mt-1">
          <v-btn v-for="x in adding.similar" :key="x.key" size="x-small" variant="outlined" class="mr-1" @click="actions.openPart(x.key)">
            Buka ({{ x.distance }} m)
          </v-btn>
        </div>
      </v-alert>
      <div class="text-caption text-medium-emphasis mb-2">Ketuk lagi di peta untuk memindahkannya.</div>
    </template>
    <div class="d-flex ga-2 mt-2">
      <v-btn
        color="primary"
        :disabled="!adding.snap"
        :prepend-icon="adding.snap?.action === 'use-existing' ? mdiMagnify : mdiPlus"
        @click="actions.confirmAdd()"
      >
        {{ adding.snap?.action === 'use-existing' ? 'Buka pintu itu' : 'Tambah' }}
      </v-btn>
      <v-btn variant="text" @click="actions.cancelAdd()">Batal</v-btn>
    </div>
  </div>

  <!-- one part: a platform's checklist or a point's form -->
  <div v-else-if="part" class="pa-4">
    <v-btn :prepend-icon="p?.key ? mdiArrowLeft : mdiClose" variant="text" size="small" class="mb-2 ml-n2" @click="actions.closePart()">
      {{ p?.key ? `Kembali ke ${name(p.key) || 'tempat ini'}` : 'Tutup' }}
    </v-btn>
    <div class="text-overline">{{ partTitle }}</div>
    <div class="d-flex align-center ga-2 mb-1">
      <div class="text-h6 text-wrap flex-grow-1">{{ name(part.key) || 'Tanpa nama' }}</div>
      <v-chip v-if="part.count?.total" size="small" label :color="countColor(part.count)">{{ countText(part.count) }}</v-chip>
    </div>
    <v-btn v-if="link(part.element)" :href="link(part.element)" target="_blank" rel="noopener noreferrer" :append-icon="mdiOpenInNew" size="x-small" variant="text" class="mb-2 ml-n2">
      Lihat di OSM
    </v-btn>
    <v-chip v-else size="x-small" label class="mb-2">Baru, belum diunggah</v-chip>
    <PlaceChecklist v-if="part.kind !== 'point'" :element-key="part.key" :items="part.checklist" />
    <PointForm v-else :part="part" />
    <v-expansion-panels variant="accordion" class="mt-2">
      <v-expansion-panel title="Semua tag">
        <v-expansion-panel-text>
          <TagEditor :element-key="part.key" :tags="part.element.tags" />
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <v-btn v-if="canReview" block color="primary" variant="tonal" class="mt-4" @click="review">Tinjau perubahan</v-btn>
  </div>

  <!-- one place: station or bus stop -->
  <div v-else-if="p?.key" class="pa-4">
    <v-btn :prepend-icon="mdiClose" variant="text" size="small" class="mb-2 ml-n2" @click="actions.closePlace()">Tutup</v-btn>
    <div v-if="p.status === 'loading'" class="d-flex align-center ga-2 text-body-2">
      <v-progress-circular indeterminate size="20" width="2" /> Memuat sekitar tempat ini…
    </div>
    <v-alert v-else-if="p.status === 'error' || !open" type="error" variant="tonal" density="compact">Gagal memuat tempat ini. Coba ketuk lagi.</v-alert>
    <template v-else>
      <div class="text-overline">{{ PLACE_KIND[open.kind] }}</div>
      <div class="d-flex align-center ga-2 mb-1">
        <div class="text-h6 text-wrap flex-grow-1">{{ open.element.tags.name || 'Tanpa nama' }}</div>
        <v-chip v-if="open.count.total" size="small" label :color="countColor(open.count)">{{ countText(open.count) }}</v-chip>
      </div>
      <v-btn v-if="link(open.element)" :href="link(open.element)" target="_blank" rel="noopener noreferrer" :append-icon="mdiOpenInNew" size="x-small" variant="text" class="mb-2 ml-n2">
        Lihat di OSM
      </v-btn>
      <v-alert v-for="(h, i) in open.hints" :key="i" type="warning" variant="tonal" density="compact" class="mb-2">{{ hintText(h) }}</v-alert>
      <v-alert v-if="!state.placeEditable.value" type="info" variant="tonal" density="compact" class="mb-2">Hanya baca: contoh rute tidak bisa diubah.</v-alert>

      <div class="text-subtitle-2 mt-2 mb-1">{{ open.kind === 'station' ? 'Stasiun' : 'Daftar periksa' }}</div>
      <PlaceChecklist :element-key="open.key" :items="open.checklist" />

      <template v-if="open.kind === 'bus' && state.placeEditable.value">
        <div class="text-subtitle-2 mt-3">Rute</div>
        <div class="text-caption text-medium-emphasis mb-1">Tambahkan halte ini ke beberapa rute sekaligus, dalam satu langkah.</div>
        <v-btn :prepend-icon="mdiBusMultiple" size="small" variant="outlined" :disabled="locked" @click="actions.findStopRoutes(open.key)">Tambah rute</v-btn>
      </template>

      <template v-if="open.kind === 'station'">
        <div class="text-subtitle-2 mt-3">Platform ({{ open.platforms.length }})</div>
        <v-list density="compact" class="py-0">
          <v-list-item
            v-for="x in open.platforms"
            :key="x.key"
            :title="x.tags.name || (x.tags.ref ? `Platform ${x.tags.ref}` : 'Platform tanpa nama')"
            @click="actions.openPart(x.key)"
          >
            <template #append>
              <v-chip size="x-small" label :color="countColor(x.count)">{{ countText(x.count) }}</v-chip>
            </template>
          </v-list-item>
          <v-list-item v-if="!open.platforms.length" class="text-medium-emphasis" title="Belum ada platform di sekitar stasiun ini." />
        </v-list>
        <div class="text-subtitle-2 mt-3">Pintu masuk ({{ open.entrances.length }})</div>
        <v-list density="compact" class="py-0">
          <v-list-item
            v-for="x in open.entrances"
            :key="x.key"
            :title="[x.tags.ref, x.tags.name].filter(Boolean).join(', ') || 'Pintu tanpa kode'"
            :subtitle="`${x.distance} m`"
            @click="actions.openPart(x.key)"
          />
          <v-list-item v-if="!open.entrances.length" class="text-medium-emphasis" title="Belum ada pintu masuk." />
        </v-list>
      </template>
      <div class="text-subtitle-2 mt-3 mb-1">Fasilitas ({{ open.points.length }})</div>
      <div v-if="!open.points.length" class="text-body-2 text-medium-emphasis">Belum ada fasilitas di sekitar sini.</div>
      <!-- grouped by type, nearest first: a large station has dozens -->
      <v-expansion-panels v-else variant="accordion" multiple>
        <v-expansion-panel v-for="g in groups" :key="g.label">
          <v-expansion-panel-title class="py-2">{{ g.label }} ({{ g.items.length }})</v-expansion-panel-title>
          <v-expansion-panel-text>
            <v-list density="compact" class="py-0">
              <v-list-item
                v-for="x in g.items"
                :key="x.key"
                :title="x.tags.name || g.label"
                :subtitle="`${x.distance} m`"
                @click="actions.openPart(x.key)"
              />
            </v-list>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>

      <template v-if="state.placeEditable.value && open.types.length">
        <div class="text-subtitle-2 mt-3 mb-1">Tambah</div>
        <div class="d-flex flex-wrap ga-1">
          <v-btn
            v-for="t in open.types"
            :key="t.id"
            :prepend-icon="mdiMapMarkerPlus"
            size="small"
            variant="outlined"
            :disabled="!!state.review.value || !!state.dirSplit.value"
            @click="actions.startAdd(t.id)"
          >
            {{ t.label }}
          </v-btn>
        </div>
      </template>

      <v-expansion-panels variant="accordion" class="mt-4">
        <v-expansion-panel title="Semua tag">
          <v-expansion-panel-text>
            <TagEditor :element-key="open.key" :tags="open.element.tags" />
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
      <v-btn v-if="canReview" block color="primary" variant="tonal" class="mt-4" @click="review">Tinjau perubahan</v-btn>
    </template>
  </div>

  <!-- nothing open -->
  <div v-else class="pa-4">
    <div class="text-h6 mb-2">Fasilitas</div>
    <p class="text-body-2 mb-2">Ketuk stasiun atau halte di peta untuk membuka daftar periksa dan fasilitasnya.</p>
    <p class="text-caption text-medium-emphasis mb-3">
      Stasiun selalu tampil. Halte bus tampil setelah areanya dimuat: perbesar peta ke sekitar halte, lalu muat.
    </p>
    <v-btn :prepend-icon="mdiDownload" variant="tonal" color="primary" :loading="state.placeLoad.value === 'loading'" @click="actions.loadPlacesHere()">
      Muat halte dan stasiun di sini
    </v-btn>
    <div
      v-if="LOAD[state.placeLoad.value]"
      class="text-caption mt-1"
      :class="state.placeLoad.value === 'done' ? 'text-medium-emphasis' : 'text-error'"
    >
      {{ LOAD[state.placeLoad.value] }}
    </div>
    <template v-if="state.placeEditable.value">
      <v-btn :prepend-icon="mdiBusStop" variant="outlined" class="mt-3" :disabled="locked" @click="actions.startNewStop()">Tambah halte bus</v-btn>
      <div class="text-caption text-medium-emphasis mt-1">Halte baru, titik hentinya, dan rute yang berhenti di sana dalam satu langkah.</div>
    </template>
    <div class="text-subtitle-2 mt-4 mb-1">Warna halte dan platform</div>
    <div class="d-flex flex-column ga-1 text-body-2">
      <span><v-icon color="success" size="small" :icon="mdiCircle" /> Daftar periksa lengkap</span>
      <span><v-icon color="warning" size="small" :icon="mdiCircle" /> Sebagian terisi</span>
      <span><v-icon color="grey" size="small" :icon="mdiCircle" /> Belum diisi</span>
    </div>
    <v-alert v-if="!state.placeEditable.value" type="info" variant="tonal" density="compact" class="mt-3">Hanya baca: contoh rute tidak bisa diubah.</v-alert>
    <v-btn v-if="canReview" block color="primary" variant="tonal" class="mt-4" @click="review">Tinjau perubahan</v-btn>
  </div>
</template>
