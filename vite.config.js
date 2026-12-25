import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';

// `npm run preview` sends the same headers as Cloudflare Pages (public/_headers), so policy errors show up before release.
const headers = Object.fromEntries(
  readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => /^\s+\S+:/.test(l))
    .map((l) => l.trim().split(/:\s*(.*)/s).slice(0, 2)),
);

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // a production build for the test server (VITE_OSM_SERVER=dev) must also be allowed to reach it
  const csp = headers['Content-Security-Policy'];
  const previewHeaders =
    env.VITE_OSM_SERVER === 'dev' && csp
      ? { ...headers, 'Content-Security-Policy': csp.replace('connect-src ', 'connect-src https://master.apis.dev.openstreetmap.org ') }
      : headers;
  return {
    plugins: [vue(), vuetify({ autoImport: true })],
    worker: { format: 'es' }, // MapLibre's worker is an ES module
    define: { __APP_VERSION__: JSON.stringify(version) },
    // fixed addresses: the OSM login sends the user back to exactly http://127.0.0.1:PORT/land.html, as registered
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, headers: previewHeaders },
  };
});
