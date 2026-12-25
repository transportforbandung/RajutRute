import { readMembers as R, writeMembers as W, lostMembers as L } from '../src/core/route-members.js';
let bad = 0;
const ok = (t, g, e) => {
  g = JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g.slice(0, 120) : g + ' expected ' + e);
};
const E = { 'node/90': { tags: { railway: 'station' } }, 'way/80': { tags: { railway: 'platform' } } },
  get = (t, i) => E[`${t}/${i}`];
const p = (s) =>
  s.split(' ').map((x) => {
    const [k, role = ''] = x.split(':'),
      [t, ref] = [k[0], +k.slice(1)];
    return { type: { n: 'node', w: 'way', r: 'relation' }[t], ref, role };
  });
const s = (l) => l.map((m) => m.type[0] + m.ref + (m.role ? ':' + m.role : '')).join(' ');
const M = p('n1:stop n2:platform w80:platform n90 w10 w11:forward w12 w80 r5:guide');
const r = R(M, get);
ok(
  'sorted into lists',
  [s(r.stops), s(r.ways), s(r.others.map((o) => o.member))],
  '["n1:stop n2:platform w80:platform","w10 w11:forward w12","n90 w80 r5:guide"]',
);
ok(
  'flags',
  r.flags.map((f) => f.type),
  '["station_as_member","old_role","platform_without_role","unknown_member"]',
);
const same = { stops: r.stops, wayIds: [10, 11, 12] };
ok('untouched route stays identical', s(W(r, same)) === s(M), 'true');
ok(
  'road replaced: the rest survives',
  s(W(r, { ...same, wayIds: [10, 20, 12] })),
  '"n1:stop n2:platform w80:platform n90 w10 w20 w12 w80 r5:guide"',
);
ok(
  'neighbour removed: kept at the end',
  s(W(r, { ...same, wayIds: [10, 11] })),
  '"n1:stop n2:platform w80:platform n90 w10 w11:forward w80 r5:guide"',
);
ok(
  'road used twice keeps each role',
  s(W(R(p('w1:forward w2 w1:backward')), { stops: [], wayIds: [1, 2, 1] })),
  '"w1:forward w2 w1:backward"',
);
ok('unknown first member', s(W(R(p('r7:x w1')), { stops: [], wayIds: [1] })), '"r7:x w1"');
ok('nothing lost', L(M, W(r, same)), '[]');
ok('loss is noticed', L(M, p('n1:stop w10')).includes('node/90'), 'true');
ok('removed by the user is fine', L(p('n1:stop w10'), p('w10'), ['node/1']), '[]');
let diff = 0;
for (let k = 0; k < 2000; k++) {
  let x = k * 7919 + 1;
  const rnd = (n) => ((x = (x * 1103515245 + 12345) % 2147483648) >> 8) % n,
    roles = ['', 'forward', 'stop', 'platform', 'guide', 'hail_and_ride'];
  const m = Array.from({ length: 12 }, () => ({
      type: ['node', 'way', 'relation'][rnd(3)],
      ref: rnd(9) + 1,
      role: roles[rnd(6)],
    })),
    q = R(m);
  const n = W(q, { stops: q.stops, wayIds: q.ways.map((w) => w.ref) });
  if (n.length !== m.length || s(n).split(' ').sort().join() !== s(m).split(' ').sort().join()) diff++;
}
ok('2000 random routes: members or roles lost', diff, '0');
console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
