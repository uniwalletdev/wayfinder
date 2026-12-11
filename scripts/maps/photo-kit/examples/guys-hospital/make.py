# Builds data/curated/guys-hospital.json from the campus map on Guy's signs
# (King's College London's "Guy's Campus" map, 2012: a photo a visitor sent
# through the app, read by eye) and OpenStreetMap.
# Worked example, kept for reference (.claude/skills/map-photo/SKILL.md): the
# generator that built data/curated/guys-hospital.json by hand. It ran in a scratch
# folder (WORK) holding osm.json (scripts/maps/photo-kit/osm.py fetch) and the
# crops and fit it names, which are not kept; run from the repository's root.
import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
sys.path.insert(0, WORK)
from lib import N, W, d, m_of, wpts, I, toI, LAT0, LON0, K, BLD
from shapely.geometry import Polygon, Point, LineString
from shapely.ops import unary_union
OUT = "data/curated/guys-hospital.json"
SLUG = "guys-hospital"

# Reference pixels: 0.125 m each, north up. The sign is drawn turned 32
# degrees (Great Maze Pond up the page); positions below are read off
# OpenStreetMap turned the same way (lib.I: 3 px a metre), then put north up.
PPM = 8
XMIN, YMAX = -308.0, 205.0
def px(x, y): return [round((x - XMIN) * PPM, 1), round((YMAX - y) * PPM, 1)]
def Q(xi, yi): return px(*I(xi, yi))
def node(nid): return px(*m_of(*N[nid][:2]))
def world(p): return (p[0] / PPM + XMIN, YMAX - p[1] / PPM)
def poly(w): p = Polygon(wpts(w)); return p if p.is_valid else p.buffer(0)
def rep(w): r = poly(w).representative_point(); return px(r.x, r.y)
# Where a line across the drawing (turned as the sign) meets a building's side:
# the doors the sign draws are on a side, and these put them on it.
def side(w, yi, east=True):
    P = poly(w); ln = LineString([I(0, yi), I(1300, yi)])
    cut = P.intersection(ln)
    xs = [toI(*c)[0] for g in (cut.geoms if hasattr(cut, "geoms") else [cut]) for c in g.coords]
    return Q(max(xs) if east else min(xs), yi)

places = []
def add(name, kind, at, desc=None, **extra):
    p = {"name": name, "type": kind, "px": at, "floor": "ground"}
    if desc: p["description"] = desc
    p.update(extra)
    places.append(p)

SIGN = "From the campus map on the hospital's signs."
def guys(n): return f"Guy's Hospital building {n} on the campus map."
def kcl(n): return f"King's College London building {n} on the campus map."

paths = []
def indoor(name, pts): paths.append({"kind": "indoor", "name": name, "px": pts, "join": False})

# --- The main hospital: one block of wings, entered by the Main Entrance on
# Great Maze Pond (OpenStreetMap node 3684101798, in the Tower Link).
MAIN = node("3684101798")
HUB = Q(835, 700)
add("Main Entrance", "exit", MAIN, "The hospital's main entrance, from Great Maze Pond, in the Tower Link: the way into all the wings. The campus map marks it for disabled access; OpenStreetMap names it the Main Entrance and Urgent Care Centre.", labelSide="left")
VIA = "Through the Main Entrance."
TOWER = Q(770, 560); SOUTHWARK = Q(735, 425); BERMONDSEY = Q(965, 445); YORK = Q(1075, 525)
bt = poly("952004366")
def part(geom, box):
    from shapely.geometry import box as B
    g = geom.intersection(B(*box)); r = g.representative_point(); return px(r.x, r.y)
