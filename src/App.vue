<script setup>
// Mode switch, undo and redo, login status. The map is always visible; the side panel sits left of it on computers.
import { computed, watch, shallowRef } from 'vue';
import { useDisplay, useHotkey } from 'vuetify';
import { mdiBusMultiple, mdiBusStopCovered, mdiUndo, mdiRedo, mdiAccountCircleOutline, mdiLogin, mdiLogout } from '@mdi/js';
import { routeFeatures, gapFeatures, roadFeatures, stationFeatures, partFeatures, busStopFeatures, busPartFeatures, splitFeatures, directionFeatures } from './core/route-map.js';
import { parseRelationRef } from './core/route-ref.js';
import { placeFeatures } from './core/place-map.js';
import { state, actions, fromDraft, draftForTests } from './store/app-state.js';
import MapView from './components/MapView.vue';
import SidePanel from './components/SidePanel.vue';
import ChoiceDialog from './components/ChoiceDialog.vue';
import OrderDialog from './components/OrderDialog.vue';
import SplitDialog from './components/SplitDialog.vue';
import UploadResult from './components/UploadResult.vue';
import RestoreDraft from './components/RestoreDraft.vue';
import { loginErrorText } from './components/labels.js';

const { mdAndUp, smAndUp } = useDisplay();
const dev = import.meta.env.DEV || import.meta.env.MODE !== 'production';
// SECURITY.md 5: a clear banner whenever this is not the live app. The test server, or a development session reading live data.
const banner = state.server === 'dev' ? 'SERVER UJI' : dev ? 'DEV, hanya baca' : '';
const bannerTip = state.server === 'dev' ? 'Data dari master.apis.dev.openstreetmap.org, bukan peta OSM yang sebenarnya' : 'Membaca OSM utama. Mengunggah dimatikan di sini';

// the account button: logs in straight from the tap (a popup must open while the tap counts), or opens a menu
const acc = computed(() => state.account.value);
const loginTip = computed(() =>
  !state.canWrite
    ? 'Masuk ke OSM tidak tersedia di alamat ini'
    : !state.hasApp
      ? 'Aplikasi belum didaftarkan untuk server ini'
      : loginErrorText(acc.value.error) || (state.server === 'dev' ? 'Masuk ke server uji OSM' : 'Masuk ke OpenStreetMap'),
);
const uploading = computed(() => !!state.upload.value?.busy || state.upload.value?.status === 'unknown');

