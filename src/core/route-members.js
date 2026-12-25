// ROUTE MEMBERS: the only way to turn an OSM member list into stops and roads, and back.
// Members the app does not understand are kept, shown and flagged. They leave the route only when the user removes them.
const WAY_ROLES = new Set(['', 'forward', 'backward', 'hail_and_ride', 'route']);
const STOP_ROLE = /^(stop|platform)(_entry_only|_exit_only)?$/;
const key = (m) => `${m.type}/${m.ref}`;

/** getElement(type, id) may return undefined when not loaded. Returns {stops, ways, others, flags}; every member is in exactly one list. */
export function readMembers(members, getElement = () => undefined) {
  const stops = [];
  const ways = [];
  const others = [];
  const flags = [];
  members.forEach((m, i) => {
    const t = getElement(m.type, m.ref)?.tags || {};
    const platform =
      t.public_transport === 'platform' || t.railway === 'platform' || t.highway === 'platform';
    if (STOP_ROLE.test(m.role)) stops.push(m);
    else if (m.type === 'way' && WAY_ROLES.has(m.role) && !platform) {
      ways.push(m);
      if (m.role === 'forward' || m.role === 'backward' || m.role === 'route')
        flags.push({ type: 'old_role', member: key(m), role: m.role });
    } else {
      // remember the member before it, and which of its appearances (an object can be listed twice)
      const prev = i ? key(members[i - 1]) : null;
      const nth = members.slice(0, i).filter((x) => key(x) === prev).length;
      others.push({ member: m, after: prev, nth });
      const why =
        ['station', 'halt'].includes(t.railway) || t.public_transport === 'station'
          ? 'station_as_member'
          : platform
            ? 'platform_without_role'
            : 'unknown_member';
      flags.push({ type: why, member: key(m), role: m.role });
    }
  });
  return { stops, ways, others, flags };
}

/** stops: [{type, ref, role}], wayIds: in driving order, repeats allowed. Keeps the role of every road that stays, and every other member. */
export function writeMembers(before, { stops, wayIds }) {
  const roles = new Map();
  for (const w of before.ways) (roles.get(w.ref) || roles.set(w.ref, []).get(w.ref)).push(w.role);
  const out = [
    ...stops.map(({ type, ref, role }) => ({ type, ref, role })),
    ...wayIds.map((ref) => {
      const r = roles.get(ref);
      return { type: 'way', ref, role: r ? (r.length > 1 ? r.shift() : r[0]) : '' };
    }),
  ];
  for (const { member, after, nth } of before.others) {
    const places = out.flatMap((m, i) => (key(m) === after ? [i + 1] : []));
    const at = after === null ? 0 : (places[nth - 1] ?? places.at(-1) ?? 0);
    out.splice(after !== null && at === 0 ? out.length : at, 0, member); // its neighbour is gone: put it at the end
  }
  return out;
}
/** Safety net for the review screen: members that disappeared although the user did not remove them. Must be empty. */
export function lostMembers(members, next, removedByUser = []) {
  const left = new Set([...next.map(key), ...removedByUser]);
  return [...new Set(members.map(key))].filter((k) => !left.has(k));
}
