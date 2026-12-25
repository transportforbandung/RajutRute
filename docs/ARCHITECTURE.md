# Architecture and data flow

This describes how the parts must work together. The draft is built (`src/store/draft.js`, `src/store/steps.js`, tested in `tests/draft.test.js`); the screens are **not built yet**: this file is their specification.
The finished modules were checked against this flow (split a road, add a stop position, order, review) on 18 December 2026.

## 1. Layers

```
Screens and map      src/components/   SHELL      show the draft, report taps
      |  asks                     \ reads, applies
Core logic           src/core/        Shared draft   src/store/   BUILT   
(pure functions)     BUILT                  |
                                      Upload guard   src/core/upload-guard.js   BUILT
                                            |
                                      OSM client     src/osm/client.js          BUILT (server choice: src/osm/server.js)
                                            |
                                      OpenStreetMap API
```

| Layer | May use | Must never |
|---|---|---|
| Screens | draft, core logic, client (through the store) | change elements directly, contain transport rules, import `osm-api` |
| Shared draft | core logic, client, browser storage | import Vue components or MapLibre |
| Core logic | nothing but its own input | use Vue, the map, the network, storage, or change its input |
| Upload guard | nothing | be bypassed |
| OSM client | `osm-api`, upload guard | be imported by core logic |

No TfB server and no database in version 1.

## 2. Screens

```
App.vue                 mode switch, undo and redo, login status
├─ MapView.vue          always visible; reports "road 123 tapped", decides nothing
├─ SidePanel.vue        side panel (400 px) on computers, the main design; under the map on small screens
│  ├─ OpenRoute.vue     when no route is open: relation id or OSM link, errors, route_master choice
│  ├─ RoutePanel.vue    tabs: Stops · Issues · Details
│  │  └─ RouteDetails.vue  Details tab: route tags, one saved field = one step (step 7)
│  │  └─ TrainStations.vue  train routes: station list with status, "Muat stasiun di area ini"
│  │  └─ BusStops.vue      bus routes: the stop list as visits, platforms near the route, "Muat halte di area ini"
│  ├─ ReviewScreen.vue  "Tinjau perubahan": the frozen change list in plain words, warnings, "Unduh .osc" (step 8)
│  ├─ DirectionSplitPanel.vue  "Pisahkan dua arah": ends, both directions on the map, every road and stop placed (step 8b)
│  ├─ StationPanel.vue  one station on a train route: stop position and platform choice (step 4)
│  ├─ BusStopPanel.vue  one bus platform or stop position: its pair on this route, new point with preview (step 5)
│  ├─ StopRoutes.vue    one stop, many routes (step 10b): a new or open bus stop, its stop position and stop_area, the routes that drive past
│  └─ PlacePanel.vue    Facilities mode: one stop or station, its checklist (PlaceChecklist, PoleField, FieldAnswer), parts, adding points; one point (PointForm: PresetField, PaymentField, RateField); TagEditor for every tag (step 10)
├─ ChoiceDialog.vue     "Use again or Remove?", "Which pass?" (built in step 3); "Which platform?" later
├─ OrderDialog.vue      "Urutkan jalan": the user picks start and end, then sees the proposal on the map
├─ SplitDialog.vue      split mode: "which road?" when several of the route's roads meet at the tapped point
└─ ReviewScreen.vue     sealed copy, login, upload, result
```

As built in step 1b: `src/store/app-state.js` connects the draft to Vue (a change counter, `fromDraft()` for computed values, and actions). `src/core/route-map.js` turns a route into GeoJSON for `MapView.vue`. The bundled sample route loads into a **read-only** draft (`createDraft({readOnly: true})`), because it has no real version numbers: it can be looked at, never edited or uploaded. Base map: OpenFreeMap's Positron style (owner's choice, DEBRIEF 9, question 9), set in `src/components/basemap.js` only. `MapView.vue` fetches the style, puts our route and stop layers on top, shows labels as `name:id`, else `name`, and uses our own fixed attribution text. If the style cannot be loaded, the route is drawn on a plain background.

