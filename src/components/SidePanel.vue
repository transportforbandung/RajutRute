<script setup>
// Left of the map on computers (400 px), under it on small screens. One component for both (ARCHITECTURE.md 3).
import { useDisplay } from 'vuetify';
import { state } from '../store/app-state.js';
import RoutePanel from './RoutePanel.vue';
import OpenRoute from './OpenRoute.vue';
import PlacePanel from './PlacePanel.vue';
import StationPanel from './StationPanel.vue';
import BusStopPanel from './BusStopPanel.vue';
import ReviewScreen from './ReviewScreen.vue';
import DirectionSplitPanel from './DirectionSplitPanel.vue';

defineProps({ missing: { type: Array, default: () => [] } });
const { mdAndUp } = useDisplay();
</script>

<template>
  <v-sheet
    :width="mdAndUp ? 400 : undefined"
    :height="mdAndUp ? undefined : '45%'"
    border
    class="flex-shrink-0 overflow-y-auto"
  >
    <!-- the review covers the whole draft: route and facility changes alike, from either mode -->
    <ReviewScreen v-if="state.review.value" />
    <template v-else-if="state.mode.value === 'routes'">
      <DirectionSplitPanel v-if="state.route.value && state.dirSplit.value" />
      <StationPanel v-else-if="state.route.value && state.station.value" />
      <BusStopPanel v-else-if="state.route.value && state.busStop.value" />
      <RoutePanel v-else-if="state.route.value" :missing="missing" />
      <OpenRoute v-else />
    </template>
    <PlacePanel v-else />
  </v-sheet>
</template>
