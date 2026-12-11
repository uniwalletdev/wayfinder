# Builds data/curated/the-whittington-hospital.json from the hospital's site
# map and directory (a photo a visitor sent through the app, read by eye) and
# OpenStreetMap.
# Worked example, kept for reference (.claude/skills/map-photo/SKILL.md): the
# generator that built data/curated/the-whittington-hospital.json by hand. It ran in a scratch
# folder (WORK) holding osm.json (scripts/maps/photo-kit/osm.py fetch) and the
# crops and fit it names, which are not kept; run from the repository's root.
import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
import numpy as np
from shapely.geometry import Polygon, MultiPolygon
HERE = WORK + "/"
OUT = "data/curated/the-whittington-hospital.json"
SLUG = "the-whittington-hospital"

d = json.load(open(HERE + "osm.json")); N = d["nodes"]; W = d["ways"]
LAT0, LON0 = 51.5665, -0.1391
K = math.cos(math.radians(LAT0))
def m_of(lat, lng): return ((lng - LON0) * 111320 * K, (lat - LAT0) * 111320)
# Reference pixels: 0.1 m each, north up, from 51.5665 N 0.1391 W.
PPM = 10
def px(x, y): return [round((x + 200) * PPM, 1), round((150 - y) * PPM, 1)]
def wpts(wid): return [m_of(*N[n][:2]) for n in W[wid][0] if n in N]

# The sign is drawn with Magdala Avenue across the bottom: north turned 14
# degrees. Grid metres run along Magdala Avenue (east) and across it (north).
A = math.radians(14)
def grid_to_world(ge, gn): return (ge * math.cos(A) - gn * math.sin(A), ge * math.sin(A) + gn * math.cos(A))
# Sign pixels (the photo, 1080 x 707) to grid metres: an affine fit through the
# light wells OpenStreetMap maps in the main block and outpatients (ways
# 217351534, 217351535, 217351537, 217352014, 217352015), the Main Entrance
# (node 2266236695) and the corners of Kenwood Wing and the building west of
# the main block. 3 m RMS but for one well (8 m).
FIT = [((427, 414), (-20.25, 11.25)), ((501, 414), (7.75, 13.5)), ((477, 513), (-2, -32.5)), ((661, 430), (70, 16)), ((652, 482), (73, -7.25)),
       ((570, 565), (39, -41)), ((125, 585), (-132.5, -66.25)), ((282, 585), (-68.75, -57.5)), ((380, 587), (-32, -57))]
_M = []; _b = []
for (u, v), (x, y) in FIT:
    _M += [[u, v, 1, 0, 0, 0], [0, 0, 0, u, v, 1]]; _b += [x, y]
_a = np.linalg.lstsq(np.array(_M, float), np.array(_b, float), rcond=None)[0]
def sign_grid(u, v): return (_a[0] * u + _a[1] * v + _a[2], _a[3] * u + _a[4] * v + _a[5])
def S(u, v): return px(*grid_to_world(*sign_grid(u, v)))
def node(nid): return px(*m_of(*N[nid][:2]))
def G(ge, gn): return px(*grid_to_world(ge, gn))

MAIN = node("2266236695")

# The sign's buildings: where its number is drawn (sign pixels), its part of
# the hospital and how the directory names that part.
B = {
    "1": (137, 421, "Kenwood Wing"), "2": (151, 548, "Kenwood Wing"), "3": (200, 439, "Kenwood Wing"), "4": (200, 457, "Kenwood Wing"),
    "5": (249, 415, "Kenwood Wing"), "6": (251, 495, "Kenwood Wing"), "7": (251, 515, "Kenwood Wing"), "8": (251, 573, "Kenwood Wing"),
    "9": (325, 455, None), "9A": (324, 400, None), "9B": (354, 455, None),
    "10": (390, 415, None), "11": (412, 489, None), "12": (415, 372, None), "13": (462, 415, None), "14": (462, 489, None),
    "15": (462, 534, None), "16": (505, 489, None), "17": (507, 534, None), "18": (507, 575, None), "19": (542, 415, None),
    "20": (577, 550, None), "21": (605, 399, "Outpatients"), "22": (603, 480, "Outpatients"), "23": (605, 516, "Outpatients"),
    "24": (657, 506, "Outpatients"), "25": (685, 400, None), "26": (702, 482, "Outpatients"), "28": (455, 172, "External Building"),
    "30": (334, 307, None), "32": (575, 478, None),
}

