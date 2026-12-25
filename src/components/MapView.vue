<script setup>
// The only component that imports maplibre-gl. It shows what it is given and reports taps; it decides nothing.
// Colours live here, in MapLibre style settings (CLAUDE.md rule 1).
import { onMounted, onBeforeUnmount, watch, ref } from 'vue';
import { Map as MapLibre, AttributionControl, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadBasemap, withBasemap } from './basemap.js';
import { SPLIT } from '../core/route-split.js';
import { mdiTrain, mdiBusStop, mdiTrainVariant, mdiDoorOpen, mdiToilet, mdiMosque, mdiTicketConfirmation, mdiTicket, mdiWater, mdiParking, mdiMotorbike, mdiMoped, mdiInformation, mdiStore, mdiMapMarker, mdiMapMarkerDown, mdiPlus } from '@mdi/js';

const props = defineProps({
  lines: { type: Object, required: true }, // GeoJSON from routeFeatures()
  stops: { type: Object, required: true },
  roads: { type: Object, default: null }, // roads that may be added, from roadFeatures()
  gaps: { type: Object, default: null }, // ends of the gap picked in the list, from gapFeatures()
  bounds: { type: Array, default: null },
  focus: { type: Array, default: null }, // [west, south, east, north]: fly there when it changes
  stations: { type: Object, default: null }, // station buttons, from stationFeatures()
  parts: { type: Object, default: null }, // stop positions and platforms of the open station or bus stop (partFeatures, busPartFeatures)
  bus: { type: Object, default: null }, // bus platform buttons and linked stop positions, from busStopFeatures()
  splits: { type: Object, default: null }, // split mode: dots at junctions and stop positions, from splitFeatures()
  places: { type: Object, default: null }, // Facilities mode: stops, stations, facility points, a new point and its walls (placeFeatures)
  dirs: { type: Object, default: null }, // split directions: roads the shown direction does not use, ends A and B (directionFeatures)
  tone: { type: String, default: 'out' }, // split directions: 'back' draws the route in the second direction's colour
  picking: { type: Boolean, default: false }, // the next tap places a point: crosshair cursor
  selected: { type: String, default: null },
  hovered: { type: String, default: null },
});
// tap: (key or null, { lat, lon } of the tap). view: ([west, south, east, north], zoom) after the map moved.
const emit = defineEmits(['tap', 'hover', 'view']);

const COLOURS = {
  background: '#f2efe9',
  route: '#1565c0',
  run: '#ffffff', // the running dashes
  platform: '#2e7d32',
  stop: '#e65100',
  selected: '#d50000',
  outline: '#ffffff',
  road: '#8d8d8d',
  gap: '#d50000',
  station: '#6a1b9a',
  again: '#ef6c00',
  other: '#9e9e9e',
  part: '#2e7d32',
  new: '#d50000', // a proposed new point, before "Tambah"
  back: '#00897b', // split directions: the second direction
  entrance: '#5d4037',
  facility: '#0277bd',
  some: '#ef6c00', // Facilities mode: checklist partly answered
};
// split directions: a road of the other direction, of neither, or still to decide
const dirColour = (tone) => ['match', ['get', 'side'], 'other', tone === 'back' ? COLOURS.route : COLOURS.back, 'open', COLOURS.selected, COLOURS.road];
const empty = { type: 'FeatureCollection', features: [] };
const TAP_LAYERS = ['places-points', 'dirs-ends', 'dirs-hit', 'split-points', 'parts-points', 'parts-lines-hit', 'stations', 'bus-platforms', 'bus-positions', 'stops', 'route-hit', 'roads-hit'];

const box = ref(null);
let alive = true; // false once unmounted, so a late basemap answer does not build a map
let map = null; // never reactive: MapLibre objects are large and change often
let ready = false; // the style has loaded; before that, sources cannot take data

