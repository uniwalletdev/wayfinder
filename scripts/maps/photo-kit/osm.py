#!/usr/bin/env python3
# OpenStreetMap round a hospital, for building its map by hand from a photo of
# its sign (.claude/skills/map-photo/SKILL.md).
#
#   python3 scripts/maps/photo-kit/osm.py fetch <lat> <lng> <radius m> <out.json>
#
# fetches everything OpenStreetMap has within the radius (its own API's map
# call: the Overpass mirrors are often down) and keeps it as
#   {"origin": [lat, lng], "nodes": {id: [lat, lng, tags]},
#    "ways": {id: [[node ids], tags]}, "rels": [[id, tags, [[type, ref, role]]]]}
# Import it for metres east and north of the origin:
#   sys.path.insert(0, "scripts/maps/photo-kit"); from osm import Osm
#   o = Osm("osm.json"); o.m_of(lat, lng); o.wpts(way_id); o.poly(way_id); o.node_m(node_id)
import json, math, sys, urllib.request
import xml.etree.ElementTree as ET

API = "https://api.openstreetmap.org/api/0.6/map?bbox={},{},{},{}"
UA = "findway-photo-kit/1 (hospital wayfinding maps)"


def fetch(lat, lng, radius, out):
    dlat = radius / 111320
    dlng = radius / (111320 * math.cos(math.radians(lat)))
    url = API.format(round(lng - dlng, 6), round(lat - dlat, 6), round(lng + dlng, 6), round(lat + dlat, 6))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        root = ET.fromstring(r.read())
    tags = lambda e: {t.get("k"): t.get("v") for t in e.findall("tag")}
    nodes = {n.get("id"): [float(n.get("lat")), float(n.get("lon")), tags(n)] for n in root.findall("node")}
    ways = {w.get("id"): [[nd.get("ref") for nd in w.findall("nd")], tags(w)] for w in root.findall("way")}
    rels = [[r.get("id"), tags(r), [[m.get("type"), m.get("ref"), m.get("role")] for m in r.findall("member")]] for r in root.findall("relation")]
    json.dump({"origin": [lat, lng], "nodes": nodes, "ways": ways, "rels": rels}, open(out, "w"))
    print(f"{len(nodes)} nodes, {len(ways)} ways, {len(rels)} relations within {radius} m of {lat}, {lng} -> {out}")


class Osm:
    def __init__(self, path, origin=None):
        d = json.load(open(path))
        self.d, self.N, self.W, self.R = d, d["nodes"], d["ways"], d["rels"]
        self.lat0, self.lng0 = origin or d["origin"]
        self.k = math.cos(math.radians(self.lat0))

    # Metres east and north of the origin, and back.
    def m_of(self, lat, lng):
        return ((lng - self.lng0) * 111320 * self.k, (lat - self.lat0) * 111320)

    def ll_of(self, x, y):
        return (self.lat0 + y / 111320, self.lng0 + x / (111320 * self.k))

    def node_m(self, nid):
        return self.m_of(*self.N[nid][:2])

    def wpts(self, wid):
        return [self.m_of(*self.N[n][:2]) for n in self.W[wid][0] if n in self.N]

    def poly(self, wid):
        from shapely.geometry import Polygon
        p = Polygon(self.wpts(wid))
        return p if p.is_valid else p.buffer(0)

    # Ways and nodes whose tags match, e.g. find(building="hospital") or
    # find(name=lambda v: "Wing" in v).
    def find(self, kind="ways", **want):
        src = self.W if kind == "ways" else self.N
        out = []
        for i, v in src.items():
            t = v[1] if kind == "ways" else v[2]
            if all((f(t.get(k)) if callable(f) and t.get(k) is not None else t.get(k) == f) for k, f in want.items()):
                out.append(i)
        return out


if __name__ == "__main__":
    if len(sys.argv) == 6 and sys.argv[1] == "fetch":
        fetch(float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5])
    else:
        print("usage: osm.py fetch <lat> <lng> <radius m> <out.json>")
        sys.exit(1)
