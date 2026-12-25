// APP STATE: the bridge between the plain draft and Vue. Screens read from here and call these actions; they never change elements.
// The draft and OSM data stay out of deep reactivity (ARCHITECTURE.md, "Vuetify and MapLibre setup" 6): a counter tells Vue that
// something changed, and computed values read the draft again.
import { shallowRef, ref, computed, readonly, watch } from 'vue';
import { createDraft, restoreDraft, DraftError } from './draft.js';
import { putDraft, getDraft, removeDraft, listDrafts, openDraftIds, holdDraft } from './draft-store.js';
import { offerable, changeCounts } from '../core/saved-drafts.js';
import { setRouteMembers, insertNode, mergeTags, addNode, applyArea, applySplit, applyChanges } from './steps.js';
import { relationKind } from '../core/route-ref.js';
import { editTags, applyNetwork, setServiceType, familyOf, nearbyNetworks, SHARED_KEYS } from '../core/route-details.js';
import { readMembers, writeMembers, lostMembers } from '../core/route-members.js';
import { gapsOf, placeNewRoad, tapRoad, changeWays, endChoices, usableWay, isRail } from '../core/route-repair.js';
import { passesOf, boxAround, roadPasses, roadsToLoad, routesAtStop, addToRoute, withPlanned, routeGroups, PLANNED } from '../core/stop-routes.js';
import { stationButtons, stationOptions, newStopPosition, STATION } from '../core/stations.js';
import { pointsOf, asStation, mergeStations, picksByStation, placePick, clearOffTrack, useCountOf, isTrainPlatform } from '../core/train-stops.js';
import { pairStops, searchStopPosition, placeStopPosition, stopRoads, placePlatform, areaStep, findIssues, PAIRING, FIXES } from '../core/bus-stops.js';
import { splitPoints } from '../core/route-editing.js';
import { SPLIT, neighbourWays, relationsUsing, runSplit, splitSummary, waysAt, isLoop, splitTiles, quarters } from '../core/route-split.js';
import { isBusPlatform, isBusStopPosition, modeOf, asPoint, platformButtons, visitsOf, stopChoices, stopsOffRoute, usedByOthers } from '../core/bus-route-stops.js';
import { summarize, oscName } from '../core/review.js';
import { alongBoxes, keepStops, ALONG } from '../core/stops-along.js';
import { OVERPASS } from '../core/overpass-stops.js';
import { overpassStopIds } from '../osm/overpass.js';
import { suggestEnds, planSplit, buildSplit, stopsAlong, orientEnds } from '../core/split-directions.js';
import { hav } from '../core/route-editing.js';
import { problems, seal } from '../core/upload-guard.js';
import { addedWays, newerThanLoaded, toRecheck, outcome, afterSearch, keepUntil, loginExpired } from '../core/upload-flow.js';
import { SERVER, APP, clientIdFor, writeAllowed } from '../osm/server.js';
import { snapEntrance, isEntrance } from '../core/stations.js';
import { tagsToRate, facilityHints, completeness, entranceHints } from '../core/facilities.js';
import { PLACE, placeKind, checklistOf, checklist, pointType, typesAt, partsOf, stationNear, similarNear, snapInput, wallsOf, applyAnswer, paymentsOf, sameTags, checkTags, entranceKind, POINT_TYPES } from '../core/places.js';
import { writePresetField } from '../core/presets.js';
import { insertIntoWays } from './steps.js';

// One server for reading and writing (src/osm/server.js): the test server in development, the live server in production.
// Element ids and versions only mean something on the server they came from.
let client = null;
let loadingClient = null;
function full() {
  // loaded on first use: the sample route and the empty screen need no OSM library
  loadingClient ??= import('../osm/client.js').then((m) => {
    const redirectUrl = typeof location === 'object' ? `${location.origin}/land.html` : '';
    client = m.createClient({ server: SERVER, clientId: clientIdFor(SERVER), redirectUrl, app: APP });
    return client;
  });
  return loadingClient;
}
// Editing code gets only the reading functions. Login and upload are used by the review actions below, nowhere else (rule 15).
let reader = null;
async function osm() {
  if (!reader) {
    const c = await full();
    reader = Object.freeze({ relationFull: c.relationFull, waysAtNode: c.waysAtNode, nodes: c.nodes, ways: c.ways, relations: c.relations, relationsOf: c.relationsOf, area: c.area });
  }
  return reader;
}
// "Stay logged in on this device" (SECURITY.md 3): { server, until } in browser storage. Never the token itself: the library keeps that.
const LOGIN_KEY = 'rajutrute.login';
const storage = typeof localStorage === 'object' ? localStorage : null;
const loginInfo = () => {
  try {
    return JSON.parse(storage?.getItem(LOGIN_KEY) ?? 'null') ?? {};
  } catch {
    return {};
  }
};
const keeping = () => loginInfo().server === SERVER && !loginExpired(loginInfo().until, Date.now());

const draftRef = shallowRef(createDraft());
const rev = ref(0); // goes up after every change of the draft
let stop = () => {};
let release = () => {};

// ===== drafts kept in browser storage (ARCHITECTURE.md section 3): saved after every change, offered again at the next visit =====
let storedId = null; // this tab's draft has a record in storage
let saving = false; // a save is running now
let again = false; // another change came while saving
let running = Promise.resolve(); // the save now running: await it to know the record is written
// An upload whose result is not known yet: { draft, uploadId, uid, since }. Stored with the draft BEFORE sending, so a reload
// or a closed tab cannot lead to the same changes being uploaded twice (the restored draft must ask OSM first).
let pending = null;
/** Save the draft in browser storage. Returns a promise for when the record (including this change) is written. */
function autosave() {
  if (saving) {
    again = true;
    return running;
  }
  // set before the work starts: with nothing to wait for, the function below finishes before this line would return
  saving = true;
  return (running = (async () => {
    try {
      do {
        again = false;
        const d = draftRef.value;
        if (d.readOnly) continue;
        try {
          if (d.hasChanges()) {
            const data = d.save({ slim: true });
            const r = routeKey.value ? d.get(routeKey.value) : null;
            const p = pending?.draft === d.id ? { uploadId: pending.uploadId, uid: pending.uid, since: pending.since } : null;
            await putDraft({ id: d.id, server: SERVER, savedAt: Date.now(), count: data.change.length, route: routeKey.value, mode: mode.value, name: r?.tags?.name || r?.tags?.ref || '', pending: p, data });
            storedId = d.id;
          } else if (storedId === d.id) {
            await removeDraft(d.id);
            storedId = null;
          }
        } catch {
          storeOk.value = false; // private mode or storage full: the app still works, the draft is only in this tab
        }
      } while (again);
    } finally {
      saving = false;
    }
  })());
}
const storeOk = ref(true);
const savedDrafts = ref([]); // [{ id, server, savedAt, count, route, mode, name }] offered for restoring
const restoring = ref(null); // { id, status: 'loading' | 'done' | 'format', conflicts, gone, failed }

function use(draft) {
  stop();
  release();
  // the draft this tab had is gone (uploaded, discarded, or empty): its record goes too
  if (storedId && storedId !== draft.id) {
    removeDraft(storedId).catch(() => {});
    storedId = null;
  }
  draftRef.value = draft;
  release = holdDraft(draft.id);
  stop = draft.subscribe(() => {
    rev.value++;
    autosave();
  });
  rev.value++;
  explored.clear();
  roads.value = { loading: 0, failed: 0 };
  ordering.value = null;
  tapChoice.value = null;
  focusedGap.value = null;
  station.value = null;
  addingStop.value = null;
  busStop.value = null;
  checked.value = new Set();
  areaLoad.value = null;
  along.value = null;
  alongBoxesDone = new Set();
  alongWays = new Set();
  alongTicket++;
  alongAbort?.abort();
  splitMode.value = false;
  splitting.value = null;
  splitArea.value = null;
  splitBoxes = [];
  splitNote.value = null;
  splitChecks.value = new Map();
  familyLoad.value = null;
  review.value = null;
  dirSplit.value = null;
  dirNote.value = null;
  dirHome = null;
  place.value = null;
  adding.value = null;
  placeLoad.value = null;
  stopRoutes.value = null;
  stopTicket++;
}

const mode = ref('routes'); // 'routes' | 'facilities'
const routeKey = ref(null); // 'relation/123' of the open route
const source = ref(null); // 'sample' | 'osm': where the open route came from
// what the last "open a route" is doing: null, or { id, status: 'loading' | 'error' | 'master', error?, routes? }
// error = { kind, ... }: OSM client kinds (missing, deleted, busy, network, forbidden, error), 'invalid' (bad data),
// 'not-transit' { route } (a route, but not public transport), 'not-ptv2' { version }, 'no-mode' (no route= tag),
// 'not-route' { type }. Screens turn kinds into text.
const opening = ref(null);
let ticket = 0; // only the newest request may change the screen
const selected = ref(null); // key shared by map and lists
const hovered = ref(null);
// roads around the open ends of the route, loaded so they can be tapped (DEBRIEF 4: only what is needed)
const explored = new Set(); // node ids already asked about
const roads = ref({ loading: 0, failed: 0 });
// a tap that needs an answer: { key, name, action: 'ask' | 'ask-which', passes, useAgain }
const tapChoice = ref(null);
// automatic order: null | { status: 'choose', choices, start, end } | { status: 'running' } |
// { status: 'done', ok, ways, pieces, gaps, extra, before } | { status: 'error', message }
const ordering = ref(null);
const focus = ref(null); // [west, south, east, north] the map should show; a new array each time
const focusedGap = ref(null); // the gap picked in Masalah: { from, to } nodes, shown on the map until the route changes
// trains (DEBRIEF 5.5)
const stationsFile = shallowRef(null); // null = not asked yet; [] when the file is missing
const station = ref(null); // the open station: { key, status: 'loading' | 'ready' | 'error', choice: { stop, platform }, note }
const addingStop = ref(null); // station key while the next map tap places a new stop position
const view = ref(null); // [west, south, east, north] of the map, for "Muat stasiun di area ini"
const areaLoad = ref(null); // null | 'loading' | 'too-big' | 'error' | 'done'
// "Muat semua halte di sepanjang rute" (owner, 2026-12-26): small boxes along the route's roads, padded 15 m, one request at a
// time, only stop elements kept. along: null | { status: 'ask' | 'too-long', count } | { status: 'loading', done, total } |
// { status: 'done', found, all, via } | { status: 'stopped', kind, done, total } | { status: 'cancelled', done, total }
// On the live server Overpass is asked first (owner's exception, 2026-12-26): { status: 'overpass', attempt, tries, wait } |
// { status: 'fetching' } (the found ids loaded from the OSM API) | { status: 'fallback', why, tries, count } (the dialog
// that offers the OSM API way or Batal; count = its number of boxes).
const along = ref(null);
let alongAbort = null; // AbortController of the Overpass request
let alongBoxesDone = new Set(); // keys of boxes loaded for this route, so a stopped load goes on where it ended
let alongWays = new Set(); // roads whose whole stretch was loaded: a later run only covers roads added since
let alongTicket = 0;
// buses (DEBRIEF 5.4, 5.6): the open bus stop, and which stops had their surroundings loaded (so stop_area data is known)
// busStop: { key, kind: 'platform' | 'stop', status: 'loading' | 'ready' | 'error', choice, preview, areaChoice, note }
// choice: for a platform the chosen stop position key, for a stop position the chosen platform key (null = none).
// preview: null | { kind: 'stop' | 'platform', fix } (a proposed new point, shown on the map until Tambah or Batal)
const busStop = ref(null);
const checked = shallowRef(new Set());
// split mode (DEBRIEF 5.3). splitting: null | { status: 'ask', node, ways } (which road) | { status: 'loop', way, first }
// (a roundabout: waiting for the second point) | { status: 'loading', node } | { status: 'error', why }
const splitMode = ref(false);
const splitting = ref(null);
const splitNote = ref(null); // the last split: { name, pieces, others: [relation ids], unsure: [relation ids], extra }
const splitChecks = shallowRef(new Map()); // relation id -> true: its order is unsure after a split (checked in Masalah)
const zoom = ref(0);
// Details tab: the route_masters that hold the route, loaded when the tab opens. null | { status, masters: [ids] }
const familyLoad = ref(null);
// The review screen (DEBRIEF 4, "Upload" 5-6): a frozen copy of the change list, taken when it opens. The screen shows this copy,
// never the live draft, and editing is locked while it is open.
const review = shallowRef(null);
// Login and upload (build order step 9, ARCHITECTURE.md section 5).
// account: { status: 'out' | 'logging-in' | 'in', name, uid, error? }
const OUT = Object.freeze({ status: 'out', name: '', uid: 0 });
const account = shallowRef(OUT);
let loginTicket = 0;
// upload: null | { status, busy?, changeset?, different?, ways?, conflicts?, uploadId?, uid?, since?, kind?, message?, copy? }
// status: checking | sending | searching (busy) · done | different | unchecked (on OSM) · stale | conflict (back to editing) ·
// unknown (connection lost: the review stays locked) · not-saved | failed (nothing on OSM, upload again)
const upload = shallowRef(null);
// Split directions (DEBRIEF 5.8): the user's plan while it is checked. Nothing is in the draft until "Pisahkan".
// { status: 'loading' | 'ready' | 'error', why, masters, parents, others, ends: { a, b }, picking, names: { from, to },
//   plan (planSplit, frozen), side: Map way -> 'out' | 'back' | 'both' | 'none', open: Set of roads still to decide,
//   place: Map member key -> side or null (members planSplit asked about), ways: { out, back }, ordering: { out, back }, show, keep }
const dirSplit = shallowRef(null);
const dirNote = ref(null); // after "Pisahkan": { master, routes: [keys], old, warn }
let dirHome = null; // { old, routes }: which relation to show after undo and redo of a split
const splitArea = ref(null); // null | 'loading' | 'error': loading the roads on screen in split mode (DEBRIEF 4)
let splitBoxes = []; // keys of the tiles already loaded for split mode
let splitTimer = 0;
// Facilities mode (DEBRIEF 6), organised by place. place: null | { key, status: 'loading' | 'ready' | 'error', part }
// (key null = a point opened on its own). part: key of the open platform, entrance or facility point inside it, or null.
const place = ref(null);
// adding a point (DEBRIEF 6.2, 6.3): null | { type, stick, tap, snap, similar } (frozen). The next map tap places it; it is added on "Tambah".
const adding = shallowRef(null);
const placeLoad = ref(null); // "Muat area ini" in Facilities mode: null | 'loading' | 'too-big' | 'error' | 'done'
// One stop, many routes (DEBRIEF 6.6), bus only. null | { key: the bus platform, or null for a new one; at, name: where and what
// the new one is; status: 'placing' (waiting for the tap) | 'loading' | 'ready' | 'error'; answer: the stop position (null = the
// suggestion, 'none' = not now, 'create', or the key of an existing one); area: the stop_area chosen for 'ask-area' (id or
// 'create'); ticks: route ids to add the stop to; full: { id: 'loading' | 'ready' | 'error' }; visit: { id: index } for a route
// that passes twice; sure: route ids whose position the user confirmed }. Nothing changes in the draft until applyStopRoutes().
const stopRoutes = shallowRef(null);
let stopTicket = 0;
let fullQueue = Promise.resolve();

use(draftRef.value);

/** Browser tests on the dev server only (App.vue): read the draft. Nothing in the app uses it. */
export const draftForTests = () => draftRef.value;

/** Read the draft inside a computed: fn(draft) runs again after every change. */
export const fromDraft = (fn) =>
  computed(() => {
    rev.value;
    return fn(draftRef.value);
  });

const getterOf = (d) => (type, id) => d.get(`${type}/${id}`);
const route = fromDraft((d) => (routeKey.value ? d.get(routeKey.value) : undefined));
const members = fromDraft((d) => (route.value ? readMembers(route.value.members, getterOf(d)) : null));
const routeWays = computed(() => members.value?.ways.map((m) => m.ref) ?? []);
const editable = fromDraft((d) => !!route.value && source.value === 'osm' && !d.readOnly);
const repair = fromDraft((d) => {
  const get = getterOf(d);
  return gapsOf(routeWays.value, (id) => get('way', id), (id) => get('node', id));
});

// ===== trains =====
const isTrain = computed(() => isRail(route.value?.tags));
const nodeMap = (d) => ({ get: (id) => d.get(`node/${id}`) }); // what stations.js reads: nodes.get(id)
const passesFor = (d, ids) =>
  passesOf(ids, (id) => d.get(`way/${id}`))
    .filter((p) => p.way)
    .map((p) => ({ way: p.way, reversed: p.reversed ?? false }));
