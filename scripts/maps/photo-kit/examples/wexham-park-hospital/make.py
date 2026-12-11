# Builds data/curated/wexham-park-hospital.json from the hospital's site sign
# (a photo a visitor sent through the app, read by eye) and OpenStreetMap.
# Worked example, kept for reference (.claude/skills/map-photo/SKILL.md): the
# generator that built data/curated/wexham-park-hospital.json by hand. It ran in a scratch
# folder (WORK) holding osm.json (scripts/maps/photo-kit/osm.py fetch) and the
# crops and fit it names, which are not kept; run from the repository's root.
import os
WORK = os.environ.get("WORK", ".")
import json, math, sys
sys.path.insert(0, WORK)
HERE = WORK + "/"
OUT = "data/curated/wexham-park-hospital.json"
SLUG = "wexham-park-hospital"

d = json.load(open(HERE + "osm.json")); N = d["nodes"]; W = d["ways"]
LAT0, LON0 = 51.532, -0.574
K = math.cos(math.radians(LAT0))
def m_of(lat, lng): return ((lng - LON0) * 111320 * K, (lat - LAT0) * 111320)
# Reference pixels: 0.2 m each, north up, from 51.532 N 0.574 W.
def px(x, y): return [round((x + 310) * 5, 1), round((225 - y) * 5, 1)]
def wpts(wid): return [m_of(*N[n][:2]) for n in W[wid][0] if n in N]

# The hospital is built on a grid turned 15 degrees anticlockwise from north
# (OpenStreetMap's corridor buildings run at 165 degrees). The sign draws that
# grid square. Grid metres: east along the grid, north along it, from the
# north end of the long corridor to Ward 17 (Cross Roads on the sign).
O = (-35.0, 30.0); A = math.radians(15)
def grid_to_world(ge, gn): return (O[0] + ge * math.cos(A) - gn * math.sin(A), O[1] + ge * math.sin(A) + gn * math.cos(A))
def world_to_grid(x, y):
    dx, dy = x - O[0], y - O[1]
    return (dx * math.cos(A) + dy * math.sin(A), -dx * math.sin(A) + dy * math.cos(A))

def lin(x, k):  # piecewise-linear through knots [(sign px, metres), ...]
    k = sorted(k)
    if x <= k[0][0]: (a, ma), (b, mb) = k[0], k[1]
    elif x >= k[-1][0]: (a, ma), (b, mb) = k[-2], k[-1]
    else:
        i = next(i for i in range(1, len(k)) if x <= k[i][0]); (a, ma), (b, mb) = k[i - 1], k[i]
    return ma + (x - a) * (mb - ma) / (b - a)

# Sign pixels (the photo, 2400 x 1800) to grid metres. Across: one scale for
# the whole sign, set by the corridors OpenStreetMap maps (the long corridor,
# the corridor past Theatres, the Day Surgery and Women's and Children's
# entrances). Down: the sign draws each wing at its own scale, so each has its
# own, all meeting at the corridor from Cross Roads east (grid north 0).
KX = [(825, -95.0), (945, -55.0), (1225, 0.0), (1512, 74.0), (1686, 106.0), (1705, 110.0), (1762, 118.0), (1902, 140.6), (2065, 189.0)]
KY_NORTH = [(246, 146.0), (678, 35.5), (822, 0.0)]
# The wards: the main corridor south from Cross Roads meets the ward wings
# where OpenStreetMap's buildings join it (Wards 5 and 8 at 100 m, Ward 6 at
# 137 m, Ward 9 and Ward 17 at its end).
KY_PINK = [(822, 0.0), (995, -30.0), (1033, -45.0), (1080, -65.0), (1111, -85.0), (1159, -93.0), (1201, -100.7), (1257, -120.0), (1310, -136.7), (1331, -148.0), (1428, -165.0), (1432, -167.0)]
KY_ORANGE = [(822, 0.0), (1057, -77.0), (1175, -115.5), (1370, -165.0), (1432, -198.0)]
KY_GREEN = [(822, 0.0), (1037, -71.6)]
KY_GREEN_EAST = [(822, 0.0), (942, -39.0), (990, -52.0), (1045, -62.0), (1093, -69.3), (1113, -72.0)]
def sign_grid(u, v):
    if v <= 822: ky = KY_NORTH
    elif u < 1400: ky = KY_PINK
    elif u < 1730: ky = KY_ORANGE
    elif u < 1850: ky = KY_GREEN
    else: ky = KY_GREEN_EAST
    return lin(u, KX), lin(v, ky)
