<script setup>
// Details tab (DEBRIEF 5.7). A field is saved when the user leaves it or presses Enter: one field = one draft step.
// `type` and `route` are locked. Tags the form does not show are never touched; all of them are in the table below.
// Shared tags (ref, network, operator, colour) go to the route_master and the other direction only when ticked (off by default).
import { WEB } from '../osm/server.js';
import { ref, computed, watch, onMounted } from 'vue';
import { mdiOpenInNew, mdiLock, mdiCallSplit } from '@mdi/js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { suggestName, suggestNetworks, modeKey, looksLikeColour, SERVICE_TYPES, serviceType, SHARED_KEYS } from '../core/route-details.js';
import networks from '../data/networks-id.json';
import TagTable from './TagTable.vue';

const tags = computed(() => state.route.value?.tags || {});
const isTrain = computed(() => state.isTrain.value);
const typed = ref({}); // key -> text being typed, until saved
const errors = ref({}); // key -> message
const valueOf = (k) => typed.value[k] ?? tags.value[k] ?? '';
const ERR = {
  long: 'Terlalu panjang: paling banyak 255 karakter.',
  locked: 'Tag ini terkunci.',
  key: 'Nama tag tidak valid.',
};
const also = ref([]); // relation ids that also get shared tags
function type(k, v) {
  typed.value = { ...typed.value, [k]: v };
  if (errors.value[k]) errors.value = { ...errors.value, [k]: '' };
}
function save(k) {
  if (!(k in typed.value)) return;
  const r = k === 'network' ? actions.setNetwork(pick(typed.value[k]), { also: also.value }) : actions.setRouteTags({ [k]: typed.value[k] }, { also: also.value });
  if (r?.error) errors.value = { ...errors.value, [k]: ERR[r.error] || r.error };
  else {
    const { [k]: _, ...rest } = typed.value;
    typed.value = rest;
  }
}
// undo and redo change the route underneath: what was typed and not saved for those keys is dropped, never saved
watch(tags, (t, old) => {
  const keep = Object.fromEntries(Object.entries(typed.value).filter(([k]) => t[k] === old?.[k]));
  if (Object.keys(keep).length !== Object.keys(typed.value).length) typed.value = keep;
});

const FIELDS = [
  { key: 'ref', label: 'Nomor (ref)' },
  { key: 'name', label: 'Nama (name)' },
  { key: 'from', label: 'Dari (from)' },
  { key: 'to', label: 'Ke (to)' },
  { key: 'via', label: 'Lewat (via)', hint: 'Beberapa tempat dipisah dengan ;' },
  { key: 'operator', label: 'Operator (operator)' },
];
const MORE = [
  { key: 'interval', label: 'Selang waktu (interval)', hint: 'Contoh: 00:15' },
  { key: 'opening_hours', label: 'Jam operasi (opening_hours)', hint: 'Contoh: Mo-Su 05:00-21:00' },
  { key: 'duration', label: 'Lama perjalanan (duration)', hint: 'Contoh: 01:10' },
  { key: 'charge', label: 'Tarif (charge)', hint: 'Contoh: 5000 IDR' },
];
const more = computed(() => (tags.value.fare !== undefined ? [...MORE, { key: 'fare', label: 'Tarif (fare)' }] : MORE));

// name in the agreed style, offered only (DEBRIEF 5.7)
const nameHint = computed(() => {
  const s = suggestName({ ref: valueOf('ref'), from: valueOf('from'), to: valueOf('to') });
  return s && s !== valueOf('name') ? s : null;
});
const useName = () => {
  type('name', nameHint.value);
  save('name');
};

