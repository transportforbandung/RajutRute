<script setup>
// The checklist of one stop, platform or station (DEBRIEF 6.1). Every answer is one draft step.
import { ref, computed } from 'vue';
import { state, actions } from '../store/app-state.js';
import FieldAnswer from './FieldAnswer.vue';
import PoleField from './PoleField.vue';
import { ERROR } from './labels.js';

const props = defineProps({
  elementKey: { type: String, required: true },
  items: { type: Array, required: true }, // checklist(): [{ field, value, other?, pole? }]
});
const locked = computed(() => !state.placeEditable.value || !!state.review.value);
const error = ref('');
function run(op) {
  error.value = '';
  try {
    const r = actions.answer(props.elementKey, { ...op, checklist: true });
    if (r?.error) error.value = ERROR[r.error] || r.error;
  } catch {
    error.value = 'Tidak bisa diubah sekarang.';
  }
}
const main = computed(() => props.items.filter((x) => x.field.group !== 'access'));
const access = computed(() => props.items.filter((x) => x.field.group === 'access'));
</script>

<template>
  <div>
    <template v-for="x in main" :key="x.field.key">
      <PoleField
        v-if="x.field.key === 'pole'"
        :answer="x"
        :disabled="locked"
        @exists="(v) => run({ op: 'pole-exists', value: v })"
        @type="(t) => run({ op: 'pole', type: t })"
      />
      <FieldAnswer v-else :field="x.field" :answer="x" :disabled="locked" @set="(v) => run({ op: 'field', key: x.field.key, value: v })" />
    </template>
    <div v-if="access.length && main.length" class="text-overline mt-2">Aksesibilitas</div>
    <FieldAnswer
      v-for="x in access"
      :key="x.field.key"
      :field="x.field"
      :answer="x"
      :disabled="locked"
      @set="(v) => run({ op: 'field', key: x.field.key, value: v })"
    />
    <v-alert v-if="error" type="error" variant="tonal" density="compact">{{ error }}</v-alert>
  </div>
</template>