def S(u, v):
    return px(*grid_to_world(*sign_grid(u, v)))
# The Emergency Department and Emergency Assessment Centre block, fitted into
# its building (OpenStreetMap way 1335787113): its own scale.
# The building is set at a slant to the rest: the sign's corridor runs along
# its west wall, from its north end to its south. An affine fit through three
# points: the corridor's two ends and the Emergency Department.
import numpy as np
_RA = np.linalg.solve(np.array([[425, 690, 1, 0, 0, 0], [0, 0, 0, 425, 690, 1], [425, 950, 1, 0, 0, 0], [0, 0, 0, 425, 950, 1], [547, 712, 1, 0, 0, 0], [0, 0, 0, 547, 712, 1]], float),
                      np.array([-134.0, 28.0, -162.0, -36.0, -121.0, 14.0]))
def R(u, v):
    a = _RA
    return px(*grid_to_world(a[0] * u + a[1] * v + a[2], a[3] * u + a[4] * v + a[5]))
def Gp(ge, gn): return px(*grid_to_world(ge, gn))
def node(nid): return px(*m_of(*N[nid][:2]))

# Entrances, the bus stop and others from OpenStreetMap, where it has them.
MAIN = node("12356730763"); ED_DOOR = node("12335730582"); PARKSIDE = node("12356730453")
DAY_SURGERY = node("12356730535"); WC_EAST = node("12356730650"); WC_WEST = node("12356730534")
BUS = node("13176704403")

SIGN = "On the hospital's site sign."
places = []
def add(name, kind, at, desc=None, **extra):
    p = {"name": name, "type": kind, "px": at, "floor": "ground"}
    if desc: p["description"] = desc
    p.update(extra)
    places.append(p)
# A place where the sign puts it; or, with `at`, where OpenStreetMap's
# buildings say its door is (grid metres), the sign's position kept for the record.
def sgn(name, kind, u, v, desc=None, region=S, at=None, **extra):
    at = Gp(*at) if at else region(u, v)
    add(name, kind, at, " ".join(s for s in [desc, SIGN] if s), **extra)

# --- Entrances (OpenStreetMap's doors) and the way to them.
add("Main Entrance", "exit", MAIN, "Wexham Street side, by the bus stop and Car Park A. Main Reception is inside.", labelSide="left", labelDy=-24)
add("Emergency Department Entrance", "exit", ED_DOOR, "For the Emergency Department (A&E).")
add("Emergency Assessment Centre Entrance", "exit", Gp(-137.0, 31.0), "Into the Emergency Assessment Centre (EAC) from the Wexham Street side. Where the door is is approximate: the sign shows it at the EAC's north-west corner.")
add("Day Surgery Entrance", "exit", DAY_SURGERY, "For Day Surgery Unit 1, the Pre-assessment Clinic, Eden Day Unit and Wards 10, 11 and 16. Car Park C is opposite.")
add("Parkside Entrance", "exit", PARKSIDE, "For the Parkside Private Suite, Hand Therapy, Plastic Surgery and Eden Ward (Ward 15).")
add("Women's and Children's Entrance, by the UGCU", "exit", WC_WEST, "Women's and Children's Services: the Labour Ward, Maternity Assessment Centre, Antenatal Clinic and the Urgent Gynaecology Care Unit are along the corridor ahead.", short="Women's and Children's Entrance", labelSide="left")
add("Women's and Children's Entrance, by Ward 20", "exit", WC_EAST, "Women's and Children's Services: Wards 20 and 21, the Neonatal Unit and the children's units are along the corridor ahead.", short="Entrance", labelSide="left")
add("Bus stop, Wexham Park Hospital", "other", BUS, "Buses 6A, 53, 335, 583 and WP1 (the sign's list). From OpenStreetMap.", short="Bus stop", labelSide="left")

