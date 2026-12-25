// Stops along a route from Overpass (owner's exception, 2026-12-26): the query, reading the answer, and the tries. No network:
// a fake fetch answers.
import { stopsQuery, readIds, OVERPASS } from '../src/core/overpass-stops.js';
import { overpassStopIds } from '../src/osm/overpass.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};

// query
const q = stopsQuery([30, 10, 20, 10, -5, 1.5, 'x']);
ok('only valid road ids, once each', q.includes('way(id:30,10,20)->.r;'), 'true');
ok('15 m around the roads', (q.match(/around\.r:15\)/g) || []).length, '3');
ok('ids only', q.trim().endsWith('out ids;'), 'true');
ok('stop_areas of the stops', q.includes('rel(bn.s)["public_transport"="stop_area"]'), 'true');
ok('json and a timeout', q.startsWith(`[out:json][timeout:${OVERPASS.timeout}];`), 'true');
ok('no roads, no query', stopsQuery([-1, 0]), 'null');
ok('too many roads, no query', stopsQuery(Array.from({ length: OVERPASS.maxWays + 1 }, (_, i) => i + 1)), 'null');

// answers
ok('ids read and sorted', readIds({ elements: [{ type: 'node', id: 5 }, { type: 'node', id: 2 }, { type: 'way', id: 9 }, { type: 'relation', id: 3 }, { type: 'node', id: 5 }] }), '{"ok":true,"ids":{"node":[2,5],"way":[9],"relation":[3]},"count":4}');
ok('odd entries ignored', readIds({ elements: [{ type: 'area', id: 1 }, { type: 'node', id: -1 }, { type: 'node', id: '7' }, null, { type: 'way', id: 4, tags: { name: '<b>x</b>' } }] }).ids, '{"node":[],"way":[4],"relation":[]}');
ok('a remark is a failure', readIds({ elements: [{ type: 'node', id: 1 }], remark: 'runtime error: Query timed out' }), '{"ok":false,"why":"remark"}');
ok('nothing found', readIds({ elements: [] }), '{"ok":false,"why":"empty"}');
ok('not an answer', readIds('<html>'), '{"ok":false,"why":"invalid"}');

// tries
const answer = (status, body) => async () => ({ ok: status === 200, status, json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
const run = async (answers, extra = {}) => {
  const log = [];
  let i = 0;
  const r = await overpassStopIds([1, 2], {
    fetchFn: async (url, opt) => {
      log.push(`try ${opt.method} ${opt.credentials} ${opt.referrerPolicy} ${opt.headers.Authorization ? 'TOKEN' : 'no-token'}`);
      return answers[Math.min(i++, answers.length - 1)]();
    },
    wait: async (ms) => log.push(`wait ${ms / 1000}`),
    ...extra,
  });
  return { r, log };
};
let x = await run([answer(200, { elements: [{ type: 'node', id: 1 }] })]);
ok('first try works', x.r.ok + ' ' + x.log.length, 'true 1');
ok('no token, no cookies, no referrer', x.log[0], 'try POST omit no-referrer no-token');
x = await run([answer(429, {}), answer(504, {}), answer(200, { elements: [{ type: 'way', id: 8 }] })]);
ok('429, 504, then works', x.r.ok + ' ' + x.log.filter((l) => l.startsWith('wait')).join(','), 'true wait 5,wait 15');
x = await run([answer(200, { elements: [] })]);
ok('empty every time: all tries, then why', x.r.why + ' ' + x.log.filter((l) => l.startsWith('try')).length, `empty ${OVERPASS.tries}`);
ok('pauses 5, 15, 30', x.log.filter((l) => l.startsWith('wait')).join(','), 'wait 5,wait 15,wait 30');
x = await run([async () => { throw new TypeError('Failed to fetch'); }]);
ok('network down', x.r.why, 'network');
x = await run([answer(200, 'not json')]);
ok('broken answer', x.r.why, 'invalid');
x = await run([answer(503, {})]);
ok('last status kept', x.r.why, '503');
const ctl = new AbortController();
let thrown = '';
try {
  await overpassStopIds([1], { signal: ctl.signal, fetchFn: async () => { ctl.abort(); throw new DOMException('aborted', 'AbortError'); }, wait: async () => {} });
} catch (e) {
  thrown = e.name;
}
ok('cancel stops at once', thrown, 'AbortError');
const none = await overpassStopIds([], { fetchFn: async () => { throw new Error('sent'); } });
ok('no roads, no request', none.why, 'no-roads');

process.exitCode = bad ? 1 : 0;
