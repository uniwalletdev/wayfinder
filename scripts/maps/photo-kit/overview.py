#!/usr/bin/env python3
# OpenStreetMap round the hospital drawn north up on a metre grid, to read
# against the photo of its sign (.claude/skills/map-photo/SKILL.md):
# buildings (hospital ones pink) with the last four digits of their way id,
# roads and paths, car parks, entrances and bus stops.
#
#   python3 scripts/maps/photo-kit/overview.py <osm.json> <out.png> <x0> <x1> <y0> <y1> <px per m> [turn deg]
#
# x0..x1, y0..y1: metres east and north of the origin osm.py fetched round.
# turn: turns the drawing (a sign drawn with a road along its bottom is often
# not north up); positions are still read in unturned metres.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from osm import Osm
from PIL import Image, ImageDraw, ImageFont

o = Osm(sys.argv[1]); out = sys.argv[2]
X0, X1, Y0, Y1, S = map(float, sys.argv[3:8])
A = math.radians(float(sys.argv[8]) if len(sys.argv) > 8 else 0)
def g(x, y): return (x * math.cos(A) + y * math.sin(A), -x * math.sin(A) + y * math.cos(A))
img = Image.new("RGB", (int((X1 - X0) * S), int((Y1 - Y0) * S)), "white"); dr = ImageDraw.Draw(img)
try: font = ImageFont.truetype("DejaVuSans.ttf", 10)
except OSError: font = ImageFont.load_default()
def P(x, y): gx, gy = g(x, y); return ((gx - X0) * S, (Y1 - gy) * S)
for v in range(int(X0 // 10) * 10, int(X1) + 1, 10):
    dr.line([((v - X0) * S, 0), ((v - X0) * S, img.size[1])], fill=(225, 230, 240) if v % 50 else (170, 180, 230))
    if v % 50 == 0: dr.text(((v - X0) * S + 2, 2), str(v), fill=(0, 0, 200), font=font)
for v in range(int(Y0 // 10) * 10, int(Y1) + 1, 10):
    dr.line([(0, (Y1 - v) * S), (img.size[0], (Y1 - v) * S)], fill=(225, 230, 240) if v % 50 else (170, 180, 230))
    if v % 50 == 0: dr.text((2, (Y1 - v) * S + 2), str(v), fill=(200, 0, 100), font=font)
rel = {}
for rid, t, mem in o.R:
    if t.get("building"):
        for _, ref, role in mem: rel[ref] = role
for wid, (nds, t) in o.W.items():
    pts = [P(*p) for p in o.wpts(wid)]
    if len(pts) < 2: continue
    if t.get("building") or wid in rel:
        col = (200, 60, 60) if t.get("building") == "hospital" or wid in rel else (120, 120, 120)
        dr.polygon(pts, outline=col, fill=(250, 225, 225) if col[0] == 200 and rel.get(wid) != "inner" else None)
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        dr.text((cx - 10, cy - 5), (t.get("name") or "")[:18] + " " + wid[-4:], fill=(150, 0, 0), font=font)
    elif t.get("highway"):
        foot = t.get("highway") in ("footway", "path", "steps", "pedestrian", "corridor")
        dr.line(pts, fill=(0, 140, 0) if foot else (90, 90, 90), width=2 if foot else 3)
        if t.get("name"): dr.text(pts[len(pts) // 2], t["name"], fill=(0, 0, 0), font=font)
    elif t.get("amenity") == "parking":
        dr.polygon(pts, outline=(80, 80, 200))
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        dr.text((cx, cy), "P " + wid[-4:], fill=(0, 0, 200), font=font)
    elif t.get("amenity") == "hospital":
        dr.line(pts, fill=(200, 0, 200), width=1)
for nid, v in o.N.items():
    t = v[2]
    if t.get("entrance") or t.get("highway") == "bus_stop" or t.get("amenity") in ("pharmacy", "cafe", "toilets"):
        x, y = P(*o.m_of(v[0], v[1])); dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(0, 150, 0) if t.get("entrance") else (0, 100, 200))
        what = t.get("entrance") and f"door {t.get('name') or t['entrance']}" or t.get("name") or t.get("amenity") or "bus"
        dr.text((x + 5, y - 5), f"{what} {nid[-4:]}" + (" L" + t["level"] if t.get("level") else ""), fill=(0, 100, 0), font=font)
img.save(out)
print(out, img.size)
