# Debrief: RajutRute

Prepared 18 December 2026 from the design conversation with Naufal (TfB).
Indonesian words appear only where they are interface labels.

Contents: 1 Goal · 2 Decisions · 3 Architecture · 4 Loading and saving · 5 Routes mode · 6 Facilities mode · 7 Code reference · 8 Known gaps · 9 Open questions · 10 Build order · 11 Sources

Marks used below: **[Owner]** = Naufal decided or asked for this. **[Proposed]** = suggested by Claude and not objected to; confirm if it becomes costly.

---

## 1. Goal

A tool for editing public transport data in OSM, specialised for Indonesia. It is inspired by Relatify, with more of the owner's own input, and is meant to become TfB's main data quality tool for bus stops and stations.

Why not Relatify:
- It cannot handle trains, tag editing, or creating stops.
- Contributing is slow: the owner finds it hard to get changes in, as it is widely used and not maintained often.
- It runs on a Python server, which the owner does not want to host.
- It splits roads by itself at junctions, which is harder to use on long routes.
- It fails when a route is unordered and uses the same road twice.
- It fails when a stop has several stop positions.

Users: TfB volunteers and Indonesian mappers. **Design for desktop first** [Owner]: mouse, keyboard, wide screen. Phones should still work, but never at the cost of the desktop design.

## 2. Decisions

| Topic | Decision | By |
|---|---|---|
| Modes | Two: **Routes** and **Facilities**. A separate troubleshooting mode is dropped for now; CualBondi's site covers it | Owner |
| Issues | A small Issues tab stays inside Routes | Owner |
| First version | Must include trains, not only buses | Owner |
| Stack | Vue + Vuetify; existing CSS library; JavaScript | Owner |
| Map | MapLibre GL | Proposed |
| Overpass | Not used | Owner (dislikes it), Proposed replacement in section 4 |
| Adding things | Points only. No new lines or areas | Owner |
| Editing tags | Allowed on every feature type, including areas | Owner |
| Placement | Tap to place. No dragging for now | Owner |
| Road splitting | Allowed, only by hand, in a separate Split mode | Owner |
| Lifts and escalators | Not created or edited. One optional text note on the station | Owner |
| Bus service type | Hidden until the community agrees on a scheme. Train service type is shown | Owner |
| Shops, toilets | Standard iD forms, nothing custom | Owner |
| Publishing | May stay private at first | Owner asked; allowed as long as no AGPL code is used |

### Not in version 1 [Owner]
- **Starting a route from nothing**: wanted, but postponed. No buttons or placeholder screens for it. New route relations are created in one case only: splitting a relation that holds both directions (5.8).
- **Satellite imagery**: postponed. Version 1 uses the base map only, with no layer switch.

## 3. Architecture

```
src/
  core/          pure logic, finished and tested
  data/          networks-id.json, presets-id.json (generated)
  osm/client.js  login, loading, upload and .osc export, using the osm-api library
  (to build)
  store/         the shared draft, undo and redo
  components/    Vue + Vuetify
  App.vue, main.js
```

Versions that were current on 18 December 2026: vue 3.5.47, vuetify 4.4.1, vite 8.4.4, maplibre-gl 6.22.0, osm-api 4.0.1 (login, loading and uploading; it replaces `osm-auth`). Vue, Vuetify, MapLibre and Vite were tried together in a throwaway page (production build, our security header, a 360 px phone screen in headless Chrome): they work with the setup in ARCHITECTURE.md, "Vuetify and MapLibre setup". A real phone and Safari are not tested. No Vue wrapper for MapLibre [Owner]: use MapLibre directly, only in `MapView.vue`.

**Shared draft and data flow:** specified in `ARCHITECTURE.md`. Where the two files differ, `ARCHITECTURE.md` wins.

**Layout.** On a computer: a side panel of about 400 px on the left, the map fills the rest, both always visible. Below Vuetify's `md` width: the same panel sits under the map. Routes mode tabs: **Stops · Issues · Details**.

**Desktop use** [Proposed].
- Keys: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, Esc cancels or closes, S opens Split mode, Enter accepts a suggestion. Ignore all of them while the user types in a field, so Ctrl+Z there only undoes text.
- Pointing at a route or stop in the panel highlights it on the map, and the other way round. Everything shown on hover must also be reachable by click, for phones.
- Pointing at a road shows its name and what a click will do. Use a wide invisible click area around roads.
- Show short key hints in tooltips. No right-click menu.
- "Tap" in this document means click or tap.

**Heavy work.** Run `reorder` in a web worker so phones do not freeze.

## 4. Loading and saving

### Loading: only what is needed [Owner's idea]
Do not load every road around the route.

| Moment | Load | OSM API call |
|---|---|---|
| Open a route | The route, its roads, points and tags | `/relation/ID/full.json` |
| Open point (start, end, gap) | Roads connected to that point | `/node/ID/ways`, then `/way/ID/full` |
| After adding a road | Roads at its far end | same |
| Tap a stop or station | Small area around it | `/map?bbox=` |
| Split mode, zoomed in | Roads on screen, to know the junctions | `/map?bbox=` in fixed 0.01° tiles the route passes through; quarters when a tile is over 50,000 nodes |
| Before a split | Every relation using that road | `/way/ID/relations` |