// network: suggestions from the name suggestion index, networks of nearby routes first; typing another is allowed
const mode = computed(() => modeKey(tags.value));
const suggestions = computed(() => suggestNetworks(valueOf('network') === tags.value.network ? '' : valueOf('network'), mode.value, networks, state.networksNearby.value).slice(0, 6));
const pick = (name) => suggestNetworks(name, mode.value, networks, state.networksNearby.value).find((x) => x.name === String(name).trim()) ?? { tags: { network: String(name ?? '').trim() } };
function choose(s) {
  const r = actions.setNetwork(s, { also: also.value });
  if (r?.error) errors.value = { ...errors.value, network: ERR[r.error] };
  const { network: _, ...rest } = typed.value;
  typed.value = rest;
}

// "Jenis layanan": trains only for now (route-details.js SERVICE_TYPE_ENABLED)
const service = computed(() => serviceType(tags.value, 'train'));
const serviceItems = SERVICE_TYPES.train.map((s, i) => ({ title: s.id, value: i }));
const setService = (i) => actions.setService(i ?? null);

// the route's family
onMounted(() => state.editable.value && actions.loadFamily());
const relLabel = fromDraft((d) => (id) => {
  const t = d.get(`relation/${id}`)?.tags || {};
  return t.name || t.ref || `relation/${id}`;
});
const familyRows = computed(() => [
  ...state.family.value.masters.map((m) => ({ id: m.id, kind: 'route_master' })),
  ...state.family.value.siblings.map((s) => ({ id: s.id, kind: 'rute lain di route_master' })),
]);
const link = (id) => `${WEB}/relation/${id}`;
const sharedText = SHARED_KEYS.join(', ');
const hex = computed(() => (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tags.value.colour || '') ? tags.value.colour : null));
</script>

