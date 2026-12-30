"""Extract a compact regional index of facilities from an OSM PBF using pyosmium."""
import collections
import gzip
import json
from pathlib import Path
import sys
import osmium as osm

categories = ("school", "hospital", "college", "clinic", "kindergarten", "university")
records = []
filters = [(tag, kind) for tag in ("amenity", "healthcare", "building") for kind in categories]
data = osm.FileProcessor(sys.argv[1]).with_locations("sparse_mem_array").with_areas(
    osm.filter.TagFilter(*filters)
).with_filter(osm.filter.TagFilter(*filters))
for item in data:
    if not (item.is_node() or item.is_area()):
        continue
    tags = item.tags
    if tags.get("disused") == "yes" or tags.get("construction") or tags.get("abandoned") == "yes":
        continue
    kind = next(k for tag, k in filters if tags.get(tag) == k)
    name = tags.get("name:en") or tags.get("name") or ""
    if item.is_node():
        records.append([kind, name, [[round(item.location.lat,6), round(item.location.lon,6)]]])
    else:
        for ring in item.outer_rings():
            coords = [[round(n.lat,6),round(n.lon,6)] for n in ring if n.location.valid()]
            if len(coords)>=4:
                records.append([kind, name, coords])
print(collections.Counter(row[0] for row in records))
target = Path("server/data/kerala.json.gz")
with gzip.open(target, "wt", encoding="utf-8") as stream:
    json.dump(records, stream, ensure_ascii=False, separators=(",", ":"))
print(target, target.stat().st_size)
