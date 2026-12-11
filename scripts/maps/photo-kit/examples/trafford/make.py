# Builds data/curated/trafford.json from the site map and directory on
# Trafford General Hospital's signs (a photo a visitor sent through the app,
# read by eye) and OpenStreetMap.
# Worked example, kept for reference (.claude/skills/map-photo/SKILL.md): the
# generator that built data/curated/trafford.json by hand. It ran in a scratch
# folder (WORK) holding osm.json (scripts/maps/photo-kit/osm.py fetch) and the
# crops and fit it names, which are not kept; run from the repository's root.
import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
import numpy as np
HERE = WORK + "/"
sys.path.insert(0, HERE)
from lib import N, W, d, m_of, wpts, LAT0, LON0
from shapely.geometry import Polygon, Point, LineString, MultiPolygon, box
from shapely.ops import unary_union
OUT = "data/curated/trafford.json"
SLUG = "trafford"

# Sign pixels (the ground-floor plan cropped from the photo) to metres east and
# north of 53.4541 N 2.3707 W: an affine fit through the Macmillan Unit, the
# Greenway Building, the Diabetes Centre, the Moorside Unit, the Main Entrance
# (OpenStreetMap node 8694728421) and Entrance 6 (node 8694453818); 5 m at
# worst. The first-floor plan is drawn to the same scale, 81 px right and
# 247 px down of where it would lie on the ground floor's.
A = np.load(HERE + "fit.npy")
_M = np.array([[A[0], A[1]], [A[3], A[4]]]); _Mi = np.linalg.inv(_M)
def g2m(gx, gy): return (A[0] * gx + A[1] * gy + A[2], A[3] * gx + A[4] * gy + A[5])
def m2g(x, y): v = _Mi @ np.array([x - A[2], y - A[5]]); return (float(v[0]), float(v[1]))

# Reference pixels: 0.125 m each, north up, offset 190 m west and 150 m north.
PPM = 8
XMIN, YMAX = -190.0, 150.0
def px(x, y): return [round((x - XMIN) * PPM, 1), round((YMAX - y) * PPM, 1)]
def world(p): return (p[0] / PPM + XMIN, YMAX - p[1] / PPM)
def G(gx, gy): return px(*g2m(gx, gy))
def node(nid): return px(*m_of(*N[nid][:2]))
def poly(w): p = Polygon(wpts(w)); return p if p.is_valid else p.buffer(0)

places = []
def add(name, kind, at, desc=None, floor="ground", **extra):
    p = {"name": name, "type": kind, "px": at, "floor": floor}
    if desc: p["description"] = desc
    p.update(extra)
    places.append(p)

paths = {"ground": [], "f1": []}
def indoor(name, pts, floor="ground"):
    paths[floor].append({"kind": "indoor", "name": name, "px": [G(*q) if isinstance(q, tuple) else q for q in pts], "join": False})

def enter(n): return f"Closest entrance: {n}."

# ---------------------------------------------------------------- ground floor
# Entrances. The sign numbers them; OpenStreetMap has 1 (the Main Entrance)
# and 6, and the Moorside Unit's.
MAIN = node("8694728421"); E6 = node("8694453818")
add("Main Entrance", "exit", MAIN, "Entrance 1, off the drop-off from Moorside Road. Between the Blue and Green Zones, with the way down to the Red Zone. From OpenStreetMap and the sign.", labelSide="left", labelDy=-30)
add("Entrance 4", "exit", G(281, 273), "On the west side, by car park C and Pathology: the closest entrance for the Blue Zone.", labelSide="left")
add("Entrance 5", "exit", G(613, 276), "On the north side, by car park D: the closest entrance for Green Outpatients, the Children's Resource Centre and the lift to the Elm Unit.", labelSide="left", labelDy=-20)
add("Entrance 6", "exit", E6, "On the east side, by car park E: the closest entrance for the Manchester Orthopaedic Centre, Pre Op Assessment and Wards 12a and 12b. From OpenStreetMap and the sign.", labelSide="right")
add("Entrance 8", "exit", G(790, 856), "On the south side, from car park A: the Park Unit's door.", labelSide="right")
add("Entrance 9", "exit", G(652, 780), "On the south side, from car park A: the closest entrance for most of the Red Zone.", labelSide="right")
add("Entrance 10", "exit", G(561, 793), "On the south side, from car park A: the Urgent Care Centre's door.", labelSide="left")

