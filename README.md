# RajutRute

<img src="docs/logo/rajutrute-logo.svg" alt="RajutRute logo" width="96">

A browser-only editor for public transport routes in OpenStreetMap, made for Indonesia by Transport for Bandung (TfB). The interface is in Indonesian.

It opens an existing bus or train route and helps fix it:

- **Roads:** shows gaps on the map; roads are added or removed by tapping, then put in order from a chosen start to end.
- **Stops:** one button per platform or station, with its stop position chosen on the route; missing stop positions, platforms and stop areas can be created. One stop can be added to several routes at once.
- **Split:** splits a road at a junction or stop position and updates every relation that uses it.
- **Details:** name, network, operator and other route tags, optionally shared with the route_master and the other direction.
- **Split directions:** turns one relation holding both directions into two routes under a route_master.
- **Facilities:** stops and stations by place: shelters, benches, entrances and so on.
- **Review and upload:** every change is listed before upload, can be downloaded as `.osc`, and is sent as one changeset. Conflicts stop the upload and are shown.

Drafts are kept in the browser (IndexedDB) and offered again at the next visit. There is no backend: the app talks only to the OSM API, the base map tiles, and (for one button) Overpass.

## Status

Version 1 is complete and tested on the OSM **test server** (`master.apis.dev.openstreetmap.org`). Going live on openstreetmap.org (step 11) is still to come: a live OAuth app and the public address are not set up yet. See `docs/DEBRIEF.md` for the plan and test history.

## Running it

Needs Node 22 or newer.

```sh
npm install
npm test        # logic tests, must pass before every commit
npm run dev     # http://127.0.0.1:5173, on the OSM test server
```

- `VITE_OSM_SERVER=live npm run dev` reads the live server; uploading is then refused.
- `npm run build`, then `npm run preview` (`http://127.0.0.1:4173`): the production build, read only from that address.
- Add `?rute=ID` to the address to open a route, or `?contoh` for the bundled sample route.
- `node scripts/seed-dev.mjs --box w,s,e,n --out file.osc` makes test data for the test server from live data. It never uploads.

The OAuth client id is public (PKCE, no secret). It lives in `src/osm/server.js` or in a local `.env` as `VITE_OSM_CLIENT_ID_DEV` / `VITE_OSM_CLIENT_ID_LIVE`. Never put a secret in a `VITE_` variable: those end up in the public build.

## Stack

Vue 3, Vuetify 4, MapLibre GL, Vite, plain JavaScript. Static hosting (Cloudflare Pages, with the security headers in `public/_headers`). Base map from OpenFreeMap.

## Code layout

| Folder | What is in it |
|---|---|
| `src/core/` | Pure calculation modules: route order, gaps, stops, splitting, review, upload checks. No Vue, map, network or storage code |
| `src/osm/` | OSM API client, login and server choice, Overpass |
| `src/store/` | The draft (one user action = one undoable step) and app state |
| `src/components/` | Vue screens and the map |
| `tests/` | Logic tests (`node --test`) with made-up data and a fake server |
| `scripts/` | Test data, data refresh, station list, logo |
| `docs/` | Architecture, design brief, security, licensing |

Read `docs/ARCHITECTURE.md` and `docs/DEBRIEF.md` before changing anything larger, and `docs/SECURITY.md` before touching login, upload, stored data or how OSM text is shown. `CLAUDE.md` holds the project rules.

## Licence

Copyright 2026 Transport for Bandung. The code is licensed under the GNU Affero General Public License v3.0 (`LICENSE`): anyone may use and change it, but a changed version offered to others, also as a website, must share its source under the same licence. See `docs/LICENSING.md`. Third-party code and data are listed in `THIRD_PARTY_NOTICES.md`. Map data © OpenStreetMap contributors, ODbL.