# --- Main Reception and the outpatient clinics (the sign's blue).
sgn("Endoscopy Suite", "department", 1071, 236, nudge=(0, -2))
sgn("Therapy Services", "department", 1240, 270, "Occupational Therapy, Physiotherapy, Speech and Language Therapy, Dietitians, Podiatry and Orthotics.")
sgn("Anti-Coag Clinic", "department", 1028, 392, "Anticoagulation clinic, with the Bereavement Office, Stoma Care and Snowdrop.", short="Anti-Coag, Bereavement Office, Stoma Care, Snowdrop", labelSide="above", labelMax=12)
sgn("Bereavement Office", "other", 1036, 392, "With the Anti-Coag Clinic, Stoma Care and Snowdrop.", short="")
sgn("Stoma Care", "department", 1044, 392, "With the Anti-Coag Clinic, the Bereavement Office and Snowdrop.", short="")
sgn("Snowdrop", "other", 1052, 392, "With the Anti-Coag Clinic, the Bereavement Office and Stoma Care.", short="")
sgn("HIMS / IVAS", "department", 1121, 392, labelSide="above")
sgn("Angiography Day Ward", "ward", 1183, 392, "With the Diuretic Lounge and Primrose.", short="Angiography Day Ward, Diuretic Lounge, Primrose", labelSide="above", labelMax=16)
sgn("Diuretic Lounge", "other", 1191, 392, "With the Angiography Day Ward and Primrose.", short="")
sgn("Primrose", "other", 1199, 392, "With the Angiography Day Ward and the Diuretic Lounge.", short="")
sgn("Plaster Room", "department", 1160, 422, labelSide="left")
sgn("Discharge Lounge", "other", 1240, 437)
sgn("Radiology (X-Ray and Ultrasound)", "department", 1240, 466, "Radiology, X-Ray and ultrasound scans.")
sgn("Blood Tests (Pathology)", "department", 1240, 539)
sgn("Pharmacy", "pharmacy", 1240, 621)
sgn("Outpatient Clinics 4 and 5", "department", 960, 402, "The Outpatient Department's Clinics 4 and 5.", labelSide="left")
sgn("Ear, Nose and Throat (ENT)", "department", 962, 453, labelSide="left")
sgn("Maxillofacial Surgery and Orthodontics", "department", 961, 531, labelSide="left", short="Maxillofacial Surgery and Orthodontics")
sgn("Voluntary Services and Fundraising", "other", 961, 592, labelSide="left")
sgn("Main Reception", "reception", 1068, 591, "Information desk.", at=(-24.0, 51.0), labelSide="left")
sgn("Outpatient Clinics 1, 2 and 3", "department", 1146, 591, "The Outpatient Department's Clinics 1, 2 and 3.", at=(-12.0, 51.0), labelSide="above", labelMax=14)
sgn("Café, Main Reception", "canteen", 1196, 596, "A Costa, as OpenStreetMap has it.", at=(-4.0, 51.0), short="Café", labelSide="below")
sgn("Toilets, Main Reception", "toilet", 1008, 640, "Women's, men's and accessible toilets and baby change.", short="Toilets")
sgn("Macmillan", "other", 956, 694, "Macmillan Cancer Support.", labelSide="below")
sgn("Shop", "other", 1036, 694, "A Co-op Food, as OpenStreetMap has it.", labelSide="below")
sgn("Patient Advice and Liaison Service (PALS)", "other", 1208, 706, labelSide="left", short="PALS")
sgn("IRIS / Health and Social Discharge", "other", 1209, 756, labelSide="left", short="IRIS / Health and Social Discharge")
sgn("Café, Cross Roads", "canteen", 1177, 811, "By Cross Roads, where the main corridors meet.", short="Café", labelSide="left")
sgn("Cash Office", "other", 1336, 696)
sgn("Mortuary", "other", 1453, 695)
sgn("Multi-faith Room", "other", 1240, 736)
sgn("Restaurant", "canteen", 1360, 808)
sgn("Safeguarding, Dementia and Learning Disability", "other", 1468, 808, short="Safeguarding, Dementia, Learning Disability")
sgn("MIDU", "department", 1412, 838)
sgn("Sunflower Lounge", "other", 1245, 856, at=(13.0, -4.0))
sgn("Toilets, Sunflower Lounge", "toilet", 1286, 852, "Women's and men's toilets.", at=(22.0, -5.0), short="Toilets")
sgn("Estates Department", "other", 1561, 504, at=(88.0, 84.0))
sgn("Medical Illustration", "other", 1560, 617, at=(88.0, 66.0))
sgn("Management Offices", "other", 1600, 807)