<template>
  <TagTable v-if="!state.editable.value" :tags="tags" />
  <div v-else class="pa-4">
    <div class="d-flex flex-wrap ga-1 mb-3">
      <v-chip v-for="k in ['type', 'route']" :key="k" :prepend-icon="mdiLock" size="small" label>{{ k }}={{ tags[k] }}</v-chip>
    </div>
    <template v-for="f in FIELDS" :key="f.key">
      <v-text-field
        :model-value="valueOf(f.key)"
        :label="f.label"
        :hint="f.hint"
        :error-messages="errors[f.key] || []"
        density="compact"
        variant="outlined"
        class="mb-1"
        :persistent-hint="!!f.hint"
        @update:model-value="(v) => type(f.key, v)"
        @update:focused="(on) => !on && save(f.key)"
        @keydown.enter="save(f.key)"
      />
      <v-alert v-if="f.key === 'name' && nameHint" type="info" variant="tonal" density="compact" class="mb-3">
        Saran nama: {{ nameHint }}
        <template #append>
          <v-btn size="small" variant="text" @click="useName()">Pakai</v-btn>
        </template>
      </v-alert>
    </template>

    <v-text-field
      :model-value="valueOf('network')"
      label="Jaringan (network)"
      :error-messages="errors.network || []"
      density="compact"
      variant="outlined"
      hint="Pilih dari saran, atau ketik sendiri. Nama jaringan tidak ditulis di nama rute."
      persistent-hint
      @update:model-value="(v) => type('network', v)"
      @update:focused="(on) => !on && save('network')"
      @keydown.enter="save('network')"
    />
    <div class="d-flex flex-wrap ga-1 mt-2 mb-3">
      <v-chip
        v-for="s in suggestions"
        :key="s.name"
        size="small"
        :color="s.name === tags.network ? 'primary' : undefined"
        :variant="s.name === tags.network ? 'flat' : 'tonal'"
        @mousedown.prevent
        @click="choose(s)"
      >
        {{ s.name }}<template v-if="s.used">, {{ s.used }} rute di sekitar</template>
      </v-chip>
    </div>

    <div class="d-flex align-start ga-2">
      <v-text-field
        :model-value="valueOf('colour')"
        label="Warna (colour)"
        :hint="looksLikeColour(valueOf('colour')) ? 'Contoh: #1565c0 atau blue' : 'Bukan warna yang dikenal peta. Contoh: #1565c0 atau blue'"
        persistent-hint
        :error-messages="errors.colour || []"
        density="compact"
        variant="outlined"
        @update:model-value="(v) => type('colour', v)"
        @update:focused="(on) => !on && save('colour')"
        @keydown.enter="save('colour')"
      />
      <!-- OSM text: only a plain hex colour reaches the colour setting -->
      <v-chip v-if="hex" :color="hex" variant="flat" size="large" label class="mt-1" aria-label="Contoh warna">
        &nbsp;
      </v-chip>
    </div>

    <v-select
      v-if="isTrain"
      :model-value="service.index ?? null"
      :items="serviceItems"
      label="Jenis layanan"
      density="compact"
      variant="outlined"
      class="mt-3"
      clearable
      :hint="service.other ? `Sekarang: ${service.other}. Dipilih di sini akan menggantinya.` : 'Menulis service dan passenger.'"
      persistent-hint
      @update:model-value="setService"
    />

    <!-- DEBRIEF 5.8: optional tool, only when the user chooses it; the app never flags it -->
    <div v-if="state.route.value.id > 0 && state.route.value.tags?.type === 'route'" class="mt-4">
      <v-btn :prepend-icon="mdiCallSplit" size="small" variant="tonal" color="primary" @click="actions.startDirSplit()">Pisahkan dua arah</v-btn>
      <div class="text-caption text-medium-emphasis mt-1">Untuk relasi yang memuat arah pergi dan pulang sekaligus.</div>
    </div>

    <v-expansion-panels variant="accordion" class="mt-4" multiple>
      <v-expansion-panel title="Jadwal dan tarif">
        <v-expansion-panel-text>
          <v-text-field
            v-for="f in more"
            :key="f.key"
            :model-value="valueOf(f.key)"
            :label="f.label"
            :hint="f.hint"
            :error-messages="errors[f.key] || []"
            persistent-hint
            density="compact"
            variant="outlined"
            class="mb-2"
            @update:model-value="(v) => type(f.key, v)"
            @update:focused="(on) => !on && save(f.key)"
            @keydown.enter="save(f.key)"
          />
        </v-expansion-panel-text>
      </v-expansion-panel>
      <v-expansion-panel title="route_master dan arah lain">
        <v-expansion-panel-text>
          <div v-if="state.familyLoad.value?.status === 'loading'" class="d-flex align-center ga-2 text-caption">
            <v-progress-circular indeterminate size="14" width="2" /> Memuat route_master…
          </div>
          <div v-else-if="state.familyLoad.value?.status === 'error'" class="text-caption">
            route_master gagal dimuat.
            <v-btn size="x-small" variant="text" @click="actions.loadFamily()">Coba lagi</v-btn>
          </div>
          <p v-else-if="!familyRows.length" class="text-caption text-medium-emphasis">
            Rute ini belum ada di route_master. Versi ini belum bisa membuatnya.
          </p>
          <template v-else>
            <p class="text-caption mb-1">Centang untuk ikut mengubah {{ sharedText }} di relasi ini. Tidak dicentang: hanya rute ini yang berubah.</p>
            <v-checkbox
              v-for="r in familyRows"
              :key="r.id"
              v-model="also"
              :value="r.id"
              density="compact"
              hide-details
            >
              <template #label>
                <span class="text-wrap">{{ relLabel(r.id) }} <span class="text-caption text-medium-emphasis">{{ r.kind }}</span></span>
              </template>
              <template #append>
                <v-btn :href="link(r.id)" target="_blank" rel="noopener noreferrer" :icon="mdiOpenInNew" size="x-small" variant="text" :aria-label="`Lihat relation/${r.id} di OSM`" />
              </template>
            </v-checkbox>
          </template>
        </v-expansion-panel-text>
      </v-expansion-panel>
      <v-expansion-panel title="Semua tag">
        <v-expansion-panel-text>
          <TagTable :tags="tags" />
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </div>
</template>
