// Runs the real osm-api library against a fake server.
import { createClient as K, toOsc, writeAllowed } from '../src/osm/client.js';
import { seal } from '../src/core/upload-guard.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const DEV = 'https://master.apis.dev.openstreetmap.org';
const store = {};
globalThis.localStorage = {
  getItem: (k) => store[k] ?? null,
  setItem: (k, v) => (store[k] = v),
  removeItem: (k) => delete store[k],
};
const signIn = () => (store.__osmAuth = JSON.stringify({ accessToken: 'SECRET' }));
const R = (b, ct = 'text/plain', s = 200) => new Response(b, { status: s, headers: { 'Content-Type': ct } });
const J = (o, s) => R(JSON.stringify(o), 'application/json; charset=utf-8', s),
  X = (b) => R(b, 'application/xml; charset=utf-8');
const unzip = async (b) =>
  typeof b === 'string'
    ? b
    : b instanceof Blob
      ? new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : String(b ?? '');
let log = [],
  over = {},
  saved = '';
globalThis.fetch = async (url, o = {}) => {
  const path = url.replace(DEV, ''),
    body = await unzip(o.body);
  log.push({ url, path, o, body });
  for (const [k, f] of Object.entries(over)) if (path.includes(k)) return f(path, body);
  if (path.includes('user/details')) return J({ user: { id: 7, display_name: 'A' } });
  if (path.endsWith('/create')) return R('100');
  if (path.endsWith('/upload')) {
    saved = body;
    return X('<diffResult version="0.6"><node old_id="-1" new_id="77" new_version="1"/></diffResult>');
  }
  if (path.endsWith('/download')) return X(saved.replaceAll('id="-1"', 'id="77"'));
  if (path.endsWith('/close') || path.endsWith('/revoke')) return R('');
  return J({ elements: [] });
};
const fails = async (p) => {
  try {
    await p();
    return 'allowed';
  } catch (e) {
    return e.kind || e.message;
  }
};
const name = 'Halte "A" <b>&\'x\' 🚍';
const S = (tags = { name }, o = {}) =>
  seal([{ action: 'create', type: 'node', id: -1, lat: -6.9, lon: 107.6, tags }], {
    uid: 7,
    comment: 'Tambah halte',
    ...o,
  });
const c = K({ server: 'dev', clientId: 'C', redirectUrl: 'https://x/land.html' });

ok('server must be chosen', await fails(async () => K({})), 'choose a server: dev or live');
signIn();
await c.relationFull(123);
await c.waysAtNode(4);
await c.relationsOf('way', 5);
await c.ways([1, 2]);
await c.area({ west: 107.6, south: -6.92, east: 107.61, north: -6.91 });
ok(
  'addresses, all on the dev server',
  log.map((l) => l.path.replace('/api/0.6/', '')),
  '["relation/123/full.json","node/4/ways.json","way/5/relations.json","ways.json?ways=1,2","map.json?bbox=107.600000%2C-6.920000%2C107.610000%2C-6.910000"]',
);
ok(
  'reading never sends the token',
  log.some((l) => /SECRET/.test(JSON.stringify(l.o.headers))),
  'false',
);
ok(
  'redirects refused, no cookies',
  log.every((l) => l.o.redirect === 'error' && l.o.credentials === 'omit'),
  'true',
);
ok('bad id refused', await fails(() => c.relationFull('1/../x')), 'invalid id');
ok(
  'large area refused',
  await fails(() => c.area({ west: 107, south: -7, east: 108, north: -6 })),
  'zoom in first',
);
over = { way: () => J({ error: 'Forbidden' }, 403) };
ok('refusal sent as JSON is an error', await fails(() => c.wayFull(1)), 'error');
over = { way: () => R('gone', 'text/plain', 410) };
ok('deleted road', await fails(() => c.wayFull(1)), 'deleted');