const empty = { type: 'FeatureCollection', features: [] };
const shown = fromDraft((d) => {
  const r = state.route.value;
  if (!r) return { lines: empty, stops: empty, bounds: null, missing: [] };
  // while an order is proposed, the map shows the proposal; while directions are split, the direction shown
  const s = state.dirSplit.value;
  const v = state.dirView.value;
  const members = v ? v[s.show].members : state.previewMembers.value;
  const f = routeFeatures(members ? { ...r, members } : r, (type, id) => d.get(`${type}/${id}`));
  // bus routes draw their platforms as buttons (busDots), so the route's own list shows only stop positions
  if (state.isBus.value && state.editable.value && !v)
    return { ...f, stops: { ...f.stops, features: f.stops.features.filter((x) => x.properties.kind !== 'platform') } };
  return f;
});
// gaps are listed in Masalah; the map marks only the one picked there, so it stays uncluttered
const gaps = fromDraft((d) => {
  const g = state.focusedGap.value;
  return g && !state.previewMembers.value ? gapFeatures([g], (type, id) => d.get(`${type}/${id}`)) : empty;
});
const roads = fromDraft((d) => (state.dirSplit.value ? empty : roadFeatures(state.candidates.value, (type, id) => d.get(`${type}/${id}`))));
// split directions: roads the shown direction does not use, and the ends A and B
const dirs = fromDraft((d) => {
  const s = state.dirSplit.value;
  if (!s?.ends) return empty;
  const get = (type, id) => d.get(`${type}/${id}`);
  return s.status === 'ready' ? directionFeatures(s.side, s.open, s.show, s.ends, get) : directionFeatures(new Map(), new Set(), 'out', s.ends, get);
});
const stationDots = computed(() => stationFeatures(state.buttons.value, state.picks.value.picks, state.chooseAgain.value));
const splitDots = fromDraft((d) => {
  const s = state.splitting.value;
  return splitFeatures(state.splitDots.value, (type, id) => d.get(`${type}/${id}`), s?.status === 'loop' ? s.first : null);
});
const busDots = computed(() =>
  state.isBus.value && state.editable.value && !state.dirSplit.value ? busStopFeatures(state.busButtons.value, state.visits.value, state.pairs.value) : empty,
);
const parts = fromDraft((d) => {
  const o = state.busOpen.value;
  const s = state.busStop.value;
  if (!o) return partFeatures(state.stationOpts.value, state.station.value?.choice);
  const fix = s.preview?.fix;
  const at = fix ? (fix.node ? d.get(`node/${fix.node}`) : fix) : null;
  return busPartFeatures({
    choices: o.choices,
    choice: o.kind === 'platform' ? s.choice : null,
    platform: o.kind === 'platform' ? o.element : null,
    platforms: o.kind === 'stop' ? o.platforms : [],
    platformChoice: o.kind === 'stop' ? s.choice : null,
    preview: at ? { lat: at.lat, lon: at.lon } : null,
  });
});
// Facilities mode (DEBRIEF 6): places and facility points; while adding, the new point and the walls it goes into
const facilities = computed(() => state.mode.value === 'facilities');
const places = computed(() => {
  if (!facilities.value) return empty;
  const a = state.adding.value;
  const sr = state.stopRoutes.value;
  const previews = [sr?.preview && { ...sr.preview, icon: 'bus' }, sr?.stopPreview && { ...sr.stopPreview, icon: 'stop_position' }].filter(Boolean);
  return placeFeatures({ ...state.placeList.value, preview: a?.at, walls: a?.walls ?? [], open: state.place.value?.key ?? null, adding: a?.type ?? null, previews });
});
const routeOnly = (fc) => (facilities.value ? empty : fc); // in the template: values, not refs
const placeSelected = computed(() => (facilities.value ? state.place.value?.part || state.place.value?.key || null : state.selected.value));
// the map fits the route once per route, not after every edit
const routeBounds = computed(() => (state.routeKey.value ? fitOnce.value : null));
const fitOnce = shallowRef(null);
watch(
  () => [state.routeKey.value, state.source.value],
  () => (fitOnce.value = null),
);
watch(
  () => shown.value.bounds,
  (b) => {
    if (b && !fitOnce.value) fitOnce.value = b;
  },
  { immediate: true },
);
const undoTip = computed(() => (state.undoLabel.value ? `Urungkan: ${state.undoLabel.value}` : 'Urungkan') + ' (Ctrl+Z)');
const redoTip = computed(() => (state.redoLabel.value ? `Ulangi: ${state.redoLabel.value}` : 'Ulangi') + ' (Ctrl+Shift+Z)');

// ignored while typing in a field: there Ctrl+Z undoes text only
useHotkey('cmd+z', () => actions.undo());
useHotkey('cmd+shift+z', () => actions.redo());
useHotkey('cmd+y', () => actions.redo()); // the usual redo key on Windows
useHotkey('escape', () => (state.review.value ? actions.closeReview() : actions.select(null))); // closeReview refuses while sending or unknown

// ?rute=ID opens a route from OSM, ?contoh the sample route. Both read only.
// A link may open something, never change, upload or log in (SECURITY.md 4). Ids: digits only.
const query = new URLSearchParams(location.search);
const linked = query.has('rute') ? parseRelationRef(query.get('rute')) : null;
if (linked?.id) actions.openRoute(linked.id);
else if (query.has('contoh')) actions.openSample();

// keep the address in step with what is open, so it can be shared or reloaded
watch(
  () => [state.source.value, state.route.value?.id],
  ([source, id]) => {
    if (source === 'osm' && !(id > 0)) return; // a new relation (after splitting directions) has no number yet
    const q = source === 'osm' ? `?rute=${id}` : source === 'sample' ? '?contoh' : '';
    if (location.search !== q) history.replaceState(null, '', location.pathname + q + location.hash);
  },
);

// dev server only, for driving the app from browser tests; not in the production build
if (import.meta.env.DEV) window.__rajutrute = { state, actions, draft: draftForTests };

// leaving the page loses the changes: the browser asks first (rule 20)
window.addEventListener('beforeunload', (e) => {
  if (state.hasChanges.value) e.preventDefault();
});

