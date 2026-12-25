<script setup>
// Bus stop pole (DEBRIEF 6.1, the owner's wiki page Key:pole): is there one, and which kinds. Several kinds join as totem;flag.
// "yes" without a kind shows as "jenis belum diisi". Cards without photos for now: photos must be our own (no third-party files).
import { computed } from 'vue';
import { mdiCheckCircle } from '@mdi/js';
import { POLES } from '../core/facilities.js';

const props = defineProps({
  answer: { type: Object, required: true }, // answerOf(tags, pole): { value, pole: { types, exists, needsType }, other? }
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['exists', 'type']);
const TEXT = {
  traffic_sign: 'Rambu lalu lintas bertanda halte.',
  flag: 'Papan nama halte di ujung tiang.',
  totem: 'Tiang besar berdiri sendiri, sering dengan peta atau jadwal.',
  stop_pole: 'Tiang biasa bertanda halte, tanpa papan besar.',
};
const exists = computed(() => (props.answer.pole.exists === true ? 'yes' : props.answer.pole.exists === false ? 'no' : '?'));
const pick = (v) => v && emit('exists', v === 'yes' ? true : v === 'no' ? false : null);
</script>

<template>
  <div class="mb-3">
    <div class="text-body-2 mb-1">Tiang halte</div>
    <template v-if="answer.other !== undefined">
      <v-chip size="small" label color="warning" variant="tonal">Isi lain: {{ answer.other }}</v-chip>
      <div class="text-caption text-medium-emphasis">Nilai ini tidak dikenali formulir, jadi dibiarkan. Ubah lewat tabel tag.</div>
    </template>
    <template v-else>
      <v-btn-toggle :model-value="exists" mandatory density="compact" variant="outlined" divided color="primary" :disabled="disabled" @update:model-value="pick">
        <v-btn value="yes" size="small">Ada</v-btn>
        <v-btn value="no" size="small">Tidak ada</v-btn>
        <v-btn value="?" size="small">Tidak tahu</v-btn>
      </v-btn-toggle>
      <template v-if="answer.pole.exists">
        <div class="text-caption mt-2" :class="answer.pole.needsType ? 'text-warning' : 'text-medium-emphasis'">
          {{ answer.pole.needsType ? 'Jenis tiang belum diisi. Pilih satu atau lebih:' : 'Jenis tiang (boleh lebih dari satu):' }}
        </div>
        <v-row density="compact" class="mt-1">
          <v-col v-for="p in POLES" :key="p.value" cols="6">
            <v-card
              :variant="answer.pole.types.includes(p.value) ? 'tonal' : 'outlined'"
              :color="answer.pole.types.includes(p.value) ? 'primary' : undefined"
              :disabled="disabled"
              :aria-pressed="answer.pole.types.includes(p.value)"
              class="h-100"
              @click="emit('type', p.value)"
            >
              <div class="pa-2">
                <div class="text-body-2 font-weight-medium d-flex align-center">
                  <v-icon v-if="answer.pole.types.includes(p.value)" :icon="mdiCheckCircle" size="small" class="mr-1" />
                  {{ p.id }}
                </div>
                <div class="text-caption text-medium-emphasis">{{ TEXT[p.value] }}</div>
              </div>
            </v-card>
          </v-col>
        </v-row>
      </template>
    </template>
  </div>
</template>