const stations = fromDraft((d) => {
  if (!isTrain.value) return [];
  const get = getterOf(d);
  const live = d.all().map((e) => asStation(e, get)).filter(Boolean);
  return mergeStations(stationsFile.value ?? [], live);
});
function buttonsFor(d, ids) {
  if (!isTrain.value) return [];
  const passes = passesFor(d, ids);
  // the file covers all of Indonesia: keep only stations in the route's box (plus the 300 m) before measuring
  let box = null;
  for (const p of passes)
    for (const n of p.way.nodes) {
      const q = d.get(`node/${n}`);
      if (q) box = box ? [Math.min(box[0], q.lon), Math.min(box[1], q.lat), Math.max(box[2], q.lon), Math.max(box[3], q.lat)] : [q.lon, q.lat, q.lon, q.lat];
    }
  if (!box) return [];
  const m = 0.004;
  const near = stations.value.filter((s) => s.lon > box[0] - m && s.lon < box[2] + m && s.lat > box[1] - m && s.lat < box[3] + m);
  return stationButtons(near, passes, nodeMap(d));
}
const buttons = fromDraft((d) => buttonsFor(d, routeWays.value));
const picks = fromDraft((d) => picksByStation(members.value?.stops ?? [], buttons.value, getterOf(d)));
// "pilih lagi": a station that had a pick when loaded from OSM and has none now (undo brings it back)
const chooseAgain = fromDraft((d) => {
  const o = d.original(routeKey.value);
  if (!isTrain.value || !o) return [];
  const get = getterOf(d);
  const before = readMembers(o.members, get);
  const ids = before.ways.map((m) => m.ref);
  const was = picksByStation(before.stops, buttonsFor(d, ids), get).picks;
  return [...was].filter(([k, p]) => (p.stop || p.platform) && !picks.value.picks.get(k)?.stop && !picks.value.picks.get(k)?.platform).map(([k]) => k);
});
const stationOpts = fromDraft((d) => {
  const s = station.value;
  const b = s && buttons.value.find((x) => `${x.station.type}/${x.station.id}` === s.key);
  if (!b || s.status !== 'ready') return null;
  const get = getterOf(d);
  const at = b.station;
  const within = (e) => pointsOf(e, get).some((p) => Math.abs(p.lat - at.lat) < 0.003 && Math.abs(p.lon - at.lon) < 0.003);
  const all = d.all().filter(within);
  const stops = all.filter((e) => e.type === 'node' && e.tags?.public_transport === 'stop_position');
  const platforms = all
    .filter((e) => isTrainPlatform(e.tags))
    .map((e) => ({ ...e, geometry: pointsOf(e, get) }))
    .filter((e) => e.geometry.length);
  const o = stationOptions({ stops, platforms }, passesFor(d, routeWays.value));
  return { station: at, stops: o.stops, otherTracks: o.otherTracks, platforms: o.platforms(nodeMap(d)) };
});

// roads that may be added: loaded, usable by this route, not in it yet
const candidates = fromDraft((d) => {
  if (!editable.value) return [];
  const inRoute = new Set(routeWays.value);
  return d.all().filter((e) => e.type === 'way' && !inRoute.has(e.id) && usableWay(e.tags, route.value.tags));
});
// ===== split mode: dots at junctions and stop positions of the route's own roads (DEBRIEF 5.3). To use part of a new road,
// the user adds it with a tap first, then splits it and removes the piece that is not driven: fewer dots on the map. =====
const splitDots = fromDraft((d) => {
  if (!splitMode.value || !editable.value) return [];
  const ways = [...new Set(routeWays.value)].map((id) => d.get(`way/${id}`)).filter(Boolean);
  // junctions count only roads this route could drive, so footpaths and buildings add no dots
  const inRoute = new Set(routeWays.value);
  const net = d.all().filter((e) => e.type === 'way' && (inRoute.has(e.id) || usableWay(e.tags, route.value.tags)));
  return splitPoints(ways, nodeMap(d), useCountOf(net));
});
// DEBRIEF 4, "Split mode, zoomed in": load the roads on screen, to know the junctions. Fixed tiles (splitTiles) that the
// route passes through, each at most once; a tile with too many nodes for OSM is loaded as four quarters. Waits until
// the map stops moving, one load at a time.
async function loadBox(r, box, depth = 0) {
  try {
    return await r.area({ west: box[0], south: box[1], east: box[2], north: box[3] });
  } catch (e) {
    if (depth < 2 && /too many nodes/i.test(String(e?.message))) {
      const out = [];
      for (const q of quarters(box)) out.push(...(await loadBox(r, q, depth + 1)));
      return out;
    }
    throw e;
  }
}
/** Overpass first (live server only): ask it for the ids of the stops within 15 m of the route, then load those elements from the
 *  OSM API, so their versions are OSM's own. When Overpass gives nothing after its tries, or loading the ids fails, the dialog
 *  offers the OSM API way (big downloads) or Batal. */
async function overpassAlong() {
  const d = draftRef.value;
  const t = ++alongTicket;
  const ways = [...new Set(routeWays.value)].filter((id) => id > 0 && !alongWays.has(id));
  if (!ways.length) return void (along.value = { status: 'done', found: 0, all: true });
  const fallback = (why) => {
    if (t !== alongTicket || draftRef.value !== d) return;
    along.value = { status: 'fallback', why, tries: OVERPASS.tries, count: alongPlan().boxes.length };
  };
  alongAbort?.abort();
  const ctl = (alongAbort = new AbortController());
  along.value = { status: 'overpass', attempt: 1, tries: OVERPASS.tries, wait: 0 };
  const live = () => t === alongTicket && draftRef.value === d;
  let res;
  try {
    res = await overpassStopIds(ways, {
      signal: ctl.signal,
      onTry: (n, tries) => live() && (along.value = { status: 'overpass', attempt: n, tries, wait: 0 }),
      onWait: (s) => live() && (along.value = { ...along.value, wait: s }),
    });
  } catch {
    return; // cancelled
  }
  if (!live()) return;
  if (!res.ok) return fallback(res.why);
  along.value = { status: 'fetching' };
  const pk = (p) => `${p.type}/${p.id}`;
  const before = shownNear();
  try {
    const r = await osm();
    const got = [];
    const fetchAll = async (type, ids) => {
      for (let i = 0; i < ids.length; i += CHUNK) got.push(...(await r[type + 's'](ids.slice(i, i + CHUNK))));
    };
    await fetchAll('node', res.ids.node);
    await fetchAll('way', res.ids.way);
    await fetchAll('relation', res.ids.relation);
    // the points of platforms drawn as areas or lines
    const have = new Set(got.filter((e) => e.type === 'node').map((e) => e.id));
    const need = [...new Set(got.filter((e) => e.type === 'way').flatMap((w) => w.nodes || []))].filter((n) => !have.has(n) && !d.get(`node/${n}`));
    await fetchAll('node', need);
    if (!live()) return;
    const kept = keepStops(got.filter((e) => e.visible !== false));
    d.load(kept);
    checked.value = new Set([...checked.value, ...kept.filter((e) => e.type !== 'relation' && isBusPlatform(e.tags)).map(pk)]);
    for (const w of ways) alongWays.add(w);
    along.value = { status: 'done', found: [...shownNear()].filter((k) => !before.has(k)).length, via: 'overpass' };
  } catch (e) {
    fallback(e?.kind || 'osm');
  }
}
/** Keys of the platforms listed under "Platform di dekat rute": what "n platform baru ditemukan" counts (the 40 m rule). */
const shownNear = () => new Set(busButtons.value.filter((b) => !b.inRoute).map((b) => `${b.platform.type}/${b.platform.id}`));
/** The boxes still to load along the route: from the roads not fully loaded yet, minus boxes already loaded. */
function alongPlan() {
  const d = draftRef.value;
  const ways = [...new Set(routeWays.value)].filter((id) => !alongWays.has(id));
  const lines = ways.map((id) => (d.get(`way/${id}`)?.nodes ?? []).map((n) => d.get(`node/${n}`)).filter(Boolean));
  return { ways, boxes: alongBoxes(lines).filter((b) => !alongBoxesDone.has(b.key)) };
}
function loadSplitArea() {
  clearTimeout(splitTimer);
  splitTimer = setTimeout(async () => {
    const v = view.value;
    const d = draftRef.value;
    if (!splitMode.value || !editable.value || !v || zoom.value < SPLIT.minZoom || splitArea.value === 'loading') return;
    const pts = [...new Set(routeWays.value)].flatMap((id) => d.get(`way/${id}`)?.nodes ?? []).map((n) => d.get(`node/${n}`)).filter(Boolean);
    const todo = splitTiles(v, pts).filter((t) => !splitBoxes.includes(t.key));
    if (!todo.length) return;
    splitArea.value = 'loading';
    try {
      const r = await osm();
      for (const t of todo) {
        const data = await loadBox(r, t.box);
        if (draftRef.value !== d) return;
        d.load(data);
        splitBoxes.push(t.key);
      }
      splitArea.value = null;
      loadSplitArea(); // the map may have moved meanwhile
    } catch {
      if (draftRef.value === d) splitArea.value = 'error';
    }
  }, 600);
}
watch([splitMode, zoom, view], loadSplitArea);

// ===== Details tab =====
const family = fromDraft((d) => {
  const f = familyLoad.value;
  if (!f || f.status !== 'ready' || !route.value) return { masters: [], siblings: [], missing: [] };
  const masters = f.masters.map((id) => d.get(`relation/${id}`)).filter(Boolean);
  return familyOf(route.value.id, masters, (id) => d.get(`relation/${id}`));
});
const networksNearby = fromDraft((d) =>
  route.value ? nearbyNetworks(d.all().filter((e) => e.type === 'relation'), route.value.tags, route.value.id) : {},
);

// ===== buses =====
const isBus = computed(() => !!route.value && !isTrain.value);
const busData = fromDraft((d) => {
  if (!isBus.value) return { platforms: [], stops: [], areas: [] };
  const get = getterOf(d);
  const platforms = [];
  const stops = [];
  const areas = [];
  for (const e of d.all()) {
    if (e.type === 'relation' && e.tags?.public_transport === 'stop_area') areas.push({ id: e.id, members: e.members, tags: e.tags });
    else if (e.type === 'node' && isBusStopPosition(e.tags)) stops.push(asPoint(e, get));
    else if (e.type !== 'relation' && isBusPlatform(e.tags)) {
      const p = asPoint(e, get);
      if (p) platforms.push(p);
    }
  }
  return { platforms, stops, areas };
});
const pairs = computed(() => {
  const b = busData.value;
  return pairStops(b.platforms, b.stops, b.areas);
});
const visits = fromDraft((d) => (isBus.value ? visitsOf(members.value?.stops ?? [], pairs.value, getterOf(d)) : []));
const busButtons = fromDraft((d) => {
  if (!isBus.value) return [];
  const inRoute = new Set((members.value?.stops ?? []).map((m) => `${m.type}/${m.ref}`));
  return platformButtons(busData.value.platforms, passesFor(d, routeWays.value), nodeMap(d), inRoute);
});
const visitOf = (k) => visits.value.find((v) => (v.platform && `${v.platform.type}/${v.platform.ref}` === k) || (v.stop && `${v.stop.type}/${v.stop.ref}` === k));
const mkey = (m) => (m ? `${m.type}/${m.ref}` : null);
const refOf = (k) => (k ? { type: k.split('/')[0], ref: Number(k.split('/')[1]) } : null);
/** What the open bus stop offers. For a platform: its stop positions (only those on the route can be chosen), the search for
 *  one when none is on the route, a proposed new one, and the stop_area fix. For a stop position without a platform:
 *  platforms that pair with it, an existing one close by, and a proposed new one. */
const busOpen = fromDraft((d) => {
  const s = busStop.value;
  if (!s || s.status !== 'ready' || !isBus.value) return null;
  const get = getterOf(d);
  const el = asPoint(d.get(s.key), get);
  if (!el) return null;
  const passes = passesFor(d, routeWays.value);
  const nodes = nodeMap(d);
  const { platforms, stops, areas } = busData.value;
  const visit = visitOf(s.key);
  const mode = modeOf(route.value.tags);
  const useCount = useCountOf(d.all().filter((e) => e.type === 'way'));
  const out = { key: s.key, kind: s.kind, element: el, visit, inRoute: !!visit, choices: [], platforms: [], pairFix: null, search: null, create: null };
  if (s.kind === 'platform') {
    const sc = stopChoices(el, pairs.value.get(s.key) ?? [], passes, nodes);
    out.choices = sc.choices;
    out.preselect = sc.preselect;
    const current = mkey(visit?.stop);
    if (current && !out.choices.some((c) => c.key === current)) {
      const st = asPoint(d.get(current), get);
      if (st) out.choices.push({ key: current, stop: st, via: 'route', match: 'open', auto: false, onRoute: true, left: null, distance: Math.hypot(st.lat - el.lat, (st.lon - el.lon) * Math.cos((el.lat * Math.PI) / 180)) * 111320 });
    }
    if (!out.choices.some((c) => c.onRoute)) {
      // DEBRIEF 5.6: make sure the platform really has none before offering to create one
      const fix = placeStopPosition(el, passes, nodes, useCount, { mode, way: s.road ?? null });
      out.roads = roadChoices(d, stopRoads(el, passes, nodes));
      out.road = fix.ok ? fix.way : (s.road ?? null);
      out.roads = shortList(out.roads, out.road);
      const at = fix.ok ? (fix.node ? nodes.get(fix.node) : fix) : null;
      const f = searchStopPosition(el, at, passes, nodes, { stops, platforms, areas });
      out.search = f.status;
      for (const k of f.options ?? []) {
        if (out.choices.some((c) => c.key === k)) continue;
        const st = asPoint(d.get(k), get);
        if (st) out.choices.push({ key: k, stop: st, via: 'near', match: 'open', auto: false, onRoute: true, left: null, distance: Math.hypot(st.lat - el.lat, (st.lon - el.lon) * Math.cos((el.lat * Math.PI) / 180)) * 111320 });
      }
      if (f.status !== 'found') out.create = fix.ok ? { ...fix, area: areaStep(el, fix.node ? `node/${fix.node}` : 'new', 'stop', areas, platforms) } : { ok: false, why: fix.why };
    }
    // a stop position another platform of this route already uses: marked, never suggested, chosen only after asking
    const used = usedByOthers(visits.value, s.key).stops;
    out.choices = out.choices.map((c) => (used.has(c.key) ? { ...c, usedBy: used.get(c.key) } : c));
    if (used.has(out.preselect)) out.preselect = null;
    if (visit?.stop && checked.value.has(s.key)) {
      const st = asPoint(d.get(mkey(visit.stop)), get);
      const [issue] = st ? findIssues({ visits: [{ platform: el, stop: st }], passes, nodes, useCount, areas, allStops: stops, allPlatforms: platforms, mode }) : [];
      out.pairFix = issue?.fix ?? null;
    }
  } else {
    // a stop position without a platform: platforms that pair with it first, then the ones close by
    for (const [pk, list] of pairs.value) {
      const hit = list.find((x) => `${x.stop.type}/${x.stop.id}` === s.key);
      const p = hit && platforms.find((q) => `${q.type}/${q.id}` === pk);
      if (p) out.platforms.push({ ...p, key: pk, distance: Math.hypot(p.lat - el.lat, (p.lon - el.lon) * Math.cos((el.lat * Math.PI) / 180)) * 111320 });
    }
    for (const p of platforms) {
      const pk = `${p.type}/${p.id}`;
      const dm = Math.hypot(p.lat - el.lat, (p.lon - el.lon) * Math.cos((el.lat * Math.PI) / 180)) * 111320;
      if (dm <= PAIRING.unnamedRadius && !out.platforms.some((q) => q.key === pk)) out.platforms.push({ ...p, key: pk, distance: dm });
    }
    out.platforms.sort((a, b) => a.distance - b.distance);
    const usedP = usedByOthers(visits.value, s.key).platforms;
    out.platforms = out.platforms.map((p) => (usedP.has(p.key) ? { ...p, usedBy: usedP.get(p.key) } : p));
    const fix = placePlatform(el, passes, nodes, { mode });
    const near = fix.ok && platforms.some((p) => Math.hypot(p.lat - fix.lat, (p.lon - fix.lon) * Math.cos((fix.lat * Math.PI) / 180)) * 111320 <= FIXES.similarNear);
    out.create = fix.ok ? { ...fix, near, area: areaStep(el, 'new', 'platform', areas, platforms) } : { ok: false, why: fix.why };
  }
  return out;
});
/** Bus stop issues for Masalah (DEBRIEF 5.6). Kinds: no-stop, no-platform, off-route, no-area. */
const busIssues = fromDraft((d) => {
  if (!isBus.value) return [];
  const get = getterOf(d);
  const name = (m) => get(m.type, m.ref)?.tags?.name || mkey(m);
  const out = [];
  const off = new Set(stopsOffRoute(members.value?.stops ?? [], passesFor(d, routeWays.value)));
  const areas = busData.value.areas;
  const inArea = (k) => areas.filter((a) => a.members.some((m) => `${m.type}/${m.ref}` === k)).map((a) => a.id);
  for (const v of visits.value) {
    const pk = mkey(v.platform);
    const sk = mkey(v.stop);
    if (sk && off.has(sk)) out.push({ kind: 'off-route', key: sk, open: pk || sk, name: name(v.stop) });
    if (v.platform && !v.stop) out.push({ kind: 'no-stop', key: pk, open: pk, name: name(v.platform) });
    else if (v.stop && !v.platform) out.push({ kind: 'no-platform', key: sk, open: sk, name: name(v.stop) });
    else if (checked.value.has(pk)) {
      const a = inArea(pk);
      if (!inArea(sk).some((x) => a.includes(x))) out.push({ kind: 'no-area', key: pk, open: pk, name: name(v.platform) });
    }
  }
  return out;
});