// Running dashes on the first connected piece show the driving direction (idea from Relatify; our own code).
// The other pieces get still dashes. Lines are already in driving order, so dashes that move toward the end move forward.
const RUN = { dash: 2, gap: 3, steps: 20, ms: 50 }; // in line widths; one cycle per steps * ms
/** Dash patterns for each step: a dash of length `dash` that starts `t` into a cycle of dash + gap, as MapLibre arrays. */
function runFrames({ dash, gap, steps } = RUN) {
  const L = dash + gap;
  const out = [];
  for (let k = 0; k < steps; k++) {
    const t = (k * L) / steps;
    out.push(t + dash <= L ? [0, t, dash, L - t - dash] : [t + dash - L, L - dash, L - t, 0]);
  }
  return out;
}
const FRAMES = runFrames();
let raf = 0;
function run() {
  let frame = 0;
  let last = 0;
  const tick = (now) => {
    if (!map) return;
    if (now - last >= RUN.ms) {
      frame = (frame + 1) % FRAMES.length;
      map.setPaintProperty('route-run', 'line-dasharray', FRAMES[frame]);
      last = now;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
const stillMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FIRST = ['==', ['get', 'piece'], 0];

const keyFilter = (key) => ['==', ['get', 'key'], key ?? ''];

// our own layers, drawn above the background map
// withLabels: station names need the font server of the background map
const ownStyle = (withLabels) => ({
  background: COLOURS.background, // only when the background map could not be loaded
  sources: {
    roads: { type: 'geojson', data: props.roads ?? empty },
    route: { type: 'geojson', data: props.lines },
    gaps: { type: 'geojson', data: props.gaps ?? empty },
    stops: { type: 'geojson', data: props.stops },
    stations: { type: 'geojson', data: props.stations ?? empty },
    parts: { type: 'geojson', data: props.parts ?? empty },
    bus: { type: 'geojson', data: props.bus ?? empty },
    splits: { type: 'geojson', data: props.splits ?? empty },
    dirs: { type: 'geojson', data: props.dirs ?? empty },
    places: { type: 'geojson', data: props.places ?? empty },
  },
  layers: [
    {
      id: 'roads',
      type: 'line',
      source: 'roads',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.road, 'line-width': 2.5, 'line-opacity': 0.6 },
    },
    {
      id: 'roads-selected',
      type: 'line',
      source: 'roads',
      filter: keyFilter(null),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.selected, 'line-width': 5 },
    },
    {
      id: 'dirs-lines',
      type: 'line',
      source: 'dirs',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!=', ['get', 'side'], 'none']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': dirColour('out'), 'line-width': 4, 'line-opacity': 0.75 },
    },
    {
      id: 'dirs-none',
      type: 'line',
      source: 'dirs',
      filter: ['==', ['get', 'side'], 'none'],
      paint: { 'line-color': COLOURS.road, 'line-width': 3, 'line-dasharray': [2, 2] },
    },
    {
      id: 'route-outline',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.outline, 'line-width': 8 },
    },
    {
      id: 'route',
      type: 'line',
      source: 'route',
      filter: FIRST,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.route, 'line-width': 5 },
    },
    {
      id: 'route-rest',
      type: 'line',
      source: 'route',
      filter: ['!', FIRST],
      paint: { 'line-color': COLOURS.route, 'line-width': 4, 'line-dasharray': [2, 1.5], 'line-opacity': 0.8 },
    },
    {
      id: 'route-run',
      type: 'line',
      source: 'route',
      filter: ['all', FIRST, ['==', ['get', 'known'], true]],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': COLOURS.run, 'line-width': 2.5, 'line-dasharray': FRAMES[0] },
    },
    {
      id: 'route-selected',
      type: 'line',
      source: 'route',
      filter: keyFilter(null),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.selected, 'line-width': 7 },
    },
    // wide and invisible: makes roads easy to hit with a mouse or a finger
    {
      id: 'route-hit',
      type: 'line',
      source: 'route',
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 22 },
    },
    {
      id: 'dirs-hit',
      type: 'line',
      source: 'dirs',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 18 },
    },
    {
      id: 'roads-hit',
      type: 'line',
      source: 'roads',
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 18 },
    },
    // only the gap picked in Masalah: its two ends
    {
      id: 'gaps-ends',
      type: 'circle',
      source: 'gaps',
      paint: {
        'circle-radius': 6,
        'circle-color': COLOURS.outline,
        'circle-stroke-color': COLOURS.gap,
        'circle-stroke-width': 2,
      },
    },
    {
      id: 'stops',
      type: 'circle',
      source: 'stops',
      paint: {
        'circle-radius': ['match', ['get', 'kind'], 'platform', 7, 5],
        'circle-color': ['match', ['get', 'kind'], 'platform', COLOURS.platform, COLOURS.stop],
        'circle-stroke-color': COLOURS.outline,
        'circle-stroke-width': 2,
      },
    },
    // bus routes (DEBRIEF 5.4): one button per platform, drawn above the stop positions; several stop positions are dots linked to it
    {
      id: 'bus-links',
      type: 'line',
      source: 'bus',
      filter: ['==', ['get', 'kind'], 'link'],
      paint: { 'line-color': COLOURS.stop, 'line-width': 1.5, 'line-dasharray': [2, 2] },
    },
    {
      id: 'bus-positions',
      type: 'circle',
      source: 'bus',
      filter: ['==', ['get', 'kind'], 'position'],
      paint: {
        'circle-radius': 4,
        'circle-color': ['case', ['get', 'used'], COLOURS.stop, COLOURS.outline],
        'circle-stroke-color': COLOURS.stop,
        'circle-stroke-width': 2,
      },
    },
    {
      id: 'bus-platforms',
      type: 'circle',
      source: 'bus',
      filter: ['==', ['get', 'kind'], 'platform'],
      paint: {
        'circle-radius': 7,
        'circle-color': ['match', ['get', 'status'], 'in', COLOURS.platform, COLOURS.outline],
        'circle-stroke-color': ['match', ['get', 'status'], 'out', COLOURS.other, 'part', COLOURS.again, COLOURS.outline],
        'circle-stroke-width': ['match', ['get', 'status'], 'in', 2, 3],
      },
    },
    {
      id: 'bus-selected',
      type: 'circle',
      source: 'bus',
      filter: keyFilter(null),
      paint: {
        'circle-radius': 10,
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': COLOURS.selected,
        'circle-stroke-width': 3,
      },
    },
    // the open station: platforms (lines or points) and stop positions; other tracks grey
    {
      id: 'parts-lines',
      type: 'line',
      source: 'parts',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['case', ['get', 'chosen'], COLOURS.selected, COLOURS.platform],
        'line-width': ['case', ['get', 'chosen'], 6, 4],
      },
    },
    {
      id: 'parts-lines-hit',
      type: 'line',
      source: 'parts',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 18 },
    },
    {
      id: 'parts-points',
      type: 'circle',
      source: 'parts',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': ['case', ['get', 'chosen'], 9, 7],
        'circle-color': [
          'case',
          ['get', 'chosen'],
          COLOURS.selected,
          ['match', ['get', 'kind'], 'other', COLOURS.other, 'platform', COLOURS.platform, 'new', COLOURS.new, COLOURS.part],
        ],
        'circle-stroke-color': COLOURS.outline,
        'circle-stroke-width': 2,
      },
    },
    // station buttons: not route members (DEBRIEF 5.5 step 2)
    {
      id: 'stations',
      type: 'circle',
      source: 'stations',
      paint: {
        'circle-radius': 9,
        'circle-color': ['match', ['get', 'status'], 'both', COLOURS.station, 'again', COLOURS.again, COLOURS.outline],
        'circle-stroke-color': ['match', ['get', 'status'], 'again', COLOURS.again, COLOURS.station],
        'circle-stroke-width': 3,
      },
    },
    ...(withLabels
      ? [
          {
            id: 'stations-label',
            type: 'symbol',
            source: 'stations',
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 12,
              'text-offset': [0, 1.3],
              'text-anchor': 'top',
              'text-optional': true,
            },
            paint: { 'text-color': COLOURS.station, 'text-halo-color': COLOURS.outline, 'text-halo-width': 2 },
          },
        ]
      : []),
    {
      id: 'dirs-ends',
      type: 'circle',
      source: 'dirs',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 11, 'circle-color': '#212121', 'circle-stroke-color': COLOURS.outline, 'circle-stroke-width': 2 },
    },
    ...(withLabels
      ? [
          {
            id: 'dirs-ends-label',
            type: 'symbol',
            source: 'dirs',
            filter: ['==', ['geometry-type'], 'Point'],
            layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true },
            paint: { 'text-color': COLOURS.outline },
          },
        ]
      : []),
    // Facilities mode (DEBRIEF 6): stations, stops and platforms coloured by how complete their checklist is (6.5);
    // entrances and facility points smaller; a new point (before "Tambah") with the building walls it goes into
    {
      id: 'places-walls',
      type: 'line',
      source: 'places',
      filter: ['==', ['get', 'kind'], 'wall'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': COLOURS.new, 'line-width': 4, 'line-opacity': 0.8 },
    },
    // the red ring of the open place or point, under its icon
    {
      id: 'places-selected',
      type: 'circle',
      source: 'places',
      filter: keyFilter(null),
      paint: { 'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': COLOURS.selected, 'circle-stroke-width': 3 },
    },
    // one icon per point (place-map.js names it; placeImage() draws it the first time the map asks)
    {
      id: 'places-points',
      type: 'symbol',
      source: 'places',
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'icon-image': ['get', 'image'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['match', ['get', 'kind'], 'new', 4, 'station', 3, 'bus', 2, 'platform', 2, 1], // higher on top
      },
    },
    ...(withLabels
      ? [
          {
            id: 'places-label',
            type: 'symbol',
            source: 'places',
            filter: ['any', ['==', ['get', 'kind'], 'station'], ['!=', ['coalesce', ['get', 'label'], ''], '']],
            layout: {
              'text-field': ['coalesce', ['get', 'name'], ['get', 'label']],
              'text-font': ['Noto Sans Bold'],
              'text-size': 11,
              'text-offset': [0, 1.5],
              'text-anchor': 'top',
              'text-optional': true,
            },
            paint: { 'text-color': '#212121', 'text-halo-color': COLOURS.outline, 'text-halo-width': 2 },
          },
        ]
      : []),
    // split mode: from zoom 16 only, so they do not crowd the map (DEBRIEF 5.3)
    {
      id: 'split-points',
      type: 'circle',
      source: 'splits',
      minzoom: SPLIT.minZoom,
      paint: {
        'circle-radius': ['case', ['get', 'first'], 8, 6],
        'circle-color': ['case', ['get', 'first'], COLOURS.selected, COLOURS.outline],
        'circle-stroke-color': ['case', ['get', 'loop'], COLOURS.again, ['==', ['get', 'kind'], 'stop_position'], COLOURS.stop, '#212121'],
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'stops-selected',
      type: 'circle',
      source: 'stops',
      filter: keyFilter(null),
      paint: {
        'circle-radius': 10,
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': COLOURS.selected,
        'circle-stroke-width': 3,
      },
    },
  ],
});

