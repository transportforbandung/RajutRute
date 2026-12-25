import { serviceType as G, setServiceType as S } from '../src/core/route-details.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
ok(
  'commuter train',
  S({ ref: '1' }, 'train', 0).tags,
  '{"ref":"1","service":"commuter","passenger":"suburban"}',
);
ok('read by service', G({ service: 'high_speed' }, 'train'), '{"index":3}');
ok('read by passenger only', G({ passenger: 'regional' }, 'train'), '{"index":1}');
ok('tourist train shown as-is', G({ service: 'tourism' }, 'train'), '{"other":"service=tourism"}');
ok('metropolitan bus', S({}, 'bus', 1).tags, '{"bus":"suburban"}');
ok('interurban read as intercity', G({ bus: 'interurban' }, 'bus'), '{"index":2}');
ok(
  'minibus protected',
  S({ bus: 'minibus' }, 'bus', 0),
  '{"tags":{"bus":"minibus"},"blocked":"bus=minibus"}',
);
ok('back to unknown', S({ bus: 'urban' }, 'bus', null).tags, '{}');
ok('tram: no question', G({}, 'tram'), '{}');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
