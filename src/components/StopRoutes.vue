<script setup>
// One stop, many routes (DEBRIEF 6.6), bus only: a new or existing bus stop, its stop position and stop_area, and the routes
// that drive past it. Routes without the stop start unticked; routes that have it are locked (this panel only adds).
// "Tambahkan" makes everything ONE draft step. Nothing is uploaded here.
import { computed, ref } from 'vue';
import { mdiArrowLeft, mdiClose, mdiPlus, mdiOpenInNew, mdiRefresh } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { STOP_ROUTE, STOP_FIX, roadTitle, roadSub } from './labels.js';

const sr = computed(() => state.stopRoutes.value);
const name = fromDraft((d) => (k) => d.get(k)?.tags?.name || '');
const routeName = (r) => [r.tags.ref, r.tags.name].filter(Boolean).join(', ') || `relation/${r.id}`;
const MODE = { share_taxi: 'Angkot', minibus: 'Minibus', trolleybus: 'Bus listrik' }; // plain buses need no word
const routeText = (r) => {
  if (r.has === 'complete') return 'Sudah ada di rute ini';
  if (r.has === 'platform only') return 'Hanya halte (platform) yang tercatat';
  if (r.has === 'stop only') return 'Hanya titik henti yang tercatat';
  return MODE[r.tags.route] || '';
};
const ticked = (r) => r.has !== 'no' || sr.value.ticks.includes(r.id);
const optionLabel = (o) => `${o.element?.tags?.name || o.key} (${o.distance} m)`;
const AREA = {
  'create-area': 'Halte dan titik henti disatukan dalam stop_area baru.',
  'add-to-area': 'Ditambahkan ke stop_area yang sudah ada.',
};
const groupList = computed(() => {
  const g = sr.value?.groups;
  if (!g) return [];
  return [
    { id: 'ours', title: 'Sisi kita (kiri jalan)', items: g.ours, open: true },
    { id: 'unknown', title: 'Arah belum diketahui', items: g.unknown, open: true },
    // also median platforms with doors on the right: must stay selectable
    { id: 'other', title: 'Sisi seberang', items: g.other, open: false },
  ].filter((x) => x.items.length);
});
const panels = ref(['ours', 'unknown']);
const failed = ref(false);
const canPickOurs = computed(() => (sr.value?.groups?.ours ?? []).some((r) => r.has === 'no' && !sr.value.ticks.includes(r.id)));
const applyText = computed(() => {
  const n = sr.value?.chosen ?? 0;
  if (!sr.value?.key) return n ? `Tambah halte ke ${n} rute` : 'Tambah halte';
  return n ? `Tambahkan ke ${n} rute` : 'Simpan titik henti';
});
function openRoute(id) {
  state.mode.value = 'routes';
  actions.openRoute(id).catch(() => {});
}
function apply() {
  failed.value = false;
  try {
    actions.applyStopRoutes();
  } catch {
    // a route changed since it was shown: the panel stays open with its answers
    failed.value = true;
  }
}
</script>