// ===== Facilities mode (DEBRIEF 6) =====
// The same draft as Routes mode: facility edits and route edits are one change list. Editable unless the draft is read only
// (the bundled sample); no route has to be open.
const placeEditable = fromDraft((d) => !d.readOnly);
const isFacility = (t = {}) => !!(t.amenity === 'toilets' || t.shop); // iD's forms (presets-id.json) cover toilets and shops
/** Everything Facilities mode draws: places (stations from the file and loaded, bus and train platforms) and facility points. */
const placeList = fromDraft((d) => {
  if (mode.value !== 'facilities') return { places: [], points: [] };
  const get = getterOf(d);
  const places = [];
  const points = [];
  for (const e of d.all()) {
    const t = e.tags;
    if (!t) continue;
    const kind = placeKind(t);
    if (kind) {
      const p = kind === 'station' ? asStation(e, get) : asPoint(e, get);
      if (p) places.push(p);
    } else if (e.type !== 'relation' && (isEntrance(t) || pointType(t) || isFacility(t))) {
      const p = asPoint(e, get);
      if (p) points.push(p);
    }
  }
  // stations from the weekly file until they are loaded live (live wins, as in Routes mode)
  const fromFile = (stationsFile.value ?? []).filter((s) => !d.get(`${s.type}/${s.id}`));
  return { places: [...fromFile, ...places], points };
});
const formOf = (tags = {}) => (isEntrance(tags) ? 'entrance' : pointType(tags)?.form ?? (isFacility(tags) ? 'preset' : null));
/** The open place: its checklist, platforms (stations), entrances, facility points and what can be added there. */
const placeOpen = fromDraft((d) => {
  const p = place.value;
  if (p?.status !== 'ready' || !p.key) return null;
  const get = getterOf(d);
  const el = d.get(p.key);
  const kind = placeKind(el?.tags);
  const at = el && (kind === 'station' ? asStation(el, get) : asPoint(el, get));
  if (!at) return null;
  const parts = partsOf(at, d.all(), get, isFacility);
  const platforms = parts.platforms.map((x) => ({ ...x, checklist: checklist(x.tags, 'platform'), count: completeness(x.tags, 'platform', 'train') }));
  const { target, mode: m } = checklistOf(kind);
  return {
    key: p.key,
    kind,
    element: at,
    checklist: checklist(at.tags, kind),
    count: completeness(at.tags, target, m),
    platforms,
    entrances: parts.entrances,
    points: parts.points.map((x) => ({ ...x, form: formOf(x.tags) })),
    hints:
      kind === 'station'
        ? facilityHints({ platforms: parts.platforms, station: at })
        : facilityHints({ platforms: [at] }),
    types: typesAt(kind),
  };
});
/** The open part: a train platform (its checklist) or a point (its form). */
const partOpen = fromDraft((d) => {
  const k = place.value?.part;
  const el = k && d.get(k);
  if (!el) return null;
  const get = getterOf(d);
  const at = asPoint(el, get);
  const t = el.tags || {};
  if (placeKind(t) === 'platform' || placeKind(t) === 'bus') {
    const kind = placeKind(t);
    const { target, mode: m } = checklistOf(kind);
    return { key: k, kind, element: at, checklist: checklist(t, kind), count: completeness(t, target, m), form: null };
  }
  const form = formOf(t);
  const type = isEntrance(t) ? POINT_TYPES[0] : pointType(t);
  const out = { key: k, kind: 'point', element: at, form, type, onWall: el.type === 'node' && wallsOf(el.id, d.all()).length > 0 };
  if (form === 'entrance') {
    const others = placeOpen.value?.entrances ?? [];
    out.hints = entranceHints({ id: el.id, tags: t }, others.map((o) => ({ id: o.id, tags: o.tags })), placeOpen.value?.element.tags?.name);
  }
  if (form === 'ticket' || form === 'water') out.payments = paymentsOf(t, at);
  if (form === 'parking') out.rate = tagsToRate(t);
  return out;
});
/** The point being added, for the map and the panel. */
const addingView = fromDraft((d) => {
  const a = adding.value;
  if (!a) return null;
  const s = a.snap;
  const at = s ? (s.node ? d.get(`node/${s.node}`) : s.lat != null ? s : null) : null;
  const walls = [];
  if (s?.action === 'insert')
    for (const w of new Set(s.inserts.map((i) => i.way))) {
      const way = d.get(`way/${w}`);
      if (way) walls.push(way.nodes.map((n) => d.get(`node/${n}`)).filter(Boolean));
    }
  const names = s?.action === 'insert' ? [...new Set(s.inserts.map((i) => i.way))].map((w) => d.get(`way/${w}`)?.tags) : [];
  return { ...a, at: at ? { lat: at.lat, lon: at.lon } : null, walls, buildings: names.filter((t) => t?.building).length, joinsPath: !!s?.joinsPath };
});

// ===== one stop, many routes (DEBRIEF 6.6) =====
const NEW_STOP_TAGS = { public_transport: 'platform', highway: 'bus_stop', bus: 'yes' };
const metresBetween = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111320;
const inBox = (p, [w, s, e, n]) => p && p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n;
/** Bus platforms, stop positions and stop areas loaded in the draft (with or without an open route). */
function busThings(d) {
  const get = getterOf(d);
  const platforms = [];
  const stops = [];
  const areas = [];
  for (const e of d.all()) {
    if (e.type === 'relation' && e.tags?.public_transport === 'stop_area') areas.push({ id: e.id, members: e.members, tags: e.tags });
    else if (e.type === 'node' && isBusStopPosition(e.tags)) stops.push(asPoint(e, get));
    else if (e.type !== 'relation' && isBusPlatform(e.tags)) {
      const p = asPoint(e, get);
      if (p) platforms.push(p);
    }
  }
  return { platforms, stops, areas };
}
/** stopRoads() result with what the user needs to choose: name, road type, and how many loaded bus routes use it. */
const BUS_ROUTE = /^(bus|trolleybus|share_taxi|minibus)$/;
/** At most ROAD_LIST roads are offered, best first; the chosen one is always kept. */
const ROAD_LIST = 6;
const shortList = (roads, way) => roads.filter((r, i) => i < ROAD_LIST || r.way === way);
function roadChoices(d, roads) {
  const rels = d.all().filter((e) => e.type === 'relation' && e.tags?.type === 'route' && BUS_ROUTE.test(e.tags.route || ''));
  return roads.map((r) => {
    const t = d.get(`way/${r.way}`)?.tags ?? {};
    const routes = rels.filter((x) => x.members.some((m) => m.type === 'way' && m.ref === r.way)).length;
    return { ...r, name: t.name || t.ref || null, highway: t.highway || null, routes };
  });
}
/** Roads within boxAround() of the stop, as passes for placeStopPosition() (no route needed). */
function roadsNear(d, at) {
  const box = boxAround(at);
  const ways = d.all().filter((e) => e.type === 'way' && e.nodes.some((n) => inBox(d.get(`node/${n}`), box)));
  return { passes: roadPasses(ways), useCount: useCountOf(d.all().filter((e) => e.type === 'way')) };
}
/** Everything the "Rute" section shows. The stop and its stop position may be planned only (withPlanned). */
const stopRoutesView = fromDraft((d) => {
  const s = stopRoutes.value;
  if (!s) return null;
  if (s.status !== 'ready') return { ...s, routes: null };
  const get = getterOf(d);
  const base = s.key ? asPoint(d.get(s.key), get) : { lat: s.at.lat, lon: s.at.lon, tags: newStopTags(s.name) };
  if (!base) return { ...s, status: 'error', routes: null };
  const nodes = nodeMap(d);
  const getWay = (id) => d.get(`way/${id}`);
  const bus = busThings(d);
  const { passes, useCount } = roadsNear(d, base);
  // the stop position: link an existing one, "is it this one?", or create one (DEBRIEF 5.6); "not now" is allowed.
  // On the road the user chose; otherwise the closest road a bus route uses (a nearer service road is often not it), else the closest.
  const roads = roadChoices(d, stopRoads(base, passes, nodes));
  const road = s.road ?? (roads.find((r) => r.routes > 0) ?? roads[0])?.way ?? null;
  const fix = placeStopPosition(base, passes, nodes, useCount, { mode: 'bus', way: road });
  const fixAt = fix.ok ? (fix.node ? nodes.get(fix.node) : fix) : null;
  const plat = s.key ? base : { type: 'node', id: PLANNED.platform, ...base };
  const search = searchStopPosition(plat, fixAt, passes, nodes, s.key ? bus : { ...bus, platforms: [plat, ...bus.platforms] });
  const options = (search.options ?? []).map((k) => ({ key: k, element: d.get(k), distance: Math.round(metresBetween(base, d.get(k))) }));
  const proposed = search.status === 'found' ? options[0]?.key : search.status === 'none' && fix.ok ? 'create' : null;
  const answer = s.answer ?? proposed;
  const linked = answer && answer !== 'none' && answer !== 'create' ? d.get(answer) : null;
  const v = withPlanned(getWay, nodes, { platform: s.key ? base : { lat: base.lat, lon: base.lon, tags: base.tags }, stop: linked, fix: answer === 'create' && fix.ok ? fix : null });
  // stop_area for the pair, in the same step
  let areaPlan = null;
  if (v.stop && answer !== 'none') {
    const stopKey = answer === 'create' && fix.action === 'insert-node' ? 'new' : `node/${v.stop.id}`;
    areaPlan = pairArea({ platform: v.platform, platformKey: s.key ?? 'new', stop: v.stop, stopKey }, bus).step;
  }
  // routes that drive past: our side, unknown, other side
  const relations = d.all().filter((e) => e.type === 'relation');
  const list = routesAtStop(v.platform, answer === 'none' ? null : v.stop, relations, v.getWay, v.nodes);
  const results = {};
  for (const r of list) {
    const want = s.ticks.includes(r.id);
    if (!want || r.has === 'complete') continue;
    const st = r.has === 'no' ? s.full[r.id] : 'ready';
    if (st !== 'ready') {
      results[r.id] = { status: st || 'loading' };
      continue;
    }
    const res = addToRoute(d.get(`relation/${r.id}`), { platform: v.platform, stop: answer === 'none' ? null : v.stop }, v.getWay, v.nodes, { visit: s.visit[r.id] });
    const after = res.after ? d.get(`${res.after.type}/${res.after.ref}`)?.tags?.name || `${res.after.type}/${res.after.ref}` : null;
    const roadsBad = (res.check ?? []).includes('roads have a gap or are out of order');
    results[r.id] = {
      status: 'ready',
      ok: res.ok,
      why: res.why ?? null,
      visits: res.visits ?? null,
      after,
      check: res.check ?? [],
      roadsBad,
      needSure: !!(res.ok && (res.check.length || s.visit[r.id] != null)),
    };
  }
  const chosen = list.filter((r) => s.ticks.includes(r.id) && r.has !== 'complete');
  const blockers = chosen.filter((r) => {
    const x = results[r.id];
    return !x || x.status !== 'ready' || !x.ok || (x.needSure && !s.sure.includes(r.id));
  });
  const stopReady = answer != null;
  const areaReady = areaPlan?.action !== 'ask-area' || (s.area != null && (s.area !== 'create' || areaPlan.orCreate));
  const changes = !s.key || chosen.length > 0 || (answer && answer !== 'none' && (answer === 'create' || areaPlan?.action !== 'none'));
  return {
    ...s,
    platform: v.platform,
    stop: v.stop,
    search: search.status,
    options,
    fix: fix.ok ? { action: fix.action, warn: fix.warn } : { why: fix.why },
    roads: shortList(roads, road),
    road,
    proposed,
    answer,
    areaPlan,
    routes: list,
    groups: routeGroups(list),
    results,
    chosen: chosen.length,
    canApply: !!changes && stopReady && areaReady && !blockers.length,
    similar: s.similar ?? [],
    preview: s.key ? null : { lat: base.lat, lon: base.lon },
    stopPreview: answer === 'create' && fix.ok ? { lat: v.stop.lat, lon: v.stop.lon } : null,
  };
});
/** The stop_area step for a platform and its stop position. The one already in an area is the anchor; the platform when neither
 *  is. Returns { step, member, role }: member and role are what applyArea() adds. */
function pairArea({ platform, platformKey, stop, stopKey }, { areas, platforms }) {
  const inArea = (k) => areas.some((a) => a.members.some((m) => `${m.type}/${m.ref}` === k));
  if (!inArea(platformKey) && stopKey !== 'new' && inArea(stopKey))
    return { step: areaStep(stop, platformKey, 'platform', areas, platforms), member: platformKey, role: 'platform' };
  return { step: areaStep(platform, stopKey, 'stop', areas, platforms), member: stopKey, role: 'stop' };
}
function newStopTags(name) {
  const n = String(name ?? '').trim().slice(0, 255);
  return n ? { ...NEW_STOP_TAGS, name: n } : { ...NEW_STOP_TAGS };
}
const patchStop = (x) => (stopRoutes.value = Object.freeze({ ...stopRoutes.value, ...x }));
/** Load once around the stop (boxAround, 200 m each side: roads and every route on them), then the neighbour roads that tell
 *  each route's direction here (roadsToLoad, one call), with their missing nodes. GET only. */
async function loadAroundStop(at, key) {
  const d = draftRef.value;
  const mine = ++stopTicket;
  const r = await osm();
  const live = () => draftRef.value === d && mine === stopTicket;
  try {
    const data = await loadBox(r, boxAround(at));
    if (!live()) return;
    d.load(data);
    const get = getterOf(d);
    const p = key ? asPoint(d.get(key), get) : { type: 'node', id: PLANNED.platform, lat: at.lat, lon: at.lon, tags: {} };
    const rels = d.all().filter((e) => e.type === 'relation');
    const need = roadsToLoad(p, rels, (id) => d.get(`way/${id}`), nodeMap(d));
    for (let i = 0; i < need.length; i += CHUNK) {
      const ways = await r.ways(need.slice(i, i + CHUNK));
      if (!live()) return;
      d.load(ways);
      const missing = [...new Set(ways.flatMap((w) => w.nodes))].filter((n) => !d.get(`node/${n}`));
      for (let j = 0; j < missing.length; j += CHUNK) {
        const ns = await r.nodes(missing.slice(j, j + CHUNK));
        if (!live()) return;
        d.load(ns);
      }
    }
    patchStop({ status: 'ready' });
  } catch {
    if (live()) patchStop({ status: 'error' });
  }
}
/** A ticked route is loaded completely, one after another (DEBRIEF 6.6), before addToRoute(). */
function loadFullRoute(id) {
  const d = draftRef.value;
  const mine = stopTicket;
  patchStop({ full: { ...stopRoutes.value.full, [id]: 'loading' } });
  fullQueue = fullQueue
    .then(async () => {
      const elements = await (await osm()).relationFull(id);
      if (draftRef.value !== d || mine !== stopTicket) return;
      d.load(elements);
      patchStop({ full: { ...stopRoutes.value.full, [id]: 'ready' } });
    })
    .catch(() => {
      if (draftRef.value === d && mine === stopTicket && stopRoutes.value) patchStop({ full: { ...stopRoutes.value.full, [id]: 'error' } });
    });
  return fullQueue;
}