onMounted(async () => {
  // without the background map (offline, provider down) the route is still drawn
  const base = await loadBasemap();
  if (!alive) return;
  map = new MapLibre({
    container: box.value,
    style: withBasemap(base, ownStyle(!!base)),
    center: [107.6098, -6.9147], // Bandung
    zoom: 12,
    attributionControl: false,
  });
  map.addControl(
    new AttributionControl({
      compact: false,
      customAttribution:
        '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>',
    }),
  );
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  if (import.meta.env.DEV) window.__rajutruteMap = map; // dev server only, for browser tests
  map.on('moveend', sendView);

  // only layers already on the map: the mouse can move before the style has loaded, and MapLibre throws for a missing layer
  const at = (e) => map.queryRenderedFeatures(e.point, { layers: TAP_LAYERS.filter((id) => map.getLayer(id)) })[0]?.properties.key ?? null;
  map.on('click', (e) => emit('tap', at(e), { lat: e.lngLat.lat, lon: e.lngLat.lng }));
  map.on('mousemove', (e) => {
    const key = at(e);
    map.getCanvas().style.cursor = props.picking ? 'crosshair' : key ? 'pointer' : '';
    if (key !== props.hovered) emit('hover', key);
  });
  // data that arrived before the style was ready
  // our icons are drawn when first needed: the resolver runs before MapLibre treats an image as missing (no console warning)
  map.setMissingStyleImageResolver((id) => placeImage(id));
  map.on('styleimagemissing', (e) => placeImage(e.id));
  map.on('load', () => {
    ready = true;
    setData('route', props.lines);
    setData('stops', props.stops);
    setData('roads', props.roads);
    setData('gaps', props.gaps);
    setData('stations', props.stations);
    setData('parts', props.parts);
    setData('bus', props.bus);
    setData('splits', props.splits);
    setData('places', props.places);
    showDirs(props.dirs);
    paintTone(props.tone);
    showSelected(props.selected ?? props.hovered);
    fit();
    // a stop or gap opened while the map was still loading: show it instead of the whole route
    const f = props.focus;
    if (f) map.fitBounds([[f[0], f[1]], [f[2], f[3]]], { padding: 80, maxZoom: 18, duration: 0 });
    sendView();
    if (!stillMotion()) run();
  });
});