As built in step 2: `actions.openRoute(id)` in `app-state.js` loads `/relation/ID/full.json` from the **live** API into a read-only draft. It reads only: the store keeps just `relationFull` from the client, so nothing reachable from the screens can log in or upload. `src/core/route-ref.js` turns typed text or an openstreetmap.org link into an id (digits only) and says what the relation is: a public transport route with `public_transport:version=2` opens (without the tag: opens, with an issue); a `route_master` lists its routes to choose from; other relations, other versions and routes without `route=` are refused with a reason (owner's decision). The open route stays until the new one has loaded, and only the newest request may change the screen. `?rute=ID` in the address opens a route, and the address follows what is open. Reading sends a browser CORS check (OPTIONS) first, because the client sends an empty `Authorization` header to keep any token out of reads.

As built in step 3: routes opened from OSM are **editable in the browser** (the sample stays read only); nothing can be uploaded yet, and the store's OSM reader has only `relationFull`, `waysAtNode` and `nodes`. `src/core/route-repair.js` finds gaps in the current member order (`gapsOf`), says where a tapped road goes (`placeNewRoad`, then `tapRoad` through `tapWay`), and lists start and end choices (`endChoices`). At every open end the store loads the roads there (`/node/ID/ways`, then the missing nodes in batches), and loads again when an edit makes a new open end. Every tap, answer and applied order is one draft step through `setRouteMembers`. Ordering runs `reorder`, else `orderWithGaps`, in `src/workers/order.worker.js` (30 s limit); the proposal is drawn on the map and applied only on "Terapkan". Stops keep their order; a stop that is added or changed goes where the route passes it (`placePick`, steps 4 and 5). Reordering the whole stop list (`orderStops`) is not connected yet. Leaving the page with changes makes the browser ask; the changes are also kept in browser storage (section 3, "Browser storage").

As built in step 4 (train routes, DEBRIEF 5.5): station buttons come from `public/stations.json` (built by `scripts/build-stations.py`, from the Geofabrik extracts of Java, Sumatra and Sulawesi; two passes with pyosmium 4 so memory stays small; a station found in two overlapping extracts is kept once) merged with stations loaded live by "Muat stasiun di area ini" (`/map` for the view, refused when the view is larger than 0.01 deg²; live wins). `src/core/train-stops.js` finds stations within 300 m of the route (`stationButtons`), each station's current pick (`picksByStation`), the choices around one station (`stationOptions`: stop positions on the route's tracks, on other tracks shown grey, and train platforms only, `isTrainPlatform`), and writes a choice into the stop list (`placePick`, keeping role suffixes and travel order). Opening a station loads `/map` 300 m around it. Saving a choice, adding a new stop position on the track (`newStopPosition` plus `insertNode`), and clearing picks that are no longer on a route track (`clearOffTrack`, inside the same step as the track change) are each one draft step. A station whose pick was cleared asks to be chosen again in Masalah. Station buttons are never route members.

As built in step 5 (bus routes, DEBRIEF 5.4 and 5.6): every bus platform within 40 m of the route, and every platform in its stop list, is a button (`platformButtons` in `src/core/bus-route-stops.js`). Platforms not in the route appear only after their area was loaded: opening a stop loads `/map` 150 m around it, and "Muat halte di area ini" loads the view (same size limit as for stations). `pairStops` pairs platforms with stop positions from everything loaded; `visitsOf` splits the stop list into visits (a platform with the stop position next to it); `stopChoices` says which stop positions this route can use (only those on its roads) and preselects the nearest one on the left of the direction of travel. A platform with several stop positions draws them as dots linked to it. The panel saves a choice through `placePick` (shared with trains), one step. When a platform has no stop position on the route, `searchStopPosition` runs first; only then is "Buat titik henti baru" offered (`placeStopPosition`). It reuses a plain node within `FIXES.reuseNode` (5 m) along the road, the closest one clear of junctions. With more than one road near, the panel lists them (`stopRoads`, at most 6, closest on the left first) and `chooseBusRoad` passes the chosen way as `placeStopPosition(..., { way })`. A stop position without a platform offers "Buat platform baru" (`placePlatform`). Both show the new point on the map first; "Tambah" then creates it, does its `areaStep` and changes the stop list in ONE step. Masalah lists platforms without a stop position, stop positions without a platform, stop positions off the route's roads, and, once a stop's area is loaded, pairs not in one `stop_area` ("Satukan", one step).