- At most 2 downloads at the same time (OSM API policy).
- The editing API is not for read-only browsing (same policy). If a browsing list is added later, generate it on a schedule from a Geofabrik PBF extract with GitHub Actions, and publish static files.
- **Station buttons need all stations near the route before anything is tapped.** `scripts/build-stations.py` makes `public/stations.json`, refreshed **weekly** by a GitHub workflow through a pull request. It covers **Java, Sumatra and Sulawesi** (owner's decision): the workflow downloads Geofabrik's three regional extracts (about 1.3 GB together) on the GitHub runner only; they are never committed or kept. The file only decides which buttons are shown; tapping one always loads live data. If a station is missing or moved, offer "Muat stasiun di area ini", which loads the visible area live. The script is tested with sample data; the workflow has not run on GitHub yet, and the first file must still be made.

### Login
Full plan: `docs/SECURITY.md`. OAuth 2.0 with PKCE in the browser, no secret. Register one app on the dev server and one on the live server. Scopes: `read_prefs write_api`.

### Upload
1. Build one changeset with everything in the draft.
2. Use the version loaded **at the start**. A fresh version would silently overwrite someone else's edit. Reading Relatify's code suggests it has this weakness for the member list.
3. Just before uploading, refetch roads that were *added* to the route and compare versions. If one was split meanwhile, OSM gives no conflict but the route gets a gap.
4. On 409: reload, show what changed, let the user redo.
5. Set `created_by`, and let the user write the comment.
6. Review screen: list every change in plain words, including side effects ("Also updates 4 relations", "Also updates 1 building"). [Owner, 2026-12-25] Short, but every change is listed, nothing cut off: green for new, yellow for changed, red for removed, on the element, on each line under it (tags, roads and stops by name) and on the counts at the top.
7. Offer `.osc` export as well.

Upload is allowed when the route is no worse than before, so a long broken route can be repaired in parts. Only new errors hold up an upload. [Proposed]

## 5. Routes mode

### 5.1 Tapping roads and tracks [Owner]
A tap is a plain toggle, as in Relatify. A small window appears only when the route allows using a road again: an open point (start, end or gap) touches a road already in the route.

| Tapped road | Result |
|---|---|
| Not in the route | Add |
| In the route, no open point leads onto it | Remove |
| In the route, an open point can continue onto it | Ask: **Use again** / **Remove** |
| Already used twice | Ask which pass to remove |

The road that forms the open point is simply removed, unless the vehicle can turn back there. One-way roads are respected. Closed loops never offer "Use again".

[Owner, 2026-12-25] Roads the app suggests or lets a tap add for a road route must be open to cars (`src/core/road-access.js`): no `motorcar=no`, `motor_vehicle=no`, `vehicle=no` or `access=no` (unless `motorcar` or `motor_vehicle` says yes), no `living_street` unless `motorcar=yes` (or `motor_vehicle=yes`), no `highway=construction` or `proposed`, no footway, path, pedestrian street, steps or track. `busway` and `bus_guideway` stay allowed for bus routes. Added by the owner the same day: a road the route's own vehicle may use by name is offered even when closed to others (Jalan Dewi Sartika: `access=no`, `psv=designated`; the most specific key wins: `bus`, then `psv` for a bus, `share_taxi`, then `psv` for an angkot); `bus=no` or `psv=no` for the route's vehicle, `service=parking_aisle` and `service=drive-through` are refused; so are roads with `maxheight` or `maxweight` below what the vehicle needs (`ROAD_LIMITS`, [Proposed]: bus 3.5 m and 10 t, minibus 2.8 m and 5 t, angkot 2.2 m and 2 t); `access=destination` (or `motor_vehicle`/`motorcar=destination`) is offered, and the review screen warns when such a road was added to a route. Roads already in a route are never judged by this.

### 5.2 Automatic order [Owner]
Roads and stops are reordered after every change. The method keeps how often each road is listed, so repeated roads work. It needs a **confirmed start and end**: ask the user, do not trust the first and last member of an unordered route. If a loop can be driven both ways, ask.

Store the route as an **ordered list of passes** `{way, reversed}`, not as a set of roads.

### 5.3 Split mode [Owner]
1. A Split button turns the mode on and stays highlighted.
2. Dots appear at junctions and stop positions, once zoomed in.
3. Tapping a dot splits the road. Tapping a road does nothing in this mode.
4. On a normal road both pieces stay in the route; the user then removes the unused one with a normal tap.
5. **Roundabouts** need two points. Each one-way route then keeps only the part it drives. Extra splits are added where other routes enter or leave.

Never list an unsplit roundabout as an issue. Splitting one is often unnecessary.

### 5.4 Bus stops [Owner]
One button per platform, as in Relatify. Several stop positions appear as dots linked to the platform; with only one, nothing extra is shown.

Pairing:
1. Same `stop_area`. If it contains any stop position, names are not used.
2. Otherwise a same or similar name within 100 m, plus unnamed ones within 30 m.
3. Inside a `stop_area`, a stop position with no name or nearly the platform's name is **open**: offered to every platform there.
4. Exception [Proposed]: a matching number or letter ("Leuwipanjang 2") binds it to that platform only.
5. [Owner, 2026-12-25] A `stop_area` can hold two halte (Dalem Kaum and Toko Mas ABC, 116 m apart). A stop position whose name belongs to another platform there is not offered at all; only when no platform's name fits is it offered, never preselected.
6. [Owner, 2026-12-25] A direction in the name is a mark, not part of the place: "Cikoko Arah Timur" (Jakarta, MT Haryono) pairs with a stop position named "Cikoko", and "Arah Timur" and "Arah Barat" are twins. Everything after "arah" or "menuju" counts as the direction.
7. Found on Cawang Sentral (Jakarta, live data, 2026-12-25): one platform with six stop positions of the same name in its `stop_area`, told apart only by `local_ref` (A-B-C, N-P-R, ...), so the halte panel shows `local_ref` under each choice. A feeder platform there ("Cawang Sentral 1") has its own stop position outside the `stop_area`: when the `stop_area` gives nothing that fits by name, the app also looks by name nearby, and then offers "Masukkan ke stop_area" (one step, only when tapped). [Owner, 2026-12-25] The halte's `ref` does not help choose a bay: mappers add it after the route relation. Which bay a route uses stays the user's choice.

[Owner, 2026-12-25] One platform usually has one stop position; sometimes several, with the same or nearly the same name and a different `ref` or `local_ref`; the halte panel lets the user choose among them. On a bus route, one stop position never serves two platforms: one that another halte of the route already uses is shown with "dipakai …" and cannot be chosen. A platform may still get a stop position when another stop position already uses it. On a train route, one stop position may serve two platforms.

The route then decides: only positions on its roads can be picked, and the nearest along the direction of travel is preselected.

[Owner, 2026-12-26] **"Muat semua halte di sepanjang rute"** (Halte tab, only for a route read from OSM): loads the bus stops along the whole route when tapped, after showing how many parts it takes. A stop more than 15 m from the route's roads need not be found this way, and big squares download too much, so the boxes follow the route: pieces of about 200 m padded by 15 m (`src/core/stops-along.js`), one request at a time, with a progress bar and Batal; a refused or failed request stops it, and tapping again goes on with the rest. Only platforms, stop positions, stop_areas and their points are kept; everything else is dropped at once. Which loaded platforms get a button is still the 40 m rule. Measured on angkot Ciburial - Ciroyom (4432958, live, reading only): 151 parts in 86 s, 58 platforms near the route found (the route lists 4), but 31 MB downloaded and about 1 % of it kept: OSM sends every way that touches a box whole, with all its points, and every route relation using those roads again in each box (one box near Ciroyom: 838 KB, 477 KB of it train route relations).

[Owner, 2026-12-26] So, an exception to "never Overpass" for this button only: on the live server it asks Overpass for the ids of the stops within 15 m of the route's roads (and their stop_areas), up to 4 tries with pauses of 5, 15 and 30 s; an error, a cut-off answer ("remark") or an empty one counts as no data. Then those elements are loaded from the OSM API by id. When Overpass gives nothing after its tries, or loading the ids fails, a dialog says so and offers "Pakai API OSM" (the boxes above, with the estimated download) or Batal. The test server build uses the OSM API way only, since Overpass has no test data. Tested 2026-12-26 (reading only on the live server): the production build on 127.0.0.1:4173 sent one POST to overpass-api.de and the CSP blocked nothing; on 4432958 53 platforms in 4 s and about 59 KB (all within 15 m; the 5 more of the box way lie 15 to 40 m away); Transjogja 1B (5334914, 27 km) 20 platforms in 3.6 s, about 104 KB, 12 of them drawn as areas and placed, Masalah 44 to 46 (two real stop_area cases); four failed answers (faked in the browser) brought the dialog after 51 s, Batal loaded nothing, "Pakai API OSM" went on box by box; Batal during the Overpass request loaded nothing. On the test server: no Overpass request, 10 boxes on angkot 12; a found platform added to the route gave one change (the route, version 8 as on OSM); after adding a road only its box was asked; switching routes mid-load left nothing in the new route. Fixed: "n platform baru" counted platforms beyond 40 m that get no button; the dialog title was cut off at 1366 and 360 px.

### 5.5 Trains [Owner]
1. Show a button for every `railway=station` or `halt` within 300 m of the route.
2. The button is **not** a relation member.
3. Tapping it loads the stop positions on the route's track and the platforms next to it.
4. The **user** chooses both. No automatic pairing.
5. The user can add a stop position if none exists, or none for that direction.
6. If the track near a station is removed or rerouted, the chosen stop and platform are cleared. They load again when the user taps the station.

Show stop positions on other tracks in grey. When something is cleared, mark the station "choose again" in Issues and on the review screen. [Proposed]

No automatic pairing and no "skipped station" logic for trains: the owner asked to leave both out. Indonesian trains run on the right, roads on the left.

### 5.6 Issues tab
Built in code: platform without a stop position, stop position without a platform, pair not in one `stop_area`.

**Creating a stop position** [Owner]: first make sure the platform really has none, not just none in its `stop_area`. Three results: found (offer only "Link"), unsure ("Is it this one?"), none ("Create"). A new one is placed on the route's road beside the platform, and added to the `stop_area` in the same step (created if missing). [Owner, 2026-12-25] It reuses a plain node of that road within 5 m (the closest one, still clear of junctions) instead of adding a node. When several roads are near, the user chooses which road it goes on (a service road can be closer than the road the bus drives); the list shows distance, side, road type and how many bus routes use it.

**Creating a platform** [Owner]: placed to the left of the direction of travel. Bus only. The position is estimated, so show a preview with Add and Cancel.

Next to add [Proposed]: wrong way on a one-way road, stop position not on the route, station used as a stop, same road listed twice in a row by mistake, `from`/`to` mismatch, missing `ref`/`operator`/`network`, missing `route_master` (info only, version 1 cannot create one), gaps. Later: banned turns, comparing both directions.

Rules:
- Do not flag different platform and stop position names on **trains** [Owner].
- Routes without any stops (angkot): one info line "No stops mapped. Does this route stop anywhere?" with a hide button kept in that browser. Roads with the `hail_and_ride` role hide it automatically. Do not try to detect angkot by name.
- Separate "caused by your edit" from "already there". Group repeats. Offer "Not an issue".

### 5.7 Details tab
Fields: `ref`, `name`, `from`, `to`, `via`, `operator`, `network`, `colour`; folded: `interval`, `opening_hours`, `duration`, `fare`/`charge`, the `route_master`, and a table of all tags. `type` and `route` are locked.

- **Name style** [Owner]: `05: Cicaheum → Cibaduyut`. Never put the network in the name.
- **Network** [Owner]: suggestions from the name suggestion index (24 Indonesian route networks), nearby ones first. Typing another is allowed.
- **Service type** ("Jenis layanan"): trains only for now.
- Changing shared tags offers to update the `route_master` and the other direction; off by default.

### 5.8 Split one relation into two directions [Owner]
For relations that hold both directions, as in Jogja and Solo. Lives in Routes mode: an optional button "Pisahkan dua arah" in Details. **[Owner, after step 8b]** It is optional: no issue in Masalah and no notice suggest it.

Owner's rule:

| Situation | Old relation | New relations |
|---|---|---|
| No `route_master` | Becomes the `route_master` | Two, one per direction |
| `route_master` exists | Stays a route, keeps one direction | One for the other direction, added to the master after the old one |

Flow:
1. Load the whole route **and its parent relations** (`relationsOf`). Without the parents it is unknown whether a master exists; `buildSplit()` refuses.
2. The user confirms the two ends. `suggestEnds()` gives a start; names come from `from`/`to` or the user.
3. `planSplit()` proposes both directions. Show them on the map in two colours, one at a time.
4. The user corrects it: tap a road to switch it between direction 1, direction 2, both and none. Roads in `unused` and members in `ask` must each be decided. Recalculate the order with `reorder()`/`orderWithGaps()` after a change.
5. `splits` lists roads of which only a part is used: offer Split mode first.
6. `buildSplit()` gives the changes. It refuses while any old member has no place, so nothing disappears silently. Everything is **one step** in the draft and one changeset.

Rules:
- Show the issue only when `sure` is true. If every road is two-way and listed once, the data cannot tell one direction from two: offer the button, but do not claim an error. Never show it for `roundtrip=yes` or when both ends are the same place.
- **As built (step 8b):** the owner decided the tool is optional, so `sure` is no longer shown anywhere; it stays in `planSplit()` for later. Notes from measuring it: `sure` now also needs about as much road used by one direction only as by the other (`TWO_WAY`: the smaller at least 30 % of the larger and 500 m) and gaps of at most 25 % of the route's length. Measured on live data, every one-direction Bandung route (15520324, 17329177, 4422442, 17771219) was `sure` before; now none is, while the Jogja and Solo relations with both directions (and Bandung angkot 4432958) still are. Many of those Jogja and Solo relations are tagged `from` = `to` (for example Batik Solo Trans 2, from and to "Terminal Palur"), so "the same place" cannot be read from these tags, because a loop route looks the same. With `from` = `to`, B's name comes from the part of the route's name after "→".
- Road roles are kept, `forward` and `backward` too [Owner]. A road listed twice with two roles gives its first role to the outward direction and the other to the return.
- Tags: `ref`, `network`, `operator`, `colour` and other tags of the line go to the master and the directions. `wikidata`, `website`, `source` and notes stay on the old relation only. `from`, `to`, `via` are swapped for the return. Names follow 5.7.
- If the master already has other routes, show them first: the other direction may exist already.
- If the old relation becomes a master, its number no longer opens a route. Tell the user: other tools that use that number will notice.

## 6. Facilities mode

Organised **by place**: tapping a stop or station opens one card with its parts, checklist, amenities and routes. [Proposed]

### 6.1 Checklist [Owner]

| Item | Bus platform | Train platform | Station |
|---|---|---|---|
| `pole` | yes | no | no |
| `shelter`, `bench`, `bin`, `lit`, `departures_board` | yes | yes | **no** |
| `tactile_paving`, `wheelchair` | yes | yes | yes |
| Lift / escalator note (`wheelchair:description`) | no | no | optional |

- Each answer is Yes, No or Unknown.
- Shelter is `shelter=yes` on the platform, not a separate point.
- **Pole** follows the owner's own wiki page (`Key:pole`): `traffic_sign`, `flag`, `totem`, `stop_pole`; several joined as `totem;flag`; `yes` is shown as "type missing". Show photo cards. Write it on the bus stop point. (Step 10: the cards are text only. The owner will supply our own photos [Owner]; files from other sites are not loaded, rule 14.)

### 6.2 Adding points
First set. Bus stops: ojek stand, ticket machine, information board, parking. Stations: entrance, toilet, musala, ticketing, parking, ojek stand, drinking water.

| Thing | Tags |
|---|---|
| Station entrance | `railway=train_station_entrance` (MRT: `subway_entrance`) |
| Ticket counter | `shop=ticket` + `tickets:public_transport=yes` or `only` |
| Ticket machine | `amenity=vending_machine` + `vending=public_transport_tickets` |
| Card reader | `amenity=ticket_validator` |
| Card top-up | `tickets:public_transport_subscription=yes` |
| Musala | `amenity=place_of_worship` + `religion=muslim` + `place_of_worship=musalla` |
| Ojek stand | `amenity=taxi` + `taxi_vehicle=motorcycle` (not `amenity=motorcycle_taxi`) |

Do not add ordinary shops to the `stop_area`.

**As built (step 10), confirmed [Owner]:** new facility points are not added to any `stop_area`. A station's card lists the app's own point types within 300 m whose nearest station it is, plus every member of its `stop_area`; shops and other points with only iD's forms count within 100 m (Stasiun Bandung listed 40 points, repair garages included, without this). Points are placed by one tap; a point of the same type within 20 m is shown first. On the map every point has an icon (Material Design Icons, bundled; the owner suggested Bootstrap Icons, which lack a toilet, mosque and motorbike).

### 6.3 Entrances [Owner]
Sticks to a building wall within 8 m, with a switch to turn it off, like addresses in StreetComplete. The point is inserted in the building outline without changing its shape; shared walls update both buildings.

Form: code (`ref`: A, B, A1...), wheelchair, name; more: type, hours, level, description. A repeated code is flagged only for the **same type**.

### 6.4 Forms with simple questions [Owner]
- **Payment:** cash, QRIS (`payment:gpn_qris`), e-money, debit, credit. **E-money is one button** that writes Mandiri e-money, Flazz, BRIZZI and TapCash, plus JakCard in Jakarta. Jak Lingko is not offered.
- **Drinking water:** "Di dalam area berbayar?" writes `access=customers` or `access=yes`. "Airnya berbayar?" writes `fee`. The two are independent. Main form also has bottle, hot, chilled and operator.
- **Parking:** covered, access, fee, rate. Cars and motorcycles are separate points. Hourly example: `charge=5000 IDR/hour` + `charge:conditional=3000 IDR/hour @ (stay > 1 hour)`. Combining this with a daily maximum is our own extension of wiki examples.
- **Shops and toilets:** generated from iD's presets, with 57 Indonesian shop brands.

### 6.5 Maintenance tools [Proposed]
Colour by completeness, filters, "Checked today" (`check_date`), "Near me". Show "Used by N routes" before editing a stop, block deletion while it is in use, and offer "Mark as disused" first.

### 6.6 One stop, many routes [Owner]
Start from a bus stop and add it to several routes at once. It lives in **Facilities**, as a "Rute" section on the stop card. Routes mode keeps the opposite direction (one route, many stops). Both use the same draft, and Routes mode may open the same panel after a new platform is created there. Bus only: trains keep the station flow in 5.5.

Flow for a **new** stop:
1. The user places the platform. First look for an existing one (6.2).
2. Load once with the map call, using `boxAround()` (200 m to each side). It returns the roads and every route on them. Do not use a tiny box: OSM leaves out roads that have no node inside it.
3. Suggest the stop position: `searchStopPosition()` and `placeStopPosition()` with `roadPasses()` instead of a route's roads. Same three answers as in 5.6 (link, "is it this one?", create), and the `stop_area` in the same step. "Not now" is allowed.
4. Suggest routes: `roadsToLoad()`, one call for those roads, then `routesAtStop()`.

For an **existing** stop, "Tambah rute" starts at step 4. Routes that already have the stop start **ticked** [Owner] (`ticked` from `routesAtStop()`). They are locked [Proposed]: this panel only adds. Routes with only the platform or only the stop position are also ticked, and offer "Lengkapi" for the missing half.

Rules:
- **Routes that do not have the stop yet start unticked** [Owner]. Driving past does not prove that the bus stops there. Offer "Pilih semua" for our side only.
- Groups: our side, unknown, other side (folded). "Other side" also holds median platforms with doors on the right, so it must stay selectable.
- Load a route completely only after it is ticked, one after another, then call `addToRoute()`.
- Show each result before adding: "Koridor 2: setelah Halte X". If `check` is not empty, or the route passes twice, the user must confirm or choose.
- If a ticked route's roads are out of order, offer "Buka rute" in Routes mode. Do not reorder it silently.
- The stop, its stop position, the `stop_area` and all ticked routes are **one step** in the draft, so one undo removes everything.
- OSM accepts or rejects an upload as a whole. If one route has a conflict, reload that route, run `addToRoute()` again and show the review again, or let the user leave that route out.

Not included: removing a stop from many routes at once (use Routes mode).

## 7. Code reference

Common shapes:
- `nodes`: `Map(id -> {id, lat, lon, tags})`
- `way`: `{id, nodes: [id...], tags}`; `route` or `passes`: `[{way, reversed}]`
- `useCount`: `Map(node id -> number of different roads using it)`
- **Exception:** `reorder` and `orderStops` take `pos`: `Map(id -> [lat, lon])`. Worth unifying when the app is wired up.
- Elements elsewhere: `{type, id, lat, lon, tags}`; keys look like `node/123`.

| File | Main functions | Purpose |
|---|---|---|
| `route-editing.js` | `reorder`, `orderStops` | Automatic order. Use `rail: true` for trains: ignores one-way, rejects sharp turns, turns back only at `turnBackAt` |
| | `openPoints`, `tapWay` | What a tap does |
| | `splitPoints`, `splitWay`, `splitLoop` | Splitting, with updates to other relations |
| `route-members.js` | `readMembers`, `writeMembers`, `lostMembers` | Member list to stops and roads and back, without losing anything |
| `stop-routes.js` | `boxAround`, `roadPasses`, `roadsToLoad`, `routesAtStop`, `addToRoute`, `withPlanned`, `routeGroups` | One stop to many routes (6.6). Assumes driving on the left. Tested with made-up routes and one real, mirrored route; checked in the browser on Jalan Ir. H. Djuanda (step 10b). `withPlanned` lets the panel show the result for a stop that is not in the draft yet |
| `split-directions.js` | `suggestEnds`, `orientEnds`, `planSplit`, `stopsAlong`, `buildSplit` | One relation with both directions to two routes and a master (5.8) |
| `route-gaps.js` | `orderWithGaps` | Fallback when `reorder` fails: ordered pieces plus gaps |
| `route-split.js` | `splitTiles`, `neighbourWays`, `relationsUsing`, `runSplit`, `splitSummary` | Split mode (5.3): what to load, running `splitWay`/`splitLoop`, the summary |
| `stops-along.js` | `alongBoxes`, `keepStops`, `ALONG` | The small boxes along a route and what to keep from them (5.4, owner 2026-12-26) |
| `bus-route-stops.js` | `platformButtons`, `visitsOf`, `stopChoices`, `stopsOffRoute`, `isBusPlatform`, `isBusStopPosition` | Bus stops on one route (5.4): buttons, visits, which stop position the route can use |
| `bus-stops.js` | `pairStops` | Platform and stop position pairing |
| | `findIssues`, `searchStopPosition`, `placeStopPosition`, `placePlatform`, `areaStep` | Issues and fixes |
| `stations.js` | `stationButtons`, `stationOptions`, `newStopPosition`, `syncPicks` | Train steps 1 to 6 |
| | `snapEntrance` | Entrances on walls |
| `facilities.js` | `fieldsFor`, `togglePole`, `completeness`, `facilityHints` | Checklist |
| | `ENTRANCE_FIELDS`, `entranceHints` | Entrances |
| | `setEmoney`, `setWater`, `setRate`, `rateToTags` | Payment, water, parking |
| `places.js` | `placeKind`, `POINT_TYPES`, `partsOf`, `applyAnswer`, `checklist`, `snapInput`, `similarNear` | Facilities mode (6): what a place is, its parts, one answer to tags, points to add |
| `presets.js` | `presetFor`, `presetFields`, `readPresetField`, `writePresetField` | iD's forms for toilets and shops |
| `place-map.js` | `placeFeatures`, `levelOf`, `iconOf` | Facilities map: icons, colour by completeness |
| `upload-guard.js` | `seal`, `open`, `differences`, `safeLink` | Uploads exactly what was reviewed, safe links |
| `../osm/client.js` | `createClient`, `toOsc` | The only file using the `osm-api` library: login, loading, upload, check, `.osc` export |
| `review.js` | `summarize`, `tagDiff`, `memberDiff`, `kindOf`, `oscName` | Review screen: what a change list does, in plain parts |
| `route-details.js` | `suggestName`, `suggestNetworks`, `applyNetwork`, `setServiceType`, `editTags`, `nearbyNetworks`, `familyOf` | Details tab |

Distances and limits are constants at the top of each section (`PAIRING`, `FIXES`, `STATION`, `ENTRANCE`). Most are estimates that need tuning on Bandung data.

Tests: 34 files, 904 checks. Two order tests use real routes from outside Indonesia; nearly everything else uses made-up data. Since step 2, real Bandung routes open and display from the live API (read only); the calculation modules have not run on them yet.

## 8. Known gaps in the code

1. **Routes with gaps:** `reorder` returns `ok: false`. Then call `orderWithGaps` (`route-gaps.js`): as few connected pieces as possible, plus a list of gaps. It never adds, removes or repeats a road. It ignores turn restrictions and may choose another valid order than the bus drives, so show the result before applying it. Real example, relation 4432958 (angkot Ciburial - Ciroyom): 27 pieces in member order, 22 after ordering. Not more, because the data itself is wrong: 6 physical breaks (6 to 534 m), both directions in one relation while two-way roads are listed once, a road that joins Jalan Raya Golf where that road is not split, and a stop without a role. The app should show these as issues; order alone cannot repair them.
2. `reorder` needs a start and an end. There is no function to suggest them yet.
3. `reorder` limits how many extra repeats it adds (`extra`, default 2) and how long it searches (`maxIter`). Report "could not order" clearly.
4. Old stop points (`highway=bus_stop` on the road) are found and can be linked, but `public_transport=stop_position` is not added to them yet.
5. The `stop_area` step returns what to do; `applyArea()` in `src/store/steps.js` applies it to the draft.
6. `newStopPosition` for trains does not link the new point to the `stop_area` yet. Use `areaStep`.
7. "Use existing" for platforms searches within 15 m, so on a narrow road it may offer the one across the street.
8. Jakarta is a rectangle and includes parts of Depok, Tangerang and Bekasi.
9. A train that turns back does so at the end of a track, so the track must be split at the stop.
10. Some iD labels are still English (22 of 72 fields, 29 of 184 forms), and a few Indonesian ones are misleading ("Tempat Pembuangan" for toilet disposal type).
11. The generic Issues listed as "next to add" in 5.6 are not written.

## 9. Open questions for the owner

1. Does "train first" mean building train routes before bus routes (assumed in section 10), or only the service type question?
2. Tapping a road used twice: is a third choice "Remove both" wanted?
3. Do 100 m and 30 m suit Bandung's stops? Is a `stop_area` usually one stop pair or a whole terminal?
4. Reuse "inside the paid area?" for musala and phone charging? (Toilets now use iD's form.)
5. Save `check_date:charge` when a parking rate is entered?
6. Add cafés and food stalls with iD's standard forms?
7. Payment buttons on the route, for buses paid on board?
8. Domain (a TfB subdomain?) and licence. (Name decided: RajutRute.)
9. Base map provider. **Decided [Owner]:** OpenFreeMap, Positron style. Free, no key, no stated limits, but no guarantee: the provider is set in one place (`src/components/basemap.js`) so it can be swapped. If use grows, consider our own Indonesia tiles (Protomaps PMTiles) on Cloudflare R2.
10. Will a database really be needed, and for which feature? Version 1 has none.
11. Section 6.6: should unticking a route that already has the stop remove the stop from it? Version 1 assumes no (locked).
12. Settings for three environments (local, preview, live). Previews must never reach the live OSM API.
13. Please supply a stop with several stop positions. **Found in step 5:** "Seberang Jalan Bengawan" on Koridor 2 Trans Metro Bandung (relation 15520324, platform node/13114546721). (Broken bus route received: relation 4432958, in `tests/fixtures/`. Train route found for step 2: 17077466.) Which relations open [Owner]: public transport routes with `route=` and `public_transport:version=2`; a route without the version tag opens with an issue in Masalah; any other version, and routes without `route=` (often inactive, e.g. 17552895, 17555073, 19214381), are refused with a reason.
14. Section 5.8: when the stop position lies on a two-way road, both directions pass it. Version 1 asks. Should it suggest "both"? (Step 8b: still asks; every stop can also be moved by hand. A terminal stop is often given to one direction only by the plan.)

## 10. Build order

| Step | Result | Done when |
|---|---|---|
| 1a | The shared draft, without any screen | All tests in `ARCHITECTURE.md` section 7 pass |
| 1b | Vue + Vuetify shell, map, mode switch | Works on a 1366 x 768 desktop screen with a bundled sample route, and is usable on a phone. **Done** in headless Chrome; a real phone and Safari are not tested |
| 2 | Open a route by id from the live API, read only | A real Bandung train route and bus route are displayed. **Done** in headless Chrome: train 17077466 (Commuter Line Bandung Raya, Padalarang → Cicalengka, 13 stops, 109 tracks) and angkot 4432958 (live copy). Only GET requests to OSM |
| 3 | Connect `reorder` and `orderWithGaps`, show the gaps on the map | Relation 4432958 opens, shows its breaks, and can be repaired by hand. **Done** in headless Chrome on the live 4432958: 27 pieces in member order, 20 after "Urutkan jalan", one 10 m gap closed by tapping Jalan Pajajaran. Edits stay in the browser; only GET requests to OSM. Full repair of this route also needs Split directions (8b): it holds both directions |
| 3b | Run the station workflow once and merge `public/stations.json` | Bandung's stations are in the file. **File built locally** with the same script from the Geofabrik Indonesia extract: 698 stations, about 100 KB. Coverage then changed to Java, Sumatra and Sulawesi; the first workflow run will drop the 7 stations elsewhere (6 in Kalimantan, 1 in Papua). The GitHub workflow itself has not run yet |
| 4 | **Train routes:** track tapping, station buttons, stop and platform choice | Steps 1 to 6 of 5.5 work on a real route. **Done** in headless Chrome on the live 17077466: 14 station buttons from the file, Bandung loaded through "Muat stasiun di area ini", stop and platform chosen in one step, a new stop position added on the track, a removed track clears its pick and asks to choose again; undo is clean each time. Only GET requests to OSM |
| 5 | **Bus routes:** pairing, stop dots, Issues tab | A stop with several positions can be edited. **Done** in headless Chrome on the live Koridor 2 Trans Metro Bandung (15520324, 42 stops): "Seberang Jalan Bengawan" (node/13114546721) has two stop positions on the route; the other one was chosen and saved in one step, then removed from the route; undo is clean each time. A platform loaded with "Muat halte di area ini" was added to the route at the right place; a missing stop position ("Kebonwaru") was inserted into the road and its stop_area; on the angkot 4432958 a missing platform was created with a new stop_area. Only GET requests to OSM |
| 6 | Split mode | Other relations appear correctly on the review screen. **Done** (the review screen came in step 8), in headless Chrome on the live Koridor 2 Trans Metro Bandung (15520324): splitting Jalan H. Ibrahim Adjie changed 13 other bus and angkot routes, each listing both pieces in its own direction; splitting Jalan Jenderal Ahmad Yani changed 4; a closed loop was split with two taps; undo is clean each time. The changed relations are listed after the split. Only GET requests to OSM |
| 7 | Details tab | Name, network and train service type work. **Done** in headless Chrome, using the form itself: on the live Koridor 2 Trans Metro Bandung (15520324) name, from, via (saved with Enter, removed by clearing) each saved as one step on leaving the field, a 300-character value refused, the name suggestion shown, a network chip applied (its old `network:wikidata` removed), and ref changed on the route, its other direction (17329177) and the route_master (17350740) in one step after ticking them; on the Commuter Line 17077466 "Antarkota" wrote `service=long_distance` and `passenger=national`. Undo is clean each time. Only GET requests to OSM |
| 8 | Review screen, `.osc` export | The file opens correctly in JOSM. **Done, except opening in JOSM itself (not installed here)**: in headless Chrome on the live Koridor 2 Trans Metro Bandung (15520324), a name change, a different stop position at Seberang Jalan Bengawan and a split of Jalan Jenderal Ahmad Yani showed as 1 new and 8 changed elements: the route, 6 other routes each with the new piece, and both pieces of the road. Editing, undo and map taps were locked while reviewing. The exported file was read back with osmium: 1 create with id -1, 8 modifies, each with the version loaded at the start. Only GET requests to OSM |
| 8b | Split directions (5.8) | A Jogja or Solo route is split correctly in the `.osc` file, for both cases. **Done** in headless Chrome on live data, read back with osmium. No route_master: Transjogja 6 (15570541), after cutting Jalan K. Haji Wakhid Hasyim where the plan asked (9 other Transjogja routes updated): 15570541 became the route_master of two new routes "6: Park and Ride Gamping → Malioboro" and back; Batik Solo Trans 2 (18712480) the same way. route_master exists: Transjogja 1B (5334914) kept direction 1 and the new route stands after it in "Transjogja 1" (5351475), with the warning that the master has other routes (1B turned out to be a loop, `from` = `to`, so this case is shown mechanically only: the Jogja masters hold A/B loop pairs). In every case only the old members the test marked "Hapus" were missing; undo and redo restore the open route. Only GET requests to OSM |
| 10 | Facilities: checklist and tag editing, then adding points | Entrance on a wall is correct in the `.osc` file (moved before step 9 by the owner; the upload test on the dev server is in step 9). **Done** in headless Chrome on live data: Stasiun Bandung opened from the stations file; an entrance tapped 1 m from the wall of Stasiun Bandung Utara (way 257227459) was inserted between its two wall nodes, the way kept its loaded version 15 and its shape; the station's tactile paving, the entrance's code, wheelchair and description, and a new toilet with iD's form were each one step (undo and redo checked); the review grouped them as station, facilities and building; the `.osc` read back with osmium. A bus stop (Supratman 1) loaded with "Muat halte dan stasiun di sini" and its pole answered; a Koridor 2 route edit and a stop edit in one review. `tests/places.test.js` checks an entrance on a shared wall (both buildings change) down to the `.osc`. Checked at 1366 x 768 and 360 px. Only GET and OPTIONS to OSM |
| 10b | One stop, many routes (6.6) | One new stop added to three routes in one `.osc` file and one undo step (owner: the dev server test moves to step 9). **Done** in headless Chrome on live data: "Tambah halte bus", a tap 9 m left of Jalan Ir. H. Djuanda (way 318231946, one way), one `/map` call (`boxAround`); no stop position nearby, so a new one was proposed inside the road, with a new stop_area; five routes on our side, all unticked; routes 02, 4 and 09 ticked, each loaded in full one after another, each "setelah Rumah Sakit Santo Borromeus A". One step changed 7 elements (platform, stop position, road, stop_area, three routes); one undo removed all of it, redo brought it back. Compared with the live routes: each gained exactly the stop position and platform, nothing lost, every other member in the same order, versions as loaded. The `.osc` read back with osmium. An existing stop (Rumah Sakit Santo Borromeus A) showed 02, 4 and 09 as already holding it (locked), and 5 and BS K2 unticked. Checked at 1366 x 768 and 360 px. Only GET and OPTIONS to OSM |
| 9 | Login and upload on the **dev server** | A conflict is shown, not overwritten. Also the entrance on a wall from step 10 and the stop on three routes from step 10b upload correctly, each in one changeset. Moved here by the owner: last before the live server. **Done on the real test server** (2026-12-25, account "Transport for Bandung Tech"): 662 elements of test data (routes 02, 4 and 09 both ways, Stasiun Bandung Utara) in changesets 757404, 757408, 757448 and 757449; a conflict refused with 409 and shown, then uploaded on top of OSM's version (757452 the other edit, 757454 ours); an entrance inserted into the station wall, 2 elements (757455); a new stop with its stop position and stop_area added to three routes, 7 elements (757456). Each was checked against OSM's copy with no differences. Second session the same day: split at a stop position used by 3 routes (757469) and on Jalan Asia Afrika by 9 routes (757496), every route with both pieces and no new break; a stop position created from the halte panel on the route's road (757472, 757473); a road removed and added back, the member list restored exactly (757474, 757475); Details edits on one route (757482) and, ticked, the operator on both directions and the route_master (757495); facility answers on a halte, unknown tags kept, "Tidak tahu" wrote nothing (757483); a new halte near Alun-alun on three routes in driving order (757497); after logout OSM refused the old token (401). Downtown test data: 748 elements (757491, 757492). Third session: a split on Jalan Jendral Sudirman also updated the road route Jalan Raya Pos (route=road) and 3 bus routes, all with no break (757506); a split of the to road of a turn restriction gave the to role to the piece touching the via node (757507); a broken restriction (via node inside its from road, test data) refused the split with nothing changed; a split via road kept both pieces in from -> via -> to order, also for a restriction crossing it against its drawing direction, after a fix (757510, 757512); an entrance on a wall shared by two buildings went into both ways (757513) and a tap at an existing corner tagged that corner (757514); a road split by someone else after it was added stopped the upload as stale with nothing sent; a split whose road someone else changed stopped with 409, and its empty changeset was closed (757517); undo and redo before an upload sent only the final state (757518). Fourth session: train test data around Stasiun Bandung, Commuter Line Bandung Raya (757519, 757520); on that train route a platform added after the stop (757523), changed (757524), the station removed (757525), another stop position with platform "Tidak tahu", nothing else written (757526), a new stop position tapped on the track (757527). Test routes made for the purpose (757521, 757522): a road removed from the middle of a route and added back in the same place (757528, 757529); a bus stop removed with only its two members (757530); a new halte with its stop position on a road chosen instead of the closest (757531); a road used twice, only the tapped pass removed (757532); members the app does not know kept in place through a split (757533); a split undone, then only a Details edit sent (757534); 6 roads in shuffled order put in order with the suggested ends, 5 breaks to 0 (757535); a roundabout cut at two taps plus one extra point, three routes each keeping the part they drive, one of them through it twice (757536); both directions of angkot 09 in one relation split into two routes, the old relation becoming their route_master (757537); a split, a Details edit, a removed stop and a facility answer in one changeset (757539); OSM text with HTML and a javascript: link shown as plain text, nothing run. Found and fixed: a road added to the route and deleted on OSM by someone else showed "tidak bisa disegel"; now the dialog names it as deleted (nothing sent either way). A lost answer after OSM saved: found by upload_id, shown as saved once, and its changeset now closed (757543). A login revoked at OSM: 401, nothing sent, "Login berakhir", draft kept. Found and fixed after it: a stop position or platform another halte of the same route already uses is now marked "dipakai" and is not preselected (since the fifth session such a stop position cannot be chosen at all on a bus route); drafts are now kept in browser storage and offered after a reload (checked in the browser: restore, a newer OSM version shown as a conflict, discard, a record of another format, two tabs). Fifth session: a restored Fasilitas draft uploaded (757544), then nothing offered after a reload; undo off after a restore, new ids after it do not clash; the login kept through a reload with "Tetap masuk"; a route changed on OSM after its draft was saved shown as a conflict after the restore; two tabs on one route, the second refused with 409 and its empty changeset closed (757549, 757550). Found and fixed: an upload whose answer was lost while offline (757546), then a reload and restore, offered a normal upload again, which would have added the new point twice (nothing was sent); now the upload_id is stored with the draft before sending and the restored draft must "Periksa di OSM" first, which found 757547. Changesets found that way later stay open until OSM closes them after an hour. Found and fixed: "Tetap pakai" on a stop position another halte of the route uses (757551) wrote that stop twice in a row before the two platforms, and after reopening Masalah paired neither halte. The cause was the stop_area "Dalem Kaum" holding both halte, so Toko Mas ABC's stop position was offered to Dalem Kaum. Now each halte is offered only its own (rule 5 in 5.4), a used stop position cannot be chosen on a bus route, and "Tetap pakai" is gone. The test route was repaired, member list as before (757552). Earlier, against a fake test server (every OSM request answered inside the browser, none sent): an upload in one changeset with `created_by=RajutRute 0.0.1`, comment and `upload_id`, the token only on login and write requests, the route opened again; a 409 showed the newer relation with "Pakai versi OSM" and kept the draft; a lost connection kept the review locked, "Periksa" waited 60 s, then found nothing saved; the login was revoked after the upload; a road added to the route and changed on OSM stopped the upload. A production build on 127.0.0.1 made no login request. Sixth session: road access rules on test roads (757623 to 757625, see 5.1); one stop position on two train platforms (757628, 757629); a 429 kept the draft and the login; a draft holding another account's unknown upload stayed locked until "Periksa di OSM"; a review of 114 elements opened in under 0.5 s; the halte panel and review at 360 px. Found and fixed: with browser storage blocked the warning showed only on the open-route screen, now it shows above every screen; a kept login looked logged out after an offline start, now it is checked again when the connection is back; Ctrl+Y now redoes and Esc closes the review (not while sending or unknown). Undo and redo work across Rute and Fasilitas (one shared list). The production build on 127.0.0.1:4173 sent the headers of `public/_headers`, read BRT 9 from the live API with GET only, refused login and upload, and made a correct .osc; the test hooks are absent. A kept login past its 7 days was revoked at the next start, the draft kept and offered (the 401 shown then was not a proof: the test read the wrong storage key; the seventh session proved the same revoke call). Seventh session (paused by the owner: too heavy for the machine): odd ids and links on the open screen (missing, deleted, a multipolygon, a road route, a route_master, every link form); "Pakai lagi" and choosing which pass to remove; Details folded fields and colour; "Lengkapi" for a half-mapped route; tampering with the stored draft or the review copy changes nothing sent; pole type, the wall switch off and a repeated entrance code; the account and comment on the review; ticket machine, drinking water and parking forms uploaded as written (757718); a conflict on one of two routes in "one stop, many routes" refused with 409, nothing overwritten (757719 the other edit, 757720 empty). Found and fixed: a link from the other server opened a different relation with the same number; a dead-end spur listed once showed no gap; map icon and layer warnings; a comment with hidden characters failed only after tapping Unggah. After the pause (2026-12-26): a reload offered that draft with the conflict named, "Pakai versi OSM" took the other edit, and the route ticked again uploaded with the other edit kept (758010); a change on OSM after an upload shown as "Tersimpan, tetapi berbeda" naming the route (758011, the check answered inside the browser); an upload without "Tetap masuk" logged out after sending (758012); a token that got 200 from the test server got 401 after Keluar, the same revoke call used after such an upload and for an expired kept login; Batal under "Menunggu login" set the app back to logged out, and nothing logged in on its own in the next 15 s while the OSM window stayed open. **Waiting for the owner:** a test server account, a registered OAuth app, and the test data (`scripts/seed-dev.mjs`) on the test server (all three done) |
| 11 | Live server, for the owner only at first | Five real routes edited without damage |

Mass edits without review can break OSM's automated edit rules. If TfB edits as an organised team, check the OSMF Organised Editing Guidelines.

## 11. Sources

- Relatify: https://github.com/Zaczero/osm-relatify (AGPL-3.0)
- osmptparser: https://github.com/cualbondi/osmptparser (AGPL-3.0) and the checker https://cualbondi.com/osmptparser/?country=indonesia (updated weekly, so fixes appear late)
- OSM API policy: https://operations.osmfoundation.org/policies/api/
- Pole: https://wiki.openstreetmap.org/wiki/Key:pole and https://wiki.openstreetmap.org/wiki/Proposal:Pole_types_for_public_transportation
- Payment: https://wiki.openstreetmap.org/wiki/Key:payment:*
- Charge: https://wiki.openstreetmap.org/wiki/Key:charge
- Train routes: https://wiki.openstreetmap.org/wiki/Tag:route%3Dtrain and https://wiki.openstreetmap.org/wiki/Key:passenger
- Bus service type, unsettled: https://wiki.openstreetmap.org/wiki/Key:bus
- Data: name suggestion index (BSD-3-Clause), iD tagging schema (ISC). Test routes: © OpenStreetMap contributors, ODbL
