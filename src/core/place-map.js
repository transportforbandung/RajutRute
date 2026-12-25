// PLACE MAP: GeoJSON for Facilities mode (DEBRIEF 6). Pure. Places are coloured by how complete their checklist is (6.5).
// Every point names an icon and a colour style; MapView draws them (the icon shapes live there, not here).
import { completeness } from './facilities.js';
import { placeKind, checklistOf, pointType } from './places.js';
import { isEntrance } from './stations.js';

const point = (lon, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });
const line = (coords, properties) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties });

/** 'none' | 'some' | 'full': how much of the checklist is answered. */
export function levelOf(tags, kind) {
  const { target, mode } = checklistOf(kind);
  const c = completeness(tags || {}, target, mode);
  return !c.total || c.done === c.total ? 'full' : c.done ? 'some' : 'none';
}
/** Icon names, one per place kind and point type (POINT_TYPES ids); anything else is a shop or a plain marker. */
export const ICONS = {
  station: 'train',
  bus: 'bus-stop',
  platform: 'train-platform',
  entrance: 'door',
  toilet: 'toilet',
  musala: 'mosque',
  ticket: 'ticket',
  ticket_machine: 'ticket-machine',
  water: 'water',
  parking: 'parking',
  motorcycle_parking: 'motorbike',
  ojek: 'moped',
  board: 'information',
  shop: 'store',
  other: 'marker',
  stop_position: 'map-marker-down',
  new: 'plus',
};
/** The icon of a facility point. */
export function iconOf(tags = {}) {
  if (isEntrance(tags)) return ICONS.entrance;
  const p = pointType(tags);
  if (p) return ICONS[p.id];
  if (tags.amenity === 'toilets') return ICONS.toilet;
  return tags.shop ? ICONS.shop : ICONS.other;
}
/** Image name for MapView: 'rr:<icon>:<style>'. Styles: station, full, some, none (places by checklist), entrance, facility, new. */
const image = (icon, style) => `rr:${icon}:${style}`;

/**
 * places: [{ type, id, lat, lon, tags }] (stations, bus and train platforms; centres for areas); points: entrances and facility
 * points [{ type, id, lat, lon, tags }]; preview: { lat, lon } of a point not added yet; walls: [[{lat, lon}]] building walls it
 * goes into; open: key of the open place (its points get labels); adding: the type id being added (the preview shows its icon).
 * previews: more points not added yet [{ lat, lon, icon }] (a new bus stop and its stop position, step 10b).
 */
export function placeFeatures({ places = [], points = [], preview = null, walls = [], open = null, adding = null, previews = [] } = {}) {
  const features = [];
  for (const w of walls) if (w.length > 1) features.push(line(w.map((p) => [p.lon, p.lat]), { kind: 'wall', key: '' }));
  for (const p of places) {
    const kind = placeKind(p.tags);
    if (!kind) continue;
    const level = levelOf(p.tags, kind);
    features.push(
      point(p.lon, p.lat, {
        key: `${p.type}/${p.id}`,
        kind,
        level,
        name: p.tags?.name || '',
        image: image(ICONS[kind], kind === 'station' ? 'station' : level),
      }),
    );
  }
  for (const p of points) {
    const t = p.tags || {};
    const entrance = isEntrance(t);
    features.push(
      point(p.lon, p.lat, {
        key: `${p.type}/${p.id}`,
        kind: entrance ? 'entrance' : 'facility',
        label: open ? (entrance ? t.ref || '' : pointType(t)?.label || t.name || '') : '',
        image: image(iconOf(t), entrance ? 'entrance' : 'facility'),
      }),
    );
  }
  for (const p of previews) features.push(point(p.lon, p.lat, { kind: 'new', key: '', image: image(ICONS[p.icon] || ICONS.new, 'new') }));
  if (preview) features.push(point(preview.lon, preview.lat, { kind: 'new', key: '', image: image(adding ? ICONS[adding] || ICONS.new : ICONS.new, 'new') }));
  return { type: 'FeatureCollection', features };
}
