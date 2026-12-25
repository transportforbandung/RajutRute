<script setup>
// Every tag of one element, exactly as it is (CLAUDE.md rule 7). OSM text is untrusted: plain text only, no links yet.
import { computed } from 'vue';

const props = defineProps({ tags: { type: Object, default: () => ({}) } });
const rows = computed(() => Object.entries(props.tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
</script>

<template>
  <v-table density="compact">
    <thead>
      <tr>
        <th>Kunci</th>
        <th>Nilai</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="[k, v] in rows" :key="k">
        <td class="text-no-wrap font-weight-medium">{{ k }}</td>
        <td class="text-break">{{ v }}</td>
      </tr>
      <tr v-if="!rows.length">
        <td colspan="2" class="text-medium-emphasis">Tidak ada tag</td>
      </tr>
    </tbody>
  </v-table>
</template>