# The corridor through the Blue and Green Zones, and the way down from the
# Main Entrance to the Red Zone (sign pixels; branches start on its vertices).
indoor("Blue and Green Zones corridor", [(105, 402), (135, 402), (201, 402), (275, 402), (304, 402), (327, 402), (416, 402), (494, 401),
                                         (542, 400), (603, 400), (631, 400), (646, 400), (712, 400)])
indoor("Main Entrance to the Red Zone", [(494, 401), (494, 455), (494, 597), (494, 670), (494, 722)])
indoor("Main Entrance", [(494, 455), MAIN])

# Blue Zone.
BLUE = "Blue Zone, ground floor."
add("Pathology", "department", G(312, 250), f"{BLUE} {enter(4)}", labelSide="right")
indoor("To Pathology and Entrance 4", [(304, 402), (304, 273), (304, 262)])
indoor("Entrance 4", [(304, 273), (283, 273)])
add("Community Diagnostic Centre", "department", G(262, 360), f"{BLUE} The CDC. {enter(4)}", short="Community Diagnostic Centre", labelSide="left", labelMax=16)
indoor("To the Community Diagnostic Centre", [(275, 402), (275, 380)])
add("Cardio-Respiratory", "department", G(338, 352), f"{BLUE} {enter(4)}", labelSide="right")
indoor("To Cardio-Respiratory", [(327, 402), (327, 368)])
add("Bevan's Restaurant", "canteen", G(416, 340), f"{BLUE} {enter(4)}", labelSide="right")
indoor("To Bevan's Restaurant", [(416, 402), (416, 350)])
add("Chapel and Prayer Room", "other", G(135, 365), f"{BLUE} {enter(4)}", labelSide="above")
indoor("To the Chapel", [(135, 402), (135, 372)])
add("Ward 1 (Rheumatology)", "ward", G(135, 440), f"{BLUE} {enter(4)}", labelSide="below")
indoor("To Ward 1", [(135, 402), (135, 430)])
add("Ward 3 (INRU)", "ward", G(201, 440), f"{BLUE} {enter(4)}", labelSide="below")
indoor("To Ward 3", [(201, 402), (201, 430)])
LIFT_B = G(275, 421)
add("Lift, Blue Zone", "lift", LIFT_B, "Up to Wards 2, 4 and 6 on the first floor.", labelSide="right")
indoor("To the Blue Zone lift", [(275, 402), (275, 421)])
add("Diabetes Centre", "department", G(120, 312), f"An external building: its door is on its west side, off the path from car park C. {enter(4)}", labelSide="above", labelDy=-6)
add("Diabetes Centre entrance", "exit", G(88, 336), "From the path from car park C.", short="")
indoor("Diabetes Centre", [(88, 336), (104, 322), (120, 312)])
add("Bereavement Centre", "other", G(380, 70), f"An external building, north of Pathology: its door is at its west end. {enter(4)}", labelSide="right")
add("Bereavement Centre entrance", "exit", G(311, 68), "At its west end.", short="")
indoor("Bereavement Centre", [(311, 68), (380, 70)])

