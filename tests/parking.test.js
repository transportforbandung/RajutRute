import {
  rateToTags as R,
  tagsToRate as B,
  setFee as F,
  setRate as SR,
  costOf as C,
  fieldsForParking as P,
} from '../src/core/facilities.js';
let bad = 0;
const ok = (t, g, e) => {
    g = typeof g === 'string' ? g : JSON.stringify(g);
    bad += g !== e;
    console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
  },
  H = (first, next, max) => ({
    type: 'hourly',
    first,
    ...(next != null && { next }),
    ...(max != null && { max }),
  });
ok('flat', R({ type: 'flat', amount: 3000 }), '{"charge":"3000 IDR"}');
ok('same every hour', R(H(2000)), '{"charge":"2000 IDR/hour"}');
ok(
  'first then next',
  R(H(5000, 3000)),
  '{"charge":"5000 IDR/hour","charge:conditional":"3000 IDR/hour @ (stay > 1 hour)"}',
);
ok(
  'with daily max',
  R(H(5000, 3000, 20000))['charge:conditional'],
  '3000 IDR/hour @ (stay > 1 hour); 20000 IDR @ (stay > 6 hours)',
);
ok(
  'max between hours',
  R(H(5000, 3000, 19000))['charge:conditional'],
  '3000 IDR/hour @ (stay > 1 hour); 19000 IDR @ (stay > 5 hours)',
);
for (const r of [
  { type: 'flat', amount: 3000 },
  H(2000),
  H(5000, 3000),
  H(5000, 3000, 19000),
  H(2000, null, 10000),
])
  ok('round trip', B(R(r)), JSON.stringify(r));
ok('foreign format kept', B({ charge: 'Rp 5.000/jam' }), '{"type":"other"}');
ok(
  'hand-written condition kept',
  B({ charge: '5000 IDR/hour', 'charge:conditional': '0 IDR @ (Su)' }),
  '{"type":"other"}',
);
ok('spaces accepted', B({ charge: '5000 IDR / hour' }), '{"type":"hourly","first":5000}');
ok(
  'free clears rate, keeps access',
  F({ access: 'customers', fee: 'yes', charge: '3000 IDR' }, 'no'),
  '{"access":"customers","fee":"no"}',
);
ok('max below first refused', SR({ fee: 'yes' }, H(5000, 3000, 2000)), '{"fee":"yes"}');
ok(
  'cost 1,3,10 h',
  [1, 3, 10].map((h) => C(H(5000, 3000, 20000), h)),
  '[5000,11000,20000]',
);
ok(
  'motorcycle has no park and ride',
  P('motorcycle_parking')
    .map((f) => f.key)
    .join(),
  'covered,access,fee,charge,capacity,operator',
);
// tags must mean the same as the form: evaluate them independently
let diff = 0,
  n = 0;
const ev = (t, h) => {
  let c = 0,
    cap = null;
  const base = +t.charge.split(' ')[0];
  let nx = base;
  for (const p of (t['charge:conditional'] || '').split('; ').filter(Boolean)) {
    const v = +p.split(' ')[0],
      m = +/stay > (\d+)/.exec(p)[1];
    if (p.includes('/hour @')) nx = v;
    else if (h > m) cap = v;
  }
  for (let i = 1; i <= h; i++) c += i === 1 ? base : nx;
  return cap ?? c;
};
for (let f = 1000; f <= 10000; f += 1000)
  for (let x = 1000; x <= f; x += 1000)
    for (let m = f; m <= 40000; m += 1500)
      for (let h = 1; h <= 24; h++) {
        n++;
        if (ev(R(H(f, x, m)), h) !== C(H(f, x, m), h)) diff++;
      }
ok('tags agree with form in ' + n + ' cases, differences', diff + '', '0');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