As built in step 6 (Split mode, DEBRIEF 5.3): "Potong jalan" turns the mode on and stays highlighted; then only the dots react to taps. Dots (`splitPoints`) sit at junctions and stop positions of the route's own roads, from zoom 16 (`SPLIT.minZoom`); to use part of a new road, add it first, then split it. Junctions are known only for roads that are loaded, so at zoom 16 and closer the store loads the roads on screen (DEBRIEF 4): fixed 0.01° tiles that the route passes through (`splitTiles`), each once, and a tile that OSM refuses as too large (over 50,000 nodes, common in central Bandung) as four quarters. A tap loads every relation that uses the road (`/way/ID/relations`) and the neighbouring ways they need (`neighbourWays`), then runs `splitWay`, or `splitLoop` after a second tap on a roundabout, and `applySplit`: the road, the open route and every other relation change in ONE step. The panel lists the other relations that changed; relations whose order is unsure stay in Masalah while they are changed. A turn restriction that the split makes unclear stops the split (nothing changes). Other relations of the road, such as a road route (route=road) or a multipolygon, get both pieces in their own order. In a turn restriction, a split from or to road is replaced by the one piece that touches the via; a split via road keeps both pieces, ordered from -> via -> to whichever way the road is drawn (`viaOrder`).

As built in step 7 (Details tab, DEBRIEF 5.7): `RouteDetails.vue` saves a field when the user leaves it or presses Enter, through `actions.setRouteTags` (`editTags` in `route-details.js`: trimmed, '' removes the key, more than 255 characters refused, `type` and `route` locked, every other tag left as it is). Typing alone changes nothing. The name suggestion (`suggestName`) is applied only on "Pakai". Network: suggestion chips from `suggestNetworks`, networks of loaded routes of the same mode first (`nearbyNetworks`); a chip or typed text goes through `applyNetwork` (`actions.setNetwork`). "Jenis layanan" for trains writes `service` and `passenger` (`setServiceType`). Opening the tab loads the route_masters holding the route (`/relation/ID/relations`) and their other routes (`/relations?relations=`); `familyOf` sorts them. Ticked ones (off by default) get the shared tags (`SHARED_KEYS`: ref, network, operator, colour) of the same change in the same step. The colour swatch takes only a plain hex value from OSM. 

As built in step 8 (review screen, DEBRIEF 4 "Upload" 5-6): "Tinjau perubahan" in the route panel calls `actions.openReview()`. It closes any open station, stop, ordering or split mode, then takes `draft.toChange()`, copies and freezes it, and keeps it in `state.review` with `problems()` from `upload-guard.js`, `summarize()` from `review.js` (grouped by kind: this route, other routes changed with it, route_masters, stop_areas, roads, stop positions, platforms; member, tag and way-length differences against the originals), the split order checks and the train "pilih lagi" stations. With conflicts no copy is made; the screen lists them. The screen shows only this copy. While it is open, every editing action refuses (`mustEdit`), undo, redo and "Buang perubahan" do nothing, and map taps are ignored. "Unduh .osc" calls `actions.exportOsc()`: `toOsc()` from `client.js` on the copy, named by `oscName()`, saved through a Blob link; no network and no login. It is refused while `problems()` finds anything. The comment field and the "Unggah ke OSM" button are there for step 9; the button is disabled. An `.osc` holds only changed elements, so in JOSM the unchanged nodes and members they refer to show as incomplete until downloaded.

