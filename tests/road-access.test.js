// Road access: only roads open to cars are suggested for road routes ([Owner, 2026-12-25]).
import { notForCars, carRoad, destinationOnly, limitOf } from '../src/core/road-access.js';
import { usableWay } from '../src/core/route-repair.js';
import { roadPasses } from '../src/core/stop-routes.js';
let bad = 0;
const ok = (t, g, e) => {
  g = typeof g === 'string' ? g : JSON.stringify(g);
  bad += g !== e;
  console.log(g === e ? 'ok  ' : 'FAIL', t, '->', g === e ? g : g + ' expected ' + e);
};
const why = (tags) => String(notForCars(tags));
ok('primary road', why({ highway: 'primary' }), 'null');
ok('link road', why({ highway: 'trunk_link' }), 'null');
ok('service road', why({ highway: 'service' }), 'null');
ok('motorcar=no', why({ highway: 'residential', motorcar: 'no' }), 'motorcar=no');
ok('motor_vehicle=no', why({ highway: 'tertiary', motor_vehicle: 'no' }), 'motor_vehicle=no');
ok('motor_vehicle=no beats motorcar unset', why({ highway: 'service', motor_vehicle: 'no', bus: 'yes' }), 'motor_vehicle=no');
ok('vehicle=no', why({ highway: 'residential', vehicle: 'no' }), 'vehicle=no');
ok('access=no', why({ highway: 'service', access: 'no' }), 'access=no');
ok('access=no but motorcar=yes', why({ highway: 'service', access: 'no', motorcar: 'yes' }), 'null');
ok('access=private is still a road', why({ highway: 'service', access: 'private' }), 'null');
ok('living street', why({ highway: 'living_street' }), 'living_street');
ok('living street with motorcar=yes', why({ highway: 'living_street', motorcar: 'yes' }), 'null');
ok('living street with motor_vehicle=yes', why({ highway: 'living_street', motor_vehicle: 'yes' }), 'null');
ok('under construction', why({ highway: 'construction', construction: 'primary' }), 'construction');
ok('proposed', why({ highway: 'proposed' }), 'construction');
ok('minor works on an open road', why({ highway: 'secondary', construction: 'minor' }), 'null');
for (const h of ['pedestrian', 'footway', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'corridor', 'platform'])
  ok(`not a road: ${h}`, why({ highway: h }), 'not-a-road');
ok('no highway', why({ railway: 'rail' }), 'not-a-road');
ok('road area', why({ highway: 'service', area: 'yes' }), 'area');
ok('busway kept for buses', why({ highway: 'busway', motor_vehicle: 'no' }), 'null');
ok('carRoad', [carRoad({ highway: 'primary' }), carRoad({ highway: 'footway' })], '[true,false]');
// both places that suggest roads use it
const bus = { route: 'bus' };
ok('route repair: living street refused', usableWay({ highway: 'living_street' }, bus), 'false');
ok('route repair: motorcar=no refused', usableWay({ highway: 'residential', motorcar: 'no' }, bus), 'false');
ok('route repair: residential offered', usableWay({ highway: 'residential' }, bus), 'true');
ok('route repair: train still uses tracks', usableWay({ railway: 'rail' }, { route: 'train' }), 'true');
const way = (id, tags) => ({ id, nodes: [1, 2], tags });
ok(
  'new halte: only car roads near it',
  roadPasses([way(1, { highway: 'primary', oneway: 'yes' }), way(2, { highway: 'pedestrian' }), way(3, { highway: 'residential', motor_vehicle: 'no' }), way(4, { highway: 'service' })]).map((p) => p.way.id),
  '[1,4,4]',
);
// the route's own vehicle ([Owner, 2026-12-25])
const B = { route: 'bus' }, A = { route: 'share_taxi' }, M = { route: 'minibus' };
const bw = (tags, r) => String(notForCars(tags, r));
const dewi = { highway: 'tertiary', access: 'no', psv: 'designated', oneway: 'yes' }; // Jalan Dewi Sartika, Bandung
ok('psv only road: angkot', bw(dewi, A), 'null');
ok('psv only road: bus', bw(dewi, B), 'null');
ok('psv only road: no route given', bw(dewi, {}), 'access=no');
ok('motor_vehicle=no, bus=yes: bus', bw({ highway: 'primary', motor_vehicle: 'no', bus: 'yes' }, B), 'null');
ok('motor_vehicle=no, bus=yes: angkot', bw({ highway: 'primary', motor_vehicle: 'no', bus: 'yes' }, A), 'motor_vehicle=no');
ok('living street, psv=yes', bw({ highway: 'living_street', psv: 'yes' }, A), 'null');
ok('bus=no', bw({ highway: 'residential', bus: 'no' }, B), 'bus=no');
ok('psv=no', bw({ highway: 'residential', psv: 'no' }, A), 'psv=no');
ok('psv=no but bus=yes: bus (more specific wins)', bw({ highway: 'residential', psv: 'no', bus: 'yes' }, B), 'null');
ok('bus=no does not stop an angkot', bw({ highway: 'residential', bus: 'no' }, A), 'null');
ok('parking aisle', bw({ highway: 'service', service: 'parking_aisle' }, B), 'service=parking_aisle');
ok('drive-through', bw({ highway: 'service', service: 'drive-through' }, A), 'service=drive-through');
ok('other service roads', bw({ highway: 'service', service: 'alley' }, A), 'null');
ok('low bridge for a bus', bw({ highway: 'primary', maxheight: '3.2' }, B), 'maxheight');
ok('same bridge for an angkot', bw({ highway: 'primary', maxheight: '3.2' }, A), 'null');
ok('maxheight in feet', bw({ highway: 'primary', maxheight: "10'6\"" }, B), 'maxheight');
ok('maxheight none or default', [bw({ highway: 'primary', maxheight: 'none' }, B), bw({ highway: 'primary', maxheight: 'default' }, B)], '["null","null"]');
ok('weak bridge for a bus', bw({ highway: 'secondary', maxweight: '8' }, B), 'maxweight');
ok('weak bridge in kg for a minibus', bw({ highway: 'secondary', maxweight: '3000 kg' }, M), 'maxweight');
ok('strong enough', bw({ highway: 'secondary', maxweight: '20 t', maxheight: '4.5 m' }, B), 'null');
ok('limits', [limitOf('3.5'), limitOf('3,8 m'), limitOf('5000 kg'), limitOf('none')], '[3.5,3.8,5,null]');
ok('busway: bus yes, angkot no', [bw({ highway: 'busway' }, B), bw({ highway: 'busway' }, A)], '["null","bus-only"]');
ok('busway open to psv: angkot', bw({ highway: 'busway', psv: 'yes' }, A), 'null');
ok('destination: offered', bw({ highway: 'residential', access: 'destination' }, B), 'null');
ok('destination: warned', destinationOnly({ highway: 'residential', access: 'destination' }, B), 'true');
ok('destination lifted by bus=yes', destinationOnly({ highway: 'residential', access: 'destination', bus: 'yes' }, B), 'false');
ok('motor_vehicle=destination warned', destinationOnly({ highway: 'residential', motor_vehicle: 'destination' }, A), 'true');
ok('plain road not warned', destinationOnly({ highway: 'residential' }, B), 'false');
ok('route repair uses the route type', [usableWay(dewi, A), usableWay({ highway: 'residential', bus: 'no' }, B)], '[true,false]');
console.log(bad ? bad + ' failed' : 'all passed');
if (bad) process.exitCode = 1;
