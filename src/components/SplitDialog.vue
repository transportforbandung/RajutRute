<script setup>
// Split mode: several roads meet at the tapped point. Which one is split? (DEBRIEF 5.3)
import { computed } from 'vue';
import { state, actions, fromDraft } from '../store/app-state.js';

const s = computed(() => (state.splitting.value?.status === 'ask' ? state.splitting.value : null));
const open = computed({
  get: () => !!s.value,
  set: (v) => !v && actions.cancelSplit(),
});
const inRoute = computed(() => new Set(state.routeWays.value));
const rows = fromDraft((d) =>
  (s.value?.ways ?? []).map((id) => {
    const w = d.get(`way/${id}`);
    const loop = w && w.nodes.length > 2 && w.nodes[0] === w.nodes.at(-1);
    return {
      id,
      name: w?.tags?.name || w?.tags?.ref || `way/${id}`,
      detail: [inRoute.value.has(id) ? 'di rute ini' : 'belum di rute', loop ? 'bundaran: perlu dua titik' : ''].filter(Boolean).join(', '),
    };
  }),
);
</script>

<template>
  <v-dialog v-model="open" max-width="440">
    <v-card v-if="s" title="Potong jalan yang mana?">
      <v-card-text class="pb-0">Beberapa jalan bertemu di titik ini.</v-card-text>
      <v-list density="compact">
        <v-list-item
          v-for="r in rows"
          :key="r.id"
          :title="r.name"
          :subtitle="r.detail"
          @click="actions.chooseSplitWay(r.id, s.node)"
          @mouseenter="state.hovered.value = `way/${r.id}`"
          @mouseleave="state.hovered.value = null"
        />
      </v-list>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="actions.cancelSplit()">Batal</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