over = {};
log = [];
signIn();
const r = await c.upload(S());
ok('uploaded and verified', [r.changeset, r.ids.get('node/-1'), r.different], '[100,77,[]]');
ok(
  'steps, ending with revoke',
  log.map((l) => l.o.method || 'GET').join() + ' ' + log.map((l) => l.path.split('/').pop()).join(),
  'GET,PUT,POST,PUT,GET,POST details.json,create,upload,close,download,revoke',
);
ok('logged out locally too', store.__osmAuth === undefined, 'true');
ok(
  'token only to OSM, never in an address',
  log.every((l) => l.url.startsWith(DEV + '/') && !l.url.includes('SECRET')),
  'true',
);
ok(
  'changeset tags',
  [...log[1].body.matchAll(/k="(\w+)"/g)].map((m) => m[1]),
  '["created_by","comment","upload_id"]',
);
signIn();
log = [];
await c.upload(S(), { uploadId: 'stored-before-sending' });
ok('the caller\'s upload_id is the one sent', /k="upload_id" v="stored-before-sending"/.test(log.find((l) => l.path.endsWith('/create'))?.body ?? ''), 'true');
signIn();
log = [];
const evil =
  '"/></node></create><delete><node id="1" version="1"/></delete><create><node id="-5"><tag k="a" v="';
await c.upload(S({ name: evil }));
const up = log.find((l) => l.path.endsWith('/upload')).body;
ok(
  'XML injection stays text',
  [(up.match(/<node /g) || []).length, (up.match(/<tag /g) || []).length],
  '[1,1]',
);