# --- Wards (the sign's pink).
sgn("MRI Unit", "department", 875, 806, at=(-80.0, 10.0))
sgn("Toilets, by the MRI Unit", "toilet", 963, 806, "Women's and men's toilets.", at=(-52.0, 10.0), short="Toilets")
sgn("Ward 1", "ward", 832, 838, at=(-94.0, -8.0))
sgn("Ward 2", "ward", 983, 838, at=(-50.0, -1.5))
sgn("Ward 3", "ward", 1135, 838, at=(-24.0, -6.0))
sgn("Cardiology Investigation Unit", "department", 1239, 995, "ECG, the Pacemaker and ILD Clinic, and the Cardiology and Angina Clinics.", at=(12.0, -32.0))
sgn("Intensive Care Unit (ICU)", "ward", 1239, 1033)
sgn("Ward 4", "ward", 1072, 1065, at=(-30.0, -61.0), labelSide="left")
sgn("Tripp Room", "other", 1124, 1065, at=(-20.0, -69.0), labelSide="below")
sgn("Lady Sobell Gastrointestinal (GI) Unit", "department", 1185, 1065, at=(-8.0, -61.0), short="Lady Sobell GI Unit")
sgn("Angiography", "department", 983, 1108, at=(-55.0, -75.0), labelSide="left")
sgn("Coronary Care Unit (CCU)", "ward", 982, 1156, at=(-57.0, -95.0), labelSide="left")
sgn("Ward 18", "ward", 982, 1292, at=(-60.0, -142.0), labelSide="left")
sgn("Ward 7", "ward", 1239, 1111, at=(2.5, -85.0))
sgn("Toilets (women's), by Ward 7", "toilet", 1252, 1159, at=(2.5, -93.0), short="Toilets")
sgn("Ward 5", "ward", 1208, 1201, at=(-8.0, -100.7), labelSide="left")
sgn("Ward 8", "ward", 1239, 1201, at=(8.0, -100.7))
sgn("Toilets (men's), by Ward 8", "toilet", 1252, 1257, at=(2.5, -120.0), short="Toilets")
sgn("Ward 6", "ward", 1208, 1310, at=(-8.0, -136.7), labelSide="left")
sgn("Ward 9", "ward", 1239, 1331, at=(8.0, -156.0))
sgn("Ward 17", "ward", 1239, 1428, "At the end of the main corridor south from Cross Roads.", at=(15.0, -185.0))

# --- Day Surgery and Parkside (the sign's orange).
sgn("Pre-assessment Clinic", "department", 1671, 1061, labelSide="left")
sgn("Day Surgery Unit 1", "department", 1670, 1151, labelSide="left")
sgn("Lift and stairs to Wards 10 and 11", "other", 1655, 1172, "Ward 10 is on the first floor and Ward 11 on the second.", short="Lift and stairs", labelSide="left", labelDy=-6)
sgn("Ward 10 (first floor)", "ward", 1629, 1187, "On the first floor: take the lift or stairs at the end of this corridor.", short="Ward 10 (1st floor)")
sgn("Ward 11 (second floor)", "ward", 1558, 1187, "On the second floor: take the lift or stairs at the end of this corridor.", short="Ward 11 (2nd floor)", labelSide="left")
sgn("Hand Therapy", "department", 1495, 1239, labelSide="left")
sgn("Plastic Surgery", "department", 1495, 1266, "The Plastic Dressing Clinic, the Plastics Urgent Care Clinic and the Closed Hand Injury Clinic.", labelSide="left")
sgn("Accessible toilet, by Plastic Surgery", "toilet", 1490, 1312, short="Toilet", labelSide="left")
sgn("Parkside Private Suite", "department", 1494, 1338, labelSide="left")
sgn("Toilets, by Eden Day Unit", "toilet", 1668, 1266, "Women's and men's toilets.", short="Toilets", labelSide="left")
sgn("Eden Day Unit", "department", 1668, 1315, labelSide="left")
sgn("Eden Ward (Ward 15)", "ward", 1523, 1432, labelSide="left")
sgn("Ward 16 (Stroke Rehab Unit)", "ward", 1696, 1432, short="Ward 16 (Stroke Rehab)")