# Green Zone.
GREEN = "Green Zone, ground floor."
indoor("Entrance 5 to the Green Zone", [(613, 278), (613, 311)])
indoor("Green Zone, north corridor", [(596, 311), (613, 311), (646, 311), (653, 311), (688, 311)])
indoor("Green Zone, north corridor to the main corridor", [(646, 311), (646, 400)])
GO = (573, 342)
add("Green Outpatients", "department", G(*GO), f"{GREEN} Hand therapy, occupational therapy, physiotherapy and speech and language therapy. {enter(5)}", labelSide="left")
indoor("To Green Outpatients", [(596, 311), (596, 330)])
for i, (svc, nm) in enumerate([("Physiotherapy", "Physiotherapy"), ("Occupational Therapy", "Occupational therapy"), ("Hand Therapy", "Hand therapy"), ("Speech and Language Therapy", "Speech and language therapy")]):
    add(svc, "department", G(540 + 22 * i, 372), f"{GREEN} In Green Outpatients: the sign lists it there, not where in Green Outpatients it is. {enter(5)}", short="")
add("Children's Resource Centre", "department", G(712, 330), f"{GREEN} {enter(5)}", labelSide="right", labelMax=12)
LIFT_E = G(653, 293)
add("Lift to Elm Unit", "lift", LIFT_E, "Stairs and lift up to the Elm Unit on the first floor, just inside Entrance 5.", labelSide="right", labelDy=-12)
indoor("To the lift to the Elm Unit", [(653, 311), (653, 293)])
add("Ward 9 (High Care Unit)", "ward", G(542, 440), f"{GREEN} {enter('1, the Main Entrance')}", labelSide="below", short="Ward 9")
indoor("To Ward 9", [(542, 400), (542, 428)])
add("Ward 11 (Stroke Unit)", "ward", G(603, 440), f"{GREEN} {enter('1, the Main Entrance')}", labelSide="below", short="Ward 11")
indoor("To Ward 11", [(603, 400), (603, 428)])
LIFT_G = G(631, 419)
add("Lift, Green Zone", "lift", LIFT_G, "Up to Wards 12a and 12b on the first floor.", labelSide="right")
indoor("To the Green Zone lift", [(631, 400), (631, 419)])
indoor("Green Zone to Entrance 6", [(712, 400), (712, 457), (772, 457), (785, 457), E6])
add("Manchester Orthopaedic Centre", "department", G(745, 422), f"{GREEN} The MOC. {enter(6)}", labelSide="above", labelDy=-4, labelMax=14)
add("Pre Op Assessment", "department", G(735, 485), f"{GREEN} {enter(6)}", labelSide="below")
add("Trafford Elective Surgical Hub", "department", G(772, 457), f"TESH. The sign's directory lists it on the ground floor of the Green Zone, closest entrance 6, but its plan does not draw it: go in at Entrance 6 and follow the signs.", short="TESH", labelSide="above")

# Red Zone.
RED = "Red Zone, ground floor."
indoor("To the lift to Audiology and ENT", [(494, 597), (522, 572), (550, 572), (550, 594)])
LIFT_R = G(550, 594)
add("Lift to Audiology and ENT", "lift", LIFT_R, "Stairs and lift up to Audiology and ENT on the first floor.", labelSide="right", short="Lift to Audiology / ENT")
indoor("Red Zone, upper corridor", [(494, 670), (616, 670), (637, 670), (720, 670), (772, 670), (797, 670)])
indoor("Red Zone, Entrance 9 to the upper corridor", [(616, 670), (616, 757)])
indoor("Red Zone, lower corridor", [(561, 757), (616, 757), (652, 757), (685, 757)])
indoor("Entrance 10", [(561, 742), (561, 757), (561, 790)])
indoor("Entrance 9", [(652, 757), (652, 777)])
add("Radiology (X-Ray)", "department", G(495, 745), f"{RED} {enter(9)}", labelSide="left")
add("Urgent Care Centre", "department", G(561, 715), f"{RED} Its own door is Entrance 10, from car park A. {enter(10)}", labelSide="left", labelMax=12)
add("Phlebotomy (Blood Tests)", "department", G(637, 645), f"{RED} Blood tests. {enter(9)}", labelSide="above", labelMax=14)
indoor("To Phlebotomy", [(637, 670), (637, 655)])
add("Red Outpatients", "department", G(680, 740), f"{RED} {enter(9)}", labelSide="right")
add("Acute Medical Unit", "department", G(775, 630), f"{RED} The AMU. {enter(9)}", labelSide="above", labelDy=-4, labelMax=12)
indoor("To the Acute Medical Unit", [(772, 670), (772, 640)])
add("Antenatal Clinic", "department", G(830, 670), f"{RED} {enter(9)}", labelSide="below")
indoor("To Pharmacy", [(720, 670), (720, 642), (742, 618), (772, 603), (772, 572), (800, 572)])
add("Pharmacy", "pharmacy", G(812, 575), f"{RED} For hospital prescriptions only. {enter(9)}", labelSide="right")
indoor("Park Unit", [(790, 852), (790, 830), (790, 805)])
add("Park Unit", "department", G(790, 800), f"{RED} Endoscopy, the Medical Day Unit and Urology. Its own door is Entrance 8, from car park A; it is not joined to the rest of the Red Zone on the sign. {enter(8)}", labelSide="above", labelDy=-4)
for i, svc in enumerate(["Endoscopy", "Medical Day Unit", "Urology"]):
    q = (815 + 22 * i, 812)
    add(svc, "department", G(*q), f"{RED} In the Park Unit: the sign lists it there, not where in the Park Unit it is. {enter(8)}", short="")
    indoor(f"To {svc}", [(790, 812), q] if i == 0 else [(815 + 22 * (i - 1), 812), q])
