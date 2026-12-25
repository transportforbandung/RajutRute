import {
  fieldsFor as F,
  togglePole as P,
  poleState as S,
  completeness as C,
  setField as T,
  facilityHints as H,
} from '../src/core/facilities.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const k = (x) => x.map((f) => f.key).join();
ok(
  'bus stop',
  k(F('platform', 'bus')),
  'pole,shelter,bench,bin,lit,departures_board,tactile_paving,wheelchair',
);
ok(
  'train platform has no pole',
  k(F('platform', 'train')),
  'shelter,bench,bin,lit,departures_board,tactile_paving,wheelchair',
);
ok('station: access only', k(F('station', 'train')), 'tactile_paving,wheelchair,wheelchair:description');
ok(
  'note is optional',
  C({ tactile_paving: 'yes', wheelchair: 'limited' }, 'station', 'train'),
  '{"done":2,"total":2,"missing":[]}',
);
ok('no note on platform', k(F('platform', 'train')).includes('description'), 'false');
ok('two poles', P(P({}, 'totem'), 'flag'), '{"pole":"totem;flag"}');
ok('untick one', P({ pole: 'totem;flag' }, 'totem'), '{"pole":"flag"}');
ok('no -> type replaces no', P({ pole: 'no' }, 'flag'), '{"pole":"flag"}');
ok('untick last = unknown', P({ pole: 'flag', name: 'X' }, 'flag'), '{"name":"X"}');
ok('unknown value kept', P({ pole: 'custom' }, 'flag'), '{"pole":"custom;flag"}');
ok('pole=no exists false', S({ pole: 'no' }).exists, 'false');
ok('unknown', S({}).exists, 'null');
ok('pole=yes asks type', S({ pole: 'yes' }).needsType, 'true');
ok('unknown removes tag only', T({ bench: 'no', ref: '1' }, 'bench', null), '{"ref":"1"}');
ok('completeness', C({ pole: 'yes', shelter: 'no', bench: 'yes' }, 'platform', 'bus').done, '2');
ok(
  'hints',
  H({
    platforms: [{ id: 1, tags: { wheelchair: 'no' } }],
    station: { id: 9, tags: { wheelchair: 'yes', bench: 'yes' } },
  })
    .map((x) => x.type)
    .join(),
  'station_accessible_but_no_platform,belongs_on_platform',
);
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