# --- Women's and Children's Services (the sign's green).
sgn("Day Surgery Unit 2", "department", 1680, 837)
sgn("Christiansen Unit", "department", 1790, 807, at=(134.0, 6.0), labelSide="above")
sgn("Toilets, Women's and Children's", "toilet", 1870, 808, "Women's, men's and accessible toilets and baby change.", at=(146.0, 4.0), short="Toilets")
sgn("Children's Ambulatory and Outpatient Unit (CACOU)", "department", 1960, 807, "Children's Ambulatory and Children's Outpatient Unit.", short="CACOU (children's outpatients)")
sgn("Ward 24 (children's inpatients)", "ward", 2066, 777, "Children's Inpatient Medical and Surgical ward, with the Paediatric Assessment Unit (PAU).", at=(185.0, 8.0), short="Ward 24 and Paediatric Assessment Unit")
sgn("Paediatric Assessment Unit (PAU)", "department", 2066, 769, "With Ward 24, the children's inpatient ward.", at=(185.0, 9.0), short="")
sgn("Labour Ward", "ward", 1777, 868)
sgn("Maternity Assessment Centre (MAC)", "department", 1746, 901, "With the Day Assessment Unit (DAU).", short="Maternity Assessment Centre", labelSide="left")
sgn("Ultrasound (Gynaecology and Maternity)", "department", 1745, 971, labelSide="left", short="Ultrasound (Gynae and Maternity)")
sgn("Antenatal Clinic", "department", 1801, 971, labelSide="above")
sgn("Urgent Gynaecology Care Unit (UGCU)", "department", 1824, 1000, "The Colposcopy Clinic, Gynaecology Outpatients and the Early Pregnancy Unit (EPU).", at=(128.0, -55.0), short="Urgent Gynaecology Care Unit", labelSide="below", labelMax=18)
sgn("Toilet, by the UGCU", "toilet", 1745, 1015, short="Toilet", labelSide="left")
sgn("Neonatal Unit", "ward", 1928, 887, at=(140.0, -22.0))
sgn("Toilets, by Ward 21", "toilet", 1928, 990, "Women's, men's and accessible toilets.", at=(150.0, -52.0), short="Toilets")
sgn("Ward 21", "ward", 1927, 1045, "The Fetal Medicine Room and the Diabetes Midwife Clinic.", at=(144.0, -61.0))
sgn("Ward 20", "ward", 1926, 1113, at=(165.0, -73.0))
sgn("Women's Services Seminar Room", "other", 2081, 963, "The sign marks the way here by lift or stairs.", short="Seminar Room")
sgn("Ward 22 (Postnatal) and Parkside Maternity", "ward", 2081, 1027, "The sign marks the way here by lift or stairs.", short="Ward 22 and Parkside Maternity")
sgn("Juniper Birth Centre", "ward", 2079, 1095, "The Kingfisher Team Midwives. The sign marks the way here by lift or stairs.")

# --- The Emergency Department and Emergency Assessment Centre (the sign's red).
sgn("Emergency Department (A&E)", "department", 547, 712, "Accident and Emergency.", at=(-121.0, 14.0), short="Emergency Department")
sgn("Acute Assessment Unit", "department", 442, 812, region=R)
sgn("Ambulatory Emergency Care Unit (Level 1)", "department", 442, 837, "On Level 1 of the Emergency Assessment Centre.", region=R, short="Ambulatory Emergency Care (Level 1)")
sgn("Acute Medical Unit (AMU)", "ward", 442, 899, region=R)
sgn("MADU (Level 2)", "ward", 442, 933, "On Level 2 of the Emergency Assessment Centre.", region=R)

# --- Car parks and the Postgraduate Centre, from OpenStreetMap.
def centroid(wid):
    P = wpts(wid); a = cx = cy = 0
    for i in range(len(P) - 1):
        (x0, y0), (x1, y1) = P[i], P[i + 1]; c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    return (cx / (3 * a), cy / (3 * a))
add("Car Park A", "other", px(*centroid("1333334186")), "Patient and visitor car park, by the Main Entrance. From OpenStreetMap.", labelSide="left")
add("Car Park B", "other", px(*centroid("766124218")), "Patient and visitor car park, across Wexham Street from Car Park A. From OpenStreetMap.")
add("Car Park C", "other", px(*centroid("1333079065")), "Patient and visitor car park, by the Day Surgery and Women's and Children's entrances. From OpenStreetMap.")
add("Postgraduate Medical Centre (PGMC)", "other", px(*centroid("544031594")), "Post Graduate Management Centre. From OpenStreetMap.", short="PGMC")

