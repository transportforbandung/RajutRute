import { pairStops } from '../src/core/bus-stops.js';
import { orderStops } from '../src/core/route-editing.js';
const n = (id, name, x = 0, y = 0, tags = {}) => ({
  type: 'node',
  id,
  lat: -6.9 + y / 111320,
  lon: 107.6 + x / 110500,
  tags: { ...(name ? { name } : {}), bus: 'yes', ...tags },
});
const A = (id, ...r) => ({ id, members: r.map((ref) => ({ type: 'node', ref })) });
let bad = 0;
const T = (t, P, S, ar, exp) => {
  const o = Object.fromEntries(
    [...pairStops(P, S, ar)].map(([k, l]) => [
      k.slice(5),
      l
        .map((x) => x.stop.id + (x.auto ? '' : '?'))
        .sort()
        .join(),
    ]),
  );
  const ok = JSON.stringify(o) === JSON.stringify(exp);
  bad += !ok;
  console.log(ok ? 'ok  ' : 'FAIL', t, JSON.stringify(o), ok ? '' : 'expected ' + JSON.stringify(exp));
};
T('simple pair by name', [n(1, 'Halte Dago')], [n(10, 'Dago', 5)], [], { 1: '10' });
// [Owner] a stop_area holding two halte: each stop position goes only to the platform its name belongs to
T(
  'area with two halte: Toko Mas ABC is not offered to Dalem Kaum',
  [n(1, 'Dalem Kaum'), n(2, 'Toko Mas ABC', 0, -116)],
  [n(10, 'Dalem Kaum', 4), n(11, 'Toko Mas ABC', 4, -116)],
  [A(9, 1, 2, 10, 11)],
  { 1: '10', 2: '11' },
);
T(
  'area where no name fits: still offered, not chosen',
  [n(1, 'Dalem Kaum')],
  [n(10, 'Jalan Asia Afrika', 4)],
  [A(9, 1, 10)],
  { 1: '10?' },
);
// "Cikoko Arah Timur" (Jakarta, MT Haryono): the direction is a mark, the place name is Cikoko
T('direction in the platform name only', [n(1, 'Cikoko Arah Timur')], [n(10, 'Cikoko', 5)], [], { 1: '10' });
T(
  'both directions: each its own stop position',
  [n(1, 'Cikoko Arah Timur'), n(2, 'Cikoko Arah Barat', 0, 30)],
  [n(10, 'Cikoko Arah Timur', 5), n(11, 'Cikoko Arah Barat', 5, 30)],
  [A(9, 1, 2, 10, 11)],
  { 1: '10', 2: '11' },
);
T('direction to a place', [n(1, 'Cikoko Arah Kampung Melayu')], [n(10, 'Cikoko', 5)], [], { 1: '10' });
T('same as the side word alone', [n(1, 'Cikoko Timur')], [n(10, 'Cikoko Arah Timur', 5)], [], { 1: '10' });
T(
  'area, unnamed -> all platforms',
  [n(1, 'Alun-Alun A'), n(2, 'Alun-Alun B', 0, 20)],
  [n(10, '', 5), n(11, '', 5, 20)],
  [A(9, 1, 2, 10, 11)],
  { 1: '10,11', 2: '10,11' },
);
T(
  'area, plain name -> all',
  [n(1, 'Alun-Alun A'), n(2, 'Alun-Alun B')],
  [n(10, 'Alun Alun', 5)],
  [A(9, 1, 2, 10)],
  { 1: '10', 2: '10' },
);
T(
  'area, numbered -> own platform',
  [n(1, 'Leuwipanjang 1'), n(2, 'Leuwipanjang 2')],
  [n(10, 'Leuwipanjang 1'), n(11, 'Leuwipanjang 2'), n(12, 'Leuwipanjang')],
  [A(9, 1, 2, 10, 11, 12)],
  { 1: '10,12', 2: '11,12' },
);
T('small spelling difference', [n(1, 'Halte Cicaheum')], [n(10, 'Cicaheum', 5)], [A(9, 1, 10)], { 1: '10' });
T(
  'area, odd name -> offered, not automatic',
  [n(1, 'Terminal Cicaheum')],
  [n(10, 'Jalur Kedatangan', 5), n(11, '', 6)],
  [A(9, 1, 10, 11)],
  { 1: '10?,11' },
);
T('area wins over same name outside', [n(1, 'Dago')], [n(10, '', 5), n(11, 'Dago', 8)], [A(9, 1, 10)], {
  1: '10',
});
T('area without stop positions -> name', [n(1, 'Dago')], [n(11, 'Dago', 8)], [A(9, 1)], { 1: '11' });
T(
  'position in another area not taken',
  [n(1, 'Dago'), n(2, 'Dago', 0, 30)],
  [n(10, 'Dago', 5, 30)],
  [A(9, 2, 10)],
  { 1: '', 2: '10' },
);
T('same name far away', [n(1, 'Dago')], [n(10, 'Dago', 400)], [], { 1: '' });
T('unnamed, no area: near / far', [n(1, 'Dago'), n(2, 'Simpang', 500)], [n(10, '', 12), n(11, '', 560)], [], {
  1: '10',
  2: '',
});
T(
  'train position ignored',
  [n(1, 'Stasiun Bandung')],
  [n(10, 'Stasiun Bandung', 5, 0, { bus: undefined, train: 'yes', railway: 'stop' })],
  [A(9, 1, 10)],
  { 1: '' },
);
T(
  'different stops, similar names',
  [n(1, 'Pasteur 1'), n(2, 'Pasteur 2', 0, 40)],
  [n(10, 'Pasteur 1', 5), n(11, 'Pasteur 2', 5, 40)],
  [],
  { 1: '10', 2: '11' },
);
T('no area: named + unnamed near', [n(1, 'Dago')], [n(10, 'Dago', 5), n(11, '', 10)], [], { 1: '10,11?' });
T('no area: unnamed platform', [n(1, '')], [n(10, 'Dago', 5), n(11, 'Dago', 60)], [], { 1: '10' });
T(
  'no area: both sides share a name',
  [n(1, 'Dago'), n(2, 'Dago', 0, 20)],
  [n(10, 'Dago', 5), n(11, 'Dago', 5, 20)],
  [],
  { 1: '10,11', 2: '10,11' },
);
T('no area: unnamed between two stops', [n(1, 'Dago'), n(2, 'Simpang', 20)], [n(10, '', 10)], [], {
  1: '10',
  2: '10',
});
// Cawang Sentral (live, 2026-12-25): the main platform's bays are in the stop_area, the feeder platform's own stop
// position is not. The feeder platform must still find it by name; the bays are only offered to it, never picked.
T(
  'stop_area bays, feeder stop position outside the area',
  [n(1, 'Cawang Sentral'), n(2, 'Cawang Sentral 1', 30, 10)],
  [n(10, 'Cawang Sentral', 0, 3, { local_ref: 'A-B-C' }), n(11, 'Cawang Sentral', 0, -3, { local_ref: 'N-P-R' }), n(12, 'Cawang Sentral 1', 31, 10)],
  [A(9, 1, 2, 10, 11)],
  { 1: '10,11', 2: '10?,11?,12' },
);
// dual carriageway: both unnamed positions open to both platforms; the route decides
const P = [n(1, 'Dago', 0, 5), n(2, 'Dago', 0, -25)],
  S = [n(10, '', 0, 0), n(11, '', 0, -20)],
  pr = pairStops(P, S, [A(9, 1, 2, 10, 11)]);
const pos = new Map([
  ['w', [-6.9, 107.599]],
  [10, [S[0].lat, S[0].lon]],
  ['e', [-6.9, 107.601]],
]);
const r = orderStops(['w', 10, 'e'], pos, [
  { name: 'north platform', at: [P[0].lat, P[0].lon], stops: pr.get('node/1').map((x) => x.stop.id) },
]);
console.log(
  pr.get('node/1').length,
  'options, route picks',
  r[0].stop,
  r[0].stop === 10 ? 'ok' : (bad++, 'FAIL'),
);
console.log(bad ? bad + ' failed' : 'all passed');

if (bad) process.exitCode = 1;