As built in step 8b (split directions, DEBRIEF 5.8): the optional button "Pisahkan dua arah" in Details (no issue or notice suggests it, by the owner's choice) calls `actions.startDirSplit()`. It loads the relations that contain the route (`relationsOf`) and the other routes of its route_master, then `suggestEnds()`; `orientEnds()` makes A the end where `from` is (a stop named like it, else the first stop). `planSplit()` gives the first plan; it lives in `state.dirSplit` (not in the draft) with a side for every road (`out`, `back`, `both`, `none`), the roads still to decide, and a place for every stop and unusual member. The panel and the map change only that plan: a tap on a road moves it Arah 1 → Arah 2 → both → none (`tapDirRoad`), after which the changed direction is put in order again in the order worker (`orderInWorker`, shared with "Urutkan jalan"); stops are sorted along each direction with `stopsAlong()`, and stops a direction does not pass are flagged. Roads used only in part are offered to Split mode first. The map draws the shown direction as the route (blue for 1, teal for 2, with the running dashes), and the old relation's other roads and the ends A and B from `directionFeatures()`. "Pisahkan" runs `buildSplit()` inside one `draft.apply` step, through `applyChanges`. Without a route_master the old relation becomes one and the panel switches to the new outward route; `dirHome` keeps the open route valid across undo and redo (a synchronous watch). Undo and redo are off while the plan is open. MapView sends GeoJSON updates one at a time per source: with quick updates MapLibre sometimes kept drawing older data.

As built in step 10 (Facilities mode, DEBRIEF 6): it uses the same draft as Routes mode, so route and facility edits are one change list and one review; no route has to be open, only a draft that is not read only (`mustEditPlace`). The map shows stations from `public/stations.json` and every loaded station, bus and train platform (`placeKind`), coloured by checklist completeness (`levelOf`), and entrances and facility points, each with an icon (`place-map.js` names it, `MapView` draws it once on a canvas from `@mdi/js`). "Muat halte dan stasiun di sini" loads the view (`/map`, at most `PLACE.maxArea`, quarters when OSM refuses). A tap on a place calls `actions.openPlace()`: `/map` around it, then `state.placeOpen` (checklist, `partsOf`: platforms, entrances, points; `facilityHints`; the types it offers). A train platform opens its nearest station. Every answer goes through `actions.answer(key, op)` and `applyAnswer()` (or `writePresetField()` for iD's fields): one step; a value the form does not offer is shown and refused (`other`, rule 7); the tag table is op `raw`. Adding: `startAdd(type)`, then a map tap `placeAt()` (entrances: `snapInput()` + `snapEntrance()`, preview of the point and the walls it goes into, "Tempel ke dinding" switch), then `confirmAdd()`: `insertIntoWays`, `mergeTags` or `addNode` in ONE step, and the new point's form opens. The review screen opens from either mode and groups stations, facilities and buildings. In the dev server only, `window.__rajutrute.draft()` reads the draft for browser tests.

As built in step 9 (login and upload; tested against a fake test server in headless Chrome, then on the real test server on 2026-12-25, see DEBRIEF step 9): `src/osm/server.js` picks ONE server per build for reading and writing (`SERVER`: the test server in development, the live server in a production build, `VITE_OSM_SERVER` to change it), because ids and versions only mean something where they came from. Links to elements and changesets use its website (`WEB`). `writeAllowed()` (CLAUDE.md rule 3) refuses a live login or upload unless the page is a production build on a public address: never from localhost, a private network or `*.pages.dev`. `client.login()` and `client.upload()` check it too. The store makes one client (`full()`); editing code keeps only its reading functions (`osm()`), and only the review actions use login and upload. On the review screen: "Masuk ke OSM" opens the popup (`actions.login()`, the client is loaded when the review opens so the popup opens straight from the tap; "Batal" stops waiting), the account name, "Keluar" (`client.logout()` revokes), "Tetap masuk di perangkat ini (7 hari)" (`rajutrute.login` = { server, until } in browser storage, never the token), a required comment. `actions.uploadReview(comment)`: `addedWays()` are fetched again and, if newer (`newerThanLoaded`), loaded into the draft and the upload stops ("Jalan berubah di OSM"); then `seal()` of the frozen copy, `client.upload()`, and `outcome()` decides what to show. Conflict: `toRecheck()` elements are fetched, the draft marks them, the review shows them with "Pakai versi OSM" (`actions.acceptTheirs`); refused with nothing newer found: an error on the review. Lost connection: the review stays locked, "Periksa di OSM" after one minute calls `findUpload()` (`afterSearch()`). Uploaded: the draft is emptied (a copy can be downloaded when OSM stored something different), the route opens again from OSM, and `UploadResult.vue` shows the changeset link. The login is revoked after every upload unless kept; at the next visit an expired kept login is revoked. Changeset tags: `created_by=RajutRute <version>`, `comment`, `upload_id`. The app bar shows "SERVER UJI" on the test server and "DEV · hanya baca" for a development session on the live server. A 429 on upload is its own error kind, `rate-limit`: OSM caps each account's changes per hour (1,000 for a new account, rising to 100,000 over about 7 days). Nothing from that upload is saved; the review says so, keeps the draft and asks to upload again in about an hour. When OSM refuses an upload (it answered with an error, such as a conflict or the hourly limit), the client finds the changeset the library opened by its `upload_id` and closes it if it is empty; after a lost connection it closes nothing, because the upload may still be running. When the answer was lost but OSM already saved the upload (found by `upload_id` with changes), the result is "done" (`late`) and that changeset is closed too: OSM saves an upload whole. A road the draft adds that someone deleted on OSM stops the upload like a newer one, but is not loaded into the draft (it has no nodes): the dialog names it as deleted and asks to remove it with a tap. Drafts are kept in browser storage after every step (section 3, "Browser storage"), so a reload or a closed tab does not lose them.

As built in step 10b (one stop, many routes, DEBRIEF 6.6, bus only): `state.stopRoutes` is the panel (`StopRoutes.vue`). It opens from "Tambah rute" on an open bus stop (`findStopRoutes`) or from "Tambah halte bus" (`startNewStop`, then a map tap `placeNewStop`, which shows bus stops within 20 m first). Both load once with `/map` around `boxAround()`, then the roads from `roadsToLoad()` and their nodes. The view (`stopRoutesView`) runs `placeStopPosition()` and `searchStopPosition()` on `roadPasses()` of the roads nearby, on the road the user chose (`setStopRoad`) or by default the closest road a loaded bus route uses (a nearer service road is often not it), then `areaStep()` (the half already in a stop_area is the anchor), then `routesAtStop()` and `routeGroups()`. A stop or stop position that is only planned is seen through `withPlanned()`, so nothing is added to the draft before the user confirms. Ticking a route that lacks the stop loads it in full (`relationFull`, one after another), then `addToRoute()` shows "setelah X"; routes that pass twice ask which visit, and any `check` must be confirmed. `applyStopRoutes()` is ONE `d.apply`: `addNode` (new platform), `insertNode` or `mergeTags` (stop position), `applyArea`, then `addToRoute()` again on the draft inside the step for every ticked route, refused if `lostMembers` finds anything. Out-of-order routes get "Buka rute" (Routes mode), never a silent reorder.

In the dev server only, `window.__rajutrute` exposes `state` and `actions`, and `window.__rajutruteMap` the map, for browser tests.

Map layers [Owner, idea from Relatify]: the **first connected piece** of the route (from the start of the list) is solid with **running dashes** that move in the driving direction (still when the device asks for reduced motion); every other piece is a still dashed line. No arrows, and no lines across gaps: gaps are listed in Masalah, and the map marks only the ends of the gap picked there. Then: roads that can be added at open points; platforms with stop position dots; station buttons (train); split dots (Split mode only); issue highlight. Give roads a wide invisible tap area.

Map and lists share one selection. Every load shows a loading state and a clear error.

### What happens on a tap
1. `MapView` reports the element.
2. `RoutePanel` checks the mode. In Split mode, road taps are ignored.
3. `tapWay()` answers `add`, `remove`, `ask` or `ask-which`.
4. For the last two, `ChoiceDialog` opens. Otherwise the draft applies one step.
5. `reorder()` runs in a web worker. Its result belongs to the **same step**.
6. The client loads roads at any new open point.
7. Map, stop list and issues refresh from the draft through Vue's reactivity.

## 3. Shared draft

Two separate lists, both keyed by `type/id` (for example `way/123`):

| List | Contents | Rule |
|---|---|---|
| **original** | Everything loaded, with its `version` | Never edited by the user. Use `shallowRef` or `markRaw`: it can be large |
| **changes** | Only touched elements, plus deletions | Edited only through steps |

What the user sees = original with changes on top.

### Operations to provide

| Operation | Behaviour |
|---|---|
| `get(key)` | Changed version, else original, else nothing. Deleted returns nothing |
| `load(elements)` | Adds to *original*. See "New data" below |
| `apply(label, edits)` | One user action = one step, however many elements it touches. All or nothing |
| `undo()`, `redo()` | Whole steps only. A new step clears redo |
| `newId()` | -1, -2, -3... Never reused, not even after undo |
| `toChange()` | The list for the upload guard (below) |
| `clear()` | After a successful upload |

As built (`src/store/draft.js`):
- `apply(label, (tx) => ...)`: the step changes elements only through `tx.get`, `tx.set(wholeElement)`, `tx.delete(key, {checked})` and `tx.newId`. If the function throws, nothing changes. It may not wait: load data first. The builders in `src/store/steps.js` take this `tx`, so several of them form one step.
- `tx.delete` of an element that exists on OSM needs `checked: true`: the caller asked OSM what uses it (rule 4 below).
- Elements are frozen. Vue then leaves them alone, and a screen that changes one directly fails.
- An element counts as edited while it is changed, in conflict, or part of any undo or redo step. Only then is a newer version from OSM a conflict; otherwise it replaces the original.
- Conflicts stay until `acceptTheirs(key)` (owner's decision: it is a normal step, "Pakai versi OSM"): OSM's version is taken, the user's change is dropped, and the user redoes it by hand. Undo brings back the user's change, the conflict and the old version; the rest of the history stays. There is no "keep mine": that would upload with a freshly fetched version.
- `save()` gives plain data for browser storage, `restoreDraft()` reads it back. The undo history is not saved.

### Rules
1. **No false changes.** An element edited back to exactly its original state is not in `toChange()`.
2. **Created then deleted = nothing.** It must not appear at all.
3. **The version always comes from *original*,** the one loaded when editing began. Never replace it just before uploading.
4. Deleting a point is refused while a road or relation in the draft uses it. Use by elements that are not loaded must be asked from OSM first.

### New data while a draft exists
- Not edited: replace the original.
- Edited, same version: keep the user's change.
- Edited, newer version on OSM: mark as conflict, keep both, ask. Never overwrite silently.

### `toChange()` format
```js
[{ action: 'create' | 'modify' | 'delete', type, id, version, lat, lon, nodes, members, tags }]
```
`version` is absent for `create`. Order does not matter; the library sorts it.

### Members the app does not understand (owner's decision: keep and flag)
OSM receives the **whole** member list on every save. Anything left out is deleted from the route, without an error. Therefore:
1. `readMembers()` puts every member in `stops`, `ways` or `others`, and returns `flags` (`station_as_member`, `platform_without_role`, `old_role`, `unknown_member`).
2. `others` are shown in the Stops tab under "Anggota lain", and each flag is an info issue. They are removed only when the user taps Remove.
3. `writeMembers()` puts them back where they were. Roads keep their old role.
4. Before review, `lostMembers()` must be empty. If not, block the upload: it is a bug.
5. Do not write the member list at all when the route's members were not changed.

### Several tabs (owner's decision)
Each tab has its own draft with its own id. No locking. If two tabs change the same element, OSM's version check rejects the second upload, and the normal conflict screen handles it. New elements have no version, so before creating a stop the duplicate search must use freshly loaded data.

### App updates (owner's decision)
- Never reload or force an update while a draft has changes. The open tab keeps working with the version it started with, and the user uploads with it.
- Show "Versi baru tersedia" and update after the upload, or when the user asks.
- Load all code needed for review and upload at the start, not on demand: old files may be gone after a release.
- A draft can still meet a newer app, when a phone closes the tab. So save drafts in the `toChange()` format plus the originals, with a `format` number. If the app cannot read one, offer it as an `.osc` file. Never delete it silently.

### Vuetify and MapLibre setup (tested in a throwaway page)
1. **Map worker.** Without this, MapLibre 6 built with Vite shows the background and markers but no route lines:
   ```js
   import { setWorkerUrl } from 'maplibre-gl';
   import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
   setWorkerUrl(workerUrl); // and in vite.config: worker: { format: 'es' }
   ```
2. **Icons.** Vuetify draws no icons until a set is added; check boxes are then invisible. Use `vuetify/iconsets/mdi-svg` with `@mdi/js`, not an icon font from another site.
3. **Panel over the map.** Use a plain `v-sheet`: left of the map on desktop, below it on small screens (`useDisplay().mdAndUp`). One component, tested at 1366 px, 700 px and 360 px. `useHotkey('cmd+z', …)` also works as Ctrl+Z on Windows. The default `v-bottom-sheet` blocks the map, and tapping the map closes it. If an overlay is really needed: `:scrim="false" persistent scroll-strategy="none" :retain-focus="false"`.
4. **Locked routes (6.6).** Disable only the `v-checkbox-btn`, never the `v-list-item`: that also disables the "Lengkapi" button inside.
5. Let route names wrap (`text-wrap` in the title slot). They are cut to one line by default, and directions often differ only at the end.
6. Keep the map object and OSM data out of deep `ref()`/`reactive()`. Use `shallowRef` or plain Maps: the route search took about twice as long on reactive data.
7. Parts for 6.6: `v-list` + `v-checkbox-btn`, `v-checkbox` with `indeterminate` for "Pilih semua", `v-expansion-panels` for the other side, `v-radio-group` for "which visit".
8. **No Vue wrapper for MapLibre** (owner's decision). Only `MapView.vue` imports `maplibre-gl` (the worker setup in `main.js` is the one exception). Create the map in `onMounted` and call `map.remove()` in `onBeforeUnmount`. Keep one source per layer, and update it with `setData()` when the draft changes; do not remove and add layers again.

### Browser storage
As built: after every draft step the store saves `draft.save({ slim: true })` to IndexedDB (`src/store/draft-store.js`: database `rajutrute`, store `drafts`, one record per draft id with server, time, change count, route, mode and name). Slim keeps only the originals that the changes, conflicts and changed members need, so a record is about 10 kB per change instead of the whole loaded area. Saves never overlap; one asked for during a save runs after it. A draft with no changes left removes its record; opening another draft removes the record of the one before. Each open tab holds a Web Lock `rajutrute-draft-<id>`, so a draft open in another tab is not offered. At the next visit `offerable()` (`src/core/saved-drafts.js`: same server, not open elsewhere, not empty, newest first) fills `RestoreDraft.vue`, "Draf belum diunggah": Pulihkan, Unduh .osc, Buang (asks first) and "Nanti saja" (the record stays). Pulihkan uses `restoreDraft()`, opens the route and mode again, then fetches every changed element again: newer ones become conflicts shown on review ("Pakai versi OSM"), deleted ones are listed. A record of another format cannot be restored; it can still be downloaded as .osc and is never deleted on its own. "Buang perubahan" on a restored draft goes back to OSM's version. Before an upload is sent, the store makes its `upload_id` and saves it in the record (`pending`) first. Restoring a record that still has one opens the review locked as after a lost connection ("Periksa di OSM" first, `searchUpload`), so a reload or a closed tab during an upload cannot send the same changes twice; the list and the result say so. Once the result is known, `pending` is removed. The undo history is not saved. **The login token is never in the draft** (a test checks the saved data). The draft stays on one device. If storage fails, the open-route hint says that changes are lost when the tab closes.

## 4. Joining core logic to the draft

Core functions return proposals. They do not know about the draft, so the store must translate:

| Function returns | The store must |
|---|---|
| `splitWay` / `splitLoop`: `pieces` with `id, nodes, tags` only | Add `type: 'way'`. The piece with the old id is `modify` and keeps its original version; the others are `create` |
| same: `relations` | Already complete, version included, when full relations were passed in. Store as they are |
| same: `unsure` | Show "Check the order in route X" on the review screen |
| `findIssues` fix `insert-node` | Create a point, insert its id into `way.nodes` at `index`, add it to the route. Then do `fix.area` in the same step |
| fix `tag-existing-node` | Merge `tags` into that point |
| `areaStep`: `create-area`, `add-to-area`, `ask-area`, `none` | In `members` or `add`, replace the word `'new'` with the new element's key |
| `newStopPosition` (train) | As `insert-node`, then call `areaStep` yourself |
| `snapEntrance`: `insert` with several `inserts` | Insert the same point into **every** listed road or building |
| `tapWay`: `useAgain[].insert` and `reversed` | Insert a pass at that position |

Details that are easy to get wrong:
- `splitWay` takes `newId` as a **value**; `splitLoop` takes it as a **function**.
- `reorder` and `orderStops` need `Map(id -> [lat, lon])`; the other functions need `Map(id -> {id, lat, lon, tags})`.
- `route` is a list of passes `{way, reversed}`. The relation stores only member ids, so derive passes from the members after each change. Use `readMembers()` and `writeMembers()` for this, never your own code. Member order in OSM: stops and platforms first, then roads.
- `seal()` copies by JSON, so it accepts Vue's reactive objects. `structuredClone` does not.

## 5. Uploading

1. `draft.toChange()`
2. `seal(change, {comment, uid})`. It needs the user id, so log in first, with a tap, through the popup.
3. `ReviewScreen` shows `sealed.change`, **not** the live draft. Lock editing meanwhile.
4. User taps Upload: `client.upload(sealed)`.
5. By result:

| Result | Do |
|---|---|
| success, `different` empty | Say so, show the changeset link, `draft.clear()` |
| success, `different` not empty | Red warning with the list and the link. Keep a copy of the draft |
| success, `different` is `null` | "Uploaded, but could not be checked", with the link. Clear the draft |
| `conflict` | Reload those elements, show what changed, keep the draft |
| `already-saved` | Treat as uploaded. **Do not upload again** |
| `unknown-result` | Wait a minute, then `findUpload(uploadId, uid)`. Never retry by itself |

The login is cancelled after each upload unless the user chose to stay logged in.

## 6. Outside connections

| Service | Purpose | When |
|---|---|---|
| OSM API | loading, login, upload | while using the app |
| `public/stations.json` | shows station buttons within 300 m of a route; refreshed weekly by `.github/workflows/stations.yml` from Geofabrik's Java, Sumatra and Sulawesi extracts | opening a train route |
| Overpass (`overpass-api.de`) | ids of the bus stops within 15 m of the route, for "Muat semua halte di sepanjang rute"; owner's exception to "never Overpass" (2026-12-26); live server only, 4 tries, then a dialog offers the OSM API way | tapping that button |
| Cloudflare Pages | delivers the app's files; never sees edits or logins | opening the app |
| OpenFreeMap (`tiles.openfreemap.org`) | background map: Positron style, tiles, fonts and icons; no key, no cookies | while the map is shown |
| Name suggestion index, iD presets | copied into `src/data/` | only when running `npm run build:data` |

## 7. Tests the draft needs before any screen uses it
- Undo and redo a split that changed several routes
- Edit, then edit back: `toChange()` is empty
- Create, then delete: `toChange()` is empty
- Create a stop position, add it to a road and a route, then undo all of it at once
- Reload a newer version of an edited element: conflict, nothing lost
- A route with unusual members: change one stop, everything else is still there
- Two drafts in two tabs do not touch each other
- Restore a saved draft after closing the page; the token is not in it
- `seal(draft.toChange(), ...)` succeeds after each of these