indoor("Park Unit, east", [(790, 830), (790, 812)])

# Outside the main block.
GW = (747, 172)
add("Greenway Building", "other", G(*GW), "East of car park D, by the Bowers Avenue gate: the Macular Treatment Unit and Sleep Services. Its door is on its west side.", labelSide="right", labelDy=-20)
add("Greenway Building entrance", "exit", G(717, 212), "On its west side.", short="")
indoor("Greenway Building", [(717, 212), (747, 205), (747, 190), GW, (747, 150)])
add("Macular Treatment Unit", "department", G(747, 150), "In the Greenway Building.", short="")
add("Sleep Services", "department", G(747, 192), "In the Greenway Building.", short="")
add("Moorside Unit", "other", G(125, 770), "West of car park B, off Moorside Road. Its entrance is from OpenStreetMap.", labelSide="below")
MOOR = node("8694720699")
add("Moorside Unit entrance", "exit", MOOR, "From OpenStreetMap.", short="")
indoor("Moorside Unit", [MOOR, (125, 770)])
add("Macmillan Unit", "department", G(321, 835), "By car park B, off Moorside Road.", labelSide="right")

# Car parks: the sign marks disabled parking at A, B, D and E.
for nm, q, desc in [("A", (560, 860), "In front of the Red Zone, by entrances 8, 9 and 10. Disabled parking."),
                    ("B", (330, 688), "By the Moorside Unit and the Macmillan Unit. Disabled parking."),
                    ("C", (237, 180), "West of Pathology, by Entrance 4."),
                    ("D", (605, 180), "North of the Green Zone, by Entrance 5. Disabled parking."),
                    ("E", (815, 383), "East of the Green Zone, by Entrance 6. Disabled parking.")]:
    add(f"Car park {nm}", "other", G(*q), desc, labelSide="right")

# ----------------------------------------------------------------- first floor
F1 = "First floor."
indoor("First floor corridor", [(141, 402), (197, 402), (252, 402), (275, 402), (602, 402), (631, 402), (653, 402), (740, 402)], "f1")
add("Lift, Blue Zone", "lift", LIFT_B, "Down to the Blue Zone corridor on the ground floor.", floor="f1", labelSide="right")
indoor("Blue Zone lift", [(275, 402), (275, 421)], "f1")
for w, x, sub in [("2", 141, "OAK Unit"), ("4", 197, None), ("6", 252, None)]:
    add(f"Ward {w} ({sub})" if sub else f"Ward {w}", "ward", G(x, 448), f"{F1} Blue Zone: take the Blue Zone lift. {enter(4)}", floor="f1", labelSide="below", short=f"Ward {w}")
    indoor(f"To Ward {w}", [(x, 402), (x, 440)], "f1")
