<script setup>
// Every tag of one element, editable (DEBRIEF 2: tags may be edited on every feature). Each saved row is one draft step.
// Nothing is changed unless the user changes that row (rule 7). OSM text is plain text only (rule 13).
import { ref, computed } from 'vue';
import { mdiDelete, mdiPlus } from '@mdi/js';
import { state, actions } from '../store/app-state.js';
import { ERROR } from './labels.js';

const props = defineProps({
  elementKey: { type: String, required: true },
  tags: { type: Object, default: () => ({}) },
});
const rows = computed(() => Object.entries(props.tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const locked = computed(() => !state.placeEditable.value || !!state.review.value);
const error = ref('');
const draft = ref({}); // key -> value being typed
const newKey = ref('');
const newValue = ref('');

function save(changes) {
  error.value = '';
  try {
    const r = actions.answer(props.elementKey, { op: 'raw', changes });
    if (r?.error) error.value = `${r.key}: ${ERROR[r.error] || r.error}`;
    return r;
  } catch {
    error.value = 'Tidak bisa diubah sekarang.';
  }
}
function saveRow(k) {
  const v = draft.value[k];
  if (v === undefined) return;
  delete draft.value[k];
  if (v.trim() === props.tags[k]) return;
  if (!v.trim()) return (error.value = `${k}: ${ERROR.empty} Pakai tombol hapus untuk menghapus tag.`);
  save({ [k]: v });
}
function add() {
  const k = newKey.value.trim();
  if (!k || !newValue.value.trim()) return (error.value = 'Isi kunci dan nilai.');
  if (k in props.tags) return (error.value = `${k} sudah ada. Ubah nilainya di barisnya.`);
  const r = save({ [k]: newValue.value });
  if (r === 'saved') {
    newKey.value = '';
    newValue.value = '';
  }
}
</script>

<template>
  <div>
    <v-table density="compact">
      <thead>
        <tr>
          <th>Kunci</th>
          <th>Nilai</th>
          <th class="px-0"><span class="d-sr-only">Hapus</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="[k, v] in rows" :key="k">
          <td class="text-break font-weight-medium text-caption">{{ k }}</td>
          <td class="px-1">
            <v-text-field
              :model-value="draft[k] ?? v"
              density="compact"
              variant="plain"
              hide-details
              maxlength="255"
              :aria-label="`Nilai ${k}`"
              :disabled="locked"
              @update:model-value="(x) => (draft[k] = x)"
              @blur="saveRow(k)"
              @keydown.enter="saveRow(k)"
            />
          </td>
          <td class="px-0">
            <v-btn :icon="mdiDelete" size="x-small" variant="text" :aria-label="`Hapus ${k}`" :disabled="locked" @click="save({ [k]: '' })" />
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td colspan="3" class="text-medium-emphasis">Tidak ada tag</td>
        </tr>
      </tbody>
    </v-table>
    <div v-if="!locked" class="d-flex ga-1 mt-2 align-center">
      <v-text-field v-model="newKey" label="Kunci" density="compact" variant="outlined" hide-details maxlength="255" />
      <v-text-field v-model="newValue" label="Nilai" density="compact" variant="outlined" hide-details maxlength="255" @keydown.enter="add" />
      <v-btn :icon="mdiPlus" size="small" variant="tonal" aria-label="Tambah tag" @click="add" />
    </div>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mt-2">{{ error }}</v-alert>
  </div>
</template>