<template>
  <div class="pa-4">
    <v-btn :prepend-icon="sr.key ? mdiArrowLeft : mdiClose" variant="text" size="small" class="mb-2 ml-n2" @click="actions.closeStopRoutes()">
      {{ sr.key ? `Kembali ke ${name(sr.key) || 'halte'}` : 'Batal' }}
    </v-btn>
    <div class="text-overline">{{ sr.key ? 'Tambah rute' : 'Halte bus baru' }}</div>
    <div class="text-h6 text-wrap mb-2">{{ sr.key ? name(sr.key) || 'Halte tanpa nama' : sr.name || 'Tanpa nama' }}</div>

    <!-- a new stop: placed by a tap (no dragging), name optional -->
    <template v-if="!sr.key">
      <p v-if="sr.status === 'placing'" class="text-body-2 mb-2">Ketuk peta di tepi jalan, di tempat halte berada.</p>
      <template v-else>
        <v-text-field
          :model-value="sr.name"
          label="Nama halte (boleh kosong)"
          density="compact"
          variant="outlined"
          maxlength="255"
          hide-details="auto"
          class="mb-2"
          @update:model-value="actions.setNewStopName"
        />
        <v-alert v-if="sr.similar.length" type="warning" variant="tonal" density="compact" class="mb-2">
          Sudah ada halte dalam 20 m. Periksa dulu agar tidak dobel.
          <div class="mt-1">
            <v-btn v-for="x in sr.similar" :key="x.key" size="x-small" variant="outlined" class="mr-1 mb-1" @click="actions.openPlace(x.key)">
              {{ x.name || 'Halte' }} ({{ x.distance }} m)
            </v-btn>
          </div>
        </v-alert>
        <div class="text-caption text-medium-emphasis mb-2">Ketuk lagi di peta untuk memindahkannya.</div>
      </template>
    </template>

    <div v-if="sr.status === 'loading'" class="d-flex align-center ga-2 text-body-2 my-2">
      <v-progress-circular indeterminate size="20" width="2" /> Memuat jalan dan rute di sekitar halte…
    </div>
    <v-alert v-else-if="sr.status === 'error'" type="error" variant="tonal" density="compact" class="my-2">
      Gagal memuat sekitar halte.
      <template #append>
        <v-btn v-if="sr.key" size="small" variant="text" :prepend-icon="mdiRefresh" @click="actions.findStopRoutes(sr.key)">Coba lagi</v-btn>
      </template>
    </v-alert>

    <template v-else-if="sr.status === 'ready'">
      <!-- the stop position: link, "is it this one?", create, or not now (DEBRIEF 5.6) -->
      <div class="text-subtitle-2 mt-2">Titik henti di jalan</div>
      <div class="text-caption text-medium-emphasis mb-1">
        {{
          sr.search === 'found'
            ? 'Titik henti untuk halte ini sudah ada.'
            : sr.search === 'ask'
              ? 'Apakah ini titik hentinya?'
              : sr.fix.why
                ? STOP_FIX[sr.fix.why] || sr.fix.why
                : 'Belum ada titik henti. Usulan titik baru tampil di peta.'
        }}
      </div>
      <v-radio-group :model-value="sr.answer" density="compact" hide-details class="mb-1" @update:model-value="actions.setStopAnswer">
        <v-radio v-for="o in sr.options" :key="o.key" :value="o.key" :label="optionLabel(o)" />
        <v-radio v-if="!sr.fix.why && sr.search !== 'found'" value="create" :label="sr.search === 'ask' ? 'Bukan, buat titik baru' : 'Buat titik henti di jalan'" />
        <v-radio value="none" label="Nanti saja" />
      </v-radio-group>
      <template v-if="sr.answer === 'create' && sr.roads.length > 1">
        <div class="text-caption mb-1">Di jalan mana? Arahkan ke pilihan untuk melihatnya di peta.</div>
        <v-radio-group :model-value="sr.road" density="compact" hide-details class="mb-1" @update:model-value="actions.setStopRoad">
          <v-radio
            v-for="r in sr.roads"
            :key="r.way"
            :value="r.way"
            :label="`${roadTitle(r)} (${roadSub(r)})`"
            @mouseenter="state.hovered.value = `way/${r.way}`"
            @mouseleave="state.hovered.value = null"
          />
        </v-radio-group>
      </template>
      <div v-if="sr.answer === 'create'" class="text-caption text-medium-emphasis mb-1">
        <div v-for="w in sr.fix.warn" :key="w">{{ STOP_FIX[w] || w }}</div>
        <div>{{ sr.fix.action === 'tag-existing-node' ? 'Memakai titik jalan yang sudah ada.' : 'Titik baru disisipkan ke jalan.' }}</div>
      </div>
      <div v-if="AREA[sr.areaPlan?.action]" class="text-caption text-medium-emphasis mb-1">{{ AREA[sr.areaPlan.action] }}</div>
      <template v-if="sr.areaPlan?.action === 'ask-area'">
        <div class="text-caption mb-1">Pilih stop_area untuk pasangan ini:</div>
        <v-radio-group :model-value="sr.area" density="compact" hide-details class="mb-1" @update:model-value="actions.setStopArea">
          <v-radio v-for="a in sr.areaPlan.areas" :key="a" :value="a" :label="name(`relation/${a}`) || `relation/${a}`" />
          <v-radio v-if="sr.areaPlan.orCreate" value="create" label="Buat stop_area baru" />
        </v-radio-group>
      </template>

      <!-- routes that drive past (DEBRIEF 6.6) -->
      <div class="d-flex align-center mt-3">
        <div class="text-subtitle-2 flex-grow-1">Rute yang lewat ({{ sr.routes.length }})</div>
        <v-btn v-if="canPickOurs" size="x-small" variant="text" @click="actions.tickOurSide()">Pilih semua di sisi kita</v-btn>
      </div>
      <div class="text-caption text-medium-emphasis mb-1">Lewat belum tentu berhenti: centang hanya rute yang berhenti di sini.</div>
      <div v-if="!sr.routes.length" class="text-body-2 text-medium-emphasis">Tidak ada rute bus yang lewat di sini.</div>
      <v-expansion-panels v-else variant="accordion" multiple v-model="panels">
        <v-expansion-panel v-for="g in groupList" :key="g.id" :value="g.id">
          <v-expansion-panel-title class="py-2">{{ g.title }} ({{ g.items.length }})</v-expansion-panel-title>
          <v-expansion-panel-text>
            <div v-for="r in g.items" :key="r.id" class="py-1">
              <v-checkbox
                :model-value="ticked(r)"
                :disabled="r.has !== 'no'"
                :label="routeName(r)"
                :messages="routeText(r)"
                density="compact"
                @update:model-value="(on) => actions.tickStopRoute(r.id, on)"
              />
              <v-checkbox
                v-if="r.has === 'platform only' || r.has === 'stop only'"
                :model-value="sr.ticks.includes(r.id)"
                label="Lengkapi"
                density="compact"
                hide-details
                class="ml-8"
                @update:model-value="(on) => actions.tickStopRoute(r.id, on)"
              />
              <div v-if="sr.results[r.id]" class="ml-8 text-body-2">
                <div v-if="sr.results[r.id].status === 'loading'" class="d-flex align-center ga-2">
                  <v-progress-circular indeterminate size="16" width="2" /> Memuat rute…
                </div>
                <div v-else-if="sr.results[r.id].status === 'error'" class="text-error">
                  Gagal memuat rute.
                  <v-btn size="x-small" variant="text" @click="actions.retryStopRoute(r.id)">Coba lagi</v-btn>
                </div>
                <template v-else>
                  <div v-if="sr.results[r.id].ok">
                    {{ sr.results[r.id].after ? `Ditambahkan setelah ${sr.results[r.id].after}` : 'Ditambahkan di awal rute' }}
                  </div>
                  <div v-else class="text-warning">{{ STOP_ROUTE[sr.results[r.id].why] || sr.results[r.id].why }}</div>
                  <div v-if="sr.results[r.id].visits" class="d-flex flex-wrap ga-1 my-1">
                    <v-btn v-for="(x, i) in sr.results[r.id].visits" :key="i" size="x-small" variant="outlined" @click="actions.setStopVisit(r.id, i)">
                      Lewat ke-{{ i + 1 }}
                    </v-btn>
                  </div>
                  <div v-else-if="sr.visit[r.id] != null" class="text-caption">Lewat ke-{{ sr.visit[r.id] + 1 }}
                    <v-btn size="x-small" variant="text" @click="actions.setStopVisit(r.id, undefined)">Ganti</v-btn>
                  </div>
                  <div v-for="c in sr.results[r.id].check" :key="c" class="text-caption text-warning">{{ STOP_ROUTE[c] || c }}</div>
                  <v-checkbox
                    v-if="sr.results[r.id].needSure"
                    :model-value="sr.sure.includes(r.id)"
                    label="Posisinya sudah saya periksa"
                    density="compact"
                    hide-details
                    @update:model-value="(on) => actions.confirmStopRoute(r.id, on)"
                  />
                  <!-- out of order: never reordered silently -->
                  <v-btn
                    v-if="sr.results[r.id].roadsBad || sr.results[r.id].why === 'listed with an unusual role: open the route'"
                    size="x-small"
                    variant="text"
                    :append-icon="mdiOpenInNew"
                    :disabled="state.hasChanges.value"
                    @click="openRoute(r.id)"
                  >
                    Buka rute
                  </v-btn>
                  <div v-if="(sr.results[r.id].roadsBad || !sr.results[r.id].ok) && state.hasChanges.value" class="text-caption text-medium-emphasis">
                    Unduh atau buang perubahan dulu untuk membuka rute lain.
                  </div>
                </template>
              </div>
            </div>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>

      <div class="d-flex ga-2 mt-4">
        <v-btn color="primary" :prepend-icon="mdiPlus" :disabled="!sr.canApply" @click="apply">{{ applyText }}</v-btn>
        <v-btn variant="text" @click="actions.closeStopRoutes()">Batal</v-btn>
      </div>
      <v-alert v-if="failed" type="error" variant="tonal" density="compact" class="mt-2">Data berubah sejak ditampilkan, jadi belum ada yang ditambahkan. Periksa lagi, lalu coba sekali lagi.</v-alert>
      <div class="text-caption text-medium-emphasis mt-1">Halte, titik henti, stop_area, dan semua rute yang dicentang menjadi satu langkah: satu kali Urungkan menghapus semuanya.</div>
    </template>

    <div v-if="sr.status === 'placing'" class="mt-2">
      <v-btn variant="text" @click="actions.closeStopRoutes()">Batal</v-btn>
    </div>
  </div>
</template>