add("Lift, Green Zone", "lift", LIFT_G, "Down to the Green Zone corridor on the ground floor.", floor="f1", labelSide="right")
indoor("Green Zone lift", [(631, 402), (631, 419)], "f1")
for w, x, sub in [("12b", 602, "Inpatients"), ("12a", 740, "Admissions")]:
    add(f"Ward {w} ({sub})", "ward", G(x, 448), f"{F1} Green Zone: take the Green Zone lift. {enter(6)}", floor="f1", labelSide="below", short=f"Ward {w}")
    indoor(f"To Ward {w}", [(x, 402), (x, 440)], "f1")
add("Elm Unit", "department", G(668, 352), f"{F1} Green Zone: take the stairs and lift to the Elm Unit, just inside Entrance 5. {enter(5)}", floor="f1", labelSide="right")
indoor("Elm Unit", [(653, 402), (653, 352), (653, 293)], "f1")
add("Lift to Elm Unit", "lift", LIFT_E, "Down to Entrance 5 on the ground floor.", floor="f1", labelSide="right", labelDy=-12)
add("Lift to Audiology and ENT", "lift", LIFT_R, "Down to the Red Zone on the ground floor.", floor="f1", labelSide="right", short="Lift to Audiology / ENT")
indoor("Audiology and ENT", [(550, 594), (550, 575), (530, 575), (505, 575)], "f1")
add("Audiology", "department", G(505, 562), f"{F1} Red Zone: take the stairs and lift to Audiology and ENT. {enter('1, the Main Entrance')}", floor="f1", labelSide="left")
add("ENT", "department", G(532, 562), f"{F1} Ear, nose and throat. Red Zone: take the stairs and lift to Audiology and ENT. {enter('1, the Main Entrance')}", floor="f1", labelSide="above")

# --------------------------------------------------------------- outdoors
pw = [world(p["px"]) for p in places]
BX0, BX1 = min(x for x, y in pw) - 40, max(x for x, y in pw) + 40
BY0, BY1 = min(y for x, y in pw) - 45, max(y for x, y in pw) + 40
def inbox(p, m=0): return BX0 - m < p[0] < BX1 + m and BY0 - m < p[1] < BY1 + m
n_out = 0
for wid, (nds, tags) in W.items():
    hw = tags.get("highway")
    if not hw or hw in ("corridor", "elevator", "proposed", "construction"): continue
    if tags.get("access") == "private": continue
    if str(tags.get("layer", "0")).startswith("-"): continue
    P = [p for p in wpts(wid) if inbox(p, 10)]
    if len(P) < 2: continue
    paths["ground"].append({"kind": "outdoor", "name": tags.get("name") or f"OpenStreetMap way {wid}", "px": [px(*p) for p in P]})
    n_out += 1

# --------------------------------------------------------------- drawing
# OpenStreetMap's buildings, coloured by the zone the sign puts them in.
def gpoly(pts): return Polygon([g2m(*q) for q in pts])
Z0 = {  # sign pixels, ground floor
    "blue": [(55, 282), (262, 282), (262, 128), (330, 128), (330, 208), (412, 208), (412, 282), (493, 282), (493, 428), (330, 428), (330, 610), (55, 610)],
    "green": [(493, 262), (805, 262), (805, 537), (493, 537)],
    "red": [(497, 537), (895, 537), (895, 885), (700, 885), (700, 782), (600, 782), (600, 800), (400, 800), (400, 648), (497, 648)],
    "diabetes": [(65, 285), (170, 285), (170, 345), (65, 345)],
    "greenway": [(705, 100), (780, 100), (780, 250), (705, 250)],
    "bereavement": [(290, 40), (440, 40), (440, 100), (290, 100)],
}
HOLES0 = [[(502, 592), (597, 592), (597, 658), (502, 658)], [(597, 585), (707, 585), (707, 618), (597, 618)], [(707, 520), (727, 520), (727, 618), (707, 618)]]
Z1 = {  # first floor
    "blue": [(60, 270), (330, 270), (330, 378), (485, 378), (485, 490), (330, 490), (330, 610), (60, 610)],
    "green": [(497, 262), (805, 262), (805, 537), (497, 537)],
    "red": [(497, 537), (695, 537), (695, 602), (497, 602)],
}
COL = {"blue": ("#bcd3ea", "#4f7ea8"), "green": ("#cfe0ac", "#5d8a2a"), "red": ("#e9b5bf", "#a3304a"),
       "diabetes": ("#bcd3ea", "#4f7ea8"), "bereavement": ("#c6d3df", "#5d7891"), "greenway": ("#cfe0ac", "#5d8a2a")}
