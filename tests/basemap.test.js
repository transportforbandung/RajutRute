// The background map style: merging, labels, attribution, failure.
import { loadBasemap, withBasemap, BASEMAP_ATTRIBUTION, BASEMAP_STYLE_URL } from '../src/components/basemap.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};

const base = {
  version: 8,
  sprite: 'https://tiles.openfreemap.org/sprites/x',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    ne2_shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/ne/{z}/{x}/{y}.png'] },
  },
  layers: [
    { id: 'background', type: 'background' },
    { id: 'label_city', type: 'symbol', layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']] } },
    { id: 'shield', type: 'symbol', layout: { 'text-field': ['to-string', ['get', 'ref']] } },
  ],
};
const own = {
  sources: { route: { type: 'geojson', data: null } },
  layers: [{ id: 'route', type: 'line', source: 'route' }],
  background: '#f2efe9',
};

const s = withBasemap(base, own);
ok('our layers on top', s.layers.map((l) => l.id), '["background","label_city","shield","route"]');
ok('base sources kept, ours added', Object.keys(s.sources), '["openmaptiles","ne2_shaded","route"]');
ok('fonts and icons kept', [s.glyphs === base.glyphs, s.sprite === base.sprite], '[true,true]');
ok('OSM data source: our fixed attribution', s.sources.openmaptiles.attribution === BASEMAP_ATTRIBUTION, 'true');
ok('relief source: no attribution', s.sources.ne2_shaded.attribution, '');
ok('labels use name:id, then name', s.layers[1].layout['text-field'], '["coalesce",["get","name:id"],["get","name"]]');
ok('road numbers left alone', s.layers[2].layout['text-field'], '["to-string",["get","ref"]]');
ok('base style not changed', base.layers[1].layout['text-field'][1][1], 'name_en');
ok('base attribution not stored', 'attribution' in base.sources.openmaptiles, 'false');

let threw = '';
try {
  withBasemap(base, { ...own, layers: [{ id: 'background', type: 'background' }] });
} catch (e) {
  threw = e.message;
}
ok('clashing layer name refused', threw, 'basemap already has a layer named background');

const plain = withBasemap(null, own);
ok('no base: plain background under our layers', plain.layers.map((l) => l.id), '["background","route"]');
ok('no base: no outside sources', Object.keys(plain.sources), '["route"]');

const reply = (body, okay = true) => async () => ({ ok: okay, json: async () => body });
let asked;
await loadBasemap({
  fetchFn: async (url, opts) => {
    asked = [url, opts.credentials];
    return { ok: true, json: async () => base };
  },
});
ok('asks the style URL without cookies', asked, JSON.stringify([BASEMAP_STYLE_URL, 'omit']));
ok('loads a good style', (await loadBasemap({ fetchFn: reply(base) }))?.version, '8');
ok('server error -> null', await loadBasemap({ fetchFn: reply(base, false) }), 'null');
ok('not a style -> null', await loadBasemap({ fetchFn: reply({ hello: 1 }) }), 'null');
ok(
  'network failure -> null',
  await loadBasemap({
    fetchFn: async () => {
      throw new TypeError('offline');
    },
  }),
  'null',
);

process.exitCode = bad ? 1 : 0;
