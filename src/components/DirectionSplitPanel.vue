<script setup>
// Split one relation into two directions (build order step 8b, DEBRIEF 5.8). The plan is checked here and on the map;
// nothing is in the draft until "Pisahkan", which is one step. OSM text is shown as plain text only (rule 13).
import { WEB } from '../osm/server.js';
import { ref, computed } from 'vue';
import { useDisplay } from 'vuetify';
import { mdiArrowLeft, mdiSwapHorizontal, mdiMapMarker, mdiOpenInNew, mdiCallSplit } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';

const { mdAndUp } = useDisplay();
const s = computed(() => state.dirSplit.value);
const v = computed(() => state.dirView.value);
const r = computed(() => state.route.value);
const names = computed(() => s.value?.names ?? { from: '', to: '' });
const label = (dir) => {
  const [a, b] = dir === 'out' ? [names.value.from, names.value.to] : [names.value.to, names.value.from];
  return `${a || 'A'} → ${b || 'B'}`;
};
const shown = computed(() => (v.value && s.value ? v.value[s.value.show] : null));

const relInfo = fromDraft((d) => (id) => {
  const t = d.get(`relation/${id}`)?.tags || {};
  return t.name || t.ref || `relation/${id}`;
});
const masterCase = computed(() => {
  const m = s.value?.masters;
  if (!m) return null;
  return m.length === 0 ? 'none' : m.length === 1 ? 'one' : 'many';
});

const WHY = {
  load: 'Relasi induk gagal dimuat.',
  'load the whole route first': 'Ada jalan rute yang belum dimuat.',
  'no drive between these two ends': 'Tidak ada jalan antara dua ujung ini. Pilih ujung lain.',
  'the route has no roads': 'Rute ini belum punya jalan.',
};
const ASK = {
  'both directions pass here': 'Dilewati dua arah',
  'not beside either direction': 'Tidak di samping arah mana pun',
  'unusual member': 'Anggota tidak biasa',
  'position unknown': 'Posisinya tidak diketahui',
};
const SIDES = [
  { value: 'out', text: '1' },
  { value: 'back', text: '2' },
  { value: 'both', text: '1+2', label: 'Kedua arah' },
  { value: 'none', text: 'Hapus', label: 'Hapus dari kedua arah' },
];
const ROLE = { stop: 'titik henti', platform: 'platform', stop_entry_only: 'titik henti, naik saja', stop_exit_only: 'titik henti, turun saja', platform_entry_only: 'platform, naik saja', platform_exit_only: 'platform, turun saja', '': 'tanpa peran' };
const memberGroups = computed(() => {
  if (!v.value) return [];
  const open = v.value.ask.filter((x) => !x.place);
  return [
    open.length && { title: 'Perlu dipilih', hint: 'Pilih arah untuk tiap halte atau anggota ini.', items: open },
    { title: `Halte ${s.value.show === 'out' ? 'arah 1' : 'arah 2'}, urut`, hint: 'Periksa urutannya. Halte di ujung rute biasanya dipakai kedua arah.', items: v.value.list },
    v.value.removed.length && { title: 'Dihapus dari kedua arah', items: v.value.removed },
  ].filter(Boolean);
});
const size = computed(() => (mdAndUp.value ? 'default' : 'small'));
const canSplit = computed(() => s.value?.status === 'ready' && v.value && !v.value.pending && !v.value.ordering && masterCase.value !== 'many');
const alert = ref('');
function split() {
  alert.value = '';
  try {
    actions.applyDirSplit();
  } catch (e) {
    // the panel stays open; buildSplit's reason is shown as plain text
    alert.value = /no direction yet/.test(e?.message) ? 'Ada anggota yang belum punya arah.' : `Belum bisa dipisah: ${String(e?.message || '')}`;
  }
}
function cutFirst() {
  actions.cancelDirSplit();
  actions.toggleSplit();
}
</script>

