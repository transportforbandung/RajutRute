// The map worker setup is the one place besides MapView.vue that imports maplibre-gl (ARCHITECTURE.md 3, setup 1 and 8).
import { createApp } from 'vue';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import 'vuetify/styles';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import App from './App.vue';

setWorkerUrl(workerUrl);

const vuetify = createVuetify({
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  theme: { defaultTheme: 'light' },
});

createApp(App).use(vuetify).mount('#app');
