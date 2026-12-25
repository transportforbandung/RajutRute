import { emoneyState as S, setEmoney as E } from '../src/core/facilities.js';
let bad = 0;
const ok = (t, g, e) => {
    g = String(g);
    bad += g !== e;
    console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
  },
  B = { lat: -6.914, lon: 107.602 },
  J = { lat: -6.2, lon: 106.82 },
  k = (t) =>
    Object.keys(t)
      .map((x) => x.replace('payment:', ''))
      .join();
ok('Bandung: 4 cards', k(E({}, 'yes', B)), 'ep_mandiri_emoney,ep_flazz,ep_brizzi,ep_tapcash');
ok('Jakarta: + JakCard', k(E({}, 'yes', J)), 'ep_mandiri_emoney,ep_flazz,ep_brizzi,ep_tapcash,ep_jakcard');
ok('state yes', S(E({}, 'yes', J), J), 'yes');
ok('old partial data', S({ 'payment:ep_flazz': 'yes' }, B), 'partial');
ok('unknown', S({}, B), 'null');
ok(
  'no',
  JSON.stringify(E({ 'payment:ep_flazz': 'yes', ref: '1' }, 'no', B)),
  '{"ref":"1","payment:electronic_purses":"no"}',
);
ok('state no', S(E({}, 'no', B), B), 'no');
ok('back to unknown', k(E(E({}, 'yes', J), null, J)), '');
ok('recorded "no" kept', E({ 'payment:ep_brizzi': 'no' }, 'yes', B)['payment:ep_brizzi'], 'no');
ok('jak_lingko untouched', E({ 'payment:jak_lingko': 'yes' }, 'yes', J)['payment:jak_lingko'], 'yes');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
