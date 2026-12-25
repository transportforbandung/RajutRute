"""Weekly job: railway stations of Java, Sumatra and Sulawesi -> public/stations.json. Run by .github/workflows/stations.yml.
Usage: python scripts/build-stations.py java.osm.pbf sumatra.osm.pbf sulawesi.osm.pbf public/stations.json
       (any number of .osm.pbf extracts, the output file last; needs: pip install "osmium>=4")
Only used to SHOW station buttons. Tapping one always loads live data from OSM.
Neighbouring extracts overlap at their borders: a station found in more than one is kept once.

Two passes, so memory stays small: a node location index for a whole island does not fit on an ordinary computer.
1. Station nodes, and the node ids of station areas (ways). The tag filter runs inside osmium, not in Python.
2. Only those node ids, to place each area at the centre of its outline."""
import json, os, sys
import osmium
from osmium.filter import TagFilter, IdFilter

KEEP = ('railway', 'station', 'name', 'ref', 'network', 'train', 'subway', 'light_rail')
out = {}    # (type, id) -> station
areas = {}  # way id -> (tags, [node ids])

def wanted(t):
    return t.get('railway') in ('station', 'halt') and t.get('station') not in ('miniature', 'funicular')

def small(t):
    return {k: t[k] for k in KEEP if k in t}

if len(sys.argv) < 3:
    sys.exit('usage: build-stations.py EXTRACT.osm.pbf [MORE.osm.pbf ...] OUTPUT.json')
srcs, dst = sys.argv[1:-1], sys.argv[-1]
if not dst.endswith('.json'):
    sys.exit('refused: the last argument must be the output .json file')

# 1. stations as points, and the outlines of stations mapped as areas, from every extract
for src in srcs:
    for o in osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_filter(TagFilter(('railway', 'station'), ('railway', 'halt'))):
        t = dict(o.tags)
        if not wanted(t):
            continue
        if o.is_node():
            out[('node', o.id)] = {'type': 'node', 'id': o.id, 'lat': round(o.location.lat, 6), 'lon': round(o.location.lon, 6), 'tags': small(t)}
        elif o.is_way():
            areas.setdefault(o.id, (small(t), [n.ref for n in o.nodes]))

# 2. positions of the outline nodes only; an outline on a border may have nodes in more than one extract
need = {n for _, ns in areas.values() for n in ns}
where = {}
if need:
    for src in srcs:
        for n in osmium.FileProcessor(src, osmium.osm.NODE).with_filter(IdFilter(need)):
            where[n.id] = (n.location.lat, n.location.lon)
for wid, (tags, ns) in areas.items():
    p = [where[n] for n in ns if n in where]
    if p:
        lat = (min(a for a, _ in p) + max(a for a, _ in p)) / 2
        lon = (min(b for _, b in p) + max(b for _, b in p)) / 2
        out[('way', wid)] = {'type': 'way', 'id': wid, 'lat': round(lat, 6), 'lon': round(lon, 6), 'tags': tags}

out = sorted(out.values(), key=lambda s: (s['type'], s['id']))
# A broken download must never empty the map: refuse when a fifth or more of the stations vanished.
if os.path.exists(dst):
    old = len(json.load(open(dst, encoding='utf-8')))
    if len(out) < old * 0.8:
        sys.exit(f'refused: only {len(out)} stations, previously {old}')
elif not out:
    sys.exit('refused: no stations found')
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(out), 'stations')