onBeforeUnmount(() => {
  alive = false;
  cancelAnimationFrame(raf);
  map?.remove();
  map = null;
  ready = false;
});

// Facilities mode icons: 'rr:<icon>:<style>' (place-map.js) as a coloured circle with a white icon, drawn once on a canvas.
// Icon shapes from Material Design Icons (@mdi/js, Apache 2.0), bundled with the app: no file from another site (rule 14).
const ICON_PATHS = {
  train: mdiTrain,
  'bus-stop': mdiBusStop,
  'train-platform': mdiTrainVariant,
  door: mdiDoorOpen,
  toilet: mdiToilet,
  mosque: mdiMosque,
  ticket: mdiTicketConfirmation,
  'ticket-machine': mdiTicket,
  water: mdiWater,
  parking: mdiParking,
  motorbike: mdiMotorbike,
  moped: mdiMoped,
  information: mdiInformation,
  store: mdiStore,
  marker: mdiMapMarker,
  'map-marker-down': mdiMapMarkerDown,
  plus: mdiPlus,
};
const ICON_STYLES = {
  station: { r: 14, bg: COLOURS.station, ring: COLOURS.outline, fg: COLOURS.outline },
  full: { r: 12, bg: COLOURS.platform, ring: COLOURS.outline, fg: COLOURS.outline },
  some: { r: 12, bg: COLOURS.some, ring: COLOURS.outline, fg: COLOURS.outline },
  none: { r: 12, bg: COLOURS.outline, ring: COLOURS.other, fg: '#616161' },
  entrance: { r: 10, bg: COLOURS.entrance, ring: COLOURS.outline, fg: COLOURS.outline },
  facility: { r: 10, bg: COLOURS.facility, ring: COLOURS.outline, fg: COLOURS.outline },
  new: { r: 12, bg: COLOURS.new, ring: COLOURS.outline, fg: COLOURS.outline },
};
function placeImage(id) {
  const [pre, icon, style] = String(id).split(':');
  const s = ICON_STYLES[style];
  if (pre !== 'rr' || !s || !map || map.hasImage(id)) return;
  const ratio = 2;
  const size = (s.r + 2) * 2 * ratio;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.scale(ratio, ratio);
  g.beginPath();
  g.arc(s.r + 2, s.r + 2, s.r, 0, Math.PI * 2);
  g.fillStyle = s.bg;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = s.ring;
  g.stroke();
  const box = s.r * 1.3; // the icon inside the circle, from its 24 x 24 drawing
  g.translate(s.r + 2 - box / 2, s.r + 2 - box / 2);
  g.scale(box / 24, box / 24);
  g.fillStyle = s.fg;
  g.fill(new Path2D(ICON_PATHS[icon] || mdiMapMarker));
  map.addImage(id, g.getImageData(0, 0, size, size), { pixelRatio: ratio });
}