export const state = {
  mode,
  routeKey: readonly(routeKey),
  source: readonly(source),
  opening: readonly(opening),
  selected,
  hovered,
  readOnly: fromDraft((d) => d.readOnly),
  editable,
  hasChanges: fromDraft((d) => d.hasChanges()),
  route,
  routeWays,
  repair,
  roads: readonly(roads),
  tapChoice: readonly(tapChoice),
  ordering: readonly(ordering),
  focus: readonly(focus),
  focusedGap: readonly(focusedGap),
  isTrain,
  buttons,
  picks,
  chooseAgain,
  station: readonly(station),
  stationOpts,
  addingStop: readonly(addingStop),
  stationsFile: readonly(stationsFile),
  areaLoad: readonly(areaLoad),
  along: readonly(along),
  isBus,
  busButtons,
  visits,
  pairs,
  busStop: readonly(busStop),
  busOpen,
  busIssues,
  /** Loaded roads the route could use and does not use yet. */
  candidates,
  splitMode: readonly(splitMode),
  splitting: readonly(splitting),
  splitNote: readonly(splitNote),
  splitDots,
  splitArea: readonly(splitArea),
  familyLoad: readonly(familyLoad),
  family,
  networksNearby,
  zoom: readonly(zoom),
  dirSplit: readonly(dirSplit),
  dirView: null, // set below
  dirNote: readonly(dirNote),
  // Facilities mode
  placeEditable,
  placeList,
  place: readonly(place),
  placeOpen,
  partOpen,
  adding: addingView,
  placeLoad: readonly(placeLoad),
  /** One stop, many routes (DEBRIEF 6.6): the "Rute" section, or the new bus stop being placed. */
  stopRoutes: stopRoutesView,
  /** The open review: { status: 'ready', change, summary, problems, checks, chooseAgain } or { status: 'conflict', conflicts }. */
  review: readonly(review),
  /** Which OSM server this build uses: 'dev' (test server) or 'live'. */
  server: SERVER,
  /** False when this page may not log in or upload (a development session on the live server, CLAUDE.md rule 3). */
  canWrite: writeAllowed(SERVER),
  /** False until an OSM app is registered for this server. */
  hasApp: !!clientIdFor(SERVER),
  account: readonly(account),
  upload: readonly(upload),
  keepLogin: computed(() => (account.value, upload.value, keeping())),
  /** Relations whose order should be checked after a split, while they are still changed. */
  splitChecks: fromDraft((d) => [...splitChecks.value.keys()].filter((id) => d.isChanged(`relation/${id}`))),
  /** The route as it would be after the proposed order, for the map only. */
  previewMembers: computed(() => {
    const o = ordering.value;
    if (o?.status !== 'done' || !members.value) return null;
    return writeMembers(members.value, { stops: members.value.stops, wayIds: o.ways });
  }),
  /** Saved drafts from earlier visits to offer, the restore in progress or its result, and whether saving works here. */
  savedDrafts: readonly(savedDrafts),
  restoring: readonly(restoring),
  storeOk: readonly(storeOk),
  canUndo: fromDraft((d) => d.canUndo()),
  canRedo: fromDraft((d) => d.canRedo()),
  undoLabel: fromDraft((d) => d.undoLabel()),
  redoLabel: fromDraft((d) => d.redoLabel()),
  /** getElement(type, id) for core functions; call it inside fromDraft so Vue sees changes. */
  getter: () => getterOf(draftRef.value),
};

// ===== loading roads at open ends =====
const CHUNK = 200; // node ids per request: keeps the address short
async function loadAt(d, nodeId) {
  const r = await osm();
  const ways = await r.waysAtNode(nodeId);
  if (draftRef.value !== d) return;
  d.load(ways);
  const need = [...new Set(ways.flatMap((w) => w.nodes))].filter((n) => !d.get(`node/${n}`));
  for (let i = 0; i < need.length; i += CHUNK) {
    const nodes = await r.nodes(need.slice(i, i + CHUNK));
    if (draftRef.value !== d) return;
    d.load(nodes);
  }
}
function exploreEnds() {
  const d = draftRef.value;
  if (!editable.value) return;
  for (const n of repair.value.ends) {
    if (explored.has(n)) continue;
    explored.add(n);
    roads.value = { ...roads.value, loading: roads.value.loading + 1 };
    loadAt(d, n)
      .catch(() => {
        if (draftRef.value !== d) return;
        explored.delete(n); // can be asked again with retryRoads()
        roads.value = { ...roads.value, failed: roads.value.failed + 1 };
      })
      .finally(() => {
        if (draftRef.value === d) roads.value = { ...roads.value, loading: roads.value.loading - 1 };
      });
  }
}
watch(
  () => repair.value.ends.join(),
  () => {
    focusedGap.value = null; // the list of gaps changed
    exploreEnds();
  },
);

// ===== changing the route: every change is one draft step =====
const nameOf = (way) => way?.tags?.name || (isRail(route.value?.tags) ? `rel ${way.id}` : `jalan ${way.id}`);
function changeRoute(label, next) {
  const d = draftRef.value;
  const r = route.value;
  const keep = new Set(next);
  const removed = [...new Set(routeWays.value)].filter((id) => !keep.has(id)).map((id) => `way/${id}`);
  let stops = members.value.stops;
  // trains, DEBRIEF 5.5 step 6: a picked stop position no longer on the track is cleared with its platform, in the same step
  if (isTrain.value) {
    const off = clearOffTrack(stops, buttons.value, passesFor(d, next), getterOf(d));
    if (off.cleared.length) {
      const left = new Set(off.stops.map((m) => `${m.type}/${m.ref}`));
      removed.push(...stops.filter((m) => !left.has(`${m.type}/${m.ref}`)).map((m) => `${m.type}/${m.ref}`));
      stops = off.stops;
    }
  }
  d.apply(label, (tx) => setRouteMembers(tx, r.id, { stops, wayIds: next, removedByUser: removed }));
}
const stationName = (k) => buttons.value.find((b) => `${b.station.type}/${b.station.id}` === k)?.station.tags?.name || 'stasiun';
async function loadStationsFile() {
  if (stationsFile.value) return;
  stationsFile.value = [];
  try {
    const res = await fetch('/stations.json', { credentials: 'omit' });
    const list = res.ok ? await res.json() : [];
    // only what a button needs; the file is ours but is still checked
    stationsFile.value = Array.isArray(list)
      ? list.filter((s) => ['node', 'way', 'relation'].includes(s?.type) && Number.isSafeInteger(s.id) && Number.isFinite(s.lat) && Number.isFinite(s.lon))
      : [];
  } catch {
    stationsFile.value = [];
  }
}
watch(isTrain, (t) => t && loadStationsFile());
/** The automatic order in a worker (DEBRIEF 3): resolves { ok, ways, ... } or { error }. start, end: node ids. */
function orderInWorker(ids, start, end, d = draftRef.value) {
  const ways = [];
  const pos = new Map();
  for (const id of new Set(ids)) {
    const w = d.get(`way/${id}`);
    if (!w) return Promise.resolve({ error: 'missing' });
    ways.push([id, { nodes: [...w.nodes], tags: { ...w.tags } }]);
    for (const n of w.nodes) {
      const p = d.get(`node/${n}`);
      if (!p) return Promise.resolve({ error: 'missing' });
      pos.set(n, [p.lat, p.lon]);
    }
  }
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../workers/order.worker.js', import.meta.url), { type: 'module' });
    const done = (value) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(value);
    };
    const timer = setTimeout(() => done({ error: 'timeout' }), 30000);
    worker.onmessage = ({ data }) => done(data);
    worker.onerror = (e) => done({ error: String(e.message || 'worker') });
    worker.postMessage({ ids, ways, pos: [...pos], start, end, rail: isRail(route.value?.tags) });
  });
}

// ===== split directions (DEBRIEF 5.8) =====
const mk = (m) => `${m.type}/${m.ref}`;
const nodeGetter = (d) => ({ get: (id) => d.get(`node/${id}`) });
function dirPatch(x) {
  dirSplit.value = Object.freeze({ ...dirSplit.value, ...x });
}
/** The road end of these roads nearest to a point: where a direction starts or ends, for the order. */
function nearestEnd(ids, p, d) {
  let best = { n: null, m: Infinity };
  for (const id of new Set(ids)) {
    const w = d.get(`way/${id}`);
    for (const n of [w.nodes[0], w.nodes.at(-1)]) {
      const q = d.get(`node/${n}`);
      const m = hav([q.lat, q.lon], [p.lat, p.lon]);
      if (m < best.m) best = { n, m };
    }
  }
  return best.n;
}
function replan() {
  const d = draftRef.value;
  const s = dirSplit.value;
  const p = planSplit(route.value, s.ends, (id) => d.get(`way/${id}`), nodeGetter(d));
  if (!p.ok) return dirPatch({ status: 'error', why: p.why, plan: null });
  const side = new Map();
  for (const id of new Set(p.read.ways.map((m) => m.ref))) {
    const o = p.out.wayIds.includes(id);
    const b = p.back.wayIds.includes(id);
    side.set(id, o && b ? 'both' : o ? 'out' : b ? 'back' : 'none');
  }
  // names: the relation's own from/to, else the first and last stop of the outward direction
  const nameAt = (m) => (m ? d.get(mk(m))?.tags?.name || '' : '');
  const t = route.value.tags || {};
  const same = !!t.from && t.from.trim().toLowerCase() === (t.to || '').trim().toLowerCase();
  const names = {
    from: s.names.from || t.from || nameAt(p.out.stops[0]),
    // from = to: the far end is often in the name, "… Terminal Palur → Stasiun Purwosari"
    to: s.names.to || (same ? /→\s*([^→]+)$/.exec(t.name || '')?.[1].trim() : t.to) || nameAt(p.out.stops.at(-1)),
  };
  dirPatch({
    status: 'ready',
    why: null,
    plan: Object.freeze(p),
    side,
    open: new Set(p.unused),
    // every stop and unusual member: where planSplit put it, or null where it asked
    place: new Map([
      ...p.out.stops.map((m) => [mk(m), 'out']),
      ...p.back.stops.map((m) => [mk(m), p.out.stops.some((x) => mk(x) === mk(m)) ? 'both' : 'back']),
      ...p.ask.map((x) => [mk(x.member), null]),
    ]),
    asked: new Set(p.ask.map((x) => mk(x.member))),
    ways: { out: p.out.wayIds, back: p.back.wayIds },
    ordering: { out: false, back: false },
    names,
  });
}
async function reorderDirection(dir) {
  const s = dirSplit.value;
  const d = draftRef.value;
  const ids = s.ways[dir];
  if (!ids.length) return;
  const [from, to] = dir === 'out' ? [s.ends.a, s.ends.b] : [s.ends.b, s.ends.a];
  dirPatch({ ordering: { ...s.ordering, [dir]: true } });
  const r = await orderInWorker(ids, nearestEnd(ids, from, d), nearestEnd(ids, to, d), d);
  const now = dirSplit.value;
  if (!now || draftRef.value !== d || now.ways[dir] !== ids) return; // changed again meanwhile: that order runs later
  dirPatch({ ordering: { ...now.ordering, [dir]: false }, ...(r.ways ? { ways: { ...now.ways, [dir]: r.ways } } : {}) });
}
const dirView = fromDraft((d) => {
  const s = dirSplit.value;
  if (s?.status !== 'ready') return null;
  const get = (id) => d.get(`way/${id}`);
  const p = s.plan;
  const read = p.read;
  const all = [...read.stops, ...read.others.map((o) => o.member)];
  const wanted = (dir) => all.filter((m) => [dir, 'both'].includes(s.place.get(mk(m))));
  const view = {};
  for (const dir of ['out', 'back']) {
    const ids = s.ways[dir];
    const along = stopsAlong(wanted(dir), ids, get, nodeGetter(d));
    const g = ids.length ? gapsOf(ids, get, (id) => d.get(`node/${id}`)).gaps : [];
    view[dir] = {
      wayIds: ids,
      stops: along.stops,
      off: along.off.map(mk),
      gaps: g.map((x) => x.metres),
      members: writeMembers({ ways: read.ways, others: [] }, { stops: along.stops.filter((m) => /^(stop|platform)/.test(m.role)), wayIds: ids }),
    };
  }
  const name = (k) => d.get(k)?.tags?.name || d.get(k)?.tags?.ref || k;
  const ask = p.ask.map((x) => ({ key: mk(x.member), role: x.member.role, why: x.why, name: name(mk(x.member)), place: s.place.get(mk(x.member)) }));
  // the shown direction's stops in driving order, for checking; members asked about and not placed are listed in `ask`
  view.list = view[s.show].stops.map((m) => ({ key: mk(m), role: m.role, name: name(mk(m)), place: s.place.get(mk(m)), off: view[s.show].off.includes(mk(m)) }));
  view.removed = all.filter((m) => s.place.get(mk(m)) === 'none').map((m) => ({ key: mk(m), role: m.role, name: name(mk(m)), place: 'none' }));
  const splits = [...new Map([...p.out.splits, ...p.back.splits].filter((x) => s.side.get(x.way) !== 'none').map((x) => [`${x.way}/${x.node}`, x])).values()];
  const pending = s.open.size + ask.filter((x) => !x.place).length + (s.names.from.trim() && s.names.to.trim() ? 0 : 1);
  return {
    ...view,
    ask,
    open: [...s.open].map((id) => ({ id, name: name(`way/${id}`) })),
    splits: splits.map((x) => ({ ...x, name: name(`way/${x.way}`) })),
    pending,
    ordering: s.ordering.out || s.ordering.back,
    none: [...s.side].filter(([id, v]) => v === 'none' && !s.open.has(id)).length,
  };
});
state.dirView = dirView;
// undo and redo of "Pisahkan": show a relation that is a route
watch(rev, () => {
  const h = dirHome;
  const d = draftRef.value;
  if (!h) return;
  if (routeKey.value !== h.old && !d.get(routeKey.value)) routeKey.value = h.old;
  else if (routeKey.value === h.old && d.get(h.old)?.tags?.type === 'route_master' && d.get(h.routes[0])) routeKey.value = h.routes[0];
}, { flush: 'sync' }); // at once: the screen must never ask for a relation that undo took away

function mustEdit() {
  if (!editable.value) throw new DraftError('read-only', 'this route cannot be edited');
  if (review.value) throw new DraftError('locked', 'close the review first');
}
/** Facilities mode needs no open route: only a draft that may be edited, and nothing locked. */
function mustEditPlace() {
  if (draftRef.value.readOnly) throw new DraftError('read-only', 'this draft cannot be edited');
  if (review.value) throw new DraftError('locked', 'close the review first');
  if (dirSplit.value) throw new DraftError('locked', 'finish splitting directions first');
}
const placeName = (k) => {
  const t = draftRef.value.get(k)?.tags || {};
  return t.name || t.ref || pointType(t)?.label || k;
};
watch(mode, (m) => m === 'facilities' && loadStationsFile());
/** Shows an upload result. On OSM now: empty the draft, keep a copy if OSM stored something else, open the route again. */
async function finishUpload(o, r, ids) {
  const d = draftRef.value;
  if (o.status !== 'unknown' && pending) {
    pending = null; // the result is known now: a stored draft may be uploaded again
    autosave();
  }
  if (o.status === 'conflict') {
    // someone else changed an element since it was loaded: fetch the newer versions, the draft marks them as conflicts
    try {
      const c = await full();
      const ask = toRecheck(r.change);
      d.load([...(await c.nodes(ask.node)), ...(await c.ways(ask.way)), ...(await c.relations(ask.relation))]);
    } catch {
      // the conflict screen then lists nothing new; the user can still go back and reload
    }
    if (!d.conflicts().length) {
      // refused, but nothing newer was found (for example 412: a point is still used elsewhere): stay on the review, show why
      upload.value = { status: 'failed', kind: 'conflict', message: o.message };
      return;
    }
    review.value = null;
    upload.value = { ...o, conflicts: d.conflicts().map((x) => x.key) };
    actions.openReview();
    return;
  }
  if (!o.clear) {
    upload.value = o.status === 'unknown' ? { ...o, since: Date.now() } : o;
    return;
  }
  const copy = o.status === 'different' ? JSON.stringify(d.save()) : null;
  const k = routeKey.value;
  let id = Number(k?.split('/')[1]);
  if (id < 0) id = ids?.get(k) ?? Number(dirHome?.old?.split('/')[1]);
  review.value = null;
  ticket++;
  routeKey.value = null;
  source.value = null;
  use(createDraft());
  selected.value = null;
  upload.value = { ...o, ...(copy && { copy }) };
  if (id > 0) await actions.openRoute(id);
}