# Kenwood Wing: the sign draws its upper half squashed, so its buildings are
# put where OpenStreetMap's outline has them (grid metres).
AT = {"3": (-118.0, -19.5), "4": (-109.0, -19.5)}

SIGN = "From the hospital's site map and directory."
places = []
used = {}
def add(name, kind, at, desc=None, **extra):
    p = {"name": name, "type": kind, "px": at, "floor": "ground"}
    if desc: p["description"] = desc
    p.update(extra)
    places.append(p)
# A department of the directory, pinned on its building. Places sharing a
# building are set a little apart so each can be tapped; `short` names the
# group once on the drawing.
def dept(name, kind, ref, how, note=None, **extra):
    u, v, part = B[ref]
    n = used.get(ref, 0); used[ref] = n + 1
    du, dv = ((n % 3) * 4 - 4, (n // 3) * 4) if n else (0, 0)
    if ref in AT: ge, gn = AT[ref]; at = G(ge + du * 0.4, gn - dv * 0.4)
    else: at = S(u + du, v + dv)
    where = f"Building {ref}" + (f", {part}" if part else "") + " on the site map"
    add(name, kind, at, " ".join(s for s in [note, f"{where}. {how}", SIGN] if s), **extra)

LA = "From the Main Entrance, take Lift A to Level {}."
def AF(l): return f"From the Main Entrance, take Lift A to Level 3, then Lift F to Level {l}: Kenwood Wing is reached on Level 3 only."
def AC(l): return f"From the Main Entrance, take Lift A to Level 3, then Lift C to Level {l}."
def AB(a, l): return f"From the Main Entrance, take Lift A to Level {a}, then Lift B to Level {l}."

# --- Doors.
add("Main Entrance", "exit", MAIN, "On Magdala Avenue: Main Reception, Level 0. Lift A, just inside, goes to Levels 1 to 4. From OpenStreetMap.")
add("Emergency Department Entrance", "exit", S(685, 372), "From Highgate Hill: the Emergency Department (A&E), building 25.")
add("Night Exit (after 9pm)", "exit", S(641, 377), "By the Emergency Department. From inside: Lift A to Level 3, then Lift B to Level 2.", short="Night Exit", labelSide="left")
add("Jenner Exit", "exit", S(339, 391), "On Level 3 (Lift A to Level 3). The way out to the Jenner Building and the External Building (28): Occupational Therapy, Physiotherapy and Social Work.", labelSide="left")
add("Birth Centre and Labour Ward Entrance", "exit", G(-124.5, 12.0), "Kenwood Wing, for the Birth Centre and the Labour Ward.", short="Birth Centre, Labour Ward Entrance", labelSide="left")
add("External Building entrance", "exit", S(460, 192), "Building 28: Occupational Therapy, Physiotherapy (Level 1) and Social Work. Reached outside, by the Jenner Exit.", short="Entrance")
add("Jenner Building entrance", "exit", S(402, 278), "Building 30.", short="Entrance")
add("Bus stop, Whittington Hospital", "other", node("469790235"), "On Highgate Hill. From OpenStreetMap.", short="Bus stop")

# --- Lifts: each part of the hospital has its own.
add("Lift A", "lift", S(532, 492), "The main lifts, by the Main Entrance: Levels 0 to 4. For Kenwood Wing take it to Level 3 and walk the link to Lift F; for the wards up to Level 6, Lift C from Level 3; for Outpatients and the Emergency Department, Lift B from Level 1 or 3.")
add("Lift B", "lift", S(628, 458), "Outpatients and the Emergency Department: from Level 1 to Level 2, from Level 3 to Level 5.")
add("Lift C", "lift", S(466, 452), "From Level 3 to Levels 5 and 6: Coyle, Victoria, Thorogood, Cavell, Cloudesley and Meyrick Wards.", labelSide="left", labelDy=-28)
add("Lift F", "lift", G(-100.0, -26.0), "Kenwood Wing, from Level 3 (the link from Lift A) to Levels 2, 4 and 5.")

# --- Main Entrance, Level 0.
dept("Main Reception", "reception", "20", "Main Entrance, Level 0.", labelSide="below")
dept("Patient Relations Office", "other", "17", "Main Entrance, Level 0.", short="Patient Relations, UCL Clinical Skills Centre, Mercers Ward", labelMax=16)
dept("Volunteer's Office", "other", "18", "Main Entrance, Level 0.", short="Volunteers, Acute Assessment")
dept("Toilets", "toilet", "20", "By the Main Entrance, on Levels 1 and 3 (Lift A).", short="")

# --- Main block (blue on the sign).
dept("Whittington Court (shops and cafés)", "canteen", "16", LA.format(1), "The retail area: cafés, a restaurant and a shop.",
     short="Whittington Court (cafés, shop), Imaging, Critical Care, Chemotherapy", labelMax=18, labelSide="left", labelDy=-30)
dept("Cafés and Restaurant, Whittington Court", "canteen", "16", LA.format(1), short="")
dept("Shop, Whittington Court", "other", "16", LA.format(1), short="")
dept("Cash Machine", "other", "16", LA.format(1), short="")
dept("Critical Care", "ward", "16", LA.format(2), short="")
dept("Imaging", "department", "16", LA.format(3), "X-ray and scans, with Ultrasound and Breast Screening.", short="")
dept("Ultrasound", "department", "16", LA.format(3), "In Imaging.", short="")
dept("Breast Screening", "department", "16", LA.format(3), "In Imaging.", short="")
dept("Chemotherapy Suite", "department", "16", LA.format(4), short="")
dept("UCL Clinical Skills Centre", "other", "17", LA.format(1), short="")
dept("Mercers Ward", "ward", "17", LA.format(4), short="")
dept("Acute Assessment Units", "ward", "18", LA.format(2), "Mary Seacole Ward South, with Mary Seacole Ward North in building 32.", short="")
dept("Mary Seacole Ward South", "ward", "18", LA.format(2), "Part of the Acute Assessment Units.", short="")
dept("Mary Seacole Ward North", "ward", "32", LA.format(2), "Part of the Acute Assessment Units.", short="Mary Seacole Ward North", labelMax=14, labelSide="above")
dept("Nightingale Ward", "ward", "11", LA.format(4), labelSide="left")
dept("Thalassaemia Unit", "department", "14", LA.format(4), labelSide="below")
dept("Montuschi Ward", "ward", "10", LA.format(4), short="Montuschi, Coyle, Cavell", labelMax=12, labelSide="above")
dept("Coyle Ward", "ward", "10", AC(5), short="")
dept("Cavell Rehabilitation Unit", "ward", "10", AC(6), short="")
dept("Ifor Ward", "ward", "13", LA.format(4), short="Ifor, Thorogood, Cloudesley", labelMax=12, labelSide="above")
dept("Thorogood Ward", "ward", "13", AC(5), short="")
dept("Cloudesley Ward", "ward", "13", AC(6), short="")
dept("Day Treatment Centre (DTC)", "department", "19", LA.format(3), "With Endoscopy and the Patient Assessment Unit.", short="Day Treatment Centre, Clinic 4D, Victoria, Meyrick, Roses", labelMax=18, labelSide="below", labelDy=26)
dept("Endoscopy", "department", "19", LA.format(3), "In the Day Treatment Centre.", short="")
dept("Patient Assessment Unit", "department", "19", LA.format(3), "In the Day Treatment Centre.", short="")
dept("Outpatient Clinic 4D (Children's)", "department", "19", LA.format(4), short="")
dept("Roses Day Care Unit", "department", "19", LA.format(4), "On the ward.", short="")
dept("Victoria Ward", "ward", "19", AC(5), short="")
dept("Meyrick Ward", "ward", "19", AC(6), short="")
dept("Multi-Faith Prayer Room", "other", "9", LA.format(3), labelSide="left")
dept("TB Service", "department", "9B", LA.format(3))

# --- Outpatients (green) and the Emergency Department (red).
dept("Pharmacy", "pharmacy", "22", LA.format(1), short="Pharmacy, Admissions, Clinics 3C and 4C", labelMax=16, labelSide="below")
dept("Admissions and Appointments", "other", "22", LA.format(1), short="")
dept("Outpatient Clinic 3C", "department", "22", LA.format(3), short="")
dept("Outpatient Clinic 4C (Women's Health and Colposcopy)", "department", "22", LA.format(4), short="")
dept("Ambulatory Care", "department", "23", AB(1, 2), "With the Dorothy Warren Day Hospital.", short="Ambulatory Care, Pre-Assessment, Cash Office, Clinic 3D", labelMax=16, labelSide="below", labelDy=34)
dept("Dorothy Warren Day Hospital", "department", "23", AB(1, 2), "In Ambulatory Care.", short="")
dept("Pre-Assessment Department", "department", "23", LA.format(1), short="")
dept("Cash and Banking Office", "other", "23", LA.format(1), short="")
dept("Outpatient Clinic 3D", "department", "23", LA.format(3), short="")
dept("Blood Tests", "department", "21", AB(3, 5), "With Pathology.", short="Blood Tests, Pathology, Transport Lounge, Clinics 3A and 4A", labelMax=18, labelSide="left", labelDy=-20)
dept("Pathology", "department", "21", AB(3, 5), short="")
dept("Transport Lounge", "other", "21", AB(1, 2), short="")
dept("Outpatient Clinic 3A", "department", "21", LA.format(3), short="")
dept("Outpatient Clinic 4A", "department", "21", LA.format(4), short="")
dept("Outpatient Clinic 1B", "department", "26", LA.format(1), "With Medical Photography.", short="Clinics 1B, 3B and 4B, Medical Photography", labelMax=14)
dept("Medical Photography", "department", "26", LA.format(1), "In Outpatient Clinic 1B.", short="")
dept("Outpatient Clinic 3B", "department", "26", LA.format(3), short="")
dept("Outpatient Clinic 4B", "department", "26", LA.format(4), short="")
dept("Emergency Department (A&E)", "department", "25", AB(1, 2), "Accident and Emergency. Its own entrance is from Highgate Hill.", short="Emergency Department", labelMax=12)

# --- Kenwood Wing (pink): reached from the main block on Level 3 only.
dept("Labour Ward", "ward", "1", LA.format(3), "Or by the Birth Centre and Labour Ward Entrance.", short="Labour Ward, Murray, Semple", labelMax=12, labelSide="left")
dept("Murray Ward", "ward", "1", AF(4), short="")
dept("Semple Ward", "ward", "1", AF(5), short="")
dept("The Birth Centre", "ward", "2", AF(2), "Or by the Birth Centre and Labour Ward Entrance.", short="Birth Centre, Antenatal Clinic, Cearns, Cellier", labelMax=14, labelSide="left")
dept("Antenatal Clinic", "department", "2", AF(5), short="")
dept("Cearns Ward", "ward", "2", AF(2), short="")
dept("Cellier Ward", "ward", "2", AF(4), short="")
dept("Parent Craft Room", "other", "3", AF(5), short="Parent Craft Room", labelMax=10)
dept("Chapel", "other", "4", LA.format(3))
dept("Neonatal Intensive Care Unit (NICU)", "ward", "5", LA.format(3), short="Neonatal Intensive Care, Special Care Baby Unit, Maternity Day Unit", labelMax=16)
dept("Special Care Baby Unit (SCBU)", "ward", "5", AF(4), short="")
dept("Maternity Day Unit", "department", "5", AF(5), short="")
dept("Betty Mansell Ward", "ward", "6", LA.format(3), short="Betty Mansell, Eddington, Bridges, Discharge Lounge", labelMax=14)
dept("Eddington Ward", "ward", "6", AF(4), short="")
dept("Discharge Lounge", "other", "6", AF(4), "On Eddington Ward.", short="")
dept("Bridges Ward", "ward", "6", AF(5), short="")
dept("Women's Diagnostic Unit", "department", "7", LA.format(3), short="Women's Diagnostic Unit", labelMax=14, labelSide="left")

# --- Outside the main building.
dept("Occupational Therapy", "department", "28", "In the External Building: leave by the Jenner Exit (Lift A to Level 3).", short="Occupational Therapy, Physiotherapy, Social Work", labelMax=16, labelSide="left")
dept("Physiotherapy", "department", "28", "In the External Building, Level 1: leave by the Jenner Exit (Lift A to Level 3).", short="")
dept("Social Work", "other", "28", "In the External Building: leave by the Jenner Exit (Lift A to Level 3).", short="")
dept("Jenner Building", "other", "30", "Leave by the Jenner Exit (Lift A to Level 3).", labelSide="left")

# --- Corridors, as the sign draws them (sign pixels). Its yellow ways: the
# street from the Main Entrance past Lift A to Lift B and the Night Exit; the
# link from the main block to Kenwood Wing (on Level 3 only); the way to the
# Jenner Exit.
PATHS = [
    ("Main Entrance hall", [(570, 565), (555, 550), (545, 520), (545, 492), (545, 472), (545, 440)]),
    ("Corridor to Lift B and the Night Exit", [(397, 440), (466, 440), (545, 440), (600, 440), (618, 440), (628, 440), (641, 440), (641, 400), (641, 377)]),
    ("Link to Kenwood Wing (Level 3 only)", [(545, 472), (466, 472), (397, 472), (354, 472), (339, 472), (325, 472), (285, 472), (251, 472), ["g", -100.0, -19.5], (150, 472)]),
    ("Corridor to the Jenner Exit", [(339, 472), (339, 391)]),
    ("Corridor to the Emergency Department", [(641, 400), (685, 400), (685, 372)]),
    ("Outpatients corridor", [(618, 440), (618, 480), (618, 506), (605, 516)]),
    ("Outpatients corridor, east", [(618, 506), (700, 506), (702, 482)]),
    ("Kenwood Wing, west", [["g", -133.0, 2.0], (150, 472), (150, 548)]),
    ("Kenwood Wing, east", [(251, 415), (251, 472), (251, 573)]),
    ("Kenwood Wing, to the Birth Centre and Labour Ward Entrance", [["g", -124.5, 12.0], ["g", -133.0, 12.0], ["g", -133.0, 2.0]]),
    ("Kenwood Wing, to Lift F", [["g", -100.0, -19.5], ["g", -100.0, -26.0]]),
]
paths = [{"kind": "indoor", "name": n, "px": [G(q[1], q[2]) if isinstance(q, list) else S(*q) for q in pts], "join": False} for n, pts in PATHS]
paths += [{"kind": "indoor", "name": "Main Entrance", "px": [MAIN, S(570, 565)], "join": False}]
paths += [{"kind": "indoor", "name": "External Building (28)", "px": [S(460, 192), S(455, 172)], "join": False},
          {"kind": "indoor", "name": "Jenner Building", "px": [S(402, 278), S(370, 292), S(334, 307)], "join": False}]

# Outside: OpenStreetMap's drives and footpaths on the site (not the private
# ones), and the streets around it.
site = wpts("48915770")
def inside(pt, poly):
    x, y = pt; c = False
    for i in range(len(poly) - 1):
        (x0, y0), (x1, y1) = poly[i], poly[i + 1]
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0): c = not c
    return c
OUTDOOR = {"service", "footway", "path", "pedestrian", "steps", "living_street"}
STREETS = {"Magdala Avenue", "Highgate Hill", "Dartmouth Park Hill"}
n_out = 0
for wid, (nds, tags) in W.items():
    hw = tags.get("highway")
    if not hw: continue
    P = wpts(wid)
    if not P: continue
    on_site = hw in OUTDOOR and tags.get("access") != "private" and any(inside(p, site) for p in P)
    street = tags.get("name") in STREETS and any(-190 < x < 160 and -130 < y < 130 for x, y in P)
    if not (on_site or street): continue
    if street: P = [p for p in P if -230 < p[0] < 200 and -170 < p[1] < 170]
    if len(P) < 2: continue
    paths.append({"kind": "outdoor", "name": tags.get("name") or f"OpenStreetMap way {wid}", "px": [px(*p) for p in P]})
    n_out += 1

# --- The drawing: OpenStreetMap's buildings, with the sign's colours laid on.
rel = {}; INNER = set()
for rid, tags, mem in d["rels"]:
    if tags.get("building"):
        for t, ref, role in mem:
            rel[ref] = rid
            if role == "inner": INNER.add(ref)
HOSP = "2877616"
outlines = []
for wid, (nds, tags) in W.items():
    if not tags.get("building") and wid not in rel: continue
    if wid in INNER or rel.get(wid) == HOSP: continue
    P = wpts(wid)
    if len(P) < 3 or not any(-200 < x < 170 and -140 < y < 150 for x, y in P): continue
    if wid == "217351508":
        o = {"points": [px(*p) for p in P], "fill": "#f8dcbf", "stroke": "#c98a4a", "name": "External Building (28)", "labelAt": S(470, 120)}
    elif wid == "217351513":
        o = {"points": [px(*p) for p in P], "fill": "#d4d7dc", "stroke": "#7b838d"}
    else:
        o = {"points": [px(*p) for p in P], "fill": "#e6e8eb", "stroke": "#b1b7bf"}
    outlines.append(o)
# The hospital is one building in OpenStreetMap (relation 2877616); the sign
# colours its parts. Its outline is cut where the sign's colours meet, carried
# over by the fit.
hosp = Polygon(wpts("217351500")).buffer(0).union(Polygon(wpts("217351517")).buffer(0))
def Sw(u, v): return grid_to_world(*sign_grid(u, v))
def region(poly): return Polygon([Sw(u, v) for u, v in poly])
BIG = 4000
red = region([(645, -BIG), (725, -BIG), (725, 440), (645, 440)])
yellow = region([(531, 448), (560, 448), (560, 500), (588, 500), (588, BIG), (531, BIG)])
green = region([(578, -BIG), (BIG, -BIG), (BIG, 445), (578, 445)]).union(region([(588, 445), (BIG, 445), (BIG, BIG), (588, BIG)])).difference(red)
east = region([(370, -BIG), (BIG, -BIG), (BIG, BIG), (386, BIG), (386, 450), (370, 450)])
ZONES = [
    ("Kenwood Wing", "#f6d3dc", "#c0607a", region([(-BIG, -BIG), (290, -BIG), (290, BIG), (-BIG, BIG)]), (125, 330)),
    (None, "#e3dcef", "#8a77b4", region([(290, -BIG), (370, -BIG), (370, 450), (386, 450), (386, BIG), (290, BIG)]), None),
    (None, "#cfe3f4", "#4a7fb0", east.difference(green).difference(red).difference(yellow), None),
    (None, "#fbeaa0", "#c9a21a", yellow.difference(green), None),
    ("Outpatients", "#d8ecd0", "#5f9a4c", green, (690, 540)),
    ("Emergency Department", "#f4c9c4", "#b8372c", red, (728, 445)),
]
for name, fill, stroke, zone, lab in ZONES:
    piece = hosp.intersection(zone)
    for g_ in (piece.geoms if hasattr(piece, "geoms") else [piece]):
        if g_.geom_type != "Polygon" or g_.area < 4: continue
        o = {"points": [px(x, y) for x, y in g_.exterior.coords], "fill": fill, "stroke": stroke}
        if name and lab: o.update(name=name, labelAt=S(*lab)); lab = None
        outlines.append(o)
for wid in sorted(w for w in INNER if rel.get(w) == HOSP):
    outlines.append({"points": [px(*p) for p in wpts(wid)], "fill": "#ffffff", "stroke": "#8b929b"})

gcps = [{"px": MAIN, "world": [N["2266236695"][0], N["2266236695"][1]], "note": "OpenStreetMap node 2266236695: the Main Entrance"}]
for wid, note in [("217351534", "a light well of the main block"), ("217352015", "a light well of Outpatients"), ("217351531", "Kenwood Wing's courtyard")]:
    P = wpts(wid)[:-1]; cx = sum(p[0] for p in P) / len(P); cy = sum(p[1] for p in P) / len(P)
    la = LAT0 + cy / 111320; lo = LON0 + cx / (111320 * K)
    gcps.append({"px": px(cx, cy), "world": [round(la, 7), round(lo, 7)], "note": f"OpenStreetMap way {wid}: {note}"})

xs = [p[0] for o in outlines[:] for p in o["points"]]; ys = [p[1] for o in outlines for p in o["points"]]
hx = [p["px"][0] for p in places]; hy = [p["px"][1] for p in places]
FRAME = [round(max(0, min(hx) - 260)), round(max(0, min(hy) - 200)), round(max(hx) + 260), round(max(hy) + 200)]
c = {
  "description": "The Whittington Hospital, built by scripts/maps/curated-sheet.mjs from the hospital's site map and directory (Whittington Health NHS Trust), a photo of which a visitor sent through the app (\"Snap the hospital map\", December 2026). The directory gives each department's building (the numbers on the map) and the way to it by lift: the hospital is on a hill, its parts have their own lifts, and Kenwood Wing is reached from the main block on Level 3 only. Departments are pinned on their building, on one plan of the site, with the directory's lift and level in their description. The map is placed on OpenStreetMap's buildings (api.openstreetmap.org, December 2026), drawn with Magdala Avenue across as on the sign (north turned 14 degrees): an affine fit through the light wells of the main block and Outpatients, the Main Entrance and the corners of Kenwood Wing, 3 m RMS but for one well (8 m). The Main Entrance, the bus stop, the buildings and the roads and footpaths are OpenStreetMap's. Pixels are 0.1 m, north up, from 51.5665 N 0.1391 W.",
  "slug": SLUG, "id": SLUG,
  "name": "The Whittington Hospital",
  "subtitle": "Whittington Health NHS Trust · Magdala Avenue, London N19 5NF",
  "country": "GB", "city": "London", "postcode": "N19 5NF", "emergency": True, "defaultZoom": 18,
  "sources": [
    {"title": "The Whittington Hospital site map and directory (Whittington Health NHS Trust)", "revision": "photographed by a visitor, December 2026"},
    {"title": "OpenStreetMap: the buildings, Main Entrance, bus stop, roads and footpaths", "revision": "December 2026"},
  ],
  "reference": {"width": 3800, "height": 3000},
  "centerPx": S(450, 470),
  "quick": ["Main Entrance", "Main Reception", "Emergency Department (A&E)", "Blood Tests", "Pharmacy", "Imaging", "Labour Ward", "Whittington Court (shops and cafés)"],
  "notes": "The Whittington Hospital, Archway. Mapped from the hospital's own site map and directory. The hospital is built on a hill and each part has its own lift: from the Main Entrance (Level 0), Lift A goes to Levels 1 to 4; Lift B serves Outpatients and the Emergency Department; Lift C, from Level 3, the wards on Levels 5 and 6; Lift F Kenwood Wing, which is reached from the main block on Level 3 only. This map is one plan of the site: each department is pinned on its building, and its description gives the lift and level from the directory.",
  "floors": [
    {"id": "ground", "floor": 0, "label": "Site", "image": "site",
     "source": {"image": f"data/curated/{SLUG}/site.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/site.svg", "title": "The Whittington Hospital", "subtitle": "From the hospital's site map and directory",
                   "outlines": outlines, "scale": 0.8, "list": {"size": 18, "step": 21, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 70],
                   "note": "Drawn from the hospital's own map. Each department is on its building; take the lift and go to the level its description gives. Kenwood Wing is reached on Level 3 only.", "noteAt": [FRAME[2] - 1000, FRAME[3] - 80], "noteWrap": 70},
     "network": {"paths": paths},
     "placement": {"fit": "similarity", "note": "North up, in metres from 51.5665 N 0.1391 W: OpenStreetMap.", "gcps": gcps}},
  ],
  "places": places,
}
json.dump(c, open(OUT, "w"), indent=2, ensure_ascii=False)
# Places that miss every building.
blds = [wpts(w) for w, (nds, t) in W.items() if (t.get("building") or w in rel) and w not in INNER]
holes = [wpts(w) for w in INNER]
def world(p): return (p[0] / PPM - 200, 150 - p[1] / PPM)
for p in places:
    if p["type"] == "other" and p["name"].startswith("Bus"): continue
    q = world(p["px"])
    if p["type"] != "exit" and (not any(inside(q, b) for b in blds) or any(inside(q, h) for h in holes)): print("OUTSIDE", p["name"], [round(v, 1) for v in q])
print("places", len(places), "indoor paths", sum(p["kind"] == "indoor" for p in paths), "outdoor", n_out, "frame", FRAME)
