<script setup>
// Parking rate (DEBRIEF 6.4): plain numbers in rupiah become OSM's charge tags (facilities.js rateToTags). An example under the
// form shows what parking would cost, so the user can check it. A rate written another way is shown and left alone.
import { ref, computed, watch } from 'vue';
import { rateToTags, costOf } from '../core/facilities.js';

const props = defineProps({
  rate: { type: Object, default: null }, // tagsToRate(): null, { type: 'flat' | 'hourly' | 'other', ... }
  charge: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['set']); // (rate or null)
const kind = ref(props.rate?.type === 'flat' ? 'flat' : 'hourly');
const f = ref({});
const fill = (r) => (f.value = { amount: r?.amount ?? '', first: r?.first ?? '', next: r?.next ?? '', max: r?.max ?? '' });
fill(props.rate);
watch(
  () => props.rate,
  (r) => {
    if (r?.type === 'flat' || r?.type === 'hourly') kind.value = r.type;
    fill(r);
  },
);
const n = (v) => (String(v ?? '').trim() === '' ? undefined : Number(String(v).replace(/\./g, '')));
const built = computed(() =>
  kind.value === 'flat' ? { type: 'flat', amount: n(f.value.amount) } : { type: 'hourly', first: n(f.value.first), ...(n(f.value.next) != null ? { next: n(f.value.next) } : {}), ...(n(f.value.max) != null ? { max: n(f.value.max) } : {}) },
);
const tags = computed(() => rateToTags(built.value));
const rp = (x) => 'Rp' + x.toLocaleString('id-ID');
const example = computed(() => (tags.value ? [1, 2, 3, 5].map((h) => `${h} jam: ${rp(costOf(built.value, h))}`).join(', ') : ''));
</script>

<template>
  <div class="mb-3">
    <div class="text-body-2 mb-1">Tarif</div>
    <template v-if="rate?.type === 'other'">
      <v-chip size="small" label color="warning" variant="tonal">Isi lain: {{ charge }}</v-chip>
      <div class="text-caption text-medium-emphasis">Tarif ini ditulis dengan cara lain, jadi dibiarkan. Ubah lewat tabel tag.</div>
    </template>
    <template v-else>
      <v-btn-toggle v-model="kind" mandatory density="compact" variant="outlined" divided color="primary" class="mb-2" :disabled="disabled">
        <v-btn value="hourly" size="small">Per jam</v-btn>
        <v-btn value="flat" size="small">Sekali bayar</v-btn>
      </v-btn-toggle>
      <v-text-field v-if="kind === 'flat'" v-model="f.amount" label="Tarif (Rp)" inputmode="numeric" density="compact" variant="outlined" hide-details class="mb-2" :disabled="disabled" />
      <template v-else>
        <v-text-field v-model="f.first" label="Jam pertama (Rp)" inputmode="numeric" density="compact" variant="outlined" hide-details class="mb-2" :disabled="disabled" />
        <v-text-field v-model="f.next" label="Jam berikutnya (Rp), jika berbeda" inputmode="numeric" density="compact" variant="outlined" hide-details class="mb-2" :disabled="disabled" />
        <v-text-field v-model="f.max" label="Paling mahal (Rp), jika ada" inputmode="numeric" density="compact" variant="outlined" hide-details class="mb-2" :disabled="disabled" />
      </template>
      <div v-if="example" class="text-caption text-medium-emphasis mb-1">Contoh: {{ example }}</div>
      <div v-else class="text-caption text-medium-emphasis mb-1">Isi angka dalam rupiah, tanpa titik.</div>
      <div class="d-flex ga-2">
        <v-btn size="small" color="primary" variant="tonal" :disabled="disabled || !tags" @click="emit('set', built)">Simpan tarif</v-btn>
        <v-btn v-if="rate" size="small" variant="text" :disabled="disabled" @click="emit('set', null)">Hapus tarif</v-btn>
      </div>
    </template>
  </div>
</template>