// Startup: a login kept from an earlier visit is checked; an expired one is revoked (SECURITY.md 3, token storage 4).
if (storage?.getItem('__osmAuth') && loginInfo().server === SERVER && writeAllowed(SERVER)) {
  full()
    .then(async (c) => {
      if (!keeping()) {
        await c.logout();
        storage.removeItem(LOGIN_KEY);
        return;
      }
      const check = async () => {
        if (account.value.status !== 'out') return;
        try {
          account.value = { status: 'in', ...(await c.me()) };
        } catch (e) {
          if (e?.kind === 'login') {
            await c.logout();
            storage.removeItem(LOGIN_KEY);
          } // offline at the start: the kept login stays and is checked again when the connection is back
          else globalThis.addEventListener?.('online', check, { once: true });
        }
      };
      await check();
    })
    .catch(() => {});
}

const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
};

export const actions = {
  undo: () => !review.value && !dirSplit.value && draftRef.value.undo(),
  redo: () => !review.value && !dirSplit.value && draftRef.value.redo(),
  select: (key) => (selected.value = key),

  /**
   * A tap on a road in Routes mode (DEBRIEF 5.1). Adds or removes it at once, or asks (tapChoice) when the route allows
   * using it again or it is used twice. Returns what happened: 'added', 'removed', 'ask', or 'ignored'.
   */
  tapRoad(key) {
    if (!editable.value || !/^way\/\d+$/.test(key ?? '')) return 'ignored';
    const d = draftRef.value;
    const way = d.get(key);
    if (!way) return 'ignored';
    const ids = routeWays.value;
    const inRoute = ids.includes(way.id);
    if (!inRoute && !usableWay(way.tags, route.value.tags)) return 'ignored';
    const getWay = (id) => d.get(`way/${id}`);
    const answer = tapRoad(way, ids, getWay, { rail: isRail(route.value.tags) });
    tapChoice.value = null;
    if (answer.action === 'add') {
      changeRoute(`Tambah ${nameOf(way)}`, changeWays(ids, { insert: placeNewRoad(ids, way, getWay), id: way.id }));
      return 'added';
    }
    if (answer.action === 'remove') {
      changeRoute(`Hapus ${nameOf(way)}`, changeWays(ids, { remove: answer.passes[0] }));
      return 'removed';
    }
    tapChoice.value = { key, name: nameOf(way), ...answer };
    return 'ask';
  },
  /** The answer to tapChoice: { useAgain: index into useAgain } or { remove: pass index }. One step. */
  answerTap(answer) {
    const c = tapChoice.value;
    if (!c) return;
    mustEdit();
    const way = draftRef.value.get(c.key);
    const ids = routeWays.value;
    tapChoice.value = null;
    if ('useAgain' in answer) {
      const u = c.useAgain[answer.useAgain];
      changeRoute(`Pakai lagi ${c.name}`, changeWays(ids, { insert: u.insert, id: way.id }));
    } else if (c.passes.includes(answer.remove)) {
      changeRoute(`Hapus ${c.name}`, changeWays(ids, { remove: answer.remove }));
    }
  },
  cancelTap: () => (tapChoice.value = null),
  /** Show gap n on the map. */
  focusGap(n) {
    const g = repair.value.gaps[n];
    const get = state.getter();
    const pts = [get('node', g?.from), get('node', g?.to)].filter(Boolean);
    if (!pts.length) return;
    const xs = pts.map((p) => p.lon);
    const ys = pts.map((p) => p.lat);
    focus.value = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    focusedGap.value = { from: g.from, to: g.to, metres: g.metres };
  },
  /** Ask again at the ends whose roads failed to load. */
  retryRoads() {
    roads.value = { ...roads.value, failed: 0 };
    exploreEnds();
  },

  // ===== automatic order (DEBRIEF 5.2): the user confirms start and end, sees the result, then applies it =====
  startOrder() {
    mustEdit();
    const d = draftRef.value;
    const get = getterOf(d);
    const stops = members.value.stops
      .map((m) => ({ name: get(m.type, m.ref)?.tags?.name || '', at: m.type === 'node' ? get('node', m.ref) : null }))
      .filter((s) => s.at)
      .map((s) => ({ name: s.name, lat: s.at.lat, lon: s.at.lon }));
    const { choices, start, end } = endChoices(routeWays.value, (id) => get('way', id), (id) => get('node', id), stops);
    ordering.value = { status: 'choose', choices, start, end };
  },
  runOrder({ start, end }) {
    mustEdit();
    const d = draftRef.value;
    const before = repair.value.pieces;
    ordering.value = { status: 'running' };
    orderInWorker(routeWays.value, start, end, d).then((data) => {
      if (draftRef.value !== d || ordering.value?.status !== 'running') return;
      ordering.value = data.error ? { status: 'error', message: data.error } : { status: 'done', ...data, before };
    });
  },

  applyOrder() {
    const o = ordering.value;
    if (o?.status !== 'done') return;
    mustEdit();
    ordering.value = null;
    changeRoute('Urutkan jalan', o.ways);
  },
  cancelOrder: () => (ordering.value = null),

  // ===== trains (DEBRIEF 5.5): the user picks stop position and platform; nothing is paired automatically =====
  /** 3. Tap a station button: load a small area around it live, then show what it offers. */
  async openStation(key) {
    const b = buttons.value.find((x) => `${x.station.type}/${x.station.id}` === key);
    if (!b) return;
    const d = draftRef.value;
    const current = picks.value.picks.get(key);
    const k = (m) => (m ? `${m.type}/${m.ref}` : null);
    station.value = { key, status: 'loading', choice: { stop: k(current?.stop), platform: k(current?.platform) }, note: '' };
    addingStop.value = null;
    focus.value = [b.station.lon - 0.003, b.station.lat - 0.003, b.station.lon + 0.003, b.station.lat + 0.003];
    const r = STATION.stationRadius / 111320;
    const x = r / Math.cos((b.station.lat * Math.PI) / 180);
    try {
      const data = await (await osm()).area({ west: b.station.lon - x, south: b.station.lat - r, east: b.station.lon + x, north: b.station.lat + r });
      if (draftRef.value !== d || station.value?.key !== key) return;
      d.load(data);
      station.value = { ...station.value, status: 'ready' };
    } catch {
      if (station.value?.key === key) station.value = { ...station.value, status: 'error' };
    }
  },
  closeStation() {
    station.value = null;
    addingStop.value = null;
  },
  /** 4. Choose (or unchoose) a stop position or platform in the open station. Nothing is written until saveStation(). */
  choose(kind, key) {
    const s = station.value;
    if (!s || !['stop', 'platform'].includes(kind)) return;
    station.value = { ...s, choice: { ...s.choice, [kind]: s.choice[kind] === key ? null : key }, note: '' };
  },
  /** Save the choice at the open station: one step. */
  saveStation() {
    mustEdit();
    const s = station.value;
    if (!s) return;
    const d = draftRef.value;
    const get = getterOf(d);
    const old = picks.value.picks.get(s.key);
    const ref = (k) => (k ? { type: k.split('/')[0], ref: Number(k.split('/')[1]) } : null);
    const next = placePick(
      members.value.stops,
      old ? [old.stop, old.platform, ...old.extra].filter(Boolean) : [],
      { stop: ref(s.choice.stop), platform: ref(s.choice.platform) },
      passesFor(d, routeWays.value),
      get,
    );
    const left = new Set(next.map((m) => `${m.type}/${m.ref}`));
    const removed = members.value.stops.map((m) => `${m.type}/${m.ref}`).filter((k) => !left.has(k));
    d.apply(`Pilih stasiun: ${stationName(s.key)}`, (tx) =>
      setRouteMembers(tx, route.value.id, { stops: next, wayIds: routeWays.value, removedByUser: removed }),
    );
    station.value = null;
  },
  /** 5. The next tap on the route's track places a new stop position for the open station. */
  startAddStop() {
    mustEdit();
    if (station.value?.status === 'ready') addingStop.value = station.value.key;
  },
  cancelAddStop: () => (addingStop.value = null),
  /** The tap for startAddStop(). force: create even though a stop position already exists on that track. Returns what happened. */
  placeStopAt(tap, { force = false } = {}) {
    mustEdit();
    const s = station.value;
    if (!s || addingStop.value !== s.key || !tap) return 'ignored';
    const d = draftRef.value;
    const b = buttons.value.find((x) => `${x.station.type}/${x.station.id}` === s.key);
    const ways = d.all().filter((e) => e.type === 'way');
    const r = newStopPosition(tap, b.station, passesFor(d, routeWays.value), nodeMap(d), useCountOf(ways));
    if (!r.ok) {
      station.value = { ...s, note: r.why === 'tap closer to the track' ? 'far' : 'switch' };
      return 'refused';
    }
    if (r.existing.length && !force) {
      station.value = { ...s, note: 'existing', pending: { lat: tap.lat, lon: tap.lon }, existing: r.existing };
      return 'existing';
    }
    const old = picks.value.picks.get(s.key);
    const platform = s.choice.platform ? { type: s.choice.platform.split('/')[0], ref: Number(s.choice.platform.split('/')[1]) } : null;
    const stops = members.value.stops;
    const before = route.value;
    let added = null;
    d.apply(`Tambah titik henti: ${stationName(s.key)}`, (tx) => {
      added = insertNode(tx, { lat: r.lat, lon: r.lon, tags: r.tags, way: r.way, index: r.index });
      const id = Number(added.split('/')[1]);
      const look = (t, i) => tx.get(`${t}/${i}`);
      const next = placePick(
        stops,
        old ? [old.stop, old.platform, ...old.extra].filter(Boolean) : [],
        { stop: { type: 'node', ref: id }, platform },
        passesFor({ get: (k) => tx.get(k) }, routeWays.value),
        look,
      );
      const left = new Set(next.map((m) => `${m.type}/${m.ref}`));
      const removed = stops.map((m) => `${m.type}/${m.ref}`).filter((k) => !left.has(k));
      setRouteMembers(tx, before.id, { stops: next, wayIds: routeWays.value, removedByUser: removed });
    });
    addingStop.value = null;
    station.value = null;
    return 'added';
  },
  /** "Muat stasiun / halte di area ini": stations missing from the weekly file, or bus stops near the route, loaded live
   *  for the visible map. Refused when the view is too large (a small /map call only). */
  async loadAreaHere() {
    const v = view.value;
    if (!v) return;
    if ((v[2] - v[0]) * (v[3] - v[1]) > 0.01) return (areaLoad.value = 'too-big');
    const d = draftRef.value;
    areaLoad.value = 'loading';
    try {
      const data = await (await osm()).area({ west: v[0], south: v[1], east: v[2], north: v[3] });
      if (draftRef.value !== d) return;
      d.load(data);
      areaLoad.value = 'done';
      // stops inside the loaded view now have their stop_area data
      const inside = (p) => p.lon >= v[0] && p.lon <= v[2] && p.lat >= v[1] && p.lat <= v[3];
      checked.value = new Set([...checked.value, ...busData.value.platforms.filter(inside).map((p) => `${p.type}/${p.id}`)]);
    } catch {
      areaLoad.value = 'error';
    }
  },
  /** Count the boxes for "Muat semua halte di sepanjang rute" and ask first. Reading only. */
  askAlong() {
    if (!isBus.value || source.value !== 'osm' || ['loading', 'overpass', 'fetching'].includes(along.value?.status)) return;
    if (SERVER === 'live') return void overpassAlong();
    actions.askAlongApi();
  },
  /** The OSM API way: count its boxes and ask first (also from the fallback dialog). */
  askAlongApi() {
    if (!isBus.value || source.value !== 'osm' || along.value?.status === 'loading') return;
    const todo = alongPlan().boxes;
    along.value = !todo.length ? { status: 'done', found: 0, all: true } : todo.length > ALONG.maxBoxes ? { status: 'too-long', count: todo.length } : { status: 'ask', count: todo.length };
  },
  /** Load the boxes one at a time. Stops at the first refused or failed request; what was loaded stays, and asking again
   *  goes on with the rest. */
  async loadAlong() {
    if (!isBus.value || source.value !== 'osm' || along.value?.status === 'loading') return;
    const d = draftRef.value;
    const { boxes: todo, ways } = alongPlan();
    if (!todo.length || todo.length > ALONG.maxBoxes) return;
    const t = ++alongTicket;
    const pk = (p) => `${p.type}/${p.id}`;
    const before = shownNear();
    let buffer = [];
    const flush = () => {
      if (!buffer.length) return;
      d.load(buffer);
      // these platforms came with their stop_areas, as after "Muat halte di area ini"
      checked.value = new Set([...checked.value, ...buffer.filter((e) => e.type !== 'relation' && isBusPlatform(e.tags)).map(pk)]);
      buffer = [];
    };
    const found = () => [...shownNear()].filter((k) => !before.has(k)).length;
    along.value = { status: 'loading', done: 0, total: todo.length };
    let r;
    try {
      r = await osm();
    } catch {
      if (t === alongTicket) along.value = { status: 'stopped', kind: 'network', done: 0, total: todo.length };
      return;
    }
    for (let i = 0; i < todo.length; i++) {
      let data;
      try {
        data = await loadBox(r, todo[i].box);
      } catch (e) {
        if (t !== alongTicket || draftRef.value !== d) return void (draftRef.value === d && flush());
        flush();
        along.value = { status: 'stopped', kind: e?.kind || 'error', done: i, total: todo.length };
        return;
      }
      if (draftRef.value !== d) return;
      buffer.push(...keepStops(data));
      alongBoxesDone.add(todo[i].key);
      if (t !== alongTicket) return flush(); // cancelled: keep what came
      if (i % 10 === 9) flush();
      along.value = { status: 'loading', done: i + 1, total: todo.length };
    }
    flush();
    for (const w of ways) alongWays.add(w);
    along.value = { status: 'done', found: found() };
  },
  cancelAlong() {
    const a = along.value;
    alongTicket++;
    alongAbort?.abort();
    along.value = a?.status === 'loading' ? { status: 'cancelled', done: a.done, total: a.total } : null;
  },
  setView: (b, z) => {
    view.value = b;
    if (Number.isFinite(z)) zoom.value = z;
  },

  // ===== Details tab (DEBRIEF 5.7): every saved field is one step =====
  /** Load the route_masters holding this route and the other routes in them (GET only). */
  async loadFamily() {
    const d = draftRef.value;
    const r = route.value;
    if (!r || source.value !== 'osm' || r.id < 0 || familyLoad.value?.status === 'loading' || familyLoad.value?.status === 'ready') return;
    familyLoad.value = { status: 'loading', masters: [] };
    try {
      const o = await osm();
      const parents = await o.relationsOf('relation', r.id);
      if (draftRef.value !== d) return;
      d.load(parents);
      const f = familyOf(r.id, parents, (id) => d.get(`relation/${id}`));
      for (let i = 0; i < f.missing.length; i += CHUNK) {
        const rels = await o.relations(f.missing.slice(i, i + CHUNK));
        if (draftRef.value !== d) return;
        d.load(rels);
      }
      familyLoad.value = { status: 'ready', masters: f.masters.map((m) => m.id) };
    } catch {
      if (draftRef.value === d) familyLoad.value = { status: 'error', masters: [] };
    }
  },
  /** Change tags of the route: { key: value }, '' removes. also: ids of route_masters or other directions that get the
   *  shared tags of the same change (SHARED_KEYS) in the same step. Returns 'saved', 'same' or { error, key }. */
  setRouteTags(changes, { also = [] } = {}) {
    mustEdit();
    const r = route.value;
    const next = editTags(r.tags, changes);
    if (next.error) return next;
    const shared = Object.fromEntries(Object.entries(changes).filter(([k]) => SHARED_KEYS.includes(k)));
    const others = Object.keys(shared).length ? also : [];
    const touched = others.map((id) => draftRef.value.get(`relation/${id}`)).filter((x) => x && editTags(x.tags, shared).changed);
    if (!next.changed && !touched.length) return 'same';
    const keys = Object.keys(changes).join(', ');
    draftRef.value.apply(`Ubah ${keys}`, (tx) => {
      if (next.changed) tx.set({ ...tx.get(`relation/${r.id}`), tags: next.tags });
      for (const x of touched) {
        const now = tx.get(`relation/${x.id}`);
        tx.set({ ...now, tags: editTags(now.tags, shared).tags });
      }
    });
    return 'saved';
  },
  /** Choose a network (a suggestion from the index, or typed): its linked tags too (applyNetwork). One step. */
  setNetwork(choice, { also = [] } = {}) {
    mustEdit();
    const name = String(choice?.tags?.network ?? '').trim();
    if (!name) return actions.setRouteTags({ network: '' }, { also });
    if ([...name].length > 255) return { error: 'long', key: 'network' };
    const r = route.value;
    const d = draftRef.value;
    const targets = [r.id, ...also].map((id) => d.get(`relation/${id}`)).filter(Boolean);
    const fresh = targets.filter((x) => JSON.stringify(applyNetwork(x.tags, choice)) !== JSON.stringify(x.tags));
    if (!fresh.length) return 'same';
    d.apply('Ubah network', (tx) => {
      for (const x of fresh) {
        const now = tx.get(`relation/${x.id}`);
        tx.set({ ...now, tags: applyNetwork(now.tags, choice) });
      }
    });
    return 'saved';
  },
  /** "Jenis layanan" for trains (index into SERVICE_TYPES.train, or null to remove). One step. */
  setService(index) {
    mustEdit();
    const r = route.value;
    const { tags, blocked } = setServiceType(r.tags, 'train', index);
    if (blocked) return { error: 'blocked', key: blocked };
    if (JSON.stringify(tags) === JSON.stringify(r.tags)) return 'same';
    draftRef.value.apply('Ubah jenis layanan', (tx) => tx.set({ ...tx.get(`relation/${r.id}`), tags }));
    return 'saved';
  },

  // ===== split mode (DEBRIEF 5.3): tapping a dot splits the road; tapping a road does nothing =====
  toggleSplit() {
    mustEdit();
    splitMode.value = !splitMode.value;
    splitting.value = null;
    splitNote.value = null;
    station.value = null;
    busStop.value = null;
    addingStop.value = null;
    tapChoice.value = null;
  },
  cancelSplit: () => (splitting.value = null),
  /** A tap on a dot. Returns 'ask' (several roads meet there), 'loop' (first point of a roundabout), 'split' or 'ignored'. */
  async tapSplit(nodeId) {
    if (!splitMode.value || !editable.value) return 'ignored';
    const d = draftRef.value;
    const getWay = (id) => d.get(`way/${id}`);
    const p = splitDots.value.find((x) => x.node === nodeId);
    const s = splitting.value;
    if (s?.status === 'loading') return 'ignored';
    // second point of a roundabout
    if (s?.status === 'loop') {
      if (nodeId === s.first) return ((splitting.value = null), 'ignored');
      if (getWay(s.way)?.nodes.includes(nodeId)) return actions.splitAt(s.way, [s.first, nodeId]);
    }
    if (!p) return 'ignored';
    const ways = waysAt(p, getWay);
    if (ways.length > 1) {
      splitting.value = { status: 'ask', node: nodeId, ways };
      return 'ask';
    }
    if (!ways.length) return 'ignored';
    return actions.chooseSplitWay(ways[0], nodeId);
  },
  /** Which road to split at a point where several meet. */
  async chooseSplitWay(wayId, nodeId) {
    const w = draftRef.value.get(`way/${wayId}`);
    if (!w?.nodes.includes(nodeId)) return 'ignored';
    if (isLoop(w)) {
      splitting.value = { status: 'loop', way: wayId, first: nodeId };
      return 'loop';
    }
    return actions.splitAt(wayId, [nodeId]);
  },
  /** Load every relation that uses the road (and the neighbouring roads they need), then split: ONE step. */
  async splitAt(wayId, nodeIds) {
    mustEdit();
    const d = draftRef.value;
    const way = d.get(`way/${wayId}`);
    if (!way) return 'ignored';
    splitting.value = { status: 'loading', node: nodeIds.at(-1) };
    try {
      const r = await osm();
      let fromOsm = [];
      if (wayId > 0) {
        fromOsm = await r.relationsOf('way', wayId);
        if (draftRef.value !== d) return 'ignored';
        d.load(fromOsm);
      }
      const draftRels = d.all().filter((e) => e.type === 'relation');
      const rels = relationsUsing(wayId, fromOsm, draftRels, (id) => d.get(`relation/${id}`));
      const need = neighbourWays(rels, wayId).filter((id) => id > 0 && !d.get(`way/${id}`));
      for (let i = 0; i < need.length; i += CHUNK) {
        const ways = await r.ways(need.slice(i, i + CHUNK));
        if (draftRef.value !== d) return 'ignored';
        d.load(ways);
      }
    } catch (e) {
      if (draftRef.value === d) splitting.value = { status: 'error', why: 'load' };
      return 'error';
    }
    // the draft may have changed while loading: read everything again
    const now = d.get(`way/${wayId}`);
    if (!now || !nodeIds.every((n) => now.nodes.includes(n))) return ((splitting.value = { status: 'error', why: 'changed' }), 'error');
    const rels = relationsUsing(wayId, [], d.all().filter((e) => e.type === 'relation'), (id) => d.get(`relation/${id}`));
    const name = now.tags?.name || `jalan ${wayId}`;
    let result = null;
    try {
      d.apply(`Potong ${name}`, (tx) => {
        result = runSplit(now, nodeIds, rels, (id) => tx.get(`way/${id}`), (id) => tx.get(`node/${id}`), tx.newId);
        applySplit(tx, result);
      });
    } catch (e) {
      splitting.value = { status: 'error', why: result?.why || e.message };
      return 'error';
    }
    splitting.value = null;
    const sum = splitSummary(result, route.value.id);
    splitNote.value = { name, ...sum };
    if (sum.unsure.length) splitChecks.value = new Map([...splitChecks.value, ...sum.unsure.map((id) => [id, true])]);
    return 'split';
  },

  // ===== buses (DEBRIEF 5.4, 5.6): one platform or stop position at a time; every save is one draft step =====
  /** Open a bus platform or a stop position: load a small area around it live (stop areas, stop positions nearby). */
  async openBusStop(key) {
    const d = draftRef.value;
    const e = asPoint(d.get(key ?? ''), getterOf(d));
    if (!e || !isBus.value) return;
    const kind = isBusPlatform(e.tags) ? 'platform' : 'stop';
    const v = visitOf(key);
    station.value = null;
    busStop.value = { key, kind, status: 'loading', choice: kind === 'platform' ? mkey(v?.stop) : mkey(v?.platform), preview: null, areaChoice: null, note: '' };
    focus.value = [e.lon - 0.0015, e.lat - 0.0015, e.lon + 0.0015, e.lat + 0.0015];
    const r = (PAIRING.nameRadius + 50) / 111320;
    const x = r / Math.cos((e.lat * Math.PI) / 180);
    try {
      const data = await (await osm()).area({ west: e.lon - x, south: e.lat - r, east: e.lon + x, north: e.lat + r });
      if (draftRef.value !== d || busStop.value?.key !== key) return;
      d.load(data);
      checked.value = new Set([...checked.value, key]);
      const s = busStop.value;
      // nothing on the route yet for this platform: preselect the nearest pairing on the left (DEBRIEF 5.4)
      busStop.value = { ...s, status: 'ready' };
      if (kind === 'platform' && !s.choice) busStop.value = { ...busStop.value, choice: busOpen.value?.preselect ?? null };
    } catch {
      if (busStop.value?.key === key) busStop.value = { ...busStop.value, status: 'error' };
    }
  },
  closeBusStop: () => (busStop.value = null),
  /** Choose (or unchoose) the stop position of the open platform, or the platform of the open stop position. */
  chooseBus(key) {
    const s = busStop.value;
    const o = busOpen.value;
    if (!s || !o) return;
    const c = s.kind === 'platform' ? o.choices.find((x) => x.key === key && x.onRoute) : o.platforms.find((p) => p.key === key);
    if (!c) return;
    // [Owner] on a bus route one stop position serves one platform: one already used by another halte of this route cannot
    // be chosen (the panel shows who uses it). A platform may have several stop positions, so the other way round is allowed.
    if (s.kind === 'platform' && c.usedBy && s.choice !== key) return;
    busStop.value = { ...s, choice: s.choice === key ? null : key, preview: null, note: '' };
  },
  /** Save the open bus stop into the route (or update its pair): one step. inRoute false removes the visit from the route. */
  saveBusStop({ inRoute = true } = {}) {
    mustEdit();
    const s = busStop.value;
    const o = busOpen.value;
    if (!s || !o) return;
    const d = draftRef.value;
    const old = o.visit ? [o.visit.platform, o.visit.stop].filter(Boolean) : [];
    const pick = !inRoute
      ? { stop: null, platform: null }
      : s.kind === 'platform'
        ? { stop: refOf(s.choice), platform: refOf(s.key) }
        : { stop: refOf(s.key), platform: refOf(s.choice) };
    const next = placePick(members.value.stops, old, pick, passesFor(d, routeWays.value), getterOf(d));
    const left = new Set(next.map(mkey));
    const removed = members.value.stops.map(mkey).filter((k) => !left.has(k));
    const name = d.get(s.key)?.tags?.name || 'tanpa nama';
    d.apply(`${inRoute ? 'Halte' : 'Hapus halte'}: ${name}`, (tx) =>
      setRouteMembers(tx, route.value.id, { stops: next, wayIds: routeWays.value, removedByUser: removed }),
    );
    busStop.value = null;
  },
  /** Show the proposed new stop position (for a platform) or platform (for a stop position) on the map. Nothing is added yet. */
  previewBusNew() {
    mustEdit();
    const s = busStop.value;
    const c = busOpen.value?.create;
    if (!s || !c?.ok) return;
    busStop.value = { ...s, preview: { kind: s.kind === 'platform' ? 'stop' : 'platform', fix: c }, areaChoice: null };
  },
  cancelBusNew: () => busStop.value && (busStop.value = { ...busStop.value, preview: null }),
  /** The route road the new stop position goes on (a way id from busOpen.roads). Clears a shown preview. */
  chooseBusRoad: (way) => busStop.value && (busStop.value = { ...busStop.value, road: way, preview: null, areaChoice: null }),
  /** Choose the stop_area for the new point when there are several (areaStep 'ask-area'); 'create' for a new one. */
  chooseArea: (id) => busStop.value && (busStop.value = { ...busStop.value, areaChoice: id }),
  /** Add the previewed point: the new point, its stop_area and the route's stop list change in ONE step (DEBRIEF 5.6). */
  addBusNew() {
    mustEdit();
    const s = busStop.value;
    const fix = s?.preview?.fix;
    if (!fix) return;
    if (fix.area?.action === 'ask-area' && s.areaChoice == null) return (busStop.value = { ...s, note: 'area' });
    const d = draftRef.value;
    const o = busOpen.value;
    const stops = members.value.stops;
    const old = o?.visit ? [o.visit.platform, o.visit.stop].filter(Boolean) : [];
    const name = d.get(s.key)?.tags?.name || 'tanpa nama';
    const label = s.preview.kind === 'stop' ? `Tambah titik henti: ${name}` : `Tambah platform: ${name}`;
    d.apply(label, (tx) => {
      let k;
      if (fix.action === 'insert-node') k = insertNode(tx, fix);
      else if (fix.action === 'tag-existing-node') k = mergeTags(tx, `node/${fix.node}`, fix.tags);
      else k = addNode(tx, fix);
      applyArea(tx, fix.area, { new: k, area: s.areaChoice ?? undefined, role: s.preview.kind === 'stop' ? 'stop' : 'platform' });
      const look = (t, i) => tx.get(`${t}/${i}`);
      const pick = s.preview.kind === 'stop' ? { stop: refOf(k), platform: refOf(s.key) } : { stop: refOf(s.key), platform: refOf(k) };
      const next = placePick(stops, old, pick, passesFor({ get: (x) => tx.get(x) }, routeWays.value), look);
      const left = new Set(next.map(mkey));
      setRouteMembers(tx, route.value.id, { stops: next, wayIds: routeWays.value, removedByUser: stops.map(mkey).filter((x) => !left.has(x)) });
    });
    busStop.value = null;
  },
  /** Put the open platform and its stop position into one stop_area (findIssues 'pair_without_stop_area'): one step. */
  joinStopArea() {
    mustEdit();
    const f = busOpen.value?.pairFix;
    if (!f?.ok) return;
    const name = draftRef.value.get(busStop.value.key)?.tags?.name || 'tanpa nama';
    draftRef.value.apply(`Satukan stop_area: ${name}`, (tx) => applyArea(tx, f));
  },

  /**
   * Split one relation into two directions (DEBRIEF 5.8). Loads the relations that contain this one first: without them it is
   * unknown whether a route_master exists. Then proposes both directions from the suggested ends. Nothing changes in the draft yet.
   */
  async startDirSplit() {
    mustEdit();
    const d = draftRef.value;
    const r = route.value;
    if (r.id < 0) throw new DraftError('invalid', 'a new relation cannot be split here');
    tapChoice.value = null;
    ordering.value = null;
    station.value = null;
    busStop.value = null;
    splitMode.value = false;
    dirNote.value = null;
    dirSplit.value = Object.freeze({ status: 'loading', names: { from: '', to: '' } });
    try {
      const o = await osm();
      const parents = await o.relationsOf('relation', r.id);
      if (draftRef.value !== d || !dirSplit.value) return;
      d.load(parents);
      const masters = parents.filter((p) => p.tags?.type === 'route_master');
      const others = masters.length === 1 ? masters[0].members.filter((m) => m.type === 'relation' && m.ref !== r.id).map((m) => m.ref) : [];
      if (others.length) d.load(await o.relations(others));
      if (draftRef.value !== d || !dirSplit.value) return;
      const get = (id) => d.get(`way/${id}`);
      const read = readMembers(r.members, getterOf(d));
      const ids = read.ways.map((m) => m.ref);
      if (ids.some((id) => !get(id))) return dirPatch({ status: 'error', why: 'load the whole route first' });
      // A is where `from` is: a stop named like it, else the first stop (DEBRIEF 5.8 step 2; the user can change both)
      const places = read.stops
        .map((m) => (m.type === 'node' ? d.get(`node/${m.ref}`) : null))
        .filter(Boolean)
        .map((n) => ({ name: n.tags?.name || '', lat: n.lat, lon: n.lon }));
      const [a, b] = orientEnds(suggestEnds(ids, get, nodeGetter(d)), r.tags, places);
      dirPatch({
        parents: parents.map((p) => p.id),
        masters: masters.map((m) => m.id),
        others,
        ends: { a, b },
        picking: null,
        show: 'out',
        keep: 'out',
      });
      replan();
    } catch (e) {
      if (draftRef.value === d && dirSplit.value) dirPatch({ status: 'error', why: 'load', message: String(e?.message ?? '').slice(0, 300) });
    }
  },
  cancelDirSplit: () => (dirSplit.value = null),
  /** The next map tap places end A or B (null: stop picking). */
  pickDirEnd: (which) => dirSplit.value && dirPatch({ picking: which }),
  placeDirEnd(at) {
    const s = dirSplit.value;
    if (!s?.picking || !Number.isFinite(at?.lat) || !Number.isFinite(at?.lon)) return;
    dirPatch({ ends: { ...s.ends, [s.picking]: { lat: at.lat, lon: at.lon } }, picking: null });
    replan();
  },
  swapDirEnds() {
    const s = dirSplit.value;
    if (s?.status !== 'ready') return;
    dirPatch({ ends: { a: s.ends.b, b: s.ends.a }, names: { from: s.names.to, to: s.names.from } });
    replan();
  },
  setDirNames: (names) => dirSplit.value && dirPatch({ names: { ...dirSplit.value.names, ...names } }),
  showDir: (dir) => dirSplit.value && dirPatch({ show: dir }),
  setDirKeep: (dir) => dirSplit.value && dirPatch({ keep: dir }),
  /** A tap on a road of the old relation: Arah 1 -> Arah 2 -> both -> neither -> Arah 1. Then both directions are put in order again. */
  tapDirRoad(id) {
    const s = dirSplit.value;
    if (s?.status !== 'ready' || !s.side.has(id)) return 'ignored';
    const NEXT = { out: 'back', back: 'both', both: 'none', none: 'out' };
    return actions.setDirRoad(id, NEXT[s.open.has(id) ? 'none' : s.side.get(id)]);
  },
  /** Put a road of the old relation in 'out', 'back', 'both' or 'none' (removed on purpose). */
  setDirRoad(id, next) {
    const s = dirSplit.value;
    const d = draftRef.value;
    if (s?.status !== 'ready' || !s.side.has(id) || !['out', 'back', 'both', 'none'].includes(next)) return 'ignored';
    const side = new Map(s.side).set(id, next);
    const open = new Set(s.open);
    open.delete(id);
    const ways = { ...s.ways };
    const changed = [];
    for (const dir of ['out', 'back']) {
      const want = next === dir || next === 'both';
      const has = ways[dir].includes(id);
      if (want === has) continue;
      if (want) {
        const i = placeNewRoad(ways[dir], d.get(`way/${id}`), (x) => d.get(`way/${x}`));
        ways[dir] = ways[dir].toSpliced(i, 0, id);
      } else ways[dir] = ways[dir].filter((x) => x !== id);
      changed.push(dir);
    }
    dirPatch({ side, open, ways });
    for (const dir of changed) reorderDirection(dir);
    return next;
  },
  /** Where a stop or unusual member goes: 'out', 'back', 'both' or 'none' (removed on purpose). */
  placeDirMember(key, where) {
    const s = dirSplit.value;
    if (s?.status !== 'ready' || !s.place.has(key) || !['out', 'back', 'both', 'none'].includes(where)) return;
    // a member planSplit put in one direction is moved; an asked one is placed
    dirPatch({ place: new Map(s.place).set(key, where) });
  },
  /** "Pisahkan": the old relation, the new routes and the route_master change in one draft step (DEBRIEF 5.8 step 6). */
  applyDirSplit() {
    mustEdit();
    const s = dirSplit.value;
    const v = dirView.value;
    if (s?.status !== 'ready' || !v) throw new DraftError('invalid', 'nothing to split');
    if (v.pending) throw new DraftError('invalid', 'decide every road and member first');
    if (v.ordering) throw new DraftError('invalid', 'the order is still being calculated');
    const d = draftRef.value;
    const old = routeKey.value;
    const plan = {
      read: s.plan.read,
      out: { wayIds: v.out.wayIds, stops: v.out.stops },
      back: { wayIds: v.back.wayIds, stops: v.back.stops },
    };
    const removed = [
      ...[...s.side].filter(([, x]) => x === 'none').map(([id]) => `way/${id}`),
      ...[...s.place].filter(([, x]) => x === 'none').map(([k]) => k),
    ];
    let result = null;
    d.apply(`Pisahkan dua arah: ${route.value.tags?.ref || route.value.tags?.name || old}`, (tx) => {
      result = buildSplit(tx.get(old), plan, {
        parents: s.parents.map((id) => tx.get(`relation/${id}`)).filter(Boolean),
        ends: { from: s.names.from.trim(), to: s.names.to.trim() },
        newId: tx.newId,
        keep: s.keep,
        removed,
      });
      return applyChanges(tx, result);
    });
    const made = result.changes.filter((c) => c.action === 'create').map((c) => `relation/${c.id}`);
    const master = !s.masters.length;
    // the old relation as master: show the outward direction; else the old relation stays open
    const routes = master ? made : s.keep === 'out' ? [old, ...made] : [...made, old];
    dirHome = { old, routes };
    dirSplit.value = null;
    dirNote.value = { master, routes, old, warn: result.warn };
    if (master) routeKey.value = made[0];
    selected.value = null;
  },
  /** After a split: switch between the routes it made (same draft, nothing loads). */
  showRoute(key) {
    if (!dirHome?.routes.includes(key) || draftRef.value.get(key)?.tags?.type !== 'route') return;
    routeKey.value = key;
    selected.value = null;
  },
  closeDirNote: () => (dirNote.value = null),

  /**
   * Open the review screen (build order step 8). Closes whatever was open, then takes a frozen copy of the change list.
   * Nothing is sent anywhere. With conflicts the copy cannot be made: the screen shows them instead.
   */
  openReview() {
    mustEditPlace(); // from Routes mode or Facilities mode: any draft that may be edited
    const d = draftRef.value;
    if (!d.hasChanges()) return;
    tapChoice.value = null;
    ordering.value = null;
    station.value = null;
    addingStop.value = null;
    busStop.value = null;
    splitMode.value = false;
    splitting.value = null;
    adding.value = null;
    if (d.conflicts().length) {
      review.value = deepFreeze({ status: 'conflict', conflicts: d.conflicts().map((c) => c.key) });
      return;
    }
    full(); // load the upload code now: the login popup must open straight from the tap
    const change = deepFreeze(structuredClone(d.toChange()));
    review.value = deepFreeze({
      status: 'ready',
      change,
      // after splitting directions, both directions are "this route"
      summary: summarize(change, (k) => d.original(k), dirHome?.routes.includes(routeKey.value) ? dirHome.routes : routeKey.value),
      problems: problems(change),
      checks: state.splitChecks.value.slice(),
      chooseAgain: chooseAgain.value.slice(),
    });
  },
  /** Back to editing: the copy is dropped. */
  closeReview() {
    // never while sending, and never while it is unknown whether the last upload arrived: editing again could send it twice
    if (upload.value?.busy || upload.value?.status === 'unknown') return;
    review.value = null;
  },
  /** In a conflict: take OSM's version of one element (a normal step, undo brings the user's change back), then review again. */
  acceptTheirs(key) {
    if (review.value?.status !== 'conflict') return;
    draftRef.value.acceptTheirs(key);
    review.value = null;
    if (draftRef.value.hasChanges()) actions.openReview();
  },

  // ===== Login and upload (build order step 9). Only from the review screen, only after a tap (SECURITY.md 5) =====
  /** Opens OSM's login popup. Call it directly from a tap, or the browser blocks the popup. */
  async login() {
    if (account.value.status === 'logging-in') return;
    const mine = ++loginTicket;
    account.value = { ...OUT, status: 'logging-in' };
    try {
      const c = client ?? (await full()); // usually loaded already: the popup must open while the tap still counts
      const user = await c.login();
      if (mine !== loginTicket) return;
      storage?.setItem(LOGIN_KEY, JSON.stringify({ server: SERVER, until: 0 }));
      account.value = { status: 'in', ...user };
    } catch (e) {
      if (mine === loginTicket) account.value = { ...OUT, error: e?.kind || 'login' };
    }
  },
  /** Loads the OSM client ahead of a login tap (on hover or focus of a login button), so the popup opens while the tap still counts. */
  prepareLogin() {
    if (writeAllowed(SERVER) && clientIdFor(SERVER)) full();
  },
  /** The popup was closed: the library never answers, so the screen stops waiting. */
  cancelLogin() {
    loginTicket++;
    account.value = OUT;
  },
  /** Revokes the token at OSM, then deletes it here. Returns false when OSM could not be told. */
  async logout() {
    loginTicket++;
    const c = await full();
    const revoked = await c.logout();
    storage?.removeItem(LOGIN_KEY);
    account.value = revoked ? OUT : { ...OUT, error: 'revoke' };
    return revoked;
  },
  /** "Tetap masuk di perangkat ini": at most 7 days, off by default. */
  setKeepLogin(on) {
    if (account.value.status !== 'in') return;
    storage?.setItem(LOGIN_KEY, JSON.stringify({ server: SERVER, until: on ? keepUntil(Date.now()) : 0 }));
    account.value = { ...account.value };
  },
  /**
   * Upload the reviewed copy (ARCHITECTURE.md section 5). The order matters:
   * 1. roads added to a route are fetched again: a split since loading would give the route a gap (DEBRIEF 4 "Upload" 3)
   * 2. seal() the frozen copy with the comment and the account   3. client.upload(), which checks it is still the same
   * 4. show the result; on success the draft is emptied and the route opened again from OSM.
   */
  async uploadReview(comment) {
    const r = review.value;
    if (r?.status !== 'ready' || r.problems.length || upload.value?.busy || upload.value?.status === 'unknown') return;
    if (account.value.status !== 'in' || !String(comment ?? '').trim()) return;
    const c = await full();
    const d = draftRef.value;
    const original = (k) => d.original(k);
    upload.value = { status: 'checking', busy: true };
    try {
      const added = addedWays(r.change, original);
      if (added.length) {
        const fresh = await c.ways(added);
        const stale = newerThanLoaded(fresh, original);
        if (stale.length) {
          // a road deleted on OSM has no nodes: the draft keeps its loaded copy, the dialog names it as deleted
          const gone = fresh.filter((w) => w.visible === false).map((w) => `way/${w.id}`);
          const newer = fresh.filter((w) => w.visible !== false && stale.includes(`way/${w.id}`));
          d.load(newer);
          const missing = [...new Set(newer.flatMap((w) => w.nodes ?? []))].filter((n) => !d.get(`node/${n}`));
          if (missing.length) d.load(await c.nodes(missing));
          review.value = null;
          upload.value = { status: 'stale', ways: stale.filter((k) => !gone.includes(k)), gone };
          return;
        }
      }
    } catch (e) {
      upload.value = { status: 'failed', kind: e?.kind || 'network', message: String(e?.message ?? '').slice(0, 300) };
      return;
    }
    const sealed = seal(r.change, { comment: String(comment).trim(), uid: account.value.uid });
    if (!sealed.ok) {
      upload.value = { status: 'failed', kind: 'invalid', message: sealed.problems.join('; ') };
      return;
    }
    upload.value = { status: 'sending', busy: true };
    const keep = keeping();
    let result = null;
    let error = null;
    pending = { draft: d.id, uploadId: crypto.randomUUID(), uid: account.value.uid, since: Date.now() };
    await autosave();
    try {
      result = await c.upload(sealed, { keepLogin: keep, uploadId: pending.uploadId });
    } catch (e) {
      error = e;
    }
    if (!keep || error?.kind === 'login') {
      if (!keep) storage?.removeItem(LOGIN_KEY);
      account.value = OUT;
    }
    await finishUpload(outcome(result, error), r, result?.ids);
  },
  /** After 'unknown': ask OSM whether the upload arrived. Allowed one minute after the failure, never automatic. */
  async searchUpload() {
    const u = upload.value;
    if (u?.status !== 'unknown' || Date.now() - u.since < 60_000) return;
    upload.value = { ...u, status: 'searching', busy: true };
    try {
      const found = await (await full()).findUpload(u.uploadId, u.uid);
      const o = afterSearch(found);
      if (o.clear) await finishUpload(o, review.value, null);
      else {
        pending = null;
        autosave();
        upload.value = { status: 'not-saved' };
      }
    } catch (e) {
      upload.value = { ...u, message: String(e?.message ?? '').slice(0, 300) };
    }
  },
  /** Close the upload message. */
  closeUpload() {
    if (upload.value?.busy || upload.value?.status === 'unknown') return;
    upload.value = null;
  },

  // ===== Facilities mode (DEBRIEF 6): one place at a time; every answer and every new point is one draft step =====
  /** Open a station or a bus platform: load a small area around it live, then show its card. A train platform opens its
   *  station (with the platform open) when one is close by. Works with or without an open route. */
  async openPlace(key) {
    const d = draftRef.value;
    const get = getterOf(d);
    const known = d.get(key ?? '');
    const fromFile = !known && (stationsFile.value ?? []).find((s) => `${s.type}/${s.id}` === key);
    const at = known ? (placeKind(known.tags) === 'station' ? asStation(known, get) : asPoint(known, get)) : fromFile;
    const kind = placeKind((known || fromFile)?.tags);
    if (!at || !kind) return 'ignored';
    adding.value = null;
    stopTicket++;
    stopRoutes.value = null;
    let open = key;
    let part = null;
    if (kind === 'platform') {
      const s = stationNear(at, d.all(), get);
      part = key;
      open = s;
    }
    place.value = { key: open, status: 'loading', part };
    focus.value = [at.lon - 0.002, at.lat - 0.002, at.lon + 0.002, at.lat + 0.002];
    const r = (kind === 'bus' ? PLACE.busLoad : PLACE.stationLoad) / 111320;
    const x = r / Math.cos((at.lat * Math.PI) / 180);
    try {
      const data = await loadBox(await osm(), [at.lon - x, at.lat - r, at.lon + x, at.lat + r]);
      if (draftRef.value !== d || place.value?.key !== open) return 'ignored';
      d.load(data);
      place.value = { ...place.value, status: d.get(open ?? part) ? 'ready' : 'error' };
      return 'opened';
    } catch {
      if (place.value?.key === open) place.value = { ...place.value, status: 'error' };
      return 'error';
    }
  },
  closePlace() {
    place.value = null;
    adding.value = null;
    stopTicket++;
    stopRoutes.value = null;
  },
  /** Open a platform, entrance or facility point of the open place, or a loaded point on its own. */
  openPart(key) {
    if (!draftRef.value.get(key ?? '')) return 'ignored';
    adding.value = null;
    stopTicket++;
    stopRoutes.value = null;
    place.value = place.value?.status === 'ready' ? { ...place.value, part: key } : { key: null, status: 'ready', part: key };
    return 'opened';
  },
  closePart() {
    adding.value = null;
    place.value = place.value?.key ? { ...place.value, part: null } : null;
  },
  /** One answer on a place or point (places.js applyAnswer; op 'preset' with an iD field from presets-id.json): one step.
   *  Returns 'saved', 'same' or { error, key }. */
  answer(key, op) {
    mustEditPlace();
    const d = draftRef.value;
    const e = d.get(key ?? '');
    if (!e) return { error: 'missing', key };
    const t = e.tags || {};
    let next;
    if (op?.op === 'preset') {
      next = writePresetField(op.field, t, op.value);
      if (!next.error) next = checkTags(next) || next;
    } else {
      // checklist questions (platforms, stations) use the checklist's fields; points use their own form
      const form = op?.checklist ? undefined : formOf(t) ?? undefined;
      next = applyAnswer(t, { ...op, typeId: pointType(t)?.id }, { form, place: asPoint(e, getterOf(d)) });
    }
    if (next.error) return next;
    if (sameTags(t, next)) return 'same';
    const what = op.op === 'field' || op.op === 'payment' ? op.key : op.op === 'preset' ? op.field.key || op.field.keys?.[0] : op.op === 'raw' ? Object.keys(op.changes).join(', ') : op.op;
    d.apply(`Ubah ${what}: ${placeName(key)}`, (tx) => tx.set({ ...tx.get(key), tags: next }));
    return 'saved';
  },
  /** Start adding a point of this type to the open place: the next map tap places it (no dragging, rule 10). */
  startAdd(typeId) {
    mustEditPlace();
    const type = POINT_TYPES.find((p) => p.id === typeId);
    if (!type || !placeOpen.value?.types.some((p) => p.id === typeId)) return 'ignored';
    adding.value = Object.freeze({ type: typeId, stick: true, tap: null, snap: null, similar: [] });
    return 'started';
  },
  /** The tap for startAdd(): where the point would go. Entrances stick to a building wall within 8 m (snapEntrance), unless
   *  the user switched that off. Nothing changes in the draft yet. */
  placeAt(tap) {
    const a = adding.value;
    if (!a || !tap || !Number.isFinite(tap.lat) || !Number.isFinite(tap.lon)) return 'ignored';
    const d = draftRef.value;
    const get = getterOf(d);
    const type = POINT_TYPES.find((p) => p.id === a.type);
    let snap;
    if (type.id === 'entrance') {
      const station = placeOpen.value?.element;
      snap = snapEntrance(tap, snapInput(tap, d.all(), get), { stick: a.stick, kind: entranceKind(station?.tags) });
    } else snap = { action: 'free', lat: tap.lat, lon: tap.lon, tags: { ...type.tags } };
    const similar = snap.action === 'use-existing' ? [] : similarNear(type.id, snap.lat != null ? snap : d.get(`node/${snap.node}`), d.all(), get);
    adding.value = Object.freeze({ ...a, tap: { lat: tap.lat, lon: tap.lon }, snap: Object.freeze(snap), similar });
    return snap.action;
  },
  /** "Tempel ke dinding" on or off; the last tap is placed again. */
  setStick(on) {
    const a = adding.value;
    if (!a) return;
    adding.value = Object.freeze({ ...a, stick: !!on });
    if (a.tap) actions.placeAt(a.tap);
  },
  cancelAdd: () => (adding.value = null),
  /** "Tambah": the new point, inserted into every wall it touches (shared walls: both buildings), is ONE step. Then its form opens.
   *  An entrance that already exists at the tap is opened instead. */
  confirmAdd() {
    mustEditPlace();
    const a = adding.value;
    const s = a?.snap;
    if (!s) return 'ignored';
    if (s.action === 'use-existing') {
      adding.value = null;
      return actions.openPart(`node/${s.node}`);
    }
    const type = POINT_TYPES.find((p) => p.id === a.type);
    const where = placeOpen.value ? placeName(placeOpen.value.key) : '';
    let made = null;
    draftRef.value.apply(`Tambah ${type.label.toLowerCase()}${where ? `: ${where}` : ''}`, (tx) => {
      if (s.action === 'insert') made = insertIntoWays(tx, s);
      else if (s.action === 'tag-node') made = mergeTags(tx, `node/${s.node}`, s.tags);
      else made = addNode(tx, s);
    });
    adding.value = null;
    place.value = { ...place.value, part: made };
    return 'added';
  },
  /** "Muat halte dan stasiun di area ini" (Facilities mode): the visible map, refused above PLACE.maxArea. GET only. */
  async loadPlacesHere() {
    const v = view.value;
    if (!v) return;
    if ((v[2] - v[0]) * (v[3] - v[1]) > PLACE.maxArea) return (placeLoad.value = 'too-big');
    const d = draftRef.value;
    placeLoad.value = 'loading';
    try {
      const data = await loadBox(await osm(), v);
      if (draftRef.value !== d) return;
      d.load(data);
      placeLoad.value = 'done';
    } catch {
      if (draftRef.value === d) placeLoad.value = 'error';
    }
  },
  // ===== one stop, many routes (DEBRIEF 6.6) =====
  /** "Tambah rute" on an open bus stop: load around it, then list the routes that drive past. */
  findStopRoutes(key = placeOpen.value?.key) {
    mustEditPlace();
    const d = draftRef.value;
    const e = d.get(key ?? '');
    if (!e || placeKind(e.tags) !== 'bus') return 'ignored';
    const at = asPoint(e, getterOf(d));
    adding.value = null;
    stopRoutes.value = Object.freeze({ key, at: { lat: at.lat, lon: at.lon }, name: '', status: 'loading', answer: null, area: null, ticks: [], full: {}, visit: {}, sure: [], similar: [] });
    return loadAroundStop(at, key);
  },
  /** "Tambah halte bus": the next map tap places the new platform (no dragging, rule 10). */
  startNewStop() {
    mustEditPlace();
    adding.value = null;
    place.value = null;
    stopTicket++;
    stopRoutes.value = Object.freeze({ key: null, at: null, name: '', status: 'placing', answer: null, area: null, ticks: [], full: {}, visit: {}, sure: [], similar: [] });
    return 'started';
  },
  /** The tap for startNewStop(), or a later tap that moves it. Existing bus stops within 20 m are shown first (DEBRIEF 6.2). */
  placeNewStop(tap) {
    const s = stopRoutes.value;
    if (!s || s.key || !tap || !Number.isFinite(tap.lat) || !Number.isFinite(tap.lon)) return 'ignored';
    const d = draftRef.value;
    const get = getterOf(d);
    const similar = d
      .all()
      .filter((e) => e.type !== 'relation' && placeKind(e.tags) === 'bus')
      .map((e) => ({ key: `${e.type}/${e.id}`, p: asPoint(e, get) }))
      .filter((x) => x.p && metresBetween(x.p, tap) <= PLACE.similar)
      .map((x) => ({ key: x.key, name: x.p.tags?.name || '', distance: Math.round(metresBetween(x.p, tap)) }));
    // a new place: answers that depended on the old one start again
    stopRoutes.value = Object.freeze({ ...s, at: { lat: tap.lat, lon: tap.lon }, status: 'loading', answer: null, area: null, visit: {}, sure: [], similar });
    loadAroundStop(tap, null);
    return 'placed';
  },
  setNewStopName: (name) => stopRoutes.value && !stopRoutes.value.key && patchStop({ name: String(name ?? '').slice(0, 255) }),
  /** The stop position: null (the suggestion), 'none' (not now), 'create', or the key of an existing one. */
  setStopAnswer(answer) {
    if (!stopRoutes.value) return;
    patchStop({ answer, area: null, visit: {}, sure: [] });
  },
  setStopArea: (area) => stopRoutes.value && patchStop({ area }),
  /** The road the new stop position goes on (a way id from stopRoutesView.roads). */
  setStopRoad: (way) => stopRoutes.value && patchStop({ road: way, area: null, visit: {}, sure: [] }),
  /** Tick or untick one route. A route that does not have the stop yet is loaded completely first. */
  tickStopRoute(id, on) {
    const s = stopRoutes.value;
    if (!s) return;
    const ticks = on ? [...new Set([...s.ticks, id])] : s.ticks.filter((x) => x !== id);
    patchStop({ ticks, sure: s.sure.filter((x) => x !== id) });
    const r = stopRoutesView.value?.routes?.find((x) => x.id === id);
    if (on && r?.has === 'no' && s.full[id] !== 'ready' && s.full[id] !== 'loading') loadFullRoute(id);
  },
  /** "Pilih semua": every route on our side that does not have the stop yet. Never the other groups. */
  tickOurSide() {
    for (const r of stopRoutesView.value?.groups?.ours ?? []) if (r.has === 'no' && !stopRoutes.value.ticks.includes(r.id)) actions.tickStopRoute(r.id, true);
  },
  retryStopRoute(id) {
    if (stopRoutes.value?.full[id] === 'error') loadFullRoute(id);
  },
  setStopVisit(id, i) {
    const s = stopRoutes.value;
    if (s) patchStop({ visit: { ...s.visit, [id]: i }, sure: s.sure.filter((x) => x !== id) });
  },
  confirmStopRoute(id, on) {
    const s = stopRoutes.value;
    if (s) patchStop({ sure: on ? [...new Set([...s.sure, id])] : s.sure.filter((x) => x !== id) });
  },
  closeStopRoutes() {
    stopTicket++;
    stopRoutes.value = null;
  },
  /** The new or existing stop, its stop position, the stop_area and every ticked route: ONE draft step (DEBRIEF 6.6), so one undo
   *  removes everything. addToRoute() runs again on the draft as it is inside the step; any route that no longer fits stops it. */
  applyStopRoutes() {
    mustEditPlace();
    const v = stopRoutesView.value;
    const s = stopRoutes.value;
    if (!v?.canApply) return 'ignored';
    const d = draftRef.value;
    const bus = busThings(d);
    const base = s.key ? null : { lat: s.at.lat, lon: s.at.lon, tags: newStopTags(s.name) };
    const { passes, useCount } = roadsNear(d, base ?? v.platform);
    const fix = v.answer === 'create' ? placeStopPosition(base ?? v.platform, passes, nodeMap(d), useCount, { mode: 'bus', way: v.road }) : null;
    const name = (s.key ? d.get(s.key)?.tags?.name : base.tags.name) || 'tanpa nama';
    const n = v.chosen;
    let platformKey = s.key;
    d.apply(s.key ? (n ? `Tambah halte ${name} ke ${n} rute` : `Halte ${name}: titik henti dan stop_area`) : `Tambah halte baru: ${name}${n ? ` (${n} rute)` : ''}`, (tx) => {
      const tget = (type, id) => tx.get(`${type}/${id}`);
      const tnodes = { get: (id) => tx.get(`node/${id}`) };
      if (!platformKey) platformKey = addNode(tx, base);
      let stopKey = null;
      if (fix) {
        if (!fix.ok) throw new DraftError('stale', fix.why);
        stopKey = fix.action === 'insert-node' ? insertNode(tx, fix) : mergeTags(tx, `node/${fix.node}`, fix.tags);
      } else if (v.answer && v.answer !== 'none') stopKey = v.answer;
      const platform = asPoint(tx.get(platformKey), tget);
      const stop = stopKey ? tx.get(stopKey) : null;
      if (stop) {
        const { step, member, role } = pairArea({ platform, platformKey, stop, stopKey }, bus);
        applyArea(tx, step, { new: member, role, area: s.area ?? undefined });
      }
      for (const r of v.routes) {
        if (!s.ticks.includes(r.id) || r.has === 'complete') continue;
        const rel = tx.get(`relation/${r.id}`);
        const res = addToRoute(rel, { platform, stop }, (id) => tget('way', id), tnodes, { visit: s.visit[r.id] });
        if (!res.ok) throw new DraftError('stale', `relation/${r.id}: ${res.why}`);
        const lost = lostMembers(rel.members, res.members);
        if (lost.length) throw new DraftError('lost', `members would disappear: ${lost.join(', ')}`, { lost });
        tx.set({ ...rel, members: res.members });
      }
    });
    stopTicket++;
    stopRoutes.value = null;
    place.value = { key: platformKey, status: 'ready', part: null };
    return 'added';
  },
  /** The .osc file of the reviewed copy, for JOSM: { name, text }. Made in the browser, no network, no login. */
  async exportOsc() {
    const r = review.value;
    if (r?.status !== 'ready' || r.problems.length) throw new Error('nothing to export');
    const { toOsc } = await import('../osm/client.js');
    // a new relation has no number yet: the file is named after the relation it came from
    const k = Number(routeKey.value?.split('/')[1]) > 0 ? routeKey.value : dirHome?.old ?? null;
    return { name: oscName(k), text: toOsc(r.change) };
  },

  /** Undo every step, so the route is as loaded from OSM. The user confirms first. */
  /** The saved drafts to offer: this server, not open in another tab, not this tab's own. */
  async refreshSaved() {
    try {
      const [list, open] = await Promise.all([listDrafts(), openDraftIds()]);
      savedDrafts.value = offerable(list, { server: SERVER, open, current: draftRef.value.id });
    } catch {
      savedDrafts.value = [];
      storeOk.value = false; // known at the start, before the first change, not only after a failed save
    }
  },
  /**
   * Continue a saved draft. Refused while this tab has changes (rule 20). Then the route and the newest version of every
   * changed element are loaded from OSM again: what changed there meanwhile becomes a conflict, shown on the review screen.
   * Returns 'restored', 'format' (this version cannot read it: offer the .osc file) or 'busy'.
   */
  async restoreSaved(id) {
    if (draftRef.value.hasChanges() || restoring.value?.status === 'loading') return 'busy';
    restoring.value = { id, status: 'loading' };
    let rec, d;
    try {
      rec = await getDraft(id);
      d = restoreDraft(rec?.data);
    } catch {
      restoring.value = { id, status: 'format' };
      return 'format';
    }
    ticket++;
    opening.value = null;
    source.value = 'osm';
    routeKey.value = rec.route && d.get(rec.route) ? rec.route : null;
    use(d);
    storedId = d.id;
    mode.value = rec.mode === 'facilities' ? 'facilities' : 'routes';
    selected.value = null;
    savedDrafts.value = savedDrafts.value.filter((x) => x.id !== id);
    const gone = [];
    let failed = false;
    try {
      const o = await osm();
      const rid = Number(routeKey.value?.split('/')[1]);
      if (rid > 0) {
        const els = await o.relationFull(rid);
        if (draftRef.value !== d) return 'restored';
        d.load(els.filter((e) => e.visible !== false));
      }
      const ids = { node: [], way: [], relation: [] };
      for (const c of rec.data.change) if (c.id > 0 && ids[c.type]) ids[c.type].push(c.id);
      for (const type of ['node', 'way', 'relation'])
        for (let i = 0; i < ids[type].length; i += CHUNK) {
          const fresh = await o[`${type}s`](ids[type].slice(i, i + CHUNK));
          if (draftRef.value !== d) return 'restored';
          for (const e of fresh) if (e.visible === false) gone.push(`${e.type}/${e.id}`);
          d.load(fresh.filter((e) => e.visible !== false));
        }
    } catch {
      failed = true; // offline: the restored draft works, the review finds newer versions when it is online again
    }
    restoring.value = { id, status: 'done', conflicts: d.conflicts().map((c) => c.key), gone, failed, pending: !!rec.pending };
    if (routeKey.value) exploreEnds();
    if (rec.pending?.uploadId && d.hasChanges()) {
      // an upload of this draft was sent, but its result never arrived: OSM may already have it. Lock the review until
      // "Periksa di OSM" has asked (searchUpload), as after a lost connection in the same visit.
      pending = { draft: d.id, ...rec.pending };
      upload.value = { status: 'unknown', uploadId: rec.pending.uploadId, uid: rec.pending.uid, since: rec.pending.since, clear: false };
      actions.openReview();
    }
    return 'restored';
  },
  closeRestoring: () => (restoring.value = null),
  /** Delete a saved draft: only after the user confirmed it in the dialog. */
  async discardSaved(id) {
    await removeDraft(id).catch(() => {});
    savedDrafts.value = savedDrafts.value.filter((x) => x.id !== id);
    if (restoring.value?.id === id) restoring.value = null;
  },
  /** A saved draft as an .osc file for JOSM, also when this version of the app cannot restore it. */
  async savedOsc(id) {
    const rec = await getDraft(id);
    const { toOsc } = await import('../osm/client.js');
    return { name: oscName(rec?.route ?? 'draf-tersimpan'), text: toOsc(rec?.data?.change ?? []) };
  },
  discardChanges() {
    if (review.value) return;
    const d = draftRef.value;
    while (d.canUndo()) d.undo();
    tapChoice.value = null;
    ordering.value = null;
    // a restored draft has no history to undo: start again from OSM (its stored record is removed with it)
    if (d.hasChanges()) {
      const id = Number(routeKey.value?.split('/')[1]);
      ticket++;
      routeKey.value = null;
      source.value = null;
      use(createDraft());
      if (id > 0) actions.openRoute(id);
    }
  },

  /**
   * Open a route from OSM (build order step 2). The open route stays until the new one has loaded;
   * on an error or a route_master, nothing else changes. Refused while the draft has changes (CLAUDE.md rule 20).
   * Edits stay in this browser: nothing can be uploaded yet.
   */
  async openRoute(id) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('invalid relation id');
    if (draftRef.value.hasChanges()) throw new Error('the draft has changes: upload or discard them first');
    const mine = ++ticket;
    opening.value = { id, status: 'loading' };
    try {
      const elements = await (await osm()).relationFull(id);
      if (mine !== ticket) return;
      const d = createDraft();
      d.load(elements);
      const relation = d.get(`relation/${id}`);
      if (!relation) throw new DraftError('invalid', 'the answer does not contain the relation');
      const what = relationKind(relation, getterOf(d));
      if (what.kind === 'master') {
        opening.value = { id, status: 'master', name: relation.tags?.name ?? '', routes: what.routes };
        return;
      }
      if (what.kind !== 'route') {
        const error =
          what.kind === 'other-route'
            ? { kind: 'not-transit', route: what.route }
            : what.kind === 'not-ptv2'
              ? { kind: 'not-ptv2', version: what.version }
              : what.kind === 'no-mode'
                ? { kind: 'no-mode' }
                : { kind: 'not-route', type: what.type };
        opening.value = { id, status: 'error', error };
        return;
      }
      source.value = 'osm';
      routeKey.value = `relation/${id}`;
      use(d);
      selected.value = null;
      hovered.value = null;
      opening.value = null;
      exploreEnds();
    } catch (e) {
      if (mine !== ticket) return;
      const kind = e instanceof DraftError ? 'invalid' : e?.kind || 'error';
      // e.message may contain OSM's answer: shown as plain text only, never as HTML
      opening.value = { id, status: 'error', error: { kind, message: String(e?.message ?? '').slice(0, 300) } };
    }
  },
  /** Forget the open-route message (error or route_master choice). */
  dismissOpening() {
    ticket++;
    opening.value = null;
  },
  /** Back to the empty screen. Refused while the draft has changes (rule 20). */
  closeRoute() {
    if (draftRef.value.hasChanges()) throw new Error('the draft has changes: upload or discard them first');
    ticket++;
    routeKey.value = null;
    source.value = null;
    use(createDraft());
    selected.value = null;
    hovered.value = null;
    opening.value = null;
  },
  /** Bundled sample route, for trying the screens without any network. Read only: it has no real versions. */
  async openSample() {
    if (draftRef.value.hasChanges()) throw new Error('the draft has changes: upload or discard them first');
    const { default: data } = await import('../../tests/fixtures/route-4432958.json');
    const d = createDraft({ readOnly: true });
    d.load(data.elements.map((e) => ({ version: 1, ...e })));
    ticket++;
    source.value = 'sample';
    routeKey.value = `relation/${data.elements.at(-1).id}`;
    use(d);
    selected.value = null;
    hovered.value = null;
    opening.value = null;
  },
};

// drafts saved at an earlier visit: offered once at the start (RestoreDraft.vue)
actions.refreshSaved();
