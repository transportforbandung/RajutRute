<script setup>
// The form of one point (DEBRIEF 6.2-6.4): entrance, ticketing, drinking water, parking, toilets and shops (iD's forms),
// or the simple form. Every answer is one draft step. Questions marked `more` are folded away.
import { ref, computed } from 'vue';
import { state, actions, fromDraft } from '../store/app-state.js';
import { formFields, answerOf } from '../core/places.js';
import { presetFor, presetFields } from '../core/presets.js';
import { showPayment } from '../core/facilities.js';
import presets from '../data/presets-id.json';
import FieldAnswer from './FieldAnswer.vue';
import PresetField from './PresetField.vue';
import PaymentField from './PaymentField.vue';
import RateField from './RateField.vue';
import { ERROR, hintText } from './labels.js';

const props = defineProps({ part: { type: Object, required: true } }); // state.partOpen
const tags = computed(() => props.part.element.tags || {});
const locked = computed(() => !state.placeEditable.value || !!state.review.value);
const error = ref('');
function run(op) {
  error.value = '';
  try {
    const r = actions.answer(props.part.key, op);
    if (r?.error) error.value = `${r.key}: ${ERROR[r.error] || r.error}`;
  } catch {
    error.value = 'Tidak bisa diubah sekarang.';
  }
}
const form = computed(() => props.part.form);
const presetId = computed(() => (form.value === 'preset' ? presetFor(tags.value, presets) : null));
const fields = computed(() => {
  if (presetId.value) return presetFields(presetId.value, tags.value, presets).map((f) => ({ f, preset: true }));
  if (!form.value) return [];
  return formFields(form.value, props.part.type?.id)
    .filter((f) => !f.wallOnly || props.part.onWall)
    .filter((f) => !f.onlyIf || Object.entries(f.onlyIf).every(([k, v]) => tags.value[k] === v))
    .map((f) => ({ f, answer: answerOf(tags.value, f, form.value) }));
});
const first = computed(() => fields.value.filter((x) => !x.f.more));
const more = computed(() => fields.value.filter((x) => x.f.more));
const payments = computed(() => (form.value === 'ticket' || (form.value === 'water' && showPayment(tags.value)) ? props.part.payments : null));
const nameOf = fromDraft((d) => (k) => {
  const t = d.get(k)?.tags || {};
  return [t.ref, t.name].filter(Boolean).join(', ');
});
</script>

<template>
  <div>
    <v-alert v-for="(h, i) in part.hints || []" :key="i" type="warning" variant="tonal" density="compact" class="mb-2">{{ hintText(h, nameOf) }}</v-alert>
    <div v-if="form === 'entrance' && !part.onWall" class="text-caption text-medium-emphasis mb-2">Pintu ini tidak menempel di dinding bangunan.</div>
    <template v-for="x in first" :key="x.f.id || x.f.key">
      <PresetField v-if="x.preset" :field="x.f" :tags="tags" :disabled="locked" @set="(v) => run({ op: 'preset', field: x.f, value: v })" />
      <RateField v-else-if="x.f.type === 'rate'" :rate="part.rate" :charge="tags.charge || ''" :disabled="locked" @set="(r) => run({ op: 'rate', rate: r })" />
      <FieldAnswer v-else :field="x.f" :answer="x.answer" :disabled="locked" @set="(v) => run({ op: 'field', key: x.f.key, value: v })" />
    </template>
    <PaymentField v-if="payments" :payments="payments" :disabled="locked" @set="(k, v) => run({ op: 'payment', key: k, value: v })" />
    <v-expansion-panels v-if="more.length" variant="accordion" class="mb-2">
      <v-expansion-panel title="Lainnya">
        <v-expansion-panel-text>
          <template v-for="x in more" :key="x.f.id || x.f.key">
            <PresetField v-if="x.preset" :field="x.f" :tags="tags" :disabled="locked" @set="(v) => run({ op: 'preset', field: x.f, value: v })" />
            <FieldAnswer v-else :field="x.f" :answer="x.answer" :disabled="locked" @set="(v) => run({ op: 'field', key: x.f.key, value: v })" />
          </template>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <div v-if="!fields.length" class="text-caption text-medium-emphasis mb-2">Tidak ada formulir untuk objek ini. Ubah lewat tabel tag.</div>
    <v-alert v-if="error" type="error" variant="tonal" density="compact">{{ error }}</v-alert>
  </div>
</template>
