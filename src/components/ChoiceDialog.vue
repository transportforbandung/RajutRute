<script setup>
// "Use again or Remove?" and "Which pass?" after a tap on a road already in the route (DEBRIEF 5.1). One answer = one step.
import { computed } from 'vue';
import { state, actions } from '../store/app-state.js';

const c = computed(() => state.tapChoice.value);
const open = computed({
  get: () => !!c.value,
  set: (v) => !v && actions.cancelTap(),
});
const WHERE = { start: 'di awal rute', end: 'di akhir rute', gap: 'di celah' };
const passLabel = (p, k) => (c.value.passes.length > 1 ? `Hapus lewatan ke-${k + 1} (urutan ${p + 1})` : 'Hapus dari rute');
</script>

<template>
  <v-dialog v-model="open" max-width="440">
    <v-card v-if="c">
      <v-card-title class="text-wrap">{{ c.name }}</v-card-title>
      <v-card-text>
        <template v-if="c.action === 'ask'">Rute bisa lanjut lewat jalan ini sekali lagi. Pakai lagi, atau hapus?</template>
        <template v-else>Jalan ini dipakai {{ c.passes.length }} kali di rute. Lewatan mana yang dihapus?</template>
      </v-card-text>
      <v-list density="compact">
        <template v-if="c.action === 'ask'">
          <v-list-item
            v-for="(u, i) in c.useAgain"
            :key="'u' + i"
            :title="`Pakai lagi ${WHERE[u.at] || ''}`"
            :subtitle="u.closesGap ? 'Menutup celah' : ''"
            @click="actions.answerTap({ useAgain: i })"
          />
        </template>
        <v-list-item
          v-for="(p, k) in c.passes"
          :key="'p' + p"
          :title="passLabel(p, k)"
          base-color="error"
          @click="actions.answerTap({ remove: p })"
        />
      </v-list>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="actions.cancelTap()">Batal</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
