// The background map: OpenFreeMap's Positron style (owner's choice, DEBRIEF question 9).
// Change the provider here only; its host must also be in the CSP in public/_headers.
// No maplibre import: MapView.vue stays the only component that uses MapLibre.

export const BASEMAP_HOST = 'tiles.openfreemap.org';
export const BASEMAP_STYLE_URL = `https://${BASEMAP_HOST}/styles/positron`;

// Our own fixed text. It replaces the provider's attribution, which MapLibre would insert as HTML.
export const BASEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> ' +
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>';

// Labels in the name people use here: name:id, else name (Positron prefers English names).
const LABEL = ['coalesce', ['get', 'name:id'], ['get', 'name']];

const usesName = (field) => JSON.stringify(field).includes('"name');

/** Fetch the base style. Returns null if it cannot be loaded: the map then shows the route without a background map. */
export async function loadBasemap({ fetchFn = fetch, timeoutMs = 8000 } = {}) {
  try {
    const res = await fetchFn(BASEMAP_STYLE_URL, {
      credentials: 'omit',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const style = await res.json();
    return style?.version === 8 && Array.isArray(style.layers) && style.sources ? style : null;
  } catch {
    return null;
  }
}

/**
 * Put our own sources and layers on top of the base style.
 * own = { sources, layers, background }; background is used only when there is no base style.
 */
export function withBasemap(base, own) {
  if (!base) {
    return {
      version: 8,
      sources: own.sources,
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': own.background } }, ...own.layers],
    };
  }
  const sources = {};
  for (const [id, src] of Object.entries(base.sources)) {
    // only the vector source carries OSM data; the shaded relief is Natural Earth (public domain)
    sources[id] = src.type === 'vector' ? { ...src, attribution: BASEMAP_ATTRIBUTION } : { ...src, attribution: '' };
  }
  for (const id of Object.keys(own.sources))
    if (sources[id]) throw new Error(`basemap already has a source named ${id}`);
  const ids = new Set(base.layers.map((l) => l.id));
  for (const l of own.layers) if (ids.has(l.id)) throw new Error(`basemap already has a layer named ${l.id}`);

  const layers = base.layers.map((l) =>
    l.layout?.['text-field'] && usesName(l.layout['text-field'])
      ? { ...l, layout: { ...l.layout, 'text-field': LABEL } }
      : l,
  );
  return { ...base, sources: { ...sources, ...own.sources }, layers: [...layers, ...own.layers] };
}