GREY = ("#e6e8eb", "#b1b7bf")
rel_inner, rel_outer = set(), {}
for rid, tags, mem in d["rels"]:
    if tags.get("building"):
        for t, ref, role in mem:
            (rel_inner.add(ref) if role == "inner" else rel_outer.__setitem__(ref, tags))
bld = {}
for wid, (nds, tags) in W.items():
    if wid in rel_inner: continue
    if not (tags.get("building") or wid in rel_outer) or tags.get("building:part"): continue
    P = wpts(wid)
    if len(P) < 3 or not any(inbox(p, 40) for p in P): continue
    lv = tags.get("building:levels") or rel_outer.get(wid, {}).get("building:levels")
    bld[wid] = (poly(wid), int(lv) if lv else 1, tags.get("building"))
inner = unary_union([poly(w) for w in rel_inner if w in W and len(wpts(w)) >= 4])
# The courtyard gardens and the car parks, from OpenStreetMap.
GARDEN = [w for w, (n, t) in W.items() if t.get("leisure") == "garden" and len(wpts(w)) >= 4 and any(inbox(p) for p in wpts(w))]
PARK = [w for w, (n, t) in W.items() if t.get("amenity") == "parking" and t.get("parking") == "surface" and t.get("access") != "private" and any(inbox(p) for p in wpts(w))]
gardens = unary_union([poly(w) for w in GARDEN])
under0 = [{"points": [px(*q) for q in wpts(w)], "fill": "#efefec", "stroke": "#d2d2cc"} for w in PARK]
under0 += [{"points": [px(*q) for q in wpts(w)], "fill": "#e2efd6", "stroke": "#a9c98f"} for w in GARDEN]
def rings(g):
    for pg in (g.geoms if hasattr(g, "geoms") else [g]):
        if pg.geom_type != "Polygon" or pg.area < 4: continue
        yield [px(*c) for c in pg.exterior.coords[:-1]], [[px(*c) for c in r.coords[:-1]] for r in pg.interiors]
def outlines_for(zones, holes, upper, names={}):
    out, holes_out = [], []
    zp = {k: gpoly(v) for k, v in zones.items()}
    hz = unary_union([gpoly(h) for h in holes]) if holes else None
    hosp = {w: b for w, b in bld.items()}
    used = None
    coloured = []
    for k, z in zp.items():
        parts = [b[0].intersection(z) for w, b in hosp.items() if (b[1] >= 2 or not upper or k == "red") and b[2] not in ("roof", "service", "house", "terrace")]
        g = unary_union([p for p in parts if not p.is_empty])
        # Close the slivers between OpenStreetMap's neighbouring outlines.
        g = g.buffer(1.5, join_style=2).buffer(-1.5, join_style=2).intersection(z)
        if hz is not None and k == "red": g = g.difference(hz)
        g = g.difference(inner).difference(gardens)
        coloured.append(g)
        big = max(g.geoms, key=lambda q: q.area) if hasattr(g, "geoms") else g
        for ext, ints in rings(g):
            o = {"points": ext, "fill": COL[k][0], "stroke": COL[k][1]}
            if k in names and ext == [px(*c) for c in big.exterior.coords[:-1]]: o.update(name=names[k][0], labelAt=G(*names[k][1]))
            out.append(o)
            for r in ints: holes_out.append({"points": r, "fill": "#ffffff", "stroke": "#9aa1aa"})
    allc = unary_union(coloured)
    grey = []
    for w, b in hosp.items():
        g = b[0].difference(allc.buffer(0.3))
        for ext, ints in rings(g):
            if upper: grey.append({"points": ext, "fill": "#f1f2f4", "stroke": "#d3d7dc"})
            else: grey.append({"points": ext, "fill": GREY[0], "stroke": GREY[1]})
    return grey + out + holes_out