/** Which bus stop a tapped key opens: a platform button, a stop of the route, or a linked dot (its platform). */
function busStopFor(key) {
  if (state.busButtons.value.some((b) => `${b.platform.type}/${b.platform.id}` === key)) return key;
  const v = state.visits.value.find((x) => x.stop && `${x.stop.type}/${x.stop.ref}` === key);
  if (v) return v.platform ? `${v.platform.type}/${v.platform.ref}` : key;
  for (const b of state.busButtons.value) {
    const pk = `${b.platform.type}/${b.platform.id}`;
    if ((state.pairs.value.get(pk) || []).some((x) => `${x.stop.type}/${x.stop.id}` === key)) return pk;
  }
  return null;
}
function onTap(key, at) {
  if (state.review.value) return; // the review screen locks editing; the map only shows
  // split directions (DEBRIEF 5.8): a tap places an end, or moves a road between the directions
  if (state.dirSplit.value) {
    if (state.dirSplit.value.picking) return actions.placeDirEnd(at);
    if (/^way\/\d+$/.test(key ?? '') && actions.tapDirRoad(Number(key.slice(4))) !== 'ignored') return;
    return actions.select(key);
  }
  if (state.mode.value === 'facilities') {
    // adding a point: the tap places it (DEBRIEF 6.2, 6.3; no dragging, rule 10)
    if (state.adding.value) return actions.placeAt(at);
    // a new bus stop (DEBRIEF 6.6): the tap places or moves it
    const sr = state.stopRoutes.value;
    if (sr && !sr.key) return actions.placeNewStop(at);
    if (!key) return;
    const open = state.placeOpen.value;
    const isPart = open && [...open.platforms, ...open.entrances, ...open.points].some((x) => x.key === key);
    if (isPart) return actions.openPart(key);
    if (state.placeList.value.places.some((p) => `${p.type}/${p.id}` === key)) return actions.openPlace(key);
    if (state.placeList.value.points.some((p) => `${p.type}/${p.id}` === key)) return actions.openPart(key);
    return actions.select(key);
  }
  if (state.mode.value === 'routes') {
    // split mode (DEBRIEF 5.3): only the dots react; tapping a road does nothing
    if (state.splitMode.value) {
      if (key?.startsWith('split/')) actions.tapSplit(Number(key.slice('split/'.length)));
      return;
    }
    // placing a new stop position for the open station (DEBRIEF 5.5 step 5)
    if (state.addingStop.value) return actions.placeStopAt(at);
    if (key?.startsWith('station/')) return actions.openStation(key.slice('station/'.length));
    // in an open station, a tap on a stop position or platform picks it
    const o = state.stationOpts.value;
    if (o && key) {
      if (o.stops.some((e) => `node/${e.id}` === key)) return actions.choose('stop', key);
      if (o.platforms.some((p) => `${p.type}/${p.id}` === key)) return actions.choose('platform', key);
    }
    // bus routes (DEBRIEF 5.4): in an open stop, a tap on a stop position or platform picks it; a tap on another stop opens it
    if (state.isBus.value && state.editable.value && key) {
      const b = state.busOpen.value;
      if (b && (b.choices.some((c) => c.key === key && c.onRoute) || b.platforms.some((p) => p.key === key))) return actions.chooseBus(key);
      if (b && b.choices.some((c) => c.key === key)) return; // another road: shown grey, cannot be chosen
      const stop = busStopFor(key);
      if (stop) return actions.openBusStop(stop);
    }
    // editable route, nothing open: a tap on a road or track adds or removes it (one draft step)
    if (!state.station.value && !state.busStop.value && actions.tapRoad(key) !== 'ignored') return;
  }
  actions.select(key);
}
</script>

