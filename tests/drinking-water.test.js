import {
  setWater as S,
  waterAnswer as A,
  showPayment as P,
  suggestOperators as O,
  setOperator as SO,
} from '../src/core/facilities.js';
let bad = 0;
const ok = (t, g, e) => {
    g = JSON.stringify(g);
    bad += g !== e;
    console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
  },
  w = { amenity: 'drinking_water' };
ok('paid area', S(w, 'access', 'customers'), '{"amenity":"drinking_water","access":"customers"}');
ok('open to all', S(w, 'access', 'yes').access, '"yes"');
ok(
  'paid area + free water are independent',
  S(S(w, 'access', 'customers'), 'fee', 'no'),
  '{"amenity":"drinking_water","access":"customers","fee":"no"}',
);
ok(
  'changing fee leaves access',
  S({ access: 'yes', fee: 'no' }, 'fee', 'yes'),
  '{"access":"yes","fee":"yes"}',
);
ok('public = open to all', A({ access: 'public' }, 'access'), '{"value":"yes"}');
ok('same meaning not rewritten', S({ access: 'permissive' }, 'access', 'yes'), '{"access":"permissive"}');
ok('unusual value shown', A({ access: 'private' }, 'access'), '{"value":null,"other":"private"}');
ok('unknown', S({ access: 'customers' }, 'access', null), '{}');
ok('payment only when paid', [P({ fee: 'yes' }), P({ fee: 'no' }), P({})], '[true,false,false]');
ok(
  'station suggests KAI',
  O('kereta', { rail: true }).map((o) => o.name),
  '["Kereta Api Indonesia"]',
);
ok('bus stop does not', O('', {}).length, '0');
ok(
  'nearby added',
  O('', { rail: true, nearby: { 'Perumda Tirtawening': 3 } }).map((o) => o.name),
  '["Perumda Tirtawening","Kereta Api Indonesia"]',
);
ok(
  'pick adds wikidata',
  SO({}, O('', { rail: true })[0]),
  '{"operator":"Kereta Api Indonesia","operator:wikidata":"Q2745027"}',
);
ok('typed name clears old id', SO({ operator: 'x', 'operator:wikidata': 'Q1' }, 'Y'), '{"operator":"Y"}');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
