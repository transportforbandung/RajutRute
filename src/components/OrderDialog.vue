<script setup>
// Automatic order (DEBRIEF 5.2): the user picks start and end; the app never guesses them. The result is shown before it is applied.
import { ref, computed, watch } from 'vue';
import { state, actions } from '../store/app-state.js';

const o = computed(() => state.ordering.value);
const open = computed({
  get: () => ['choose', 'running', 'error'].includes(o.value?.status),
  set: (v) => !v && actions.cancelOrder(),
});
const start = ref(null);
const end = ref(null);
watch(
  () => o.value?.status === 'choose' && o.value,
  (v) => {
    if (!v) return;
    start.value = v.start;
    end.value = v.end;
  },
);
const items = computed(() =>
  (o.value?.choices ?? []).map((c) => ({
    value: c.node,
    title: c.stop ? `${c.stop} (${c.metres} m)` : c.name || `Titik ${c.node}`,
    subtitle: c.stop ? c.name : `node/${c.node}`,
  })),
);
const ERRORS = {
  missing: 'Ada jalan rute yang belum dimuat, jadi urutan belum bisa dihitung.',
  timeout: 'Perhitungan terlalu lama. Coba titik awal dan akhir yang lain.',
};
const errorText = computed(() => ERRORS[o.value?.message] || 'Urutan tidak bisa dihitung.');
</script>

<template>
  <v-dialog v-model="open" max-width="480" :persistent="o?.status === 'running'">
    <v-card title="Urutkan jalan">
      <v-card-text v-if="o?.status === 'choose'">
        <p class="mb-4">Pilih titik awal dan akhir rute. Aplikasi tidak menebaknya; usulan di bawah perlu Anda periksa.</p>
        <v-select v-model="start" :items="items" label="Awal" item-props :disabled="!items.length" />
        <v-select v-model="end" :items="items" label="Akhir" item-props :disabled="!items.length" />
        <p v-if="start && start === end" class="text-caption">Awal dan akhir sama: rute dihitung sebagai rute melingkar.</p>
        <p v-if="!items.length" class="text-caption">Tidak ada ujung jalan yang bisa dipilih.</p>
      </v-card-text>
      <v-card-text v-else-if="o?.status === 'running'" class="d-flex align-center ga-4">
        <v-progress-circular indeterminate color="primary" />
        Menghitung urutan…
      </v-card-text>
      <v-card-text v-else-if="o?.status === 'error'">
        <v-alert type="error" variant="tonal" density="compact">{{ errorText }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn :disabled="o?.status === 'running'" @click="actions.cancelOrder()">Batal</v-btn>
        <v-btn
          v-if="o?.status === 'choose'"
          color="primary"
          variant="flat"
          :disabled="!start || !end"
          @click="actions.runOrder({ start, end })"
        >
          Hitung urutan
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
