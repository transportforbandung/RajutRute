// Opening a route: reading what the user typed, and what kind of relation came back.
import { parseRelationRef, relationKind } from '../src/core/route-ref.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const p = (s) => parseRelationRef(s);

ok('plain id', p('4432958'), '{"id":4432958}');
ok('spaces around', p('  4432958 \n'), '{"id":4432958}');
ok('r prefix', p('r4432958'), '{"id":4432958}');
ok('relation/ID', p('relation/4432958'), '{"id":4432958}');
ok('relation ID', p('Relation 4432958'), '{"id":4432958}');
ok('osm.org link', p('https://www.openstreetmap.org/relation/4432958'), '{"id":4432958,"server":"live"}');
ok('link with map view', p('https://www.openstreetmap.org/relation/4432958#map=15/-6.9/107.6'), '{"id":4432958,"server":"live"}');
ok('history link', p('https://www.openstreetmap.org/relation/4432958/history'), '{"id":4432958,"server":"live"}');
ok('link without https', p('openstreetmap.org/relation/4432958'), '{"id":4432958,"server":"live"}');
ok('short osm.org', p('http://osm.org/relation/4432958'), '{"id":4432958,"server":"live"}');
ok('osm.org short link', p('osm.org/relation/5'), '{"id":5,"server":"live"}');
ok('dev server link', p('https://master.apis.dev.openstreetmap.org/relation/12'), '{"id":12,"server":"dev"}');

ok('empty', p(''), '{"error":"empty"}');
ok('null', p(null), '{"error":"empty"}');
ok('a way', p('w123'), '{"error":"not-relation"}');
ok('a node link', p('https://www.openstreetmap.org/node/123'), '{"error":"not-relation"}');
ok('zero', p('0'), '{"error":"invalid"}');
ok('too long', p('12345678901234567'), '{"error":"invalid"}');
ok('minus', p('-5'), '{"error":"invalid"}');
ok('decimal', p('12.5'), '{"error":"invalid"}');
ok('other site', p('https://evil.example/relation/123'), '{"error":"invalid"}');
ok('look-alike host', p('https://openstreetmap.org.evil.example/relation/123'), '{"error":"invalid"}');
ok('script address', p('javascript:alert(1)'), '{"error":"invalid"}');
ok('not a link', p('angkot ciroyom'), '{"error":"invalid"}');
ok('changeset link', p('https://www.openstreetmap.org/changeset/123'), '{"error":"invalid"}');
ok('Arabic-Indic digits refused', p('١٢٣'), '{"error":"invalid"}');

const rel = (tags, members = []) => ({ type: 'relation', id: 1, tags, members });
const v2 = { 'public_transport:version': '2' };
ok('PTv2 bus route', relationKind(rel({ type: 'route', route: 'bus', ...v2 })), '{"kind":"route"}');
ok('PTv2 train route', relationKind(rel({ type: 'route', route: 'train', ...v2 })), '{"kind":"route"}');
ok('angkot as share_taxi, no version tag: opens, marked', relationKind(rel({ type: 'route', route: 'share_taxi' })), '{"kind":"route","noVersion":true}');
ok('PTv1 refused', relationKind(rel({ type: 'route', route: 'bus', 'public_transport:version': '1' })), '{"kind":"not-ptv2","version":"1"}');
ok('odd version refused', relationKind(rel({ type: 'route', route: 'bus', 'public_transport:version': '2.0' })), '{"kind":"not-ptv2","version":"2.0"}');
ok('hiking route', relationKind(rel({ type: 'route', route: 'hiking' })), '{"kind":"other-route","route":"hiking"}');
ok('route without route= refused', relationKind(rel({ type: 'route', ...v2 })), '{"kind":"no-mode"}');
ok('railway infrastructure is not transit', relationKind(rel({ type: 'route', route: 'railway' })), '{"kind":"other-route","route":"railway"}');
ok('multipolygon', relationKind(rel({ type: 'multipolygon' })), '{"kind":"other","type":"multipolygon"}');
ok('no tags', relationKind({ type: 'relation', id: 1, members: [] }), '{"kind":"other","type":""}');
const children = new Map([[7, { tags: { name: 'A → B', ref: '12' } }]]);
ok(
  'route master lists its routes, names when loaded',
  relationKind(
    rel({ type: 'route_master', route_master: 'bus' }, [
      { type: 'relation', ref: 7, role: '' },
      { type: 'relation', ref: 8, role: '' },
      { type: 'way', ref: 9, role: '' },
    ]),
    (t, id) => (t === 'relation' ? children.get(id) : undefined),
  ),
  '{"kind":"master","routes":[{"id":7,"name":"A → B","ref":"12"},{"id":8,"name":"","ref":""}]}',
);

process.exitCode = bad ? 1 : 0;