BOROUGH = Q(752, 838); TABARD = Q(1045, 735); CUNLIFFE = rep("952004367"); MUNRO = rep("952004368")
add("Tower Wing", "department", TOWER, f"{guys(14)} {VIA}", labelSide="left")
add("Southwark Wing", "department", SOUTHWARK, f"{guys(12)} {VIA}", labelSide="above")
add("Bermondsey Wing", "department", BERMONDSEY, f"{guys(1)} {VIA}", labelSide="above")
add("York Clinic", "department", YORK, f"{guys(15)} {VIA}", labelSide="left")
add("Borough Wing", "department", BOROUGH, f"{guys(3)} {VIA}", labelSide="below")
add("Tabard Annexe", "department", TABARD, f"{guys(13)} {VIA}")
add("Cunliffe Labs", "department", CUNLIFFE, f"{guys(6)} {VIA} OpenStreetMap calls it the Cunliffe Laboratories.", labelSide="below")
add("Munro Clinic", "department", MUNRO, f"{guys(7)} {VIA}")
add("WHSmith", "other", node("848515926"), "Newsagent, in the Borough Wing. From OpenStreetMap.", labelSide="left")
indoor("Main Entrance to the Tower Link", [MAIN, HUB])
indoor("To the Tower Wing and the Southwark Wing", [HUB, Q(815, 640), Q(790, 600), TOWER, Q(760, 480), SOUTHWARK])
indoor("To the Bermondsey Wing and the York Clinic", [Q(790, 600), Q(880, 600), Q(950, 540), BERMONDSEY])
indoor("To the York Clinic", [Q(950, 540), YORK])
indoor("To the Borough Wing", [HUB, Q(820, 790), BOROUGH])
indoor("To the WHSmith", [Q(820, 790), node("848515926")])
indoor("To the Cunliffe Labs and the Munro Clinic", [Q(820, 790), Q(870, 790), CUNLIFFE, MUNRO])
indoor("To the Tabard Annexe", [HUB, Q(900, 700), Q(980, 745), TABARD])

# Guy's Cancer Centre opened in 2016, after the sign: it stands where the sign
# shows the Bloomfield Clinic (2) and the Newcomen Centre (8).
add("Guy's Cancer Centre", "department", Q(806, 937), "On Great Maze Pond, opposite the Tower Wing. Opened in 2016, after the campus map was drawn: it is not on it. From OpenStreetMap.", labelSide="left")
# The sign's shuttle bus stop, by the corner of Great Maze Pond and Snowsfields.
add("Shuttle bus stop", "other", Q(773, 1003), "Where the campus map (2012) shows it, at the corner of Great Maze Pond by the Cancer Centre. It may have moved since.", labelSide="left")

# --- Old Guy's House: the old hospital round its courtyard on St Thomas
# Street, with the Statue of Thomas Guy in it.
OGH_DOOR = node("5452103899")
OGH = Q(506, 536)
add("Old Guy's House entrance", "exit", OGH_DOOR, "From the front courtyard. From OpenStreetMap.", short="", )
add("Old Guy's House", "other", OGH, f"{guys(11)} The old hospital, round the front courtyard on St Thomas Street; King's College London's Students' Union is in its south wing. Its doors are on the courtyard and on Collingwood Street, joined by a passage.", labelSide="below", labelDy=6)
OGH_SOUTH = node("5452103896")
add("Old Guy's House south entrance", "exit", OGH_SOUTH, "From Collingwood Street, by Great Maze Pond. From OpenStreetMap.", short="")
indoor("Old Guy's House", [OGH_DOOR, OGH, OGH_SOUTH])
add("Counting House", "other", Q(596, 592), f"{guys(5)} The south-east corner of Old Guy's House, on Great Maze Pond.")
add("Conybeare House", "other", rep("566205517"), f"{guys(4)} The west wing of Old Guy's House, on St Thomas Street.", labelSide="left")
CHAPEL_DOOR = Q(447, 448)
add("Chapel", "other", rep("566205514"), f"{kcl('C')} Guy's Chapel, in the west wing of Old Guy's House: its door is on the front courtyard, which the campus map marks for assisted disabled access.", labelSide="left")
add("Chapel entrance", "exit", CHAPEL_DOOR, "From the front courtyard.", short="")
indoor("Chapel", [CHAPEL_DOOR, rep("566205514")])
BOLAND = Q(588, 460); BOLAND_DOOR = side("566205515", 460, east=False)
add("Boland House (Science Gallery London)", "other", BOLAND, f"{kcl('A')} The east wing of Old Guy's House: Science Gallery London, free to enter (from OpenStreetMap). Its door is on the front courtyard, which the campus map marks for assisted disabled access.", short="Boland House, Science Gallery", labelMax=16)
add("Boland House entrance", "exit", BOLAND_DOOR, "From the front courtyard.", short="")
indoor("Boland House", [BOLAND_DOOR, BOLAND])
add("Science Gallery Café", "canteen", node("5882192466"), "In Boland House. From OpenStreetMap.", short="")
add("Statue of Thomas Guy", "other", node("11144344045"), "In the front courtyard of Old Guy's House, on St Thomas Street. The hospital's founder.", labelSide="below", labelMax=12)