ZN = {"blue": ("Blue Zone", (170, 530)), "green": ("Green Zone", (545, 505)), "red": ("Red Zone", (700, 785))}
out0 = outlines_for(Z0, HOLES0, False, ZN)
out1 = outlines_for(Z1, [], True, {**ZN, "red": ("Red Zone", (612, 566))})

gcps = [{"px": node(n), "world": [N[n][0], N[n][1]], "note": note} for n, note in
        [("8694728421", "OpenStreetMap node 8694728421: the Main Entrance"), ("8694453818", "OpenStreetMap node 8694453818: Entrance 6"),
         ("8694720699", "OpenStreetMap node 8694720699: the Moorside Unit's entrance"), ("533836325", "OpenStreetMap node 533836325: Trafford General Hospital bus stop B, Moorside Road")]]

hx = [p["px"][0] for p in places]; hy = [p["px"][1] for p in places]
FRAME = [round(max(0, min(hx) - 260)), round(max(0, min(hy) - 330)), round(max(hx) + 300), round(max(hy) + 260)]
REF = {"width": int(FRAME[2] + 200), "height": int(FRAME[3] + 200)}
PAIRS = [{"px": q, "same": q, "note": f"{n}: drawn in the ground floor's place"} for n, q in
         [("Lift, Blue Zone", LIFT_B), ("Lift, Green Zone", LIFT_G), ("Lift to Elm Unit", LIFT_E), ("Lift to Audiology and ENT", LIFT_R)]]
