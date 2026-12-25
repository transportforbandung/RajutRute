import { cleanRef as C, entranceHints as H } from '../src/core/facilities.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const e = (id, tags) => ({ id, tags });
ok('clean', C(' a 1 '), 'A1');
ok('several', C('a1, a2;A1'), 'A1;A2');
ok('empty', C(''), '');
ok(
  'repeat found',
  H(e(1, { ref: 'a1' }), [e(2, { ref: 'A1;A2' }), e(3, { ref: 'B' })]),
  '[{"type":"ref_already_used","ref":"A1","by":2}]',
);
ok('A and A1 differ', H(e(1, { ref: 'A' }), [e(2, { ref: 'A1' })]), '[]');
const r = 'train_station_entrance';
ok(
  'entry A + exit A fine',
  H(e(1, { ref: 'A', railway: r, entrance: 'entrance' }), [e(2, { ref: 'A', railway: r, entrance: 'exit' })]),
  '[]',
);
ok(
  'exit A twice flagged',
  H(e(1, { ref: 'A', railway: r, entrance: 'exit' }), [e(2, { ref: 'A', railway: r, entrance: 'exit' })])
    .map((x) => x.type)
    .join(),
  'ref_already_used',
);
ok(
  'train A + MRT A fine',
  H(e(1, { ref: 'A', railway: r }), [e(2, { ref: 'A', railway: 'subway_entrance' })]),
  '[]',
);
ok(
  'no type = yes',
  H(e(1, { ref: 'A', railway: r }), [e(2, { ref: 'A', railway: r, entrance: 'yes' })]).length + '',
  '1',
);
ok('station name', H(e(1, { name: 'Stasiun Bandung' }), [], 'Bandung'), '[{"type":"name_is_station_name"}]');
ok('code typed as name', H(e(1, { name: 'Pintu A1' })), '[{"type":"name_looks_like_ref","ref":"A1"}]');
ok('real name fine', H(e(1, { name: 'Pintu Utara' }), [], 'Bandung'), '[]');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