# --- King's College London round the gardens: doors from the sign, or
# OpenStreetMap's where it has them.
SHEP_DOOR = node("9263757010")
add("Shepherd's House", "other", rep("382141845"), f"{kcl('J')} Its door is on Collingwood Street.", labelSide="left")
add("Shepherd's House entrance", "exit", SHEP_DOOR, "From Collingwood Street. From OpenStreetMap.", short="")
indoor("Shepherd's House", [SHEP_DOOR, rep("382141845")])
HR = Q(395, 835); HR_DOOR = side("382141849", 835)
add("Henriette Raphael House", "other", HR, f"{kcl('F')} Its door is on the gardens; the campus map marks it for assisted disabled access.", labelSide="left")
add("Henriette Raphael House entrance", "exit", HR_DOOR, "From the gardens. The campus map marks it for assisted disabled access.", short="")
indoor("Henriette Raphael House", [HR_DOOR, HR])
NHH = Q(640, 820); NHH_DOOR = side("90404392", 800, east=False)
add("New Hunt's House", "other", NHH, f"{kcl('H')} Its main entrance is on the gardens; the campus map marks it for assisted disabled access.", labelSide="right")
add("New Hunt's House entrance", "exit", NHH_DOOR, "The main entrance, from the gardens. The campus map marks it for assisted disabled access.", short="")
indoor("New Hunt's House", [NHH_DOOR, Q(620, 805), NHH])
HODG = Q(400, 960); HODG_DOOR = side("382141848", 925)
add("Hodgkin Building", "other", HODG, f"{kcl('G')} Its door is on the gardens, by Guy's Memorial Arch.", labelSide="left")
add("Hodgkin Building entrance", "exit", HODG_DOOR, "From the gardens, by Guy's Memorial Arch.", short="")
indoor("Hodgkin Building", [HODG_DOOR, HODG])
add("Doyles House", "other", Q(478, 1072), f"{kcl('D')} At the south-east corner of the Hodgkin Building, on Newcomen Street.", labelSide="left")
add("Wolfson Centre for Age-Related Diseases", "other", rep("382141846"), f"{kcl('K')} At the west end of the Hodgkin Building.", short="Wolfson Centre", labelSide="left")
add("Nuffield House", "department", rep("90404351"), f"{guys(9)} South of Guy's Memorial Arch, on Newcomen Street.", labelSide="right")
add("Nuffield Annexe", "department", rep("382141847"), f"{guys(10)} OpenStreetMap calls it Addison House.", labelSide="left")
add("Guy's Memorial Arch", "other", node("872094899"), "The arch at the south end of the gardens, between the Hodgkin Building and New Hunt's House.", short="Memorial Arch", labelSide="right")

# --- East of the hospital, on Weston Street.
GW_DOOR = node("8967792925")
add("Greenwood Theatre", "other", rep("90404378"), f"{kcl('E')} Its door is on Weston Street; the campus map marks it for assisted disabled access.", labelSide="left")
add("Greenwood Theatre entrance", "exit", GW_DOOR, "From Weston Street (OpenStreetMap). The campus map marks it for assisted disabled access.", short="")
indoor("Greenwood Theatre", [GW_DOOR, rep("90404378")])
WH = Q(1120, 625); _wh = poly("585403004"); WH_DOOR = min((toI(*c) for c in _wh.exterior.coords), key=lambda q: q[0] + q[1]); WH_DOOR = Q(*WH_DOOR)
add("Wolfson House", "other", WH, f"{kcl('L')} Its door is at the north-west corner, off Melior Street.", labelSide="left")
add("Wolfson House entrance", "exit", WH_DOOR, "At the north-west corner, off Melior Street.", short="")
indoor("Wolfson House", [WH_DOOR, WH])
CH = rep("1485983092"); CH_DOOR = side("1485983092", 485, east=False)
add("Capital House", "other", CH, f"{kcl('B')} Its door is on Weston Street; the campus map marks it for assisted disabled access.", labelSide="right")
add("Capital House entrance", "exit", CH_DOOR, "From Weston Street. The campus map marks it for assisted disabled access.", short="")
indoor("Capital House", [CH_DOOR, CH])

# --- Outside: OpenStreetMap's streets and paths round the campus.
pw = [world(p["px"]) for p in places]
BX0, BX1 = min(x for x, y in pw) - 45, max(x for x, y in pw) + 45
BY0, BY1 = min(y for x, y in pw) - 45, max(y for x, y in pw) + 45
def inbox(p, m=0): return BX0 - m < p[0] < BX1 + m and BY0 - m < p[1] < BY1 + m
OPEN = {"1435665505", "1435665506", "26246806"}   # Collingwood Street, the campus road
n_out = 0
for wid, (nds, tags) in W.items():
    hw = tags.get("highway")
    if not hw or hw in ("corridor", "elevator", "proposed", "construction"): continue
    if tags.get("access") == "private" and wid not in OPEN: continue
    lv = str(tags.get("level", "0")).split(";")[0]
    try:
        if float(lv) < 0: continue
    except ValueError: pass
    if str(tags.get("layer", "0")).startswith("-"): continue
    P = [p for p in wpts(wid) if inbox(p, 10)]
    if len(P) < 2: continue
    paths.append({"kind": "outdoor", "name": tags.get("name") or f"OpenStreetMap way {wid}", "px": [px(*p) for p in P]})
    n_out += 1