# --- Corridors, as the sign draws them (sign pixels).
PATHS = [
    ("Corridor to the Endoscopy Suite", S, [(1071, 246), (1225, 246)]),
    ("Main corridor, north from Cross Roads", S, [(1225, 246), (1225, 270), (1225, 407), (1225, 437), (1225, 466), (1225, 539), ["g", 0.0, 47.0], (1225, 621), (1225, 679), (1225, 706), (1225, 736), (1225, 756), (1225, 811), (1225, 822)]),
    ("Corridor past the Anti-Coag Clinic and the Plaster Room", S, [(1025, 407), (1121, 407), (1160, 407), (1183, 407), (1225, 407)]),
    ("Outpatients corridor", S, [(976, 402), (976, 453), (976, 531), (976, 592), ["g", -48.9, 47.0], (976, 640), (976, 678)]),
    ("Corridor past Main Reception", S, [["g", -48.9, 47.0], ["g", -31.4, 47.0], ["g", 0.0, 47.0]]),
    ("Main entrance corridor", S, [(976, 678), (1036, 678), (1062, 678), ["g", -31.4, 47.0]]),
    ("Corridor to the Cash Office and Mortuary", S, [(1225, 679), (1336, 679), (1453, 679)]),
    ("Corridor east from Cross Roads", S, [(1225, 822), (1286, 822), (1360, 822), (1412, 822), (1468, 822), (1512, 822), (1566, 822), (1600, 822), (1680, 822), (1762, 822), (1790, 822), ["g", 135.5, 0.0], (1960, 822), (2040, 822), ["g", 185.0, 8.0]]),
    ("Corridor to the Estates Department", S, [(1566, 822), ["g", 84.0, 36.0], ["g", 91.0, 40.0], ["g", 91.0, 64.0], ["g", 88.0, 66.0], ["g", 88.0, 84.0]]),
    ("Corridor to Wards 1, 2 and 3", S, [(1225, 822), (1135, 822), (983, 822), (963, 822), (875, 822), (832, 822), (825, 822)]),
    ("Main corridor, south from Cross Roads", S, [(1225, 822), (1225, 856), (1225, 995), (1225, 1033), (1225, 1080), (1225, 1111), (1225, 1159), (1225, 1201), (1225, 1257), (1225, 1310), (1225, 1331), (1225, 1428), (1225, 1432), ["g", 0.0, -171.5], ["g", 18.0, -171.5], ["g", 18.0, -178.0]]),
    # The sign draws this one square; OpenStreetMap's corridor (way 1335787117) runs on a slant to Ward 18.
    ("Corridor to Ward 4, Angiography and Ward 18", S, [(1225, 1080), (1185, 1080), (1124, 1080), (1072, 1080), ["g", -50.0, -65.0], ["g", -50.0, -75.0], ["g", -50.5, -95.0], ["g", -51.0, -124.0], ["g", -56.0, -134.0]]),
    ("Corridor to the MRI Unit", S, [(963, 822), ["g", -51.5, 6.0], ["g", -80.0, 6.0]]),
    ("Corridor to Parkside and Eden Ward", S, [(1512, 822), ["g", 74.0, -118.5], (1512, 1239), (1512, 1266), (1512, 1312), (1512, 1338), (1512, 1370), (1512, 1432)]),
    ("Corridor across Day Surgery", S, [["g", 74.0, -118.5], ["g", 106.0, -118.5]]),
    ("Day Surgery corridor", S, [(1686, 1057), (1686, 1151), (1686, 1172), (1686, 1175), ["g", 106.0, -118.5], (1686, 1266), (1686, 1315), (1686, 1432)]),
    ("Corridor to Wards 10 and 11 (lift and stairs)", S, [(1686, 1172), (1655, 1172), (1629, 1172), (1558, 1172)]),
    ("Corridor to the Labour Ward and UGCU", S, [(1762, 822), (1762, 868), (1762, 901), (1762, 971), (1762, 986), (1762, 1015), (1762, 1037)]),
    ("Corridor to the Antenatal Clinic", S, [(1762, 986), (1801, 986), (1824, 986), (1845, 986)]),
    ("Corridor to the Neonatal Unit and Wards 20 and 21", S, [["g", 135.5, 0.0], ["g", 135.5, -22.0], ["g", 135.5, -49.0], ["g", 142.0, -55.0], ["g", 142.0, -66.0], ["g", 143.0, -71.0], ["g", 165.0, -73.0]]),
    ("Corridor to Ward 22 and the Juniper Birth Centre (lift or stairs)", S, [["g", 135.5, -49.0], ["g", 189.0, -49.0], ["g", 189.0, -70.0]]),
    ("Emergency Assessment Centre corridor", R, [["g", -137.0, 31.0], (425, 690), (425, 812), (425, 837), (425, 899), (425, 933), (425, 950)]),
    ("Emergency Department", R, [["g", -116.0, 22.0], ["g", -121.0, 14.0]]),
]
paths = [{"kind": "indoor", "name": n, "px": [Gp(q[1], q[2]) if isinstance(q, list) else T(*q) for q in pts], "join": False} for n, T, pts in PATHS]
# Doors to the corridors behind them.
paths += [
    {"kind": "indoor", "name": "Main Entrance to the outpatients corridor", "px": [MAIN, S(976, 678)], "join": False},
    {"kind": "indoor", "name": "Emergency Department Entrance", "px": [ED_DOOR, Gp(-116.0, 22.0)], "join": False},
    {"kind": "indoor", "name": "Day Surgery Entrance", "px": [DAY_SURGERY, S(1686, 1175)], "join": False},
    {"kind": "indoor", "name": "Parkside Entrance", "px": [PARKSIDE, S(1512, 1370)], "join": False},
    {"kind": "indoor", "name": "Women's and Children's Entrance, by the UGCU", "px": [WC_WEST, S(1762, 1037)], "join": False},
    {"kind": "indoor", "name": "Women's and Children's Entrance, by Ward 20", "px": [WC_EAST, Gp(143.0, -71.0)], "join": False},
]
# Outside: OpenStreetMap's roads, drives, car park aisles and footpaths on the site.
site = wpts("26006210")
def inside(pt, poly):
    x, y = pt; c = False
    for i in range(len(poly) - 1):
        (x0, y0), (x1, y1) = poly[i], poly[i + 1]
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0): c = not c
    return c
