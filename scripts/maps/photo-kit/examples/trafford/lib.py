import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
from shapely.geometry import Polygon, Point
d = json.load(open(WORK + "/osm.json")); N = d["nodes"]; W = d["ways"]
LAT0, LON0 = 53.4541, -2.3707; K = math.cos(math.radians(LAT0))
def m_of(la, lo): return ((lo - LON0) * 111320 * K, (la - LAT0) * 111320)
def wpts(wid): return [m_of(*N[n][:2]) for n in W[wid][0] if n in N]