# --- The drawing: OpenStreetMap's buildings in the sign's colours.
def mix(hexc, t=0.5):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    return "#%02x%02x%02x" % tuple(round(c + (255 - c) * t) for c in (r, g, b))
TAN = ("#eee3c6", "#b49a62")
GUYS = {"952004362", "952004363", "952004364", "952004365", "952004366", "952004367", "952004368", "492883595",
        "90404381", "90404351", "382141847", "1255604447", "1335370435", "566205517", "566205516"}
KCLC = {"566205515": "#e3262f", "1485983092": "#8a5a14", "566205514": "#5fb8e6", "90404378": "#f2b705", "382141849": "#1f6fc1",
        "382141848": "#f08a2d", "90404392": "#6a71c8", "382141845": "#5bad3b", "382141846": "#8e1b1b", "585403004": "#ec8fbd"}
rel = {}; INNER = set()
for rid, tags, mem in d["rels"]:
    if tags.get("building"):
        for t, ref, role in mem:
            rel[ref] = rid
            if role == "inner": INNER.add(ref)
def shown(P): return any(inbox(p, 40) for p in P)
grey, tan, colour, holes = [], [], [], []
for wid, (nds, tags) in W.items():
    is_b = tags.get("building") or wid in rel or wid in KCLC or wid in GUYS
    if not is_b or (tags.get("building:part") and wid not in KCLC and wid not in GUYS): continue
    P = wpts(wid)
    if len(P) < 3 or not shown(P): continue
    o = {"points": [px(*p) for p in P]}
    if wid in INNER: o.update(fill="#ffffff", stroke="#9aa1aa"); holes.append(o)
    elif wid in KCLC: o.update(fill=mix(KCLC[wid], 0.45), stroke=KCLC[wid]); colour.append(o)
    elif wid in GUYS: o.update(fill=TAN[0], stroke=TAN[1]); tan.append(o)
    else: o.update(fill="#e6e8eb", stroke="#b1b7bf"); grey.append(o)
garden = {"points": [px(*p) for p in wpts("73703710")], "fill": "#d6ecc6", "stroke": "#8cbf6e", "name": "Gardens", "labelAt": Q(478, 745)}
# Draw order: other buildings, the gardens, Guy's, King's, the courtyards.
order = {"952004362": 0, "952004363": 1}
tan.sort(key=lambda o: 0)
outlines = grey + [garden] + tan + colour + holes

gcps = [{"px": MAIN, "world": [N["3684101798"][0], N["3684101798"][1]], "note": "OpenStreetMap node 3684101798: the Main Entrance"},
        {"px": node("11144344045"), "world": [N["11144344045"][0], N["11144344045"][1]], "note": "OpenStreetMap node 11144344045: the Statue of Thomas Guy"},
        {"px": node("872094899"), "world": [N["872094899"][0], N["872094899"][1]], "note": "OpenStreetMap node 872094899: Guy's Memorial Arch"},
        {"px": node("8967792925"), "world": [N["8967792925"][0], N["8967792925"][1]], "note": "OpenStreetMap node 8967792925: the Greenwood Theatre's door"}]