OUTDOOR = {"service", "footway", "path", "pedestrian", "unclassified", "living_street"}
n_out = 0
for wid, (nds, tags) in W.items():
    if tags.get("highway") not in OUTDOOR or tags.get("access") == "private" and tags.get("highway") == "unclassified": continue
    P = wpts(wid)
    if not P or not any(inside(p, site) for p in P): continue
    paths.append({"kind": "outdoor", "name": f"OpenStreetMap way {wid}", "px": [px(*p) for p in P]})
    n_out += 1
# The bus stop is on the drive in front of the Main Entrance.
paths.append({"kind": "outdoor", "name": "Bus stop to the Main Entrance", "px": [BUS, MAIN]})

# --- The drawing: OpenStreetMap's buildings, coloured as the sign colours them.
rel = {}; INNER = set()
for rid, tags, mem in d["rels"]:
    if tags.get("building"):
        for t, ref, role in mem:
            rel[ref] = rid
            if role == "inner": INNER.add(ref)
BLUE = {"1335787157", "1335787160", "1335787161", "1335787162", "1335787156", "1335787163", "1335787158", "1335787159", "1335787164", "1335787138", "1335787139"}
PINK = {"1335787114", "1335787115", "1335787121", "1335787119", "1335787123", "1335787122", "1335787116", "1335787118", "1335787117", "1335787120", "1335787124", "1335787125", "1335787133", "1335787134"}
ORANGE = {"1335787130", "1335787126", "1335787127", "1335787128", "1335787129", "1335787135", "1335787154"}
GREEN = {"1335787136", "1335787140", "1335787141", "1335787142", "1335787143", "1335787144", "1335787145", "1335787146", "1335787147", "1335787148", "1424382794", "1335787150", "1335787151", "1335787152", "1335787153", "1335787155", "1335787137", "544031594"}
RED = {"1335787113"}
COL = [(BLUE, "#d3deee", "#5b7fb4"), (PINK, "#f3d6d6", "#c0605a"), (ORANGE, "#f7dcc5", "#d07a3a"), (GREEN, "#dbe9cf", "#6a9a4a"), (RED, "#f1c9c5", "#b23b30")]
outlines = []
for wid, (nds, tags) in W.items():
    if not (tags.get("building") == "hospital" or wid in rel): continue
    P = wpts(wid)
    if not inside(P[0], site): continue
    fill, stroke = "#d9dce0", "#8b929b"
    for s, f_, st in COL:
        if wid in s: fill, stroke = f_, st
    if wid in INNER: continue
    outlines.append({"points": [px(*p) for p in P], "fill": fill, "stroke": stroke})
# Courtyards (the buildings' inner rings), left open.
for wid in sorted(INNER):
    stroke = next((st for s, f_, st in COL if rel[wid] and any(w in s for w, (nds, tg) in W.items() if rel.get(w) == rel[wid] and w not in INNER)), "#8b929b")
    outlines.append({"points": [px(*p) for p in wpts(wid)], "fill": "#ffffff", "stroke": stroke})
for wid, name in [("1333334186", "Car Park A"), ("766124218", "Car Park B"), ("1333079065", "Car Park C")]:
    P = wpts(wid)
    outlines.insert(0, {"points": [px(*p) for p in P], "fill": "#e4e7ec", "stroke": "#a3abb6"})
# Wing names, where the sign's colours are.
def at(ge, gn): return px(*grid_to_world(ge, gn))

gcps = []
for nid, note in [("12356730763", "the Main Entrance"), ("12356730453", "the Parkside Entrance"), ("12356730650", "the Women's and Children's Services Entrance"), ("12335730582", "the Emergency Department entrance")]:
    gcps.append({"px": node(nid), "world": [N[nid][0], N[nid][1]], "note": f"OpenStreetMap node {nid}: {note}"})

