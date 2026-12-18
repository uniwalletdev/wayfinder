# Builds data/curated/salford-royal-hospital.json from the site map and
# directory on Salford Royal's signs (a photo a visitor sent through the app,
# read by eye) and OpenStreetMap.
# Worked example, kept for reference (.claude/skills/map-photo/SKILL.md): the
# generator that built data/curated/salford-royal-hospital.json by hand. It ran
# in a scratch folder (WORK) holding osm.json (scripts/maps/photo-kit/osm.py
# fetch 53.4876 -2.3232 450) and fit.json (scripts/maps/photo-kit/fit.py: the
# sign's pixels to metres, through ten buildings' middles, 9 m at worst), which
# are not kept; run from the repository's root.
import os, json, math, sys
WORK = os.environ.get("WORK", ".")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
from osm import Osm
from shapely.geometry import Polygon, Point, LineString, MultiPolygon
from shapely.ops import unary_union, nearest_points
OUT = "data/curated/salford-royal-hospital.json"
SLUG = "salford-royal-hospital"

o = Osm(WORK + "/osm.json")
N = o.N
A = json.load(open(WORK + "/fit.json"))["a"]
def S(u, v): return (A[0] * u + A[1] * v + A[2], A[3] * u + A[4] * v + A[5])   # sign pixel -> metres

# Reference pixels: 0.125 m each, north up.
PPM = 8
XMIN, YMAX = -290.0, 235.0
def px(x, y): return [round((x - XMIN) * PPM, 1), round((YMAX - y) * PPM, 1)]
def world(p): return (p[0] / PPM + XMIN, YMAX - p[1] / PPM)
def node(nid): return px(*o.node_m(nid))
def largest(g): return max(g.geoms, key=lambda q: q.area) if hasattr(g, "geoms") else g

# --------------------------------------------------------------- buildings
# OpenStreetMap's outlines. The Hope Building is a relation with courtyards.
def relpoly(rid):
    for r, tags, mem in o.R:
        if r == rid:
            outer = unary_union([o.poly(ref) for t, ref, role in mem if role == "outer"])
            inner = unary_union([o.poly(ref) for t, ref, role in mem if role == "inner"] or [Polygon()])
            return outer.difference(inner)
OSMB = {"hope": "161461642", "lady": "73548549", "turn": "1388998374", "irv": "1388998375", "barnes": "1388998376",
        "hb": "1388998377", "brooke": "1388999123", "mayo": "185462368", "christie": "976071927", "cs": "256754999",
        "ae": "161461643", "bevan": "1389101235"}
BP = {k: o.poly(w) for k, w in OSMB.items()}
# The sign draws the Hope Building's green running on round the A&E side and
# down the Turnberg Building's west side: OpenStreetMap's unnamed blocks there
# (ways 161461641 and 161461644) are drawn with it.
BP["hope"] = unary_union([relpoly("7350492"), o.poly("161461641"), o.poly("161461644")])
# The Greater Manchester Major Trauma Hospital opened after OpenStreetMap last
# drew this corner, which it still marks as a building site (way 1150791869):
# its outline is the sign's, traced and placed by the fit, within the site.
_tr = [(1120, 487), (1175, 476), (1184, 487), (1184, 565), (1226, 607), (1226, 680), (1217, 681), (1210, 660), (1150, 612), (1095, 577), (1095, 569), (1120, 569)]
BP["gmmth"] = largest(Polygon([S(*q) for q in _tr]).intersection(o.poly("1150791869"))
                      .difference(unary_union([BP["hope"], BP["ae"], BP["cs"], o.poly("161461641")]).buffer(1)))
NAME = {"hope": "Hope Building", "gmmth": "Greater Manchester Major Trauma Hospital", "turn": "Turnberg Building",
        "irv": "Irving Building", "lady": "Ladywell Building", "brooke": "Brooke Building", "mayo": "Mayo Building",
        "hb": "Humphrey Booth Building", "barnes": "Barnes Building", "cs": "Clinical Sciences Building",
        "christie": "The Christie at Salford Royal", "ae": "Emergency Department (A&E)", "bevan": "Bevan Unit"}
# The sign's colours.
COL = {"hope": "#5aa83c", "turn": "#d42a2a", "irv": "#1468b4", "lady": "#5e4f86", "brooke": "#e8870f", "mayo": "#7a2346",
       "hb": "#b0662a", "barnes": "#d46e98", "cs": "#b89b78", "christie": "#56b6a2", "gmmth": "#efb81a", "ae": "#5aa83c",
       "bevan": "#9aa1aa"}

def inside(k, q, m=2.0):
    """q (metres) moved inside building k, at least m from its walls."""
    P = largest(BP[k].buffer(-m)); pt = Point(q)
    return q if P.contains(pt) else nearest_points(P, pt)[0].coords[0]
def on_wall(k, q):
    """q moved onto building k's outside wall: where the sign's door marker points."""
    return nearest_points(largest(BP[k]).exterior, Point(q))[0].coords[0]