hx = [p["px"][0] for p in places]; hy = [p["px"][1] for p in places]
FRAME = [round(max(0, min(hx) - 300)), round(max(0, min(hy) - 260)), round(max(hx) + 300), round(max(hy) + 220)]
REF = {"width": int(FRAME[2] + 200), "height": int(FRAME[3] + 200)}
c = {
  "description": "Guy's Hospital, built by scripts/maps/curated-sheet.mjs from the campus map on the hospital's signs (King's College London's Guy's Campus map, 2012), a photo of which a visitor sent through the app (\"Snap the hospital map\", December 2026). The map numbers Guy's buildings 1 to 16 and King's College London's A to L and draws their doors; it lists no departments. Each building is pinned on its footprint in OpenStreetMap (api.openstreetmap.org, December 2026), matched by name where OpenStreetMap has one and by the sign's layout where it does not; the sign is drawn turned 32 degrees, and positions were read off OpenStreetMap turned the same way. The Main Entrance, the doors of Old Guy's House, Shepherd's House and the Greenwood Theatre, the statue, the arch, the buildings and the streets and paths are OpenStreetMap's; the other doors are where the sign draws them. Inside the main hospital the way from the Main Entrance to each wing is drawn simply. Pixels are 0.125 m, north up, from 51.5033 N 0.0868 W, offset 308 m west and 205 m north.",
  "slug": SLUG, "id": SLUG,
  "name": "Guy's Hospital",
  "subtitle": "Guy's and St Thomas' NHS Foundation Trust · Great Maze Pond, London SE1 9RT",
  "country": "GB", "city": "London", "postcode": "SE1 9RT", "emergency": False, "defaultZoom": 17,
  "accessibility": {"stepFreeRoute": True, "notes": "The campus map marks disabled access at the Main Entrance on Great Maze Pond, and assisted disabled access at New Hunt's House, Henriette Raphael House, the front courtyard of Old Guy's House, Capital House and the Greenwood Theatre."},
  "sources": [
    {"title": "Guy's Campus map on the hospital's signs (King's College London)", "revision": "2012, photographed by a visitor, December 2026"},
    {"title": "OpenStreetMap: the buildings, entrances, landmarks, streets and paths", "revision": "December 2026"},
  ],
  "reference": REF,
  "centerPx": Q(700, 700),
  "quick": ["Main Entrance", "Tower Wing", "Guy's Cancer Centre", "Southwark Wing", "Bermondsey Wing", "Borough Wing", "New Hunt's House", "Shuttle bus stop"],
  "notes": "Guy's Hospital, London Bridge. Mapped from the campus map on the hospital's signs and OpenStreetMap. The main hospital is one block of wings (Tower, Southwark, Bermondsey and Borough Wings, the York Clinic, the Tabard Annexe, the Cunliffe Labs and the Munro Clinic), all entered by the Main Entrance on Great Maze Pond; King's College London's buildings stand round it. Each building is pinned on its footprint. The sign lists no departments: ask at the Main Entrance or follow the signs to the wing your letter gives. The sign dates from 2012: Guy's Cancer Centre (opened 2016) now stands where it shows the Bloomfield Clinic (2) and the Newcomen Centre (8), so those two are not on this map; nor is Mary Sheridan House (16), which OpenStreetMap marks as no longer in use, or the Pavy Gym (I), which could not be matched to a building.",
  "floors": [
    {"id": "ground", "floor": 0, "label": "Site", "image": "site",
     "source": {"image": f"data/curated/{SLUG}/site.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/site.svg", "title": "Guy's Hospital", "subtitle": "From the campus map on the hospital's signs",
                   "outlines": outlines, "scale": 0.8, "list": {"size": 18, "step": 21, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 70],
                   "note": "Drawn from the campus map. Guy's buildings in sand, King's College London's in the sign's colours. Enter the main hospital by the Main Entrance on Great Maze Pond.", "noteAt": [FRAME[2] - 1000, FRAME[3] - 80], "noteWrap": 70},
     "network": {"paths": paths},
     "placement": {"fit": "similarity", "note": "North up, in metres from 51.5033 N 0.0868 W (offset 308 m west, 205 m north): OpenStreetMap.", "gcps": gcps}},
  ],
  "places": places,
}
json.dump(c, open(OUT, "w"), indent=2, ensure_ascii=False)

# Checks: places on no building, indoor ways that leave the buildings.
B_ALL = unary_union([BLD[w] for w in BLD if w not in INNER] + [poly(w) for w in rel if w not in INNER and w in W and len(wpts(w)) >= 4])
HOLES = unary_union([poly(w) for w in INNER if w in W and len(wpts(w)) >= 4])
for p in places:
    q = Point(world(p["px"]))
    if p["type"] in ("exit",) or p["name"] in ("Shuttle bus stop", "Statue of Thomas Guy", "Guy's Memorial Arch") or p["name"].startswith("London Bridge"): continue
    if not B_ALL.contains(q) or HOLES.contains(q): print("OUTSIDE", p["name"], [round(v, 1) for v in toI(*q.coords[0])])
for pth in paths:
    if pth["kind"] != "indoor": continue
    ln = LineString([world(p) for p in pth["px"]])
    out = ln.difference(B_ALL.buffer(1.0))
    if out.length > 1.5: print("LEAVES", pth["name"], round(out.length, 1), "m")
print("places", len(places), "indoor", sum(p["kind"] == "indoor" for p in paths), "outdoor", n_out, "frame", FRAME, "ref", REF, "box", [round(v) for v in (BX0, BX1, BY0, BY1)])
