// ROAD ACCESS: which roads the app may suggest for a road route (bus, angkot, minibus). Pure.
// [Owner, 2026-12-25] A suggested road must at least be open to cars: no motorcar=no or motor_vehicle=no, no living street
// (unless motorcar=yes), nothing under construction, no footway or other path. Also by the owner the same day: a road the
// route's own vehicle may use explicitly (psv=designated on a road closed to others) is offered; bus=no or psv=no, parking
// aisles, drive-throughs and too low or too weak roads are not; access=destination is offered with a warning.
// Roads already in a route are never judged here: this only decides what is offered and what a tap may add.

// highway values cars can use (and their _link roads)
const CAR = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|road)(_link)?$/;
// bus-only roads: kept for bus routes (TransJakarta and BRT corridors), never for cars
const BUS_ONLY = /^(busway|bus_guideway)$/;
const YES = new Set(['yes', 'designated', 'permissive', 'destination']);
const no = (v) => v === 'no';
// the route's own vehicle, most specific access key first (OSM: the more specific key wins)
const OWN = {
  bus: ['bus', 'psv'],
  trolleybus: ['trolleybus', 'bus', 'psv'],
  share_taxi: ['share_taxi', 'psv'],
  minibus: ['minibus', 'psv'],
};
// [Proposed] smallest clearance (m) and weight limit (t) the vehicle needs: a city bus, a minibus, an angkot
export const ROAD_LIMITS = {
  bus: { height: 3.5, weight: 10 },
  trolleybus: { height: 3.5, weight: 10 },
  minibus: { height: 2.8, weight: 5 },
  share_taxi: { height: 2.2, weight: 2 },
};
const NOT_A_ROUTE = new Set(['parking_aisle', 'drive-through']);

/** A maxheight or maxweight value in metres or tonnes; null when it is no number (none, default, below_default, unknown). */
export function limitOf(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  const feet = /^(\d+(?:\.\d+)?)'(?:\s*(\d+(?:\.\d+)?)")?$/.exec(s);
  if (feet) return +feet[1] * 0.3048 + (+feet[2] || 0) * 0.0254;
  const m = /^(\d+(?:[.,]\d+)?)\s*(m|t|kg|st|lbs)?$/.exec(s);
  if (!m) return null;
  const n = +m[1].replace(',', '.');
  return m[2] === 'kg' ? n / 1000 : m[2] === 'lbs' ? n * 0.000453592 : m[2] === 'st' ? n * 0.907185 : n;
}

/** What the route's own vehicle gets on this road: the most specific of its access keys that is tagged, or undefined. */
function ownAccess(tags, mode) {
  for (const k of OWN[mode] ?? []) if (tags[k] != null) return { key: k, value: tags[k] };
  return undefined;
}

/**
 * Why this road is not offered, or null when it is. tags: the way's tags; routeTags: the route's tags (route=bus and so on).
 * Without a known road mode only the car rules apply.
 */
export function notForCars(tags = {}, routeTags = {}) {
  const h = tags.highway || '';
  const mode = OWN[routeTags.route] ? routeTags.route : null;
  if (tags.area === 'yes') return 'area';
  // highway=construction carries the future class in construction=*; construction=minor on an open road is fine
  if (h === 'construction' || h === 'proposed') return 'construction';
  if (!CAR.test(h) && !BUS_ONLY.test(h) && h !== 'living_street') return 'not-a-road';
  if (NOT_A_ROUTE.has(tags.service)) return `service=${tags.service}`;
  const own = mode ? ownAccess(tags, mode) : undefined;
  if (own && no(own.value)) return `${own.key}=no`;
  const lim = mode && ROAD_LIMITS[mode];
  if (lim) {
    const height = limitOf(tags.maxheight);
    if (height != null && height < lim.height) return 'maxheight';
    const weight = limitOf(tags.maxweight);
    if (weight != null && weight < lim.weight) return 'maxweight';
  }
  // the route's vehicle is allowed by name: the road is closed to others, not to this route (Jalan Dewi Sartika, psv=designated)
  if (own && YES.has(own.value)) return null;
  if (BUS_ONLY.test(h)) return !mode || mode === 'bus' || mode === 'trolleybus' ? null : 'bus-only';
  const carYes = YES.has(tags.motorcar) || YES.has(tags.motor_vehicle);
  if (h === 'living_street' && tags.motorcar !== 'yes' && tags.motor_vehicle !== 'yes') return 'living_street';
  if (no(tags.motorcar)) return 'motorcar=no';
  if (no(tags.motor_vehicle)) return 'motor_vehicle=no';
  // the general keys say no and nothing more specific says yes
  if (!carYes && no(tags.vehicle)) return 'vehicle=no';
  if (!carYes && no(tags.access)) return 'access=no';
  return null;
}

/** May the app suggest this road for this route? */
export const carRoad = (tags, routeTags) => notForCars(tags, routeTags) === null;

/** Offered, but only for reaching places on it (access=destination and the like): the review screen warns about it.
 *  A more specific yes for the route's own vehicle (psv=yes) lifts it. */
export function destinationOnly(tags = {}, routeTags = {}) {
  const own = ownAccess(tags, routeTags.route);
  if (own) return own.value === 'destination';
  return [tags.access, tags.vehicle, tags.motor_vehicle, tags.motorcar].includes('destination');
}