# Each building's corridors, as drawn here: the sign draws none, so the
# middle lines of the building's wings (its medial axis, from a Voronoi
# diagram of its walls, short spurs pruned) stand for them, and every place
# in the building is pinned beside them.
from shapely.geometry import MultiPoint
from shapely.ops import voronoi_diagram, linemerge
from collections import Counter
def _lines(g): return [g] if g.geom_type == "LineString" else [h for h in getattr(g, "geoms", []) if h.geom_type == "LineString"]
def _key(q): return (round(q[0], 2), round(q[1], 2))
def _merge(ls):
    g = unary_union(ls)
    return _lines(linemerge(g) if g.geom_type == "MultiLineString" else g)
def spine(k, inset=3.0, prune=16.0, step=2.0):
    P = largest(BP[k]); Pin = P.buffer(-inset)
    pts = []
    for ring in [P.exterior, *P.interiors]:
        n = max(8, int(ring.length // 1.5))
        pts += [ring.interpolate(i / n, normalized=True).coords[0] for i in range(n)]
    vd = voronoi_diagram(MultiPoint(pts), edges=True)
    edges = [e for g in getattr(vd, "geoms", [vd]) for e in _lines(g) if Pin.contains(e)]
    lines = _merge(edges)
    for _ in range(6):
        deg = Counter(_key(q) for l in lines for q in (l.coords[0], l.coords[-1]))
        keep = [l for l in lines if not (l.length < prune and min(deg[_key(l.coords[0])], deg[_key(l.coords[-1])]) == 1)]
        if len(keep) == len(lines): break
        lines = _merge(keep)
    # The largest connected part.
    par = {}
    def find(a):
        while par.setdefault(a, a) != a: a = par[a]
        return a
    for l in lines: par[find(_key(l.coords[0]))] = find(_key(l.coords[-1]))
    size = Counter()
    for l in lines: size[find(_key(l.coords[0]))] += l.length
    best = size.most_common(1)[0][0]
    out = []
    for l in lines:
        if find(_key(l.coords[0])) != best: continue
        l = l.simplify(0.8)
        n = max(2, int(l.length // step) + 1)
        out.append([l.interpolate(i / (n - 1), normalized=True).coords[0] for i in range(n)])
    return out

SP = {k: spine(k) for k in BP if k not in ("bevan",)}
def verts(k): return [v for l in SP[k] for v in l]

places = []
def add(name, kind, q, desc, **extra):
    p = {"name": name, "type": kind, "px": px(*q), "floor": "ground", "description": desc}
    p.update(extra)
    places.append(p)
    return q

paths = []
def indoor(name, pts): paths.append({"kind": "indoor", "name": name, "px": [px(*q) for q in pts], "join": False})
def nearest_v(k, q):
    """The corridor point nearest q that a straight way from q reaches without going outside."""
    P = BP[k].buffer(0.75); vs = sorted(verts(k), key=lambda v: math.dist(v, q))
    return next((v for v in vs[:400] if P.contains(LineString([v, q])) or math.dist(v, q) < 0.5), vs[0])
def joinin(k, name, q):
    """An indoor way from q to the nearest point on building k's corridor."""
    v = nearest_v(k, q)
    if math.dist(v, q) > 0.5: indoor(name, [v, q])

# ---------------------------------------------------------------- entrances
# The sign's door markers (blue E, red for A&E), each moved onto the wall it
# points at; the Hope Building's main entrance is OpenStreetMap's (node
# 1734267569), where the sign says "You are here".
ENT = {}
def door(key, k, name, q, desc, **extra):
    ENT[key] = (name, k)
    add(name, "exit", q, desc, **extra)
    joinin(k, f"{name} into the {NAME[k]}" if k != "ae" else f"{name} into A&E", q)
    return q

door("main", "hope", "Main Entrance", o.node_m("1734267569"),
     "The Hope Building's main entrance, on its west side, by the Central Car Park: where the site map on the signs says \"You are here\". From OpenStreetMap and the sign.",
     labelSide="left")
door("hope_n", "hope", "Hope Building north entrance", on_wall("hope", S(971, 445)), "On the north side of the Hope Building, from Eccles Old Road.", short="")
door("ae", "ae", "A&E entrance", on_wall("ae", S(1137, 662)), "The Emergency Department's entrance, east of the Hope Building. The sign marks it in red.", labelSide="right")
door("gmmth", "gmmth", "Major Trauma Hospital entrance", on_wall("gmmth", S(1183, 469)), "The Greater Manchester Major Trauma Hospital's entrance, from the North Car Park.", short="")
door("cs_w", "cs", "Clinical Sciences Building entrance", on_wall("cs", S(1232, 518)), "At the north-west corner of the Clinical Sciences Building.", short="")
door("cs_s", "cs", "Clinical Sciences Building south entrance", on_wall("cs", S(1243, 651)), "On the west side of the Clinical Sciences Building, by A&E.", short="")
door("lady_n", "lady", "Ladywell Building entrance", on_wall("lady", S(563, 733)), "On the north side of the Ladywell Building.", short="")
door("lady_e", "lady", "Ladywell Building east entrance", on_wall("lady", S(732, 914)), "On the east side of the Ladywell Building, by the Central Car Park.", short="")
door("turn_l1", "turn", "Turnberg Building entrance (Level 1)", on_wall("turn", S(962, 910)), "At the west end of the Turnberg Building, by the Central Car Park. The sign marks it as on Level 1.", short="")
door("turn_ne", "turn", "Turnberg Building north-east entrance", on_wall("turn", S(1192, 786)), "On the north-east side of the Turnberg Building, by A&E.", short="")
door("mayo_n", "mayo", "Mayo Building entrance", on_wall("mayo", S(960, 1003)), "On the north side of the Mayo Building.", short="")
door("mayo_e", "mayo", "Mayo Building east entrance", on_wall("mayo", S(991, 1105)), "On the east side of the Mayo Building.", short="")
door("brooke", "brooke", "Brooke Building entrance", on_wall("brooke", S(733, 1032)), "On the east side of the Brooke Building.", short="")
door("christie", "christie", "The Christie entrance", on_wall("christie", S(709, 1112)), "The Christie at Salford Royal's entrance, by the Christie Car Park.", short="")
door("cdiu", "barnes", "CDIU Entrance", on_wall("barnes", S(1027, 1135)), "On the west side of the Barnes Building: the Contact Dermatitis Investigation Unit's entrance.", short="")
door("barnes_e", "barnes", "Barnes Building east entrance", on_wall("barnes", S(1169, 1175)), "At the south-east corner of the Barnes Building.", short="")
door("eeg", "barnes", "Neurophysiology (EEG) Entrance", on_wall("barnes", S(1089, 1209)), "On the south side of the Barnes Building.", short="")
door("rehab", "irv", "Rehabilitation Entrance", on_wall("irv", S(1294, 1104)), "On the east side of the Irving Building.", short="")

# Where the sign draws buildings joined: the Humphrey Booth Building meets the
# Turnberg Building and the Irving Building at lifts and stairs.
LIFT_HB_T = inside("turn", S(1036, 939), 1.5)
LIFT_HB_I = inside("hb", S(1132, 1054), 1.5)
# A&E is reached by its own door, not through the Hope Building, though the
# directory puts the Emergency Department on the Hope Building's Level 1.

# ------------------------------------------------------------- lifts, toilets
def lifts(k, qs):
    for i, q in enumerate(qs):
        q = inside(k, q, 1.5)
        add(f"{NAME[k]} lifts" if len(qs) == 1 else f"{NAME[k]} lifts {i + 1}", "lift", q,
            f"Lifts and stairs, {NAME[k]}. From the site map on the signs.", short="")
        joinin(k, f"To the {NAME[k]} lifts", q)
lifts("hope", [S(948, 549), S(1025, 775)])
lifts("turn", [S(1036, 939), S(1176, 929)])
lifts("lady", [S(604, 814)])
lifts("brooke", [S(529, 1057), S(665, 1059)])
lifts("mayo", [S(958, 1087)])
lifts("hb", [S(1132, 1054)])
for k, q in [("hope", (987, 642)), ("lady", (580, 789)), ("brooke", (636, 1018)), ("turn", (1100, 842)), ("cs", (1252, 599)), ("mayo", (947, 1110))]:
    q = inside(k, S(*q), 1.5)
    add(f"Toilets ({NAME[k]})", "toilet", q, f"In the {NAME[k]}. From the site map on the signs.", short="")
    joinin(k, f"To the toilets in the {NAME[k]}", q)
q = inside("turn", S(1068, 890), 1.5)
add("Changing Places toilet", "toilet", q, "Turnberg Building, Level 1: a Changing Places toilet, with a hoist and an adult changing bench.", short="", access="Changing Places")
joinin("turn", "To the Changing Places toilet", q)
q = inside("hope", S(987, 605), 1.5)
add("Cash machine", "other", q, "In the Hope Building, by Lloyds Pharmacy. From the site map on the signs.", short="")
joinin("hope", "To the cash machine", q)

# ---------------------------------------------------------- the directory
# (name, type, building, level, extra). The sign's directory gives each
# department's building and level; it draws only a few of them, so the rest
# are pinned in their building beside its corridor.
DRAWN = {"Lloyds Pharmacy": ("hope", (1013, 625)), "M&S Café": ("hope", (966, 753)), "Main Outpatients": ("hope", (1045, 730))}
DIR = [
  ("Age UK", "other", "hope", 1, ""),
  ("Audiology", "department", "hope", 1, ""),
  ("Car Park Information Office", "other", "hope", 1, ""),
  ("Cashiers and Patient Travel", "other", "hope", 1, ""),
  ("Cardiology", "department", "hope", 0, ""),
  ("Cardiorespiratory Investigations (ECG)", "department", "hope", 0, ""),
  ("Chaplaincy and Spiritual Care", "other", "hope", 3, ""),
  ("Chest Clinic", "department", "hope", 0, ""),
  ("Dialysis Unit", "department", "hope", 1, ""),
  ("Dietitians", "department", "hope", 0, ""),
  ("Ear, Nose and Throat (ENT)", "department", "hope", 0, ""),
  ("GP Out of Hours", "department", "hope", 1, ""),
  ("Macmillan Cancer Information and Support Centre", "other", "hope", 1, ""),
  ("Outpatient Discharge Lounge", "other", "hope", 1, ""),
  ("PALS (Patient Advice and Liaison Service)", "reception", "hope", 1, ""),
  ("Pam Woods Suite (Bereavement Centre)", "other", "hope", 1, ""),
  ("PANDA (Paediatric Observation and Assessment)", "department", "hope", 1, ""),
  ("Lloyds Pharmacy", "pharmacy", "hope", 1, "Pharmacy for outpatients. The sign draws it by the cash machine."),
  ("Retail outlets", "other", "hope", 1, ""),
  ("Security", "other", "hope", 1, ""),
  ("Speech and Language Therapy (SALT)", "department", "hope", 0, ""),
  ("Main Outpatients", "department", "hope", 0, "The sign draws it in the middle of the Hope Building and marks it Level 0. Also Renal and Urology outpatients, on Level 1."),
  ("Renal Outpatients", "department", "hope", 1, ""),
  ("Urology Outpatients", "department", "hope", 1, ""),
  ("M&S Café", "canteen", "hope", None, "The directory lists a café in the Hope Building; the sign draws the M&S Café here."),
  ("Critical Care Unit (CCU)", "ward", "hope", 1, ""),
  ("Emergency Assessment Unit (EAU)", "ward", "hope", 1, ""),
  ("Ward H1 (MHDU)", "ward", "hope", 2, ""), ("Ward H2", "ward", "hope", 2, ""), ("Ward H3", "ward", "hope", 2, ""),
  ("Ward H4", "ward", "hope", 2, ""), ("Ward H5", "ward", "hope", 2, ""), ("Ward H6 (SHDU)", "ward", "hope", 2, ""),
  ("Ward H7", "ward", "hope", 3, ""), ("Ward H8 (IFU)", "ward", "hope", 3, ""),
  ("Emergency Department (A&E)", "department", "ae", 1, "The directory puts it on Level 1 of the Hope Building; its entrance is marked in red on the sign."),
  ("E.R.A. (Emergency Resus Area)", "department", "gmmth", 1, ""),
  ("GMMTH Radiology", "department", "gmmth", 1, ""),
  ("S.T.U. (Surgical Triage Unit)", "ward", "gmmth", 2, ""),
  ("Ward T4", "ward", "gmmth", 4, ""), ("Ward T5", "ward", "gmmth", 5, ""), ("Ward T6", "ward", "gmmth", 6, ""),
  ("Clinical Health Psychology", "department", "cs", 1, ""),
  ("Clinical Neuropsychology", "department", "cs", 1, ""),
  ("Angiography", "department", "turn", 3, ""),
  ("Café Ground restaurant", "canteen", "turn", 0, ""),
  ("CPIU", "department", "turn", 1, ""),
  ("CT Scanner (Neuro)", "department", "turn", 1, ""),
  ("Day Case Unit", "department", "turn", 1, ""),
  ("Endoscopy Unit (Gastrointestinal)", "department", "turn", 1, ""),
  ("Eye Clinic (Ophthalmology)", "department", "turn", 0, ""),
  ("Gamma Camera (Radiology 1)", "department", "turn", 1, ""),
  ("Gastrointestinal Physiology", "department", "turn", 1, ""),
  ("Inpatient Discharge Lounge", "other", "turn", 1, ""),
  ("MR Scanner (Neuro)", "department", "turn", 1, ""),
  ("Nuclear Medicine", "department", "turn", 1, ""),
  ("Oral and Maxillofacial Surgery", "department", "turn", 0, ""),
  ("Orthodontics", "department", "turn", 0, ""),
  ("Orthopaedic and Fracture Clinic", "department", "turn", 1, ""),
  ("Orthotic Unit", "department", "turn", 0, ""),
  ("Pathology", "department", "turn", 2, ""),
  ("Podiatry and Foot Health", "department", "turn", 0, "Level read through glare on the sign."),
  ("Pre-operative Assessment", "department", "turn", 0, "Level read through glare on the sign."),
  ("Radiology 1 (X-Ray)", "department", "turn", 1, ""),
  ("Surgical Admissions Lounge 3 (SAL 3)", "department", "turn", 3, ""),
  ("Occupational Therapy", "department", "irv", 1, ""),
  ("Pain Centre", "department", "irv", 0, ""),
  ("Pharmacy (inpatients)", "pharmacy", "irv", 0, ""),
  ("Physiotherapy", "department", "irv", 0, ""),
  ("Rehabilitation reception", "reception", "irv", 0, "The Rehabilitation Department. Closest to the Rehabilitation Entrance."),
  ("3.0 Tesla Scanner", "department", "irv", 0, ""),
  ("Dermatology Outpatients", "department", "irv", 0, ""),
  ("Rehabilitation Ward", "ward", "irv", 0, ""),
  ("Ward B1", "ward", "irv", 1, ""), ("Ward B2", "ward", "irv", 1, ""), ("Ward B3", "ward", "irv", 1, ""), ("Ward B4", "ward", "irv", 1, ""),
  ("Ward B5", "ward", "irv", 2, ""), ("Ward B6", "ward", "irv", 2, ""), ("Ward B7", "ward", "irv", 2, ""), ("Ward B8", "ward", "irv", 2, ""),
  ("Café (RVS)", "canteen", "lady", 1, ""),
  ("Clinical Photography", "department", "lady", 2, ""),
  ("CT Scanner (Body)", "department", "lady", 1, ""),
  ("Diabetes Centre", "department", "lady", 1, ""),
  ("Health and Wellbeing", "other", "lady", 3, ""),
  ("MR Scanner (General)", "department", "lady", 1, ""),
  ("Radiology 2 (X-Ray)", "department", "lady", 1, ""),
  ("Thermography", "department", "lady", 2, ""),
  ("Ultrasound (General)", "department", "lady", 1, ""),
  ("Heart Care Unit (HCU)", "ward", "lady", 1, ""),
  ("Ward L1", "ward", "lady", 1, ""), ("Ward L2", "ward", "lady", 2, ""), ("Ward L3", "ward", "lady", 2, ""), ("Ward L4", "ward", "lady", 2, ""),
  ("Ward L5", "ward", "lady", 3, ""), ("Ward L6", "ward", "lady", 3, ""),
  ("Ward L7 (Pendleton Suite)", "ward", "lady", 4, ""), ("Ward L8 (Pendleton Suite)", "ward", "lady", 4, ""),
  ("Antenatal Clinic", "department", "brooke", 1, ""),
  ("Colposcopy", "department", "brooke", 2, ""),
  ("Early Pregnancy Unit", "department", "brooke", 1, ""),
  ("Phototherapy", "department", "brooke", 4, "Level faint on the sign."),
  ("Ultrasound (Maternity)", "department", "brooke", 1, ""),
  ("Brooke Treatment Unit (BTU)", "department", "brooke", 1, ""),
  ("Dermatology Unit", "department", "brooke", 1, "Level faint on the sign."),
  ("Gynaecology Outpatients", "department", "brooke", 2, ""),
  ("Haematology Ward", "ward", "brooke", 1, ""),
  ("Ward M2", "ward", "brooke", 3, ""), ("Ward M3", "ward", "brooke", 4, ""),
  ("Decontamination Unit", "other", "mayo", 0, ""),
  ("Mortuary", "other", "mayo", 0, ""),
  ("NCA offices", "other", "mayo", 3, "The Northern Care Alliance."),
  ("Trust Executive (SCO)", "other", "mayo", 2, "Salford Care Organisation."),
  ("Uniform and Linen Room", "other", "mayo", 0, ""),
  ("Cerebral Function Unit (CFU)", "department", "hb", 1, ""),
  ("Acute Neurology Unit (ANU)", "ward", "hb", 0, ""),
  ("Ward C1", "ward", "hb", 0, ""), ("Ward C2", "ward", "hb", 2, ""),
  ("Clinical Research Facility", "department", "barnes", 0, ""),
  ("Contact Dermatitis Investigation Unit (CDIU)", "department", "barnes", 0, "Closest to the CDIU Entrance."),
  ("Dermatopharmacology", "department", "barnes", 1, ""),
  ("Neurophysiology (EEG)", "department", "barnes", 1, "Closest to the Neurophysiology (EEG) Entrance."),
  ("Photobiology", "department", "barnes", 0, ""),
  ("Rheumatology Research", "department", "barnes", 0, ""),
]
CLOSEST = {"hope": ["main", "hope_n"], "ae": ["ae"], "gmmth": ["gmmth"], "cs": ["cs_w", "cs_s"], "turn": ["turn_l1", "turn_ne"],
           "irv": ["rehab"], "lady": ["lady_n", "lady_e"], "brooke": ["brooke"], "mayo": ["mayo_n", "mayo_e"],
           "hb": [], "barnes": ["cdiu", "barnes_e", "eeg"], "christie": ["christie"]}
def where(k, lvl):
    s = f"{NAME[k]}, Level {lvl}." if lvl is not None else f"{NAME[k]}."
    if k == "ae": s = f"Hope Building, Level {lvl}: the Emergency Department."
    if k == "hb": s += " Through the Turnberg Building or the Irving Building: the sign draws the Humphrey Booth Building joined to both at lifts and stairs."
    elif CLOSEST[k]: s += " Closest entrance: " + " or ".join(ENT[e][0] for e in CLOSEST[k]) + "."
    return s

# Slots beside each corridor: 2 m apart along it, 2 m either side, nearest
# the building's first door first.
LABEL = {"hope": (990, 595), "turn": (1100, 870), "irv": (1240, 1030), "lady": (560, 860), "brooke": (575, 1040),
         "mayo": (880, 1060), "hb": (1060, 1020), "barnes": (1100, 1160), "cs": (1300, 620), "christie": (640, 1140), "gmmth": (1150, 520)}
# Building names, centred where the sign writes them; no pins under them.
from shapely.geometry import box
SHORT = {"christie": "The Christie", "gmmth": "Major Trauma Hospital"}
LBASE, LBOX = {}, {}
for k, q in LABEL.items():
    cx, cy = S(*q); w = len(SHORT.get(k, NAME[k])) * 1.9
    LBASE[k] = (cx - w / 2, cy - 1.5); LBOX[k] = box(cx - w / 2, cy - 1.5, cx + w / 2, cy + 1.7)
taken = [world(p["px"]) for p in places]
def slots(k):
    P = largest(BP[k].buffer(-1.5))
    c = largest(BP[k]).centroid; first = min(verts(k), key=lambda v: math.dist(v, (c.x, c.y)))
    out = []
    for v in SP[k]:
        for i in range(len(v)):
            a, b = v[max(0, i - 1)], v[min(len(v) - 1, i + 1)]
            L = math.dist(a, b) or 1; nx, ny = -(b[1] - a[1]) / L, (b[0] - a[0]) / L
            for s in (2.0, -2.0):
                q = (v[i][0] + nx * s, v[i][1] + ny * s)
                if P.contains(Point(q)): out.append(q)
    return sorted(out, key=lambda q: math.dist(q, first))
SLOTS = {k: slots(k) for k in SP}

LABELLED = {"Main Outpatients", "Lloyds Pharmacy", "M&S Café", "Emergency Department (A&E)"}
for name, kind, k, lvl, extra in DIR:
    if name in DRAWN:
        q = inside(k, S(*DRAWN[name][1]), 1.5)
    else:
        q = next((s for s in SLOTS[k] if all(math.dist(s, t) >= 1.9 for t in taken) and (k not in LBOX or LBOX[k].distance(Point(s)) > 1.5)), None)
        if q is None: print("NO SLOT", name, k, len(SLOTS[k])); continue
    taken.append(q)
    desc = where(k, lvl) + (" " + extra if extra else "")
    kw = {} if name in LABELLED else {"short": ""}
    add(name, kind, q, desc, **kw)
    if name in DRAWN: joinin(k, f"To {name}", q)
q = next(s for s in SLOTS["christie"] if all(math.dist(s, t) >= 1.9 for t in taken)); taken.append(q)
add("The Christie at Salford Royal", "department", q, f"The Christie's cancer treatment centre at Salford Royal, in its own building west of the Mayo Building. Closest entrance: {ENT['christie'][0]}.", short="")
add("Bevan Unit", "ward", inside("bevan", BP["bevan"].representative_point().coords[0], 3),
    "Bevan Unit, Level 1: intermediate care, in its own building at the east of the site, by the East Car Park.", labelSide="left")

# The corridors, and the joins between buildings.
for k, ls in SP.items():
    for i, v in enumerate(ls): indoor(f"{NAME[k]} corridor" + (f" {i + 1}" if len(ls) > 1 else ""), v)
def link(name, a, b, via=None):
    """An indoor way between buildings a and b, through where they meet (or via a point the sign gives)."""
    if via: pa = pb = via
    else: pa, pb = (g.coords[0] for g in nearest_points(BP[a], BP[b]))
    indoor(name, [nearest_v(a, pa), pa, pb, nearest_v(b, pb)])
# The Hope and Turnberg Buildings meet at Main Outpatients, by the lifts.
link("Hope Building to the Turnberg Building", "hope", "turn", via=inside("hope", S(1025, 775), 1.5))
link("Humphrey Booth Building to the Turnberg Building", "hb", "turn")
link("Humphrey Booth Building to the Irving Building", "hb", "irv")

# Car parks, where the sign names them: on OpenStreetMap's car park there.
PARKS = [o.poly(w) for w, (n, t) in o.W.items() if t.get("amenity") == "parking" and len(n) >= 4]
def park(q):
    P = min(PARKS, key=lambda g: g.distance(Point(q)))
    return P.representative_point().coords[0] if P.distance(Point(q)) < 40 else q
for nm, q, desc in [("North Car Park", (1257, 446), "Off Eccles Old Road, by the Major Trauma Hospital. Disabled parking."),
                    ("Central Car Park", (805, 873), "Between the Hope, Ladywell and Turnberg Buildings: in and out by the entrance shared with the Christie at Salford Royal."),
                    ("Christie Car Park", (726, 1080), "By the Christie at Salford Royal."),
                    ("Multi-storey car park", (829, 1189), "South of the Brooke and Mayo Buildings."),
                    ("East Car Park", (1475, 1260), "Off Stott Lane, by the Bevan Unit.")]:
    if nm == "North Car Park":   # on the building site OpenStreetMap still shows there, north of the Clinical Sciences Building
        site = o.poly("1150791869").buffer(-8).difference(unary_union([BP["gmmth"], BP["cs"]]).buffer(8))
        at = nearest_points(largest(site), Point(S(*q)))[0].coords[0]
    else: at = S(*q) if nm == "Christie Car Park" else park(S(*q))
    add(nm, "other", at, desc + " From the site map on the signs.", labelSide="below")

# --------------------------------------------------------------- outdoors
pw = [world(p["px"]) for p in places]
BX0, BX1 = min(x for x, y in pw) - 45, max(x for x, y in pw) + 45
BY0, BY1 = min(y for x, y in pw) - 45, max(y for x, y in pw) + 45
def inbox(p, m=0): return BX0 - m < p[0] < BX1 + m and BY0 - m < p[1] < BY1 + m
n_out = 0
for wid, (nds, tags) in o.W.items():
    hw = tags.get("highway")
    if not hw or hw in ("corridor", "elevator", "proposed", "construction", "steps" if False else "x"): continue
    if tags.get("access") in ("private", "no"): continue
    if str(tags.get("layer", "0")).startswith("-") or tags.get("tunnel") in ("yes", "building_passage"): continue
    P = [p for p in o.wpts(wid) if inbox(p, 10)]
    if len(P) < 2: continue
    paths.append({"kind": "outdoor", "name": tags.get("name") or f"OpenStreetMap way {wid}", "px": [px(*p) for p in P]})
    n_out += 1

# --------------------------------------------------------------- the drawing
def mix(hexc, t=0.5):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    return "#%02x%02x%02x" % tuple(round(c + (255 - c) * t) for c in (r, g, b))
def rings(g):
    for poly in (g.geoms if hasattr(g, "geoms") else [g]):
        yield [px(*q) for q in poly.exterior.coords], [[px(*q) for q in r.coords] for r in poly.interiors]
def shown(g): b = g.bounds; return inbox((b[0], b[1]), 60) or inbox((b[2], b[3]), 60)
under, grey, colour, holes = [], [], [], []
for wid, (nds, tags) in o.W.items():
    P = o.wpts(wid)
    if len(P) < 4 or not shown(Polygon(P)): continue
    if tags.get("amenity") == "parking":
        under.append({"points": [px(*q) for q in P], "fill": "#efefec", "stroke": "#d2d2cc"})
    elif tags.get("leisure") in ("garden", "park") or tags.get("landuse") == "grass":
        under.append({"points": [px(*q) for q in P], "fill": "#e2efd6", "stroke": "#a9c98f"})
    elif (tags.get("building") and wid not in OSMB.values() and wid not in ("161461641",)
          and not any(BP[k].buffer(-1).intersects(Polygon(P).buffer(0)) for k in BP)):
        grey.append({"points": [px(*q) for q in P], "fill": "#e6e8eb", "stroke": "#b1b7bf"})
for k, g in BP.items():
    for i, (ext, ints) in enumerate(rings(g)):
        ob = {"points": ext, "fill": mix(COL[k], 0.45), "stroke": COL[k]}
        if i == 0 and k in LABEL: ob.update(name=SHORT.get(k, NAME[k]), labelAt=px(*LBASE[k]))
        colour.append(ob)
        for r in ints: holes.append({"points": r, "fill": "#ffffff", "stroke": "#9aa1aa"})
outlines = under + grey + colour + holes

gcps = [{"px": node(n), "world": [N[n][0], N[n][1]], "note": f"OpenStreetMap node {n}: {note}"} for n, note in
        [("1734267569", "the Hope Building's main entrance"), ("13247996745", "the main entrance on the south side"),
         ("9032789340", "an entrance to the Ladywell Building"), ("1734267596", "an entrance by A&E")]]

hx = [p["px"][0] for p in places]; hy = [p["px"][1] for p in places]
FRAME = [round(max(0, min(hx) - 260)), round(max(0, min(hy) - 260)), round(max(hx) + 260), round(max(hy) + 220)]
REF = {"width": int(FRAME[2] + 200), "height": int(FRAME[3] + 200)}
c = {
  "description": "Salford Royal Hospital, built by scripts/maps/curated-sheet.mjs from the site map and directory on the hospital's signs, a photo of which a visitor sent through the app (\"Snap the hospital map\", December 2026), and OpenStreetMap (api.openstreetmap.org, December 2026). The sign was placed on OpenStreetMap by an affine fit through the middles of ten buildings it shares with it (9 m at worst); its doors, lifts, toilets and the places it draws are where it draws them, moved onto or into the buildings they mark. The directory gives each department's and ward's building and level but not where in the building: those are pinned beside the middle lines of the building's wings, which stand for its corridors. The sign draws no corridors, so routes between buildings go outside, except where it draws buildings joined: the Hope Building to the Turnberg Building at Main Outpatients, and the Humphrey Booth Building to the Turnberg and Irving Buildings, each at lifts and stairs. The Hope Building takes in OpenStreetMap's unnamed blocks the sign colours with it. A&E is reached by its own door. The Greater Manchester Major Trauma Hospital's outline is the sign's: OpenStreetMap still marks it as a building site. The Main Entrance, the buildings, car parks, streets and paths are OpenStreetMap's. Pixels are 0.125 m, north up, from 53.4876 N 2.3232 W, offset 290 m west and 235 m north.",
  "slug": SLUG, "id": SLUG,
  "name": "Salford Royal Hospital",
  "subtitle": "Northern Care Alliance NHS Foundation Trust · Stott Lane, Salford M6 8HD",
  "country": "GB", "city": "Salford", "postcode": "M6 8HD", "emergency": True, "defaultZoom": 17,
  "accessibility": {"stepFreeRoute": True, "notes": "The site map on the hospital's signs marks lifts and stairs in the Hope, Turnberg, Ladywell, Brooke, Mayo and Humphrey Booth Buildings, disabled parking in the North Car Park and by the Turnberg, Barnes and Irving Buildings, and a Changing Places toilet on Level 1 of the Turnberg Building. The site slopes: the sign marks the Turnberg Building's west entrance as on Level 1 and Main Outpatients in the Hope Building as on Level 0, so the level you come in on depends on the door."},
  "sources": [
    {"title": "Site map and directory on the hospital's signs (Salford Care Organisation, Northern Care Alliance NHS Foundation Trust)", "revision": "Photographed by a visitor, December 2026"},
    {"title": "OpenStreetMap: the buildings, the Main Entrance, car parks, streets and paths", "revision": "December 2026"},
  ],
  "reference": REF,
  "centerPx": px(*S(1000, 850)),
  "quick": ["Main Entrance", "Emergency Department (A&E)", "Main Outpatients", "Lloyds Pharmacy", "Eye Clinic (Ophthalmology)", "Orthopaedic and Fracture Clinic", "M&S Café", "Changing Places toilet"],
  "notes": "Salford Royal Hospital, on Stott Lane and Eccles Old Road. Mapped from the site map and directory on the hospital's signs and OpenStreetMap. The hospital is a group of buildings, each with its own doors: the Hope Building (with the Main Entrance, Main Outpatients, Lloyds Pharmacy and the M&S Café), the Turnberg, Ladywell, Brooke, Mayo, Irving, Humphrey Booth, Barnes and Clinical Sciences Buildings, the Greater Manchester Major Trauma Hospital, the Christie at Salford Royal and the Bevan Unit. Each department and ward is pinned in the building the directory names, with its level; where in the building is not on the sign, so follow the signs inside and use the lifts for its level. The site slopes, so the level at the door depends on which door you use. The Hope and Turnberg Buildings are joined at Main Outpatients, and the Humphrey Booth Building to the Turnberg and Irving Buildings; other routes between buildings go outside, as the sign draws no corridors.",
  "floors": [
    {"id": "ground", "floor": 0, "label": "Site", "image": "site",
     "source": {"image": f"data/curated/{SLUG}/site.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/site.svg", "title": "Salford Royal Hospital", "subtitle": "From the site map on the hospital's signs",
                   "outlines": outlines, "scale": 0.8, "list": {"size": 18, "step": 21, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 70],
                   "note": "Drawn from the site map on the signs, on OpenStreetMap's buildings, in the sign's colours. Each department is in the building the directory names; levels are in its details.", "noteAt": [FRAME[2] - 1100, FRAME[3] - 80], "noteWrap": 70},
     "network": {"paths": paths},
     "placement": {"fit": "similarity", "note": "North up, in metres from 53.4876 N 2.3232 W (offset 290 m west, 235 m north): OpenStreetMap.", "gcps": gcps}},
  ],
  "places": places,
}
json.dump(c, open(OUT, "w"), indent=2, ensure_ascii=False)

# Checks: places off their building, indoor ways that leave the buildings,
# places nearer another path than their own, pins too close.
B_ALL = unary_union(list(BP.values()) + [o.poly("161461641")])
for p in places:
    q = Point(world(p["px"]))
    if p["type"] == "exit" or "Car Park" in p["name"] or "car park" in p["name"]: continue
    if not B_ALL.contains(q): print("OUTSIDE", p["name"])
for pth in paths:
    if pth["kind"] != "indoor": continue
    out = LineString([world(q) for q in pth["px"]]).difference(B_ALL.buffer(1.0))
    if out.length > 1.5: print("LEAVES", pth["name"], round(out.length, 1), "m")
OUTL = [LineString([world(q) for q in pth["px"]]) for pth in paths if pth["kind"] == "outdoor"]
INL = [LineString([world(q) for q in pth["px"]]) for pth in paths if pth["kind"] == "indoor"]
for p in places:
    if p["type"] == "exit" or "car park" in p["name"].lower() or p["name"] == "Bevan Unit": continue
    q = Point(world(p["px"]))
    di, do = min(l.distance(q) for l in INL), min((l.distance(q) for l in OUTL), default=99)
    if do <= di: print("NEARER OUTSIDE", p["name"], round(di, 1), round(do, 1))
for i, p in enumerate(places):
    for r in places[i + 1:]:
        if math.dist(world(p["px"]), world(r["px"])) < 1.5: print("CLOSE", p["name"], "/", r["name"])
print("places", len(places), "indoor", len(INL), "outdoor", n_out, "frame", FRAME, "ref", REF)
