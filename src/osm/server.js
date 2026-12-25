// Which OSM server this build talks to, for reading AND writing: element ids and versions only mean something on the server
// they came from. Development (`npm run dev`) uses the test server; a production build uses the live server.
// VITE_OSM_SERVER=dev|live changes this. A development session on the live server can only read: client.js refuses live
// logins and uploads outside a production build on a public address (CLAUDE.md rule 3).
const env = typeof import.meta.env === 'object' ? import.meta.env : {};
// Owner's rule (CLAUDE.md rule 3): nothing written to the live server from a development session or a preview. A live login or
// upload needs a production build on a real public address. Local, private-network and Cloudflare preview addresses never qualify.
const NOT_PUBLIC =
  /^(localhost|.*\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[?::1\]?|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|.*\.local|.*\.pages\.dev)$/i;
/** May this page log in and upload to this server? dev: always. live: only a production build on a public address. */
export function writeAllowed(server, { host = globalThis.location?.hostname, production = env.PROD === true } = {}) {
  if (server === 'dev') return true;
  return server === 'live' && production === true && typeof host === 'string' && host.length > 0 && !NOT_PUBLIC.test(host);
}

export const SERVER = env.VITE_OSM_SERVER === 'live' || env.VITE_OSM_SERVER === 'dev' ? env.VITE_OSM_SERVER : env.PROD ? 'live' : 'dev';

// OAuth 2 apps, registered as "not confidential" (SECURITY.md 3): the client id is public, there is no secret.
// Fill in after registering, or set VITE_OSM_CLIENT_ID_DEV / VITE_OSM_CLIENT_ID_LIVE in a local .env file.
const APPS = { dev: '4uWxYRzqce2PSg6mdWb-09h28M-tgoAlyNsXVxGYz6o', live: '' }; // dev: app "RajutRute (test)" on the test server
export const clientIdFor = (server) => env[`VITE_OSM_CLIENT_ID_${server.toUpperCase()}`] || APPS[server] || '';

// "RajutRute 0.0.1", sent as created_by on every changeset, so a bad release can be found and reverted (SECURITY.md 5)
export const APP = `RajutRute ${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'}`;

// The website that belongs to the server: links to elements and changesets must open where the data is.
export const WEB = SERVER === 'dev' ? 'https://master.apis.dev.openstreetmap.org' : 'https://www.openstreetmap.org';
