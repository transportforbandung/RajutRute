<script setup>
// Payment buttons (DEBRIEF 6.4): cash, QRIS, e-money, debit, credit. E-money is ONE button that writes every card
// (Mandiri e-money, Flazz, BRIZZI, TapCash, plus JakCard in Jakarta). Unknown writes nothing.
const props = defineProps({
  payments: { type: Array, required: true }, // paymentsOf(): [{ key, id, group, value, other? }]
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['set']); // (key, 'yes' | 'no' | null)
const shown = (p) => (p.other !== undefined ? undefined : p.value === 'partial' ? undefined : p.value ?? '?');
</script>

<template>
  <div class="mb-3">
    <div class="text-body-2 mb-1">Cara bayar</div>
    <div v-for="p in props.payments" :key="p.key" class="d-flex align-center flex-wrap ga-2 mb-1">
      <span class="text-body-2 flex-grow-1">{{ p.id }}</span>
      <v-chip v-if="p.other !== undefined" size="x-small" label color="warning" variant="tonal">Isi lain: {{ p.other }}</v-chip>
      <v-chip v-else-if="p.value === 'partial'" size="x-small" label color="info" variant="tonal">Sebagian kartu</v-chip>
      <v-btn-toggle
        v-if="p.other === undefined"
        :model-value="shown(p)"
        density="compact"
        variant="outlined"
        divided
        color="primary"
        :disabled="disabled"
        @update:model-value="(v) => v !== undefined && emit('set', p.key, v === '?' ? null : v)"
      >
        <v-btn value="yes" size="x-small" :aria-label="`${p.id}: ya`">Ya</v-btn>
        <v-btn value="no" size="x-small" :aria-label="`${p.id}: tidak`">Tidak</v-btn>
        <v-btn value="?" size="x-small" :aria-label="`${p.id}: tidak tahu`">?</v-btn>
      </v-btn-toggle>
    </div>
  </div>
</template>
