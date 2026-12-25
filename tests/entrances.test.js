import { snapEntrance as S } from '../src/core/stations.js';
const C = Math.cos((6.9 * Math.PI) / 180),
  N = (id, x, y, tags) => ({ id, lat: -6.9 + y / 111320, lon: 107.6 + x / (111320 * C), tags }),
  T = (x, y) => N(0, x, y);
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const base = [
  N(1, 0, 0),
  N(2, 40, 0),
  N(3, 40, 20),
  N(4, 0, 20),
  N(5, 40, 40),
  N(6, 0, 40),
  N(7, 20, -10),
  N(8, 20, 10),
];
const A = { id: 'A', nodes: [1, 2, 3, 4, 1] },
  B = { id: 'B', nodes: [4, 3, 5, 6, 4] },
  P = { id: 'P', nodes: [7, 8], tags: { highway: 'footway' } };
const go = (x, y, o = {}, opt) =>
  S(
    T(x, y),
    {
      outlines: [A, B],
      paths: o.paths || [],
      nodes: new Map([...base, ...(o.extra || [])].map((n) => [n.id, n])),
      points: o.points || [],
    },
    opt,
  );
const xy = (r) =>
    [((r.lon - 107.6) * 111320 * C).toFixed(1), ((r.lat + 6.9) * 111320).toFixed(1)]
      .join()
      .replace(/-0\.0/g, '0.0'),
  ins = (r) => r.inserts.map((i) => i.way + i.index).join();
let r = go(10, -4);
ok('sticks to wall', r.action + ' ' + xy(r) + ' ' + ins(r) + ' ' + r.tags.entrance, 'insert 10.0,0.0 A1 yes');
r = go(10, 4);
ok('sticks from inside too', xy(r), '10.0,0.0');
r = go(10, -15);
ok('too far: free point', r.action + ' ' + r.tags.entrance, 'free undefined');
r = go(10, -4, {}, { stick: false });
ok('switch off: free point', r.action, 'free');
r = go(10, 22);
ok('shared wall: both buildings', ins(r), 'A3,B1');
r = go(0.5, -0.5);
ok('at a corner: uses corner', r.action + r.node, 'tag-node1');
r = go(21.5, -3, { paths: [P] });
ok('path through wall: joins both', xy(r) + ' ' + ins(r) + ' ' + r.joinsPath, '20.0,0.0 A1,P1 true');
r = go(21.5, -3, { paths: [{ ...P, tags: { highway: 'footway', bridge: 'yes' } }] });
ok('bridge not joined', r.joinsPath, 'false');
r = go(10, -4, { points: [N(90, 10.5, 0.2, { railway: 'train_station_entrance' })] });
ok('already there', r.action + r.node, 'use-existing90');
r = go(10, -4, { points: [N(90, 17, 0, { railway: 'train_station_entrance' })] });
ok('another one 7 m away: mentioned', r.action + ' ' + r.nearby, 'insert 90');
r = S(T(1.5, -1), {
  outlines: [A],
  nodes: new Map([...base, N(1, 0, 0, { entrance: 'main' })].map((n) => [n.id, n])),
});
ok('existing door keeps entrance=main', r.action + ' ' + r.tags.entrance, 'tag-node main');
r = go(10, -4, {}, { kind: 'subway' });
ok('MRT entrance', r.tags.railway, 'subway_entrance');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
