import { tapWay as T, openPoints as O } from '../src/core/route-editing.js';
let bad = 0;
const ok = (t, g, e) => {
  g = String(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const W = {
    a: ['A', 'B'],
    b: ['B', 'J'],
    c: ['J', 'K'],
    l: ['K', 'L'],
    m: ['L', 'K'],
    e: ['J', 'M'],
    f: ['M', 'Z'],
    x: ['B', 'J'],
  },
  W1 = { l: { oneway: 'yes' }, m: { oneway: 'yes' } };
const way = (k) => ({ id: k, nodes: W[k], tags: W1[k] || {} }),
  R = (s) => s.split(' ').map((k) => ({ way: way(k[0]), reversed: k[1] === '-' }));
const t = (k, r, o) => {
  const x = T(way(k), R(r), o);
  return (
    x.action +
    (x.useAgain ? ':' + x.useAgain.map((u) => u.at + (u.reversed ? '-' : '+') + '@' + u.insert).join() : '')
  );
};
ok('new road', t('c', 'a b'), 'add');
ok('middle road of a normal route', t('b', 'a b c'), 'remove');
ok('last road', t('c', 'a b c'), 'remove');
ok('first road', t('a', 'a b c'), 'remove');
ok('loop came back to the spur: ask', t('c', 'a b c l m'), 'ask:end-@5');
ok('same state, unrelated road', t('a', 'a b c l m'), 'remove');
ok('then used twice, route moved on', t('c', 'a b c l m c- e f'), 'ask-which');
ok('gap touches a used road: ask', t('c', 'a b c l m e f'), 'ask:gap-@5');
ok(
  'one-way road cannot be reused backwards',
  (() => {
    W1.c = { oneway: 'yes' };
    const r = t('c', 'a b c l m');
    delete W1.c;
    return r;
  })(),
  'remove',
);
ok('finished round trip', t('l', 'l m'), 'remove');
ok('finished round trip has no open points', O(R('l m')).length, '0');
ok('last road, turning circle: ask', t('c', 'a b c', { canTurnBack: (n) => n === 'K' }), 'ask:end-@3');
ok('gap edges just remove', t('b', 'a b e f'.replace('e ', '')), 'remove');
ok('start touches a later road: ask', t('c', 'l m c- e'), 'ask:start+@0');
console.log(bad ? bad + ' FAILED' : 'all passed');

if (bad) process.exitCode = 1;