function fit() {
  if (map && props.bounds)
    map.fitBounds(
      [
        [props.bounds[0], props.bounds[1]],
        [props.bounds[2], props.bounds[3]],
      ],
      { padding: 40, duration: 0 },
    );
}
// One update at a time per source, the newest one last: when updates came quickly, MapLibre sometimes kept drawing
// an older one (found in step 8b). setData() resolves once the source has taken the data.
const waiting = new Map(); // source id -> newest data not sent yet
const sending = new Set();
async function setData(id, data) {
  if (!ready) return;
  waiting.set(id, data ?? empty);
  if (sending.has(id)) return;
  sending.add(id);
  while (waiting.has(id) && map) {
    const next = waiting.get(id);
    waiting.delete(id);
    try {
      await map.getSource(id)?.setData(next);
    } catch {
      // a source removed with the map: nothing to draw
    }
  }
  sending.delete(id);
}
watch(
  () => props.lines,
  (d) => setData('route', d),
);
watch(
  () => props.stops,
  (d) => setData('stops', d),
);
watch(
  () => props.roads,
  (d) => setData('roads', d),
);
watch(
  () => props.gaps,
  (d) => setData('gaps', d),
);
watch(
  () => props.stations,
  (d) => setData('stations', d),
);
watch(
  () => props.parts,
  (d) => setData('parts', d),
);
watch(
  () => props.bus,
  (d) => setData('bus', d),
);
watch(
  () => props.splits,
  (d) => setData('splits', d),
);
watch(
  () => props.places,
  (d) => setData('places', d),
);
// The direction layers are also hidden when there is nothing to show: in testing, an emptied source was sometimes still
// drawn with its old features after many quick updates (step 8b).
const DIR_LAYERS = ['dirs-lines', 'dirs-none', 'dirs-hit', 'dirs-ends', 'dirs-ends-label'];
function showDirs(d) {
  setData('dirs', d);
  if (!ready) return;
  const on = d?.features?.length ? 'visible' : 'none';
  for (const id of DIR_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on);
}
watch(
  () => props.dirs,
  (d) => showDirs(d),
);
function paintTone(tone) {
  if (!ready) return;
  const c = tone === 'back' ? COLOURS.back : COLOURS.route;
  map.setPaintProperty('route', 'line-color', c);
  map.setPaintProperty('route-rest', 'line-color', c);
  map.setPaintProperty('dirs-lines', 'line-color', dirColour(tone));
}
watch(
  () => props.tone,
  (t) => paintTone(t),
);
function sendView() {
  const b = map?.getBounds();
  if (b) emit('view', [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
}
watch(
  () => props.focus,
  (b) => {
    if (map && ready && b)
      map.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: 80, maxZoom: 18 },
      );
  },
);
watch(
  () => props.bounds,
  (b, old) => JSON.stringify(b) !== JSON.stringify(old) && fit(),
);
// before the style has loaded, MapLibre throws on setFilter: the load handler applies the selection instead
function showSelected(key) {
  if (!ready) return;
  map.setFilter('route-selected', keyFilter(key));
  map.setFilter('roads-selected', keyFilter(key));
  map.setFilter('stops-selected', keyFilter(key));
  map.setFilter('places-selected', keyFilter(key));
  map.setFilter('bus-selected', ['all', keyFilter(key), ['!=', ['get', 'kind'], 'link']]);
}
watch(
  () => props.selected ?? props.hovered,
  (key) => showSelected(key),
);
</script>

<template>
  <div ref="box" class="w-100 h-100" role="application" aria-label="Peta"></div>
</template>