NOTE0 = "Drawn from the site map on the hospital's signs, on OpenStreetMap's buildings. Blue, Green and Red Zones as the sign colours them; the numbers are the sign's entrances."
NOTE1 = "First floor, from the sign: Wards 2, 4 and 6 by the Blue Zone lift; Wards 12a and 12b by the Green Zone lift; the Elm Unit, and Audiology and ENT, each by their own stairs and lift."
SUB = "Manchester University NHS Foundation Trust · Moorside Road, Davyhulme, Manchester M41 5SL"
c = {
  "description": "Trafford General Hospital, built by scripts/maps/curated-sheet.mjs from the site map and directory on the hospital's signs (ground and first floor, Blue, Green and Red Zones, numbered entrances), a photo of which a visitor sent through the app (\"Snap the hospital map\", December 2026), and OpenStreetMap (api.openstreetmap.org, December 2026). The sign was placed on OpenStreetMap by an affine fit through six points it shares with it (5 m at worst); its corridors, rooms, lifts and doors are where it draws them, its directory gives each department's floor and closest entrance, and the departments it lists but does not draw (the services in Green Outpatients, the Park Unit and the Greenway Building) are put in the part it names. Buildings, the Main Entrance, Entrance 6, the Moorside Unit's door, streets and paths are OpenStreetMap's; the buildings are coloured by the zone the sign puts them in. Pixels are 0.125 m, north up, from 53.4541 N 2.3707 W, offset 190 m west and 150 m north.",
  "slug": SLUG, "id": "trafford-general-hospital",
  "name": "Trafford General Hospital",
  "subtitle": SUB,
  "country": "GB", "city": "Manchester", "postcode": "M41 5SL", "emergency": False, "defaultZoom": 17,
  "accessibility": {"stepFreeRoute": True, "notes": "The site map on the hospital's signs marks disabled parking in car parks A, B, D and E, and a lift in each zone: the Blue and Green Zone lifts, and the stairs and lifts to the Elm Unit and to Audiology and ENT. AccessAble publishes detailed access guides for the hospital (accessable.co.uk)."},
  "sources": [
    {"title": "Site map and directory on Trafford General Hospital's signs (Manchester University NHS Foundation Trust)", "revision": "photographed by a visitor, December 2026"},
    {"title": "OpenStreetMap: the buildings, the Main Entrance, Entrance 6, the Moorside Unit's entrance, streets and paths", "revision": "December 2026"},
  ],
  "reference": REF,
  "centerPx": G(494, 455),
  "quick": ["Main Entrance", "Urgent Care Centre", "Radiology (X-Ray)", "Phlebotomy (Blood Tests)", "Red Outpatients", "Green Outpatients", "Pharmacy", "Bevan's Restaurant"],
  "notes": "Trafford General Hospital, Davyhulme. Mapped from the site map and directory on the hospital's signs and OpenStreetMap. The hospital is in three zones: Blue (west), Green (north-east) and Red (south), joined by one corridor from the Main Entrance (Entrance 1); each zone has its own numbered entrances, and the sign's directory gives the closest one for each department. The Urgent Care Centre's door is Entrance 10 and the Park Unit's (Endoscopy, the Medical Day Unit and Urology) Entrance 8, both from car park A on Moorside Road. Upstairs: Wards 2, 4 and 6 by the Blue Zone lift, Wards 12a and 12b by the Green Zone lift, the Elm Unit by its own lift inside Entrance 5, and Audiology and ENT by their own lift in the Red Zone. Cars come in from Moorside Road or Bowers Avenue; leave car park A by the Bowers Avenue exit. Buses stop on Moorside Road by the hospital.",
  "floors": [
    {"id": "ground", "floor": 0, "label": "Ground floor", "image": "ground",
     "source": {"image": f"data/curated/{SLUG}/ground.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/ground.svg", "title": "Trafford General Hospital", "subtitle": "Ground floor, from the site map on the hospital's signs",
                   "outlines": under0 + out0,
                   "scale": 0.8, "list": {"size": 18, "step": 21, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 70],
                   "note": NOTE0, "noteAt": [FRAME[0] + 30, FRAME[3] - 60], "noteWrap": 90},
     "network": {"paths": paths["ground"]},
     "placement": {"fit": "similarity", "note": "North up, in metres from 53.4541 N 2.3707 W (offset 190 m west, 150 m north): OpenStreetMap.", "gcps": gcps}},
    {"id": "f1", "floor": 1, "label": "First floor", "image": "floor-1",
     "source": {"image": f"data/curated/{SLUG}/floor-1.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/floor-1.svg", "title": "First floor", "subtitle": "From the site map on the hospital's signs",
                   "outlines": out1,
                   "scale": 0.8, "list": {"size": 18, "step": 21, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 70],
                   "note": NOTE1, "noteAt": [FRAME[0] + 30, FRAME[3] - 60], "noteWrap": 90},
     "network": {"paths": paths["f1"]},
     "placement": {"fit": "shift", "floor": "ground", "pairs": PAIRS}},
  ],
  "places": places,
}
json.dump(c, open(OUT, "w"), indent=2, ensure_ascii=False)

# Checks: places off every building, indoor ways that leave the buildings.
B_ALL = unary_union([b[0] for b in bld.values()])
for p in places:
    if p["type"] == "exit" or p["name"].startswith("Car park"): continue
    q = Point(world(p["px"]))
    if not B_ALL.contains(q): print("OUTSIDE", p["floor"], p["name"], [round(v) for v in m2g(*q.coords[0])], round(B_ALL.distance(q), 1), "m")
for fl, pp in paths.items():
    for pth in pp:
        if pth["kind"] != "indoor": continue
        ln = LineString([world(q) for q in pth["px"]])
        o = ln.difference(B_ALL.buffer(1.0))
        if o.length > 1.5: print("LEAVES", fl, pth["name"], round(o.length, 1), "m")
print("places", len(places), "indoor", sum(p["kind"] == "indoor" for f in paths.values() for p in f), "outdoor", n_out, "frame", FRAME, "ref", REF)
