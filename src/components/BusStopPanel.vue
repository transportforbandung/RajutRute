<script setup>
// One bus stop of the open route (DEBRIEF 5.4, 5.6). For a platform: which stop position the route uses (only those on the
// route's roads can be chosen; the nearest on the left is preselected), or a new one. For a stop position without a platform:
// which platform goes with it, or a new one. A new point is shown on the map first and added only on "Tambah".
// Every save is one draft step.
import { computed } from 'vue';
import { useDisplay } from 'vuetify';
import { mdiArrowLeft, mdiPlus } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { roadTitle, roadSub } from './labels.js';

const { mdAndUp } = useDisplay();
const size = computed(() => (mdAndUp.value ? 'default' : 'small'));
const s = computed(() => state.busStop.value);
const o = computed(() => state.busOpen.value);
const label = fromDraft((d) => (key, fallback) => d.get(key)?.tags?.name || d.get(key)?.tags?.ref || d.get(key)?.tags?.local_ref || fallback);
const isPlatform = computed(() => s.value?.kind === 'platform');
const name = computed(() => (s.value ? label.value(s.value.key, isPlatform.value ? 'Platform tanpa nama' : 'Titik henti tanpa nama') : ''));
const current = computed(() => {
  const v = o.value?.visit;
  const m = isPlatform.value ? v?.stop : v?.platform;
  return m ? `${m.type}/${m.ref}` : null;
});
const onRoute = computed(() => o.value?.choices.filter((c) => c.onRoute) ?? []);
const offRoute = computed(() => o.value?.choices.filter((c) => !c.onRoute) ?? []);
const changed = computed(() => !!o.value && (!o.value.inRoute || s.value.choice !== current.value));
const VIA = { stop_area: 'stop_area yang sama', name: 'nama mirip', nearby: 'dekat', route: 'sudah di rute', near: 'di jalan rute, dekat' };
const side = (c) => (c.left === true ? 'sisi kiri' : c.left === false ? 'sisi kanan' : '');
const usedText = (k) => `sudah dipakai ${label.value(k, k)}`;
// local_ref first: the bays of one halte share a name and differ only there (Cawang Sentral A-B-C, N-P-R, ...)
const sub = (c) => [c.stop?.tags?.local_ref && `local_ref ${c.stop.tags.local_ref}`, `${Math.round(c.distance)} m`, side(c), VIA[c.via], c.usedBy && usedText(c.usedBy)].filter(Boolean).join(', ');
const WARN = {
  'platform is on the right-hand side of the route': 'Platform ada di sisi kanan arah rute. Periksa arahnya.',
  'moved away from a junction or crossing': 'Digeser menjauh dari simpang atau penyeberangan.',
  'position is estimated: check it before adding': 'Posisi ini perkiraan. Periksa di peta sebelum menambah.',
};
const WHY = {
  'too far from the route': 'Platform lebih dari 40 m dari jalan rute.',
  'road piece too short next to a junction': 'Ruas jalan di sini terlalu pendek di antara simpang.',
  'stop position is not on the route': 'Titik henti ini tidak di jalan rute.',
  'chosen road is not near': 'Jalan yang dipilih tidak ada dalam 40 m dari platform.',
  'road is used in both directions: ask which visit': 'Jalan ini dilewati dua arah, jadi sisi platform belum bisa ditentukan.',
  'already in different stop areas': 'Platform dan titik henti sudah ada di stop_area yang berbeda. Periksa di editor lain.',
};
const warn = (w) => WARN[w] || w;
const why = (w) => WHY[w] || w;
const preview = computed(() => s.value?.preview);
const askArea = computed(() => (preview.value?.fix.area?.action === 'ask-area' ? preview.value.fix.area : null));
const areaName = (id) => label.value(`relation/${id}`, `stop_area ${id}`);
const hover = (key) => (state.hovered.value = key);
</script>

