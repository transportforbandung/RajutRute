<script setup>
// One question of a checklist or form (DEBRIEF 6.1, 6.4). Choices: Ya / Tidak / ... and "Tidak tahu", which writes nothing (rule 8).
// Text: saved on leaving the field or Enter. A value the field does not offer is shown, and changed only in the tag table (rule 7).
import { ref, watch, computed } from 'vue';
import { answerLabel } from './labels.js';

const props = defineProps({
  field: { type: Object, required: true }, // { key, id (label), values | answers, type, hint, maxLength }
  answer: { type: Object, required: true }, // { value, other? }
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['set']); // (value or null)

const choices = computed(() => props.field.values || props.field.answers?.map((a) => a.value) || null);
const isText = computed(() => !choices.value || ['text', 'hours', 'number'].includes(props.field.type));
const UNKNOWN = '?';
const picked = computed(() => (props.answer.other !== undefined ? undefined : props.answer.value ?? UNKNOWN));
const pick = (v) => v !== undefined && emit('set', v === UNKNOWN ? null : v);

const text = ref(props.answer.value ?? '');
watch(
  () => props.answer.value,
  (v) => (text.value = v ?? ''),
);
function save() {
  if ((text.value ?? '').trim() !== (props.answer.value ?? '')) emit('set', (text.value ?? '').trim() || null);
}
</script>

<template>
  <div class="mb-3">
    <div class="text-body-2 mb-1">{{ field.id }}</div>
    <template v-if="answer.other !== undefined">
      <v-chip size="small" label color="warning" variant="tonal">Isi lain: {{ answer.other }}</v-chip>
      <div class="text-caption text-medium-emphasis">Nilai ini tidak dikenali formulir, jadi dibiarkan. Ubah lewat tabel tag.</div>
    </template>
    <v-text-field
      v-else-if="isText"
      v-model="text"
      density="compact"
      variant="outlined"
      hide-details="auto"
      :hint="field.hint"
      :maxlength="field.maxLength || 255"
      :inputmode="field.type === 'number' ? 'numeric' : undefined"
      :disabled="disabled"
      @blur="save"
      @keydown.enter="save"
    />
    <v-btn-toggle
      v-else
      :model-value="picked"
      mandatory
      density="compact"
      variant="outlined"
      divided
      color="primary"
      class="flex-wrap h-auto"
      :disabled="disabled"
      @update:model-value="pick"
    >
      <v-btn v-for="v in choices" :key="v" :value="v" size="small">{{ answerLabel(field, v) }}</v-btn>
      <v-btn :value="UNKNOWN" size="small">Tidak tahu</v-btn>
    </v-btn-toggle>
  </div>
</template>