<template>
  <div v-if="s" class="d-flex flex-column h-100">
    <div class="pa-4 pb-2 flex-shrink-0">
      <v-btn :prepend-icon="mdiArrowLeft" size="small" variant="text" class="mb-2" @click="actions.cancelDirSplit()">Kembali ke rute</v-btn>
      <div class="text-h6">Pisahkan dua arah</div>
      <div class="text-body-2 text-medium-emphasis text-wrap">{{ r?.tags?.name || r?.tags?.ref || '' }}</div>
    </div>

    <div class="flex-grow-1 overflow-y-auto px-4">
      <div v-if="s.status === 'loading'" class="d-flex align-center ga-2 my-4">
        <v-progress-circular indeterminate size="18" width="2" />
        Memuat relasi yang memuat rute ini…
      </div>
      <v-alert v-if="s.status === 'error'" type="error" variant="tonal" density="compact" class="mb-2">
        {{ WHY[s.why] || `Tidak bisa dipisah: ${s.why}` }}
        <div v-if="s.why === 'load'" class="mt-1">
          <v-btn size="small" variant="text" @click="actions.startDirSplit()">Coba lagi</v-btn>
        </div>
      </v-alert>

      <template v-if="s.ends">
        <!-- the owner's rule: what happens to the old relation -->
        <v-alert v-if="masterCase === 'none'" type="info" variant="tonal" density="compact" class="mb-3">
          Rute ini belum punya route_master. relation/{{ r.id }} akan menjadi route_master, dan dua rute baru dibuat, satu per arah.
          Nomor relation/{{ r.id }} tidak lagi membuka rute; alat lain yang memakai nomor ini akan melihat perubahannya.
        </v-alert>
        <template v-else-if="masterCase === 'one'">
          <v-alert type="info" variant="tonal" density="compact" class="mb-2">
            Sudah ada route_master: {{ relInfo(s.masters[0]) }}. relation/{{ r.id }} tetap menjadi rute untuk satu arah, dan satu rute baru
            dibuat untuk arah lain.
          </v-alert>
          <v-alert v-if="s.others.length" type="warning" variant="tonal" density="compact" class="mb-2">
            route_master ini sudah punya rute lain. Pastikan arah lain belum ada:
            <div v-for="id in s.others" :key="id" class="d-flex align-center">
              <span class="text-body-2">{{ relInfo(id) }}</span>
              <v-btn
                :href="`${WEB}/relation/${id}`"
                target="_blank"
                rel="noopener noreferrer"
                :icon="mdiOpenInNew"
                size="x-small"
                variant="text"
                :aria-label="`Lihat relation/${id} di OSM`"
                title="Lihat di OSM"
              />
            </div>
          </v-alert>
        </template>
        <v-alert v-else-if="masterCase === 'many'" type="error" variant="tonal" density="compact" class="mb-2">
          Rute ini ada di lebih dari satu route_master ({{ s.masters.map((id) => relInfo(id)).join(', ') }}). Pisahkan di editor lain.
        </v-alert>

        <div class="text-subtitle-2 mt-2">Ujung rute</div>
        <div class="d-flex ga-2 mt-1">
          <v-text-field
            :model-value="names.from"
            label="A (dari)"
            density="compact"
            variant="outlined"
            hide-details
            maxlength="120"
            @update:model-value="(x) => actions.setDirNames({ from: x })"
          />
          <v-text-field
            :model-value="names.to"
            label="B (ke)"
            density="compact"
            variant="outlined"
            hide-details
            maxlength="120"
            @update:model-value="(x) => actions.setDirNames({ to: x })"
          />
        </div>
        <div class="d-flex flex-wrap ga-1 mt-2">
          <v-btn :prepend-icon="mdiMapMarker" size="small" variant="tonal" :color="s.picking === 'a' ? 'primary' : undefined" @click="actions.pickDirEnd(s.picking === 'a' ? null : 'a')">
            Pilih A di peta
          </v-btn>
          <v-btn :prepend-icon="mdiMapMarker" size="small" variant="tonal" :color="s.picking === 'b' ? 'primary' : undefined" @click="actions.pickDirEnd(s.picking === 'b' ? null : 'b')">
            Pilih B di peta
          </v-btn>
          <v-btn :prepend-icon="mdiSwapHorizontal" size="small" variant="text" :disabled="s.status !== 'ready'" @click="actions.swapDirEnds()">Tukar</v-btn>
        </div>
        <v-alert v-if="s.picking" type="info" variant="tonal" density="compact" class="mt-2">
          Ketuk peta di ujung {{ s.picking.toUpperCase() }}. Usulan dihitung lagi.
        </v-alert>
      </template>

      <template v-if="s.status === 'ready' && v">
        <div class="text-subtitle-2 mt-4">Usulan</div>
        <v-btn-toggle
          :model-value="s.show"
          mandatory
          density="compact"
          variant="outlined"
          divided
          color="primary"
          class="mt-1 w-100"
          @update:model-value="(x) => actions.showDir(x)"
        >
          <v-btn value="out" class="flex-grow-1 text-none">Arah 1</v-btn>
          <v-btn value="back" class="flex-grow-1 text-none">Arah 2</v-btn>
        </v-btn-toggle>
        <div class="text-body-2 mt-2 text-wrap">{{ label(s.show) }}</div>
        <div class="text-caption text-medium-emphasis">
          {{ shown.wayIds.length }} jalan, {{ shown.stops.length }} halte dan titik henti
          <template v-if="shown.gaps.length">, {{ shown.gaps.length }} celah ({{ shown.gaps.map((m) => `${m} m`).join(', ') }})</template>
        </div>
        <div v-if="v.ordering" class="d-flex align-center ga-2 text-caption mt-1">
          <v-progress-circular indeterminate size="14" width="2" /> Mengurutkan jalan…
        </div>
        <v-alert v-if="shown.off.length" type="warning" variant="tonal" density="compact" class="mt-2">
          {{ shown.off.length }} halte atau titik henti tidak dilewati arah ini. Periksa jalannya, atau pindahkan ke arah lain.
        </v-alert>
        <p class="text-caption text-medium-emphasis mt-2">
          Peta menampilkan arah yang dipilih ({{ s.show === 'out' ? 'biru' : 'hijau' }}, panah bergerak ke arah jalan). Garis
          {{ s.show === 'out' ? 'hijau' : 'biru' }}: arah lain. Abu-abu putus-putus: tidak dipakai. Merah: belum diputuskan. Ketuk jalan untuk mengganti: Arah 1 → Arah 2 → keduanya → tidak dipakai.
        </p>
        <v-select
          v-if="masterCase === 'one'"
          :model-value="s.keep"
          :items="[
            { value: 'out', title: `Arah 1: ${label('out')}` },
            { value: 'back', title: `Arah 2: ${label('back')}` },
          ]"
          :label="`relation/${r.id} menjadi`"
          density="compact"
          variant="outlined"
          hide-details
          class="mt-2"
          @update:model-value="(x) => actions.setDirKeep(x)"
        />

        <v-alert v-if="v.splits.length" type="warning" variant="tonal" density="compact" class="mt-3">
          Jalan ini hanya dipakai sebagian: {{ v.splits.map((x) => x.name).join(', ') }}. Potong dulu di mode potong, lalu mulai lagi.
          <div class="mt-1"><v-btn size="small" variant="text" @click="cutFirst()">Buka mode potong</v-btn></div>
        </v-alert>

        <template v-if="v.open.length">
          <div class="text-subtitle-2 mt-4">Jalan belum masuk arah mana pun ({{ v.open.length }})</div>
          <div v-for="w in v.open" :key="w.id" class="d-flex align-center ga-2 mt-1">
            <span class="text-body-2 text-truncate flex-grow-1" @mouseenter="state.hovered.value = `way/${w.id}`" @mouseleave="state.hovered.value = null">
              {{ w.name }}
            </span>
            <v-btn-toggle :model-value="null" density="compact" variant="outlined" divided @update:model-value="(x) => x && actions.setDirRoad(w.id, x)">
              <v-btn v-for="o in SIDES" :key="o.value" :value="o.value" size="x-small" class="text-none px-2" :aria-label="o.label || `Arah ${o.text}`" :title="o.label || `Arah ${o.text}`">{{ o.text }}</v-btn>
            </v-btn-toggle>
          </div>
        </template>

        <template v-for="g in memberGroups" :key="g.title">
          <div class="text-subtitle-2 mt-4">{{ g.title }} ({{ g.items.length }})</div>
          <div v-if="g.hint" class="text-caption text-medium-emphasis">{{ g.hint }}</div>
          <div v-for="a in g.items" :key="a.key" class="d-flex align-center ga-2 mt-1">
            <div class="flex-grow-1 overflow-hidden" @mouseenter="state.hovered.value = a.key" @mouseleave="state.hovered.value = null">
              <div class="text-body-2 text-truncate">{{ a.name }}</div>
              <div class="text-caption text-medium-emphasis text-truncate">
                {{ ROLE[a.role] ?? a.role }}<template v-if="a.why">, {{ ASK[a.why] || a.why }}</template><template v-if="a.off">, tidak dilewati arah ini</template>
              </div>
            </div>
            <v-btn-toggle
              :model-value="a.place"
              density="compact"
              variant="outlined"
              divided
              color="primary"
              class="flex-shrink-0"
              @update:model-value="(x) => x && actions.placeDirMember(a.key, x)"
            >
              <v-btn v-for="o in SIDES" :key="o.value" :value="o.value" size="x-small" class="text-none px-2" :aria-label="o.label || `Arah ${o.text}`" :title="o.label || `Arah ${o.text}`">{{ o.text }}</v-btn>
            </v-btn-toggle>
          </div>
        </template>
        <div class="mb-4" />
      </template>
    </div>

    <div v-if="s.status === 'ready' && v" class="pa-4 pt-2 flex-shrink-0 border-t">
      <v-alert v-if="alert" type="error" variant="tonal" density="compact" class="mb-2">{{ alert }}</v-alert>
      <div v-if="v.pending" class="text-caption text-medium-emphasis mb-2">
        Masih {{ v.pending }} hal yang harus diputuskan<template v-if="!names.from.trim() || !names.to.trim()">, termasuk nama ujung A dan B</template>.
      </div>
      <div class="d-flex flex-wrap ga-2">
        <v-btn :prepend-icon="mdiCallSplit" color="primary" variant="flat" :size="size" :disabled="!canSplit" @click="split()">Pisahkan</v-btn>
        <v-btn variant="text" :size="size" @click="actions.cancelDirSplit()">Batal</v-btn>
      </div>
    </div>
  </div>
</template>
