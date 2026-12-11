import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
from shapely.geometry import Polygon, Point
d = json.load(open(WORK + "/osm.json")); N = d["nodes"]; W = d["ways"]
LAT0, LON0 = 51.5033, -0.0868; K = math.cos(math.radians(LAT0))
def m_of(la, lo): return ((lo - LON0) * 111320 * K, (la - LAT0) * 111320)
A = math.radians(-32)
def I(xi, yi):  # a point of gvr.png (OSM turned 32 degrees, 3 px a metre) to world metres
    ge, gn = -290 + xi / 3, 200 - yi / 3
    return (ge * math.cos(A) - gn * math.sin(A), ge * math.sin(A) + gn * math.cos(A))
def toI(x, y):
    ge, gn = x * math.cos(A) + y * math.sin(A), -x * math.sin(A) + y * math.cos(A)
    return ((ge + 290) * 3, (200 - gn) * 3)
def wpts(wid): return [m_of(*N[n][:2]) for n in W[wid][0] if n in N]
BLD = {w: Polygon(wpts(w)) for w, (nds, t) in W.items() if (t.get("building") or t.get("building:part")) and len(wpts(w)) >= 4}
BLD = {w: p if p.is_valid else p.buffer(0) for w, p in BLD.items()}
def at(xi, yi):
    pt = Point(I(xi, yi)); return [(w, W[w][1].get("name"), W[w][1].get("building")) for w, p in BLD.items() if p.contains(pt)]