<template>
  <v-app>
    <div class="d-flex flex-column h-screen">
      <v-toolbar density="compact" color="surface" border="b" class="flex-shrink-0">
        <v-toolbar-title v-if="smAndUp" class="text-no-wrap">RajutRute</v-toolbar-title>
        <v-chip v-if="banner" color="warning" size="small" label variant="flat" :class="smAndUp ? 'mr-2' : 'ml-1'" :title="bannerTip">{{ smAndUp ? banner : banner.split(' ').at(-1) === 'UJI' ? 'UJI' : 'DEV' }}</v-chip>
        <v-btn-toggle v-model="state.mode.value" mandatory density="compact" variant="outlined" divided color="primary" :class="smAndUp ? 'ml-2' : 'ml-1'">
          <v-btn value="routes" aria-label="Rute">
            <v-icon :icon="mdiBusMultiple" />
            <span v-if="mdAndUp" class="ml-2">Rute</span>
          </v-btn>
          <v-btn value="facilities" aria-label="Fasilitas">
            <v-icon :icon="mdiBusStopCovered" />
            <span v-if="mdAndUp" class="ml-2">Fasilitas</span>
          </v-btn>
        </v-btn-toggle>
        <v-spacer />
        <v-tooltip :text="undoTip" location="bottom">
          <template #activator="{ props }">
            <v-btn v-bind="props" :icon="mdiUndo" :disabled="!state.canUndo.value || !!state.review.value" aria-label="Urungkan" @click="actions.undo()" />
          </template>
        </v-tooltip>
        <v-tooltip :text="redoTip" location="bottom">
          <template #activator="{ props }">
            <v-btn v-bind="props" :icon="mdiRedo" :disabled="!state.canRedo.value || !!state.review.value" aria-label="Ulangi" @click="actions.redo()" />
          </template>
        </v-tooltip>
        <v-btn
          v-if="acc.status === 'out'"
          :prepend-icon="mdAndUp ? mdiLogin : undefined"
          :icon="!mdAndUp"
          :color="acc.error ? 'warning' : 'primary'"
          variant="text"
          :class="smAndUp ? 'mr-2' : ''"
          :disabled="!state.canWrite || !state.hasApp"
          :title="loginTip"
          aria-label="Masuk ke OSM"
          @mouseenter="actions.prepareLogin()"
          @focus="actions.prepareLogin()"
          @click="actions.login()"
        >
          <template v-if="mdAndUp">Masuk ke OSM</template>
          <v-icon v-else :icon="mdiLogin" />
        </v-btn>
        <v-menu v-else location="bottom end">
          <template #activator="{ props }">
            <v-btn v-bind="props" variant="text" class="mr-2" :aria-label="acc.status === 'in' ? 'Akun ' + acc.name : 'Menunggu login'">
              <v-progress-circular v-if="acc.status === 'logging-in'" indeterminate size="18" width="2" />
              <v-icon v-else :icon="mdiAccountCircleOutline" />
              <span v-if="mdAndUp" class="ml-2">{{ acc.status === 'in' ? acc.name : 'Menunggu login…' }}</span>
            </v-btn>
          </template>
          <v-card v-if="acc.status === 'logging-in'" max-width="320">
            <v-card-text>Menunggu jendela login OSM. Jika jendela itu tertutup sebelum selesai, tekan Batal.</v-card-text>
            <v-card-actions>
              <v-spacer />
              <v-btn @click="actions.cancelLogin()">Batal</v-btn>
            </v-card-actions>
          </v-card>
          <v-card v-else min-width="280">
            <v-card-item :title="acc.name" :subtitle="state.server === 'dev' ? 'Server uji OSM' : 'OpenStreetMap'" />
            <v-card-text class="py-0">
              <v-checkbox
                :model-value="state.keepLogin.value"
                label="Tetap masuk di perangkat ini (7 hari)"
                density="compact"
                hide-details
                @update:model-value="actions.setKeepLogin"
                @click.stop
              />
            </v-card-text>
            <v-card-actions>
              <v-spacer />
              <v-btn :prepend-icon="mdiLogout" color="error" :disabled="uploading" @click="actions.logout()">Keluar</v-btn>
            </v-card-actions>
          </v-card>
        </v-menu>
      </v-toolbar>
      <v-alert v-if="!state.storeOk.value && state.hasChanges.value" type="warning" variant="tonal" density="compact" rounded="0" class="flex-0-0">
        Peramban ini tidak bisa menyimpan draf: perubahan hilang jika tab ditutup. Unggah atau unduh .osc sebelum menutup.
      </v-alert>
      <div class="d-flex flex-column-reverse flex-md-row flex-grow-1 overflow-hidden">
        <SidePanel :missing="shown.missing" />
        <div class="flex-grow-1 position-relative">
          <MapView
            :lines="shown.lines"
            :stops="shown.stops"
            :roads="routeOnly(roads)"
            :gaps="routeOnly(gaps)"
            :bounds="routeBounds"
            :focus="state.focus.value"
            :stations="routeOnly(stationDots)"
            :parts="routeOnly(parts)"
            :bus="routeOnly(busDots)"
            :splits="routeOnly(splitDots)"
            :dirs="routeOnly(dirs)"
            :places="places"
            :tone="state.dirSplit.value?.status === 'ready' ? state.dirSplit.value.show : 'out'"
            :picking="facilities ? !!state.adding.value || (!!state.stopRoutes.value && !state.stopRoutes.value.key) : !!state.addingStop.value || !!state.dirSplit.value?.picking"
            @view="actions.setView"
            :selected="placeSelected"
            :hovered="state.hovered.value"
            @tap="onTap"
            @hover="(k) => (state.hovered.value = k)"
          />
        </div>
      </div>
    </div>
    <ChoiceDialog />
    <OrderDialog />
    <SplitDialog />
    <UploadResult />
    <RestoreDraft />
  </v-app>
</template>