signIn();
log = [];
const t = S();
t.change[0].tags.name = 'HACKED';
ok(
  'tampered change: nothing is sent',
  [await fails(() => c.upload(t)), log.filter((l) => /changeset/.test(l.path)).length],
  '["the change differs from what was reviewed",0]',
);
signIn();
log = [];
over = { 'user/details': () => J({ user: { id: 8 } }) };
ok(
  'other account: nothing is sent',
  [await fails(() => c.upload(S())), log.filter((l) => /changeset/.test(l.path)).length],
  '["the logged-in account changed: review again",0]',
);
signIn();
over = { '/download': () => X(saved.replaceAll('id="-1"', 'id="77"').replace('🚍', 'HACKED')) };
ok('stored data differs: reported', (await c.upload(S())).different, '["node/77"]');
signIn();
over = { '/download': () => R('x', 'text/plain', 500) };
ok('check impossible: says so, upload still counts', [(await c.upload(S())).different, 100], '[null,100]');
signIn();
over = { '/upload': () => R('Version mismatch', 'text/plain', 409) };
ok('conflict', await fails(() => c.upload(S())), 'conflict');
signIn();
over = { '/upload': () => R('Upload has been blocked due to rate limiting', 'text/plain', 429) };
ok('hourly change limit: its own kind', await fails(() => c.upload(S())), 'rate-limit');
{
  // the empty changeset OSM opened for the refused upload is closed, found by its upload_id
  signIn();
  log = [];
  over = {
    '/upload': () => R('Upload has been blocked due to rate limiting', 'text/plain', 429),
    'changesets.json': () => {
      const id = /k="upload_id" v="([^"]+)"/.exec(log.find((l) => l.path.endsWith('/create'))?.body ?? '')?.[1];
      return J({ changesets: [{ id: 100, changes_count: 0, tags: { upload_id: id } }] });
    },
  };
  await fails(() => c.upload(S()));
  const close = log.find((l) => l.path.endsWith('/changeset/100/close'));
  ok('refused upload: its empty changeset is closed', [!!close, close?.o.method, close?.o.headers?.Authorization?.startsWith('Bearer ')], '[true,"PUT",true]');
  signIn();
  log = [];
  over = { '/upload': () => { throw new TypeError('lost'); }, 'changesets.json': () => J({ changesets: [{ id: 100, changes_count: 0, tags: { upload_id: /k="upload_id" v="([^"]+)"/.exec(log.find((l) => l.path.endsWith('/create'))?.body ?? '')?.[1] } }] }) };
  await fails(() => c.upload(S()));
  ok('lost connection: nothing is closed', log.some((l) => l.path.endsWith('/close')), 'false');
  over = {};
}
signIn();
let posts = 0,
  key;
over = {
  '/upload': () => {
    posts++;
    throw new TypeError('lost');
  },
};
const e = await c.upload(S()).catch((x) => x);
key = e.uploadId;
ok('lost connection: unknown, sent once', [e.kind, posts], '["unknown-result",1]');
over = {
  'changesets.json': () =>
    J({
      changesets: [
        { id: 99, changes_count: 1, tags: {} },
        { id: 100, changes_count: 1, tags: { upload_id: key } },
      ],
    }),
};
ok('then found by its upload id', await c.findUpload(key, 7), '{"changeset":100,"changes":1}');
let mark;
signIn();
over = {
  '/close': () => R('already closed', 'text/plain', 409),
  '/create': (x, b) => {
    mark = /upload_id" v="([^"]+)/.exec(b)[1];
    return R('100');
  },
  'changesets.json': () => J({ changesets: [{ id: 100, changes_count: 1, tags: { upload_id: mark } }] }),
};
const z1 = await c.upload(S()).catch((x) => x);
ok('saved although closing failed: not called a conflict', [z1.kind, z1.changeset], '["already-saved",100]');
let closes = 0;
signIn();
over = {
  '/upload': () => { throw new TypeError('Failed to fetch'); },
  '/close': () => (closes++, R('')),
  '/create': (x, b) => {
    mark = /upload_id" v="([^"]+)/.exec(b)[1];
    return R('101');
  },
  'changesets.json': () => J({ changesets: [{ id: 101, changes_count: 1, tags: { upload_id: mark } }] }),
};
const z2 = await c.upload(S()).catch((x) => x);
ok('saved but the answer was lost: found, and its changeset closed', [z2.kind, z2.changeset, closes], '["already-saved",101,1]');
over = { revoke: () => R('', 'text/plain', 500) };
signIn();
ok('failed revoke is reported', await c.logout(), 'false');
over = {};
let now = 0,
  max = 0;
over = {
  'full.json': async () => {
    max = Math.max(max, ++now);
    await new Promise((z) => setTimeout(z, 5));
    now--;
    return J({ elements: [] });
  },
};
await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => c.wayFull(i)));
ok('at most two downloads at once', max, '2');
const osc = toOsc([{ action: 'create', type: 'node', id: -1, lat: 1, lon: 2, tags: { name } }]);
ok(
  '.osc for JOSM, no changeset',
  [osc.includes('<create>'), osc.includes('changeset='), osc.includes('<b>')],
  '[true,false,false]',
);

// Owner's rule 3: no live login or upload from a development session or a preview
const W = (server, host, production = true) => writeAllowed(server, { host, production });
ok(
  'live: only a production build on a public address',
  [W('live', 'editor.transportforbandung.org'), W('live', 'editor.transportforbandung.org', false), W('live', undefined), W('live', '')],
  '[true,false,false,false]',
);
ok(
  'live: never local, private network or preview',
  ['localhost', '127.0.0.1', '[::1]', 'a.localhost', '192.168.1.5', '10.0.0.2', '172.20.1.1', 'pc.local', 'abc.rajutrute.pages.dev'].map((h) => W('live', h)),
  '[false,false,false,false,false,false,false,false,false]',
);
ok('dev server: allowed everywhere', [W('dev', '127.0.0.1', false), W('dev', undefined, false)], '[true,true]');
ok('unknown server: refused', W('staging', 'example.org'), 'false');
const before = log.length;
const live = K({ server: 'live', clientId: 'C', redirectUrl: 'https://x/land.html', host: '127.0.0.1', production: false });
ok('live client refuses login here', await fails(() => live.login()), 'not-allowed');
signIn();
ok('live client refuses upload here', await fails(() => live.upload(S())), 'not-allowed');
ok('and sends nothing', log.length - before, '0');
K({ server: 'dev', clientId: 'C', redirectUrl: 'https://x/land.html' }); // back to the dev server for anything after this
ok('no app registered: login refused', await fails(() => K({ server: 'dev' }).login()), 'setup');

console.log(bad ? bad + ' FAILED' : 'all passed');
if (bad) process.exitCode = 1;