xs = [p[0] for o in outlines for p in o["points"]]; ys = [p[1] for o in outlines for p in o["points"]]
FRAME = [round(min(xs) - 60), round(min(ys) - 60), round(max(xs) + 60), round(max(ys) + 60)]
c = {
  "description": "Wexham Park Hospital, built by scripts/maps/curated-sheet.mjs from the hospital's site sign (Frimley Health NHS Foundation Trust), a photo of which a visitor sent through the app (\"Snap the hospital map\", December 2026). The sign is a diagram: it draws the hospital's grid square, each wing at its own scale. Its places and corridors are put on the buildings OpenStreetMap maps (api.openstreetmap.org, December 2026), whose corridors and doors fix it: the grid is turned 15 degrees anticlockwise from north (the long corridor from Cross Roads to Ward 17, OpenStreetMap way 1335787124, and the corridor past Theatres, way 1335787135, both run at 165 degrees); across, one scale for the whole sign through the Main Entrance, those corridors and the Day Surgery and Women's and Children's entrances; down, a scale for each wing (outpatients, wards, Day Surgery and Parkside, Women's and Children's), all meeting at the corridor east from Cross Roads. The Emergency Department and Emergency Assessment Centre are fitted into their building (way 1335787113). Doors, the bus stop, the car parks and the Postgraduate Centre are OpenStreetMap's; outside routes are its roads and footpaths. The shop, café and Main Reception toilets land within 8 m of where OpenStreetMap has them. Pixels are 0.2 m, north up, from 51.532 N 0.574 W.",
  "slug": SLUG, "id": SLUG,
  "name": "Wexham Park Hospital",
  "subtitle": "Frimley Health NHS Foundation Trust · Wexham Street, Slough SL2 4HL",
  "country": "GB", "city": "Slough", "postcode": "SL2 4HL", "emergency": True, "defaultZoom": 17,
  "sources": [
    {"title": "Wexham Park Hospital site sign (Frimley Health NHS Foundation Trust)", "revision": "photographed by a visitor, December 2026"},
    {"title": "OpenStreetMap: the buildings, doors, bus stop, car parks, roads and footpaths", "revision": "December 2026"},
  ],
  "reference": {"width": 2900, "height": 2350},
  "centerPx": at(40, -40),
  "quick": ["Main Entrance", "Main Reception", "Emergency Department (A&E)", "Blood Tests (Pathology)", "Radiology (X-Ray and Ultrasound)", "Pharmacy", "Labour Ward", "Restaurant"],
  "notes": "Wexham Park Hospital, Slough. Mapped from the hospital's own site sign: Main Reception, the outpatient clinics, blood tests, radiology and the pharmacy by the Main Entrance; the wards along the main corridor south from Cross Roads; Day Surgery and the Parkside Private Suite to the south-east; Women's and Children's Services (maternity, the Labour Ward, the Neonatal Unit and the children's units) to the east; and the Emergency Department and Emergency Assessment Centre by Wexham Street. The sign is a diagram, so places are in the right order along the right corridors but not at exact distances. Wards 10 and 11 are upstairs (first and second floor), as are parts of the Emergency Assessment Centre (Levels 1 and 2): they are shown at the lift or corridor that leads to them.",
  "floors": [
    {"id": "ground", "floor": 0, "label": "Ground floor", "image": "site",
     "source": {"image": f"data/curated/{SLUG}/site.svg", "clear": {"color": "#ffffff", "tol": 2}},
     "frame": FRAME,
     "schematic": {"out": f"data/curated/{SLUG}/site.svg", "title": "Wexham Park Hospital", "subtitle": "From the hospital's site sign",
                   "outlines": outlines, "scale": 0.55, "list": {"size": 15, "step": 17, "max": 20}, "titleAt": [FRAME[0] + 30, FRAME[1] + 80],
                   "note": "Drawn from the hospital's own sign, a diagram: the right corridors in the right order, not exact distances. Follow the signs in the hospital.", "noteAt": [FRAME[0] + 32, FRAME[3] - 90], "noteWrap": 70},
     "network": {"paths": paths},
     "placement": {"fit": "similarity", "note": "North up, in metres from 51.532 N 0.574 W: OpenStreetMap's doors.", "gcps": gcps}},
  ],
  "places": places,
}
json.dump(c, open(OUT, "w"), indent=2, ensure_ascii=False)
print("places", len(places), "indoor paths", sum(p["kind"] == "indoor" for p in paths), "outdoor", n_out, "frame", FRAME)