<template>
  <div v-if="s" class="d-flex flex-column h-100">
    <div class="pa-4 pb-2 flex-shrink-0">
      <v-btn :prepend-icon="mdiArrowLeft" size="small" variant="text" class="mb-2" @click="actions.closeBusStop()">Kembali ke rute</v-btn>
      <div class="text-overline">{{ isPlatform ? 'Platform' : 'Titik henti' }}</div>
      <div class="text-h6 text-wrap">{{ name }}</div>
      <div class="d-flex flex-wrap ga-1 mt-1">
        <v-chip size="small" label :color="o?.inRoute ? 'primary' : undefined">{{ o?.inRoute ? 'Di rute ini' : 'Belum di rute ini' }}</v-chip>
        <v-chip size="small" label variant="text">{{ s.key }}</v-chip>
      </div>
    </div>
    <div class="flex-grow-1 overflow-y-auto">
      <div v-if="s.status === 'loading'" class="d-flex align-center ga-3 pa-4">
        <v-progress-circular indeterminate size="20" width="2" />
        Memuat data di sekitar halte…
      </div>
      <v-alert v-else-if="s.status === 'error'" type="error" variant="tonal" density="compact" class="ma-4">
        Data di sekitar halte gagal dimuat.
        <template #append>
          <v-btn size="small" variant="text" @click="actions.openBusStop(s.key)">Coba lagi</v-btn>
        </template>
      </v-alert>
      <template v-else-if="o">
        <!-- a platform: its stop position on this route -->
        <template v-if="isPlatform">
          <v-list density="compact" :selected="[s.choice]" color="primary">
            <v-list-subheader>Titik henti di jalan rute</v-list-subheader>
            <p v-if="o.search === 'ask'" class="text-caption px-4 mb-1">Belum pasti. Apakah salah satu ini titik henti platform ini?</p>
            <v-list-item
              v-for="c in onRoute"
              :key="c.key"
              :value="c.key"
              :title="label(c.key, `Titik henti ${c.key}`)"
              :subtitle="sub(c)"
              :disabled="!!c.usedBy && c.key !== s.choice"
              @click="actions.chooseBus(c.key)"
              @mouseenter="hover(c.key)"
              @mouseleave="hover(null)"
            >
              <template v-if="c.key === o.preselect && !current" #append>
                <v-chip size="x-small" label>disarankan</v-chip>
              </template>
              <template v-else-if="c.usedBy" #append>
                <v-chip size="x-small" label color="warning">dipakai</v-chip>
              </template>
            </v-list-item>
            <v-list-item v-if="!onRoute.length" class="text-medium-emphasis">Belum ada titik henti di jalan rute.</v-list-item>
          </v-list>
          <v-list v-if="offRoute.length" density="compact">
            <v-list-subheader>Di jalan lain (tidak bisa dipilih)</v-list-subheader>
            <v-list-item v-for="c in offRoute" :key="c.key" :title="label(c.key, `Titik henti ${c.key}`)" :subtitle="sub(c)" disabled />
          </v-list>
        </template>
        <!-- a stop position without a platform: which platform -->
        <v-list v-else density="compact" :selected="[s.choice]" color="primary">
          <v-list-subheader>Platform untuk titik henti ini</v-list-subheader>
          <v-list-item
            v-for="p in o.platforms"
            :key="p.key"
            :value="p.key"
            :title="label(p.key, `Platform ${p.key}`)"
            :subtitle="[`${Math.round(p.distance)} m`, p.usedBy && usedText(p.usedBy)].filter(Boolean).join(', ')"
            @click="actions.chooseBus(p.key)"
            @mouseenter="hover(p.key)"
            @mouseleave="hover(null)"
          />
          <v-list-item v-if="!o.platforms.length" class="text-medium-emphasis">Tidak ada platform di dekatnya.</v-list-item>
        </v-list>

        <p v-if="isPlatform && onRoute.some((c) => c.usedBy && c.key !== s.choice)" class="text-caption text-medium-emphasis px-4 mb-2">
          Titik henti yang sudah dipakai halte lain di rute ini tidak bisa dipilih: satu titik henti hanya untuk satu platform.
        </p>

        <!-- a new point: preview first, then Tambah -->
        <v-list v-if="isPlatform && o.create && o.roads?.length > 1 && state.editable.value" density="compact" :selected="[o.road]" color="primary">
          <v-list-subheader>Jalan untuk titik henti baru</v-list-subheader>
          <v-list-item
            v-for="r in o.roads"
            :key="r.way"
            :value="r.way"
            :title="roadTitle(r)"
            :subtitle="roadSub(r)"
            @click="actions.chooseBusRoad(r.way)"
            @mouseenter="hover(`way/${r.way}`)"
            @mouseleave="hover(null)"
          />
        </v-list>
        <div v-if="o.create && state.editable.value" class="px-4 pb-2">
          <template v-if="!preview">
            <v-btn v-if="o.create.ok" :prepend-icon="mdiPlus" size="small" variant="tonal" @click="actions.previewBusNew()">
              {{ isPlatform ? 'Buat titik henti baru' : 'Buat platform baru' }}
            </v-btn>
            <p v-else class="text-caption text-medium-emphasis">
              {{ isPlatform ? 'Titik henti baru tidak bisa dibuat otomatis' : 'Platform baru tidak bisa dibuat otomatis' }}:
              {{ why(o.create.why) }}
            </p>
            <p v-if="o.create.ok && o.create.near" class="text-caption mt-1">Sudah ada platform dalam 15 m. Pilih dari daftar jika itu platform yang sama.</p>
          </template>
          <v-alert v-else type="info" variant="tonal" density="compact">
            {{ preview.kind === 'stop' ? 'Titik henti baru tampil merah di peta, di jalan rute.' : 'Platform baru tampil merah di peta, di sisi kiri arah rute.' }}
            <div v-for="w in preview.fix.warn" :key="w" class="text-caption">{{ warn(w) }}</div>
            <div v-if="preview.fix.action === 'tag-existing-node'" class="text-caption">Titik yang sudah ada di jalan dipakai, tidak dibuat titik baru.</div>
            <template v-if="askArea">
              <div class="text-caption mt-2">Masukkan ke stop_area mana?</div>
              <v-radio-group :model-value="s.areaChoice" density="compact" hide-details @update:model-value="actions.chooseArea">
                <v-radio v-for="id in askArea.areas" :key="id" :value="id" :label="areaName(id)" />
                <v-radio v-if="askArea.orCreate" value="create" label="Buat stop_area baru" />
              </v-radio-group>
              <div v-if="s.note === 'area'" class="text-caption text-error">Pilih stop_area dulu.</div>
            </template>
            <div v-else-if="preview.fix.area?.action === 'create-area'" class="text-caption">stop_area baru dibuat untuk pasangan ini.</div>
            <div v-else-if="preview.fix.area?.action === 'add-to-area'" class="text-caption">
              Dimasukkan ke {{ areaName(preview.fix.area.area) }}.
            </div>
            <div class="d-flex ga-2 mt-2">
              <v-btn size="small" color="primary" variant="flat" @click="actions.addBusNew()">Tambah</v-btn>
              <v-btn size="small" variant="text" @click="actions.cancelBusNew()">Batal</v-btn>
            </div>
          </v-alert>
        </div>

        <!-- the pair is not in one stop_area -->
        <v-alert v-if="o.pairFix" type="warning" variant="tonal" density="compact" class="mx-4 mb-2">
          Platform dan titik hentinya belum ada di satu stop_area.
          <div v-if="!o.pairFix.ok" class="text-caption">{{ why(o.pairFix.why) }}</div>
          <div v-else class="mt-2">
            <v-btn size="small" variant="text" :disabled="!state.editable.value" @click="actions.joinStopArea()">
              {{ o.pairFix.action === 'create-area' ? 'Buat stop_area untuk keduanya' : `Masukkan ke ${areaName(o.pairFix.area)}` }}
            </v-btn>
          </div>
        </v-alert>
      </template>
    </div>
    <div class="d-flex flex-wrap ga-2 border-t flex-shrink-0" :class="mdAndUp ? 'pa-4' : 'pa-2'">
      <v-btn
        :size="size"
        color="primary"
        variant="flat"
        :disabled="!changed || !state.editable.value || s.status !== 'ready' || !!preview"
        @click="actions.saveBusStop()"
      >
        {{ o?.inRoute ? 'Simpan pilihan' : 'Tambahkan ke rute' }}
      </v-btn>
      <v-btn
        v-if="o?.inRoute"
        :size="size"
        color="error"
        variant="text"
        :disabled="!state.editable.value || !!preview"
        @click="actions.saveBusStop({ inRoute: false })"
      >
        Hapus dari rute
      </v-btn>
      <v-btn :size="size" variant="text" @click="actions.closeBusStop()">Batal</v-btn>
    </div>
  </div>
</template>
