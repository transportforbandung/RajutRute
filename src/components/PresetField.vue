<script setup>
// One field of iD's standard forms (toilets, shops; src/data/presets-id.json). Lists of options are offered as iD offers them;
// some labels are still English in iD's data (DEBRIEF 8, gap 10).
import { ref, watch, computed } from 'vue';
import { readPresetField, OPTION_LABELS } from '../core/presets.js';

const props = defineProps({
  field: { type: Object, required: true },
  tags: { type: Object, required: true },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['set']);
const read = computed(() => readPresetField(props.field, props.tags));
const items = computed(() => (props.field.options || []).map((o) => ({ value: o, title: OPTION_LABELS[o] ? `${OPTION_LABELS[o]} (${o})` : o })));
const many = computed(() => ['manyCombo', 'multiCombo', 'semiCombo'].includes(props.field.type));
const options = computed(() =>
  props.field.type === 'manyCombo' ? props.field.keys.map((k) => ({ value: k, title: OPTION_LABELS[k] || k })) : items.value,
);
const text = ref(read.value.value ?? '');
watch(
  () => read.value.value,
  (v) => (text.value = Array.isArray(v) ? '' : v ?? ''),
);
const saveText = () => (text.value ?? '').trim() !== (read.value.value ?? '') && emit('set', (text.value ?? '').trim());
const label = computed(() => props.field.label || props.field.key);
</script>

<template>
  <div class="mb-3">
    <v-chip v-if="read.other !== undefined" size="small" label color="warning" variant="tonal" class="mb-1">Isi lain: {{ read.other }}</v-chip>
    <template v-if="field.type === 'check'">
      <div class="text-body-2 mb-1">{{ label }}</div>
      <v-btn-toggle
        v-if="read.other === undefined"
        :model-value="read.value ?? '?'"
        mandatory
        density="compact"
        variant="outlined"
        divided
        color="primary"
        :disabled="disabled"
        @update:model-value="(v) => emit('set', v === '?' ? null : v)"
      >
        <v-btn value="yes" size="small">Ya</v-btn>
        <v-btn value="no" size="small">Tidak</v-btn>
        <v-btn value="?" size="small">Tidak tahu</v-btn>
      </v-btn-toggle>
    </template>
    <v-select
      v-else-if="field.type === 'radio'"
      :model-value="read.value"
      :items="items"
      :label="label"
      clearable
      density="compact"
      variant="outlined"
      hide-details
      :disabled="disabled || read.other !== undefined"
      @update:model-value="(v) => emit('set', v)"
    />
    <v-combobox
      v-else-if="field.type === 'combo' || field.type === 'typeCombo'"
      :model-value="read.value"
      :items="items"
      :return-object="false"
      :label="label"
      clearable
      density="compact"
      variant="outlined"
      hide-details
      :disabled="disabled"
      @update:model-value="(v) => emit('set', typeof v === 'object' && v ? v.value : v)"
    />
    <v-combobox
      v-else-if="field.type === 'semiCombo'"
      :model-value="read.value"
      :items="options"
      :return-object="false"
      :label="label"
      multiple
      chips
      closable-chips
      density="compact"
      variant="outlined"
      hide-details
      :disabled="disabled"
      @update:model-value="(v) => emit('set', (v || []).map((x) => (typeof x === 'object' ? x.value : x)))"
    />
    <v-select
      v-else-if="many"
      :model-value="read.value"
      :items="options"
      :return-object="false"
      :label="label"
      multiple
      chips
      closable-chips
      density="compact"
      variant="outlined"
      hide-details
      :disabled="disabled"
      @update:model-value="(v) => emit('set', (v || []).map((x) => (typeof x === 'object' ? x.value : x)))"
    />
    <v-text-field
      v-else
      v-model="text"
      :label="label"
      density="compact"
      variant="outlined"
      hide-details
      maxlength="255"
      :inputmode="field.type === 'number' ? 'decimal' : undefined"
      :disabled="disabled"
      @blur="saveText"
      @keydown.enter="saveText"
    />
  </div>
</template>
