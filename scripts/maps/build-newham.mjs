#!/usr/bin/env node
// Newham Hospital (Barts Health) from the hospital's own wayfinding, as
// photographed on site in November 2026:
//   - the "Welcome to Newham University Hospital" board: the main building's
//     ground and first floors, each a single main corridor with numbered zones
//     1 (main entrance end) to 12 (West Entrance end), and every department on
//     its side of it;
//   - its Department / Ward / Gardens / Gateway Surgical Centre directory, with
//     floor and zone;
//   - the zone 8 "You are here" sign, which agrees, and puts the lifts and
//     stairs beside the zones.
//
// It replaces a map built from the trust's older 3D bird's-eye sheet. That
// sheet is a perspective drawing, which cannot be laid flat on a street map
// (OpenStreetMap put its pins 100-200 m out), and its directory was out of
// date: since then Boleyn, Custom House, Manor Park and Plaistow wards have
// opened, Rainbow Ward is the Rainbow Centre, the UCC is the UTC in the West
// Wing, EPAU, EGAS and Colposcopy are in Sandlewood House, and the pharmacy is
// two pharmacies.
//
// Positions are read off the board's floor plans in photo pixels: u is how far
// right of the main corridor (walking from the main entrance towards zone 12),
// v how far down the board (towards the main entrance). The drawing is placed
// on the world by a least-squares fit (scale, turn, shift) to three
// OpenStreetMap points mapped independently on site: "Neonatal Unit, L1 Z2",
// "Rainbow Ward" and the Emergency Department. The report says how far each
// lands from its point. The outbuildings come from the old sheet, placed
// through the main corridor's ends and OpenStreetMap's Gateway Surgical
// Centre.
//
// Writes src/lib/venues/nuh.ts and public/floorplans/nuh/{ground,first}.svg.
// Run: node scripts/maps/build-newham.mjs
import { writeFileSync, mkdirSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { attach } from "./lib/curated.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const r6 = (n) => Number(n.toFixed(6))

// ---- placing the board on the world -----------------------------------------

const LAT0 = 51.5231, LNG0 = 0.0355
const MLAT = 111320, MLNG = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const toM = ([lat, lng]) => [(lng - LNG0) * MLNG, (lat - LAT0) * MLAT]
const toLL = ([e, n]) => ({ lat: r6(LAT0 + n / MLAT), lng: r6(LNG0 + e / MLNG) })

// OpenStreetMap points (© OpenStreetMap contributors, ODbL), with where the
// same place is on the board.
const ANCHORS = [
  { note: "OpenStreetMap 'Neonatal Unit, L1 Z2'", u: 72, v: 1080, world: [51.522985, 0.036765] },
  { note: "OpenStreetMap 'Rainbow Ward'", u: 72, v: 723, world: [51.523304, 0.035068] },
  { note: "OpenStreetMap 'Newham University Hospital Emergency Department'", u: -176, v: 678, world: [51.522604, 0.033663] },
]

// Least squares for world = a·z + b, z = u − i·v (a similarity: one scale,
// one turn), solved through its normal equations.
function fitSimilarity(anchors) {
  const rows = [], rhs = []
  for (const p of anchors) {
    const [x, y] = [p.u, -p.v]
    const [e, n] = toM(p.world)
    rows.push([x, -y, 1, 0]); rhs.push(e)
    rows.push([y, x, 0, 1]); rhs.push(n)
  }
  const M = Array.from({ length: 4 }, () => Array(5).fill(0))
  rows.forEach((row, k) => { for (let i = 0; i < 4; i++) { M[i][4] += row[i] * rhs[k]; for (let j = 0; j < 4; j++) M[i][j] += row[i] * row[j] } })
  for (let i = 0; i < 4; i++) {
    let p = i
    for (let k = i + 1; k < 4; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k
    ;[M[i], M[p]] = [M[p], M[i]]
    for (let k = 0; k < 4; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 5; j++) M[k][j] -= f * M[i][j] }
  }
  const [ar, ai, br, bi] = M.map((row, i) => row[4] / row[i])
  return { toMetres: (u, v) => [ar * u + ai * v + br, ai * u - ar * v + bi], scale: Math.hypot(ar, ai), turn: (Math.atan2(ai, ar) * 180) / Math.PI }
}

const FIT = fitSimilarity(ANCHORS)
const M = (u, v) => FIT.toMetres(u, v)
const LL = (u, v) => toLL(M(u, v))

// ---- the main building, as the board draws it -------------------------------

// Zone circles on the main corridor (board pixels, v), the same on both floors.
const ZONE_V = { 1: 1125, 2: 1078, 3: 1030, 4: 987, 5: 947, 6: 900, 7: 846, 8: 808, 9: 768, 10: 722, 11: 677, 12: 636 }
const LIFT_ZONES = [1, 3, 5, 9, 11]

// The main corridor: straight on the ground floor from the West Entrance to
// the main entrance; on the first floor it turns into St Andrews Wing.
const SPINE = {
  0: [[0, 590], [0, 1265]],
  1: [[0, 600], [0, 1130], [10, 1140], [10, 1250]],
}
const spineU = (floor, v) => {
  const s = SPINE[floor]
  for (let i = 1; i < s.length; i++) {
    const [u0, v0] = s[i - 1], [u1, v1] = s[i]
    if (v >= v0 && v <= v1) return v1 === v0 ? u0 : u0 + ((u1 - u0) * (v - v0)) / (v1 - v0)
  }
  return s[v < s[0][1] ? 0 : s.length - 1][0]
}

// Places: [name, floor, zone, u, v, type, extra]. extra.both: on the ground
// and first floors; extra.staff: staff only (its corridor is staff-only);
// extra.via: reached from this point rather than the main corridor (an
// outside entrance); extra.desc: a description of its own; extra.building.
const MAIN = [
  // ── Ground floor ──
  ["Pharmacy (Lloyds Outpatient Pharmacy)", 0, 12, 45, 622, "pharmacy"],
  ["Maternity Booking Centre", 0, 12, 100, 622, "department"],
  ["Ante Natal Clinic", 0, 12, 90, 650, "department"],
  ["Bilingual Health Advocacy Service", 0, 12, 30, 642, "other"],
  ["Toilets", 0, 12, -15, 645, "toilet"],
  ["Cash Machine", 0, 10, -15, 712, "other"],
  ["Rainbow Centre (Children's Outpatient Services)", 0, 10, 28, 726, "department", { desc: "Ground floor, Zone 10: right of the main corridor walking from the main entrance. The children's ward and outpatients; reception is just inside" }],
  ["Foxglove (Clinical Measurement)", 0, 9, 44, 772, "department"],
  ["X-Ray, Imaging and Radiology", 0, 8, -60, 812, "department"],
  ["Plaistow Ward", 0, 8, 90, 800, "ward"],
  ["Manor Park Ward", 0, 8, 90, 822, "ward"],
  ["Japanese Garden", 0, 7, 40, 855, "other"],
  ["Bereavement Office", 0, 6, -40, 897, "department"],
  ["Health Central (Outpatients)", 0, 6, 97, 892, "department"],
  ["Café Health Central", 0, 6, 60, 905, "canteen"],
  ["Baby Change Facilities", 0, 6, 15, 910, "other"],
  ["Estates Department", 0, 5, -60, 927, "department", { staff: true }],
  ["Moorish Garden", 0, 5, 40, 948, "other"],
  ["Pharmacy (Inpatient Pharmacy)", 0, 4, -50, 985, "pharmacy"],
  ["Maternity Assessment Unit (MAU)", 0, 4, 70, 980, "department"],
  ["Fetal Medicine Unit (FMU)", 0, 4, 70, 997, "department"],
  ["Healing Garden", 0, 4, 40, 1036, "other"],
  ["Pathology Department", 0, 3, -40, 1042, "department"],
  ["Alan Naftalin Centre for Education", 0, 2, -55, 1077, "department", { staff: true, both: true }],
  ["Larch Ward (Antenatal/Postnatal)", 0, 2, 40, 1088, "ward"],
  ["PALS Office", 0, 1, 15, 1103, "other"],
  ["Therapies Garden", 0, 1, 35, 1117, "other"],
  ["Baby Change Facilities", 0, 1, -12, 1120, "other"],
  ["Toilets", 0, 1, -12, 1132, "toilet"],
  ["Cash Machine", 0, 1, -12, 1142, "other"],
  ["Heather Ward", 0, 1, 45, 1145, "ward"],
  ["St Andrews Wing", 0, 1, 90, 1180, "department", { both: true, building: "St Andrews Wing" }],
  ["Macmillan Info and Support Centre", 0, 1, 40, 1187, "department", { building: "St Andrews Wing" }],
  ["Globe Garden (within St Andrews Wing)", 0, 1, 67, 1197, "other", { building: "St Andrews Wing" }],
  ["Voluntary Services", 0, 1, 50, 1222, "other", { building: "St Andrews Wing" }],
  ["Main Reception", 0, 1, 12, 1218, "reception", { building: "St Andrews Wing" }],
  ["Pine Therapies", 0, 1, 75, 1232, "department", { building: "St Andrews Wing", desc: "Ground floor, St Andrews Wing, next to Main Reception" }],
  ["Nostalgia Room (Pine Therapies)", 0, 1, 82, 1243, "other", { building: "St Andrews Wing" }],
  // ── First floor ──
  ["Prayer and Quiet Room", 1, 12, 22, 610, "other"],
  ["Plashet Ward", 1, 12, 75, 600, "ward"],
  ["Beckton Ward", 1, 12, 79, 665, "ward"],
  ["Canning Town Unit", 1, 12, -98, 637, "department"],
  ["Custom House Ward", 1, 12, -95, 680, "ward"],
  ["West Ham Annex", 1, 11, -40, 690, "department"],
  ["Forest Ward", 1, 10, 75, 695, "ward"],
  ["Maryland", 1, 10, 42, 707, "department"],
  ["West Ham Ward", 1, 10, -93, 703, "ward"],
  ["Boleyn Ward", 1, 10, 75, 742, "ward"],
  ["East Ham Ward", 1, 10, -95, 747, "ward"],
  ["Stratford Ward", 1, 8, -95, 793, "ward"],
  ["Theatres (Main Staff Access Only)", 1, 8, 84, 808, "department", { staff: true }],
  ["Anaesthetics", 1, 8, 55, 822, "department"],
  ["Silvertown Ward", 1, 8, -91, 842, "ward"],
  ["Jasmine Ward", 1, 6, 69, 865, "ward"],
  ["Jasmine Day Unit Reception", 1, 6, -25, 890, "reception"],
  ["Health Central Day Care (Jasmine Ward)", 1, 6, -55, 897, "ward"],
  ["Clinical Site Managers", 1, 6, -20, 905, "department"],
  ["Baby Change Facilities", 1, 6, -12, 910, "other"],
  ["Social Work Team", 1, 5, -30, 945, "department"],
  ["Toilets", 1, 4, -15, 975, "toilet"],
  ["Baby Change Facilities", 1, 4, -15, 968, "other"],
  ["Restaurant", 1, 4, -38, 990, "canteen"],
  ["Delivery Suite", 1, 4, 60, 983, "department"],
  ["Maternity Emergencies", 1, 4, 62, 993, "department", { desc: "First floor, Zone 4, in the Delivery Suite: right of the main corridor walking from the main entrance" }],
  ["Clinical Engineering", 1, 3, -40, 1028, "department"],
  ["Library", 1, 2, -75, 1075, "other", { staff: true }],
  ["Neonatal Unit (NNU)", 1, 2, 72, 1068, "ward"],
  ["Birthing Centre", 1, 2, 72, 1088, "department"],
  ["Thistle Ward", 1, 1, 57, 1153, "ward", { building: "St Andrews Wing" }],
  ["Discharge Lounge", 1, 1, 45, 1192, "other", { building: "St Andrews Wing" }],
  ["Acute Admissions Unit", 1, 1, 90, 1205, "ward", { building: "St Andrews Wing" }],
  ["Tayberry Ward", 1, 1, 64, 1233, "ward", { building: "St Andrews Wing" }],
]

// Lifts and stairs beside zones 1, 3, 5, 9 and 11 on both floors (the board's
// icons and the zone 8 sign), and in St Andrews Wing.
const CORES = []
for (const z of LIFT_ZONES) {
  for (const f of [0, 1]) {
    CORES.push([`Lifts — Zone ${z}`, f, z, 16, ZONE_V[z], "lift"])
    CORES.push([`Stairs — Zone ${z}`, f, z, 22, ZONE_V[z] + 6, "stairs"])
  }
}
for (const f of [0, 1]) CORES.push(["Lifts — St Andrews Wing", f, 1, 18, 1250, "lift", { building: "St Andrews Wing" }])

// Entrances and what is reached only from outside. The Emergency Department,
// Sandlewood House and the West Wing are "external access only" on the
// directory: their routes come in from their own entrances, not along the
// main corridor (the corridors the board draws into them are for staff).
const ED_ENTRANCE = [-25, 600], SANDLEWOOD_ENTRANCE = [-45, 585], WEST_WING_ENTRANCE = [-150, 513]
const OUTSIDE = [
  ["Main Entrance", 0, null, 0, 1265, "exit"],
  ["West Entrance", 0, null, 0, 590, "exit"],
  ["Maternity Out of Hours Entrance", 0, null, -30, 1110, "exit"],
  ["Emergency Department Entrance", 0, null, ...ED_ENTRANCE, "exit", { via: "outside" }],
  ["Sandlewood House Entrance", 0, null, ...SANDLEWOOD_ENTRANCE, "exit", { via: "outside" }],
  ["West Wing Entrance", 0, null, ...WEST_WING_ENTRANCE, "exit", { via: "outside" }],
  ["Emergency Department", 0, null, -90, 690, "department", { via: ED_ENTRANCE, desc: "Ground floor. External access only: use the Emergency Department entrance, by the West Entrance" }],
  ["Observation Unit", 0, null, -120, 745, "ward", { via: [-90, 690], desc: "Ground floor. Access via the Emergency Department" }],
  ["Sandlewood House", 0, null, -95, 545, "other", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House", desc: "External access only: its own entrance, next to the Emergency Department and the West Entrance" }],
  ["Greenway Centre", 0, null, -110, 530, "department", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House" }],
  ["Early Pregnancy Assessment Unit (EPAU)", 0, null, -85, 528, "department", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House" }],
  ["Emergency Gynaecology Assessment Service (EGAS)", 0, null, -100, 560, "department", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House" }],
  ["Colposcopy", 0, null, -125, 552, "department", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House" }],
  ["Executive Offices", 0, null, -130, 525, "other", { via: SANDLEWOOD_ENTRANCE, building: "Sandlewood House" }],
  ["West Wing", 0, null, -158, 535, "other", { via: WEST_WING_ENTRANCE, building: "West Wing", desc: "External access only: the West Wing entrance" }],
  ["Urgent Treatment Centre (UTC)", 0, null, -165, 525, "department", { via: WEST_WING_ENTRANCE, building: "West Wing", desc: "In the West Wing. External access only: the West Wing entrance" }],
]
const SANDLEWOOD_DESC = "In Sandlewood House. External access only: the Sandlewood House entrance, next to the Emergency Department and the West Entrance"

// Corridors beyond the spurs to each place.
const EXTRA_TRAILS = [
  // St Andrews Wing loops.
  { floor: 0, pts: [[0, 1150], [110, 1150], [110, 1255], [0, 1255]] },
  { floor: 1, pts: [[10, 1150], [115, 1150], [115, 1250], [10, 1250]] },
  // Outside: the West Entrance round to the Emergency Department, Sandlewood
  // House and West Wing entrances; the main entrance round to the maternity
  // out-of-hours entrance.
  { floor: 0, pts: [[0, 590], [0, 575], [-25, 578], ED_ENTRANCE], outdoor: true },
  { floor: 0, pts: [[-25, 578], SANDLEWOOD_ENTRANCE], outdoor: true },
  { floor: 0, pts: [[-25, 578], [-90, 495], [-140, 495], WEST_WING_ENTRANCE], outdoor: true },
  { floor: 0, pts: [[0, 1265], [0, 1290], [-45, 1290], [-45, 1110], [-30, 1110]], outdoor: true },
  // Into the Emergency Department from the main corridor: staff only.
  { floor: 0, pts: [[0, 650], [-60, 650], [-90, 690]], access: "staff" },
  // First floor, zone 5-6: the corridor the board marks "Staff Only".
  { floor: 1, pts: [[0, 920], [-140, 920]], access: "staff" },
]

// Staff-only areas the board marks, in board pixels [u0, v0, u1, v1].
const STAFF_AREAS = [
  { floor: 0, label: "Estates (staff only)", rect: [-135, 915, -15, 938] },
  { floor: 0, label: "Education Centre (staff only)", rect: [-120, 1066, -15, 1090] },
  { floor: 1, label: "Library (staff only)", rect: [-120, 1066, -15, 1090] },
  { floor: 1, label: "Staff-only corridor", rect: [-140, 912, -15, 928] },
  { floor: 1, label: "Theatres (main staff access only)", rect: [25, 795, 140, 825] },
]

// Building blocks for the drawing, [u0, v0, u1, v1], and their fill.
const BLOCKS = {
  0: [
    { r: [-175, 605, -6, 770], fill: "#F6DADA" }, // Emergency Department
    { r: [-130, 770, -6, 1095], fill: "#E3ECF6" },
    { r: [6, 598, 140, 1105], fill: "#E3ECF6" },
    { r: [6, 1135, 135, 1262], fill: "#DCE8F5" }, // St Andrews Wing
    { r: [-6, 588, 6, 1267], fill: "#E3ECF6" },
    { r: [-150, 505, -45, 600], fill: "#E9EEF3" }, // Sandlewood House
    { r: [-195, 495, -152, 565], fill: "#E9EEF3" }, // West Wing
  ],
  1: [
    { r: [-130, 620, -6, 1095], fill: "#E7E3F1" },
    { r: [6, 590, 140, 1100], fill: "#E7E3F1" },
    { r: [6, 1135, 135, 1255], fill: "#E1DCEE" },
    { r: [-6, 598, 6, 1135], fill: "#E7E3F1" },
    { r: [-150, 505, -45, 600], fill: "#ECE9F2" },
  ],
}
const GARDENS = [
  [15, 838, 70, 870], [20, 935, 60, 960], [15, 1020, 65, 1052], [15, 1105, 60, 1130], [55, 1185, 95, 1210],
]

// ---- outbuildings, from the old bird's-eye sheet ----------------------------
//
// The sheet's main corridor (zone circles 1 and 12) and its Gateway Surgical
// Centre entrance, matched to the fitted corridor and to OpenStreetMap's
// outline of the Gateway Surgical Centre, give an affine map for the rest of
// the site. A perspective drawing, so these are good to tens of metres: the
// descriptions send people to each building, not to a room in it.
const SHEET = [
  { sheet: [745, 228], world: M(0, ZONE_V[1]) },
  { sheet: [392, 149], world: M(0, ZONE_V[12]) },
  { sheet: [975, 762], world: toM([51.520948, 0.039927]) },
]
function affine3(pairs) {
  const [[x1, y1], [x2, y2], [x3, y3]] = pairs.map((p) => p.sheet)
  const det = x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2)
  const solve = (k) => {
    const [a1, a2, a3] = pairs.map((p) => p.world[k])
    const A = (a1 * (y2 - y3) + a2 * (y3 - y1) + a3 * (y1 - y2)) / det
    const B = (x1 * (a2 - a3) + x2 * (a3 - a1) + x3 * (a1 - a2)) / det
    const C = a1 - A * x1 - B * y1
    return (x, y) => A * x + B * y + C
  }
  const fe = solve(0), fn = solve(1)
  return (x, y) => toLL([fe(x, y), fn(x, y)])
}
const S = affine3(SHEET)

const GATEWAY = [1150, 720]
const GATEWAY_PLACES = [
  ["Gateway Surgical Centre Entrance", 0, "exit", [975, 762]],
  ["Gateway Main Reception", 0, "reception"],
  ["Gateway Café", 0, "canteen"],
  ["Gateway Clinics", 0, "department"],
  ["Fracture Clinic", 0, "department"],
  ["Gateway X-Ray", 0, "department"],
  ["Gateway Toilets", 0, "toilet"],
  ["Newham Renal Unit", 1, "department"],
  ["Maple Ward", 2, "ward"],
  ["Barts Health Orthopaedics Centre (BHOC)", 2, "department", null, "Gateway Surgical Centre, second and third floors"],
  ["Clove Ward", 3, "ward"],
  ["Gateway Theatres", 3, "department"],
]
const SITE = [
  ["Office Annex (Houses 1-23)", "other", [683, 470], "External access only. Office Annex: Houses 1 to 23 and Helena House"],
  ["Office Annex 1-5", "other", [683, 403]],
  ["Office Annex 6-9", "other", [657, 518]],
  ["Office Annex 10-12", "other", [833, 547]],
  ["Office Annex 13-16", "other", [483, 480]],
  ["Office Annex 17-19", "other", [492, 607]],
  ["Office Annex 20-23 (House 20)", "other", [678, 645]],
  ["Helena House", "other", [893, 533], "In the Office Annex. External access only"],
  ["Tranquility (Memorial) Garden", "other", [760, 600], "In the Office Annex. External access only"],
  ["Star Lodge", "other", [1104, 578], "External access only"],
  ["Prayer and Quiet Room (Star Lodge)", "other", [1112, 590], "In Star Lodge. External access only"],
  ["Training Suite", "department", [1096, 592], "In Star Lodge. External access only"],
  ["East Car Park", "other", [1030, 363]],
  ["Cycle parking — Executive Offices entrance (6 spaces)", "other", [218, 190]],
  ["Cycle parking — West entrance car park (10 spaces + 28 lockers)", "other", [370, 150]],
  ["Cycle parking — Maternity out-of-hours entrance (30 spaces)", "other", [735, 255]],
  ["Cycle parking — Gateway Surgical Centre entrance (14 lockers)", "other", [990, 775]],
  ["Cycle parking — Gateway Surgical Centre car park (8 spaces)", "other", [940, 790]],
  ["Cycle parking — House 20 (10 spaces)", "other", [668, 650]],
  ["Cycle parking — Helena House (8 spaces)", "other", [885, 545]],
]

// ---- waypoints and corridors -------------------------------------------------

const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const floorName = (f) => ["Ground floor", "First floor", "Second floor", "Third floor"][f]
const sideOf = (u) => (u < -3 ? "left" : u > 3 ? "right" : null)
function describe(name, floor, zone, u, extra = {}) {
  if (extra.desc) return extra.desc
  if (zone == null) return null
  const where = extra.both ? "Ground and first floors" : floorName(floor)
  const side = sideOf(u)
  const wing = extra.building === "St Andrews Wing" ? ", St Andrews Wing" : ""
  return `${where}, Zone ${zone}${wing}${side ? `: ${side} of the main corridor walking from the main entrance` : ""}${extra.staff ? ". Staff only" : ""}`
}

const waypoints = []
const used = new Map()
const add = (name, type, floor, at, description, building) => {
  const base = `${slug(name)}-f${floor}`
  const n = (used.get(base) ?? 0) + 1
  used.set(base, n)
  waypoints.push({ id: n === 1 ? base : `${base}-${n}`, name, type, at, floor, description, building })
}

const trails = []
const spineNodes = { 0: new Set(), 1: new Set() }
const trail = (floor, pts, access) => trails.push({ floor, pts, access })

for (const [name, floor, zone, u, v, type, extra = {}] of [...MAIN, ...CORES]) {
  add(name, type, floor, LL(u, v), describe(name, floor, zone, u, extra), extra.building)
  const su = spineU(floor, v)
  spineNodes[floor].add(v)
  if (Math.abs(u - su) > 1) trail(floor, [[su, v], [u, v]], extra.staff ? "staff" : undefined)
}
for (const [name, floor, , u, v, type, extra = {}] of OUTSIDE) {
  const desc = extra.desc ?? (extra.building === "Sandlewood House" ? SANDLEWOOD_DESC : null)
  add(name, type, floor, LL(u, v), desc, extra.building)
  if (Array.isArray(extra.via)) trail(floor, [extra.via, [u, v]])
  else if (u === 0 || name === "Maternity Out of Hours Entrance") {
    spineNodes[floor].add(v)
    if (u !== 0) trail(floor, [[0, v], [u, v]])
  }
}
for (const t of EXTRA_TRAILS) {
  for (const [u, v] of t.pts) if (Math.abs(u - spineU(t.floor, v)) < 0.5 && v >= SPINE[t.floor][0][1] && v <= SPINE[t.floor].at(-1)[1]) spineNodes[t.floor].add(v)
  trails.push({ floor: t.floor, pts: t.pts, access: t.access, outdoor: t.outdoor })
}
for (const f of [0, 1]) {
  for (const z of Object.values(ZONE_V)) spineNodes[f].add(z)
  for (const [, v] of SPINE[f]) spineNodes[f].add(v)
  const vs = [...spineNodes[f]].filter((v) => v >= SPINE[f][0][1] && v <= SPINE[f].at(-1)[1]).sort((a, b) => a - b)
  trails.unshift({ floor: f, pts: vs.map((v) => [spineU(f, v), v]), id: `main-corridor-f${f}` })
}

// ---- the Rainbow Centre (children's ward and outpatients), room by room --------
//
// From the ward's own evacuation plan (Barts Health, photographed on site). Its
// key plan shows the ward running away from the main corridor: reception,
// waiting and play area, consulting rooms and treatment room by the door; the
// day-care and inpatient bays in the middle; and a cross-shaped wing of single
// rooms, play rooms and parents' and school rooms at the far end. Plan pixels
// (x right, y down) are turned so its door meets the main corridor at zone 10
// and its length runs away from it. Which of its long sides faces zone 12 the
// plan does not say: the top is taken to, so the day-care bays sit on the zone
// 11 side and the inpatient bays on the zone 9 side.
const RW_DOOR = [790, 356], RW_AT = [10, 722], RW_K = 0.178
const rw = ([x, y]) => [RW_AT[0] + (RW_DOOR[0] - x) * RW_K, RW_AT[1] + (y - RW_DOOR[1]) * RW_K]
const RW_CORRIDORS = [
  // From the main corridor through reception and the waiting area, then along
  // the inpatient bays to the far wing.
  [[790, 356], [700, 350], [625, 345], [560, 375], [520, 380], [330, 372], [188, 372]],
  // Along the consulting rooms, the treatment room and the day-care bays.
  [[700, 350], [700, 330], [560, 330], [540, 320], [330, 320], [188, 322]],
  // The far wing's own corridor.
  [[188, 185], [188, 540]],
]
const RW_ROOMS = [
  ["Rainbow Centre Reception", "reception", 690, 366],
  ["Rainbow Centre Waiting Area", "other", 625, 367],
  ["Rainbow Centre Play Area", "other", 635, 405, "In the waiting area"],
  ["Rainbow Centre Consulting Rooms", "department", 660, 302, "Five consult and examination rooms in a row, off the corridor from reception"],
  ["Rainbow Centre Treatment Room", "department", 527, 304],
  ["Rainbow Centre Baby Feeding Room", "other", 772, 396, "By the entrance from the main corridor"],
  ["Rainbow Centre Nappy Change", "other", 765, 414, "By the entrance from the main corridor"],
  ["Day Care Bay: Children (6 beds)", "ward", 370, 257],
  ["Day Care Bay: Adolescents (6 beds)", "ward", 485, 257],
  ["Inpatient Bay: Children (6 beds)", "ward", 380, 440],
  ["Inpatient Bay: Adolescents (6 beds)", "ward", 492, 440],
  ["Rainbow Ward Nurse Base", "other", 435, 297, "Between the day-care bays and the corridor"],
  ["Rainbow Ward Manager", "other", 332, 350],
  ["Rainbow Ward Single Rooms", "ward", 125, 328, "Six single rooms in the far wing, either side of its corridor"],
  ["Rainbow Ward Isolation Room", "ward", 87, 272, "In the far wing"],
  ["Rainbow Ward Play Room", "other", 112, 246, "In the far wing"],
  ["Rainbow Ward Adolescent Play Room", "other", 112, 427, "In the far wing"],
  ["Rainbow Ward Parents' Room", "other", 235, 235, "In the far wing"],
  ["Rainbow Ward School Room", "other", 240, 429, "School resources, in the far wing"],
  ["Rainbow Ward Seminar Room", "other", 235, 210, "In the far wing"],
  ["Rainbow Ward Patient Pathway Coordinator", "other", 110, 212, "In the far wing"],
  ["Rainbow Ward Bathroom", "other", 285, 350],
]
{
  const lines = RW_CORRIDORS.map((l) => l.map(rw))
  const spurs = []
  for (const [, , x, y] of RW_ROOMS) {
    const at = rw([x, y])
    const s = attach(lines, at, 1e9)
    if (s && s.distancePx > 0.5) spurs.push([s.from, at])
  }
  trails.push({ floor: 0, pts: [[0, RW_AT[1]], RW_AT], minor: true })
  for (const l of lines) trails.push({ floor: 0, pts: l, minor: true })
  for (const sp of spurs) trails.push({ floor: 0, pts: sp, minor: true })
  for (const [name, type, x, y, detail] of RW_ROOMS) {
    const [u, v] = rw([x, y])
    add(name, type, 0, LL(u, v), `Rainbow Centre (children's ward), ground floor, Zone 10${detail ? `. ${detail}` : ""}`, "Rainbow Centre")
  }
}

// Gateway Surgical Centre and the rest of the site.
const gwAt = (i) => S(GATEWAY[0] + (i % 3) * 14 - 14, GATEWAY[1] + Math.floor(i / 3) * 10)
GATEWAY_PLACES.forEach(([name, floor, type, at, desc], i) =>
  add(name, type, floor, at ? S(...at) : gwAt(i), desc ?? `Gateway Surgical Centre, ${floorName(floor).toLowerCase()}`, "Gateway Surgical Centre"))
for (const f of [0, 1, 2, 3]) add("Lifts — Gateway Surgical Centre", "lift", f, S(GATEWAY[0] + 20, GATEWAY[1] - 8), `Gateway Surgical Centre, ${floorName(f).toLowerCase()}`, "Gateway Surgical Centre")
for (const [name, type, at, desc] of SITE) add(name, type, 0, S(...at), desc ?? null, name.startsWith("Office Annex") || name === "Helena House" ? "Office Annex" : name.includes("Star Lodge") || name === "Training Suite" || name === "Star Lodge" ? "Star Lodge" : undefined)

// ---- the drawn floor plans ---------------------------------------------------

// The drawing prints the main destinations; small services beside them stay
// pins (and search), so the labels do not pile up.
const NO_LABEL = new Set([
  "Bilingual Health Advocacy Service", "Voluntary Services", "Nostalgia Room (Pine Therapies)", "Globe Garden (within St Andrews Wing)",
  "Greenway Centre", "Early Pregnancy Assessment Unit (EPAU)", "Emergency Gynaecology Assessment Service (EGAS)", "Colposcopy", "Executive Offices",
  "West Wing", "Maternity Emergencies", "Clinical Site Managers", "Jasmine Day Unit Reception", "Anaesthetics", "Café Health Central",
  "PALS Office", "Main Reception",
])
const LABEL = {
  "Pharmacy (Lloyds Outpatient Pharmacy)": "Outpatient Pharmacy (Lloyds)",
  "Pharmacy (Inpatient Pharmacy)": "Inpatient Pharmacy",
  "Urgent Treatment Centre (UTC)": "West Wing: Urgent Treatment Centre",
  "Sandlewood House": "Sandlewood House: EPAU, EGAS, Colposcopy",
  "Health Central Day Care (Jasmine Ward)": "Health Central Day Care",
  "Theatres (Main Staff Access Only)": "Theatres (staff)",
}
const labelOf = (name) => LABEL[name] ?? name.replace(/ \(.*\)$/, "")
// Entrance labels that would sit on the corridor go to the left instead.
const LABEL_LEFT = new Set(["Emergency Department Entrance", "Sandlewood House Entrance", "West Entrance", "Maternity Out of Hours Entrance"])

const PX_PER_M = 4
function drawFloor(floor) {
  const items = [] // [svg fragment builder(project)]
  const pts = []
  const poly = (corners) => corners.map(([u, v]) => M(u, v))
  const rect = ([u0, v0, u1, v1]) => poly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]])
  for (const b of BLOCKS[floor]) { const p = rect(b.r); pts.push(...p); items.push({ kind: "poly", p, fill: b.fill, stroke: "#9AA8BA" }) }
  if (floor === 0) for (const g of GARDENS) items.push({ kind: "poly", p: rect(g), fill: "#CFE8C9", stroke: "#8DBF84" })
  if (floor === 1) items.push({ kind: "label", at: M(-98, 548), name: "Sandlewood House" })
  for (const t of trails.filter((t) => t.floor === floor)) items.push({ kind: "line", p: t.pts.map(([u, v]) => M(u, v)), color: t.outdoor ? "#94A3B8" : t.access === "staff" ? "#D9B26A" : "#F2C744", dash: !!(t.access || t.outdoor), thin: !!t.outdoor, minor: !!t.minor })
  for (const a of STAFF_AREAS.filter((a) => a.floor === floor)) items.push({ kind: "poly", p: rect(a.rect), fill: "#F5C77E", stroke: "#B45309", opacity: 0.35 })
  for (const [z, v] of Object.entries(ZONE_V)) items.push({ kind: "zone", at: M(spineU(floor, v), v), z })
  const labels = [...MAIN, ...CORES, ...OUTSIDE].filter(([, f]) => f === floor || (floor === 1 && false))
  for (const [name, , , u, v, type] of labels) {
    if (type === "lift") items.push({ kind: "lift", at: M(u, v) })
    else if (type === "stairs") continue
    else if (type === "exit") items.push({ kind: "entrance", at: M(u, v), name, left: LABEL_LEFT.has(name) })
    else if (!/^(Toilets|Baby Change|Cash Machine)/.test(name) && !NO_LABEL.has(name)) items.push({ kind: "label", at: M(u, v), name: labelOf(name) })
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const pad = 12
  const e0 = Math.min(...xs) - pad, e1 = Math.max(...xs) + pad, n0 = Math.min(...ys) - pad, n1 = Math.max(...ys) + pad
  const X = (e) => +((e - e0) * PX_PER_M).toFixed(1), Y = (n) => +((n1 - n) * PX_PER_M).toFixed(1)
  const W = X(e1), H = Y(n0)
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Helvetica, Arial, sans-serif">`]
  for (const it of items.filter((i) => i.kind === "poly")) out.push(`<polygon points="${it.p.map(([e, n]) => `${X(e)},${Y(n)}`).join(" ")}" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.5"${it.opacity ? ` fill-opacity="${it.opacity}"` : ""}/>`)
  for (const it of items.filter((i) => i.kind === "line")) out.push(`<polyline points="${it.p.map(([e, n]) => `${X(e)},${Y(n)}`).join(" ")}" fill="none" stroke="${it.color}" stroke-width="${it.thin ? 3 : it.minor ? 4 : it.dash ? 6 : 9}" stroke-linecap="round" stroke-linejoin="round"${it.dash ? ' stroke-dasharray="10 8"' : ""}/>`)
  for (const it of items.filter((i) => i.kind === "lift")) out.push(`<rect x="${X(it.at[0]) - 7}" y="${Y(it.at[1]) - 7}" width="14" height="14" rx="2" fill="#334155"/><text x="${X(it.at[0])}" y="${Y(it.at[1]) + 4}" font-size="10" font-weight="700" fill="#fff" text-anchor="middle">L</text>`)
  for (const it of items.filter((i) => i.kind === "zone")) out.push(`<circle cx="${X(it.at[0])}" cy="${Y(it.at[1])}" r="11" fill="#1F2937" stroke="#fff" stroke-width="2"/><text x="${X(it.at[0])}" y="${Y(it.at[1]) + 4.5}" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">${it.z}</text>`)
  for (const it of items.filter((i) => i.kind === "entrance")) out.push(`<path d="M${X(it.at[0])},${Y(it.at[1]) - 8} l7,12 h-14 z" fill="#DC2626"/><text x="${X(it.at[0]) + (it.left ? -10 : 10)}" y="${Y(it.at[1]) + (it.left ? -6 : 14)}" font-size="11" font-weight="700" fill="#B91C1C" text-anchor="${it.left ? "end" : "start"}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(it.name)}</text>`)
  for (const it of items.filter((i) => i.kind === "label")) out.push(`<text x="${X(it.at[0])}" y="${Y(it.at[1])}" font-size="11" fill="#0F172A" text-anchor="middle" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(it.name)}</text>`)
  out.push(`<text x="8" y="${H - 8}" font-size="10" fill="#64748B">${floorName(floor)} · drawn by Findway from Barts Health's welcome board · placed with © OpenStreetMap contributors</text>`)
  out.push("</svg>\n")
  const sw = toLL([e0, n0]), ne = toLL([e1, n1])
  return { svg: out.join("\n"), bounds: [[sw.lat, sw.lng], [ne.lat, ne.lng]] }
}

const plans = [0, 1].map((f) => ({ floor: f, ...drawFloor(f) }))
mkdirSync(join(ROOT, "public", "floorplans", "nuh"), { recursive: true })
plans.forEach((p) => writeFileSync(join(ROOT, "public", "floorplans", "nuh", `${p.floor === 0 ? "ground" : "first"}.svg`), p.svg))

// ---- the venue module -------------------------------------------------------

const q = (s) => JSON.stringify(s)
const ll = ({ lat, lng }) => `{ lat: ${lat}, lng: ${lng} }`
const center = LL(0, 900)
const L = []
L.push('import { Venue } from "../types"', "")
L.push("// Newham Hospital — Barts Health NHS Trust. Drawn from the hospital's own")
L.push("// welcome board (ground and first floors, zones 1-12 along the main corridor)")
L.push("// and its directory, photographed on site in November 2026, and placed with")
L.push("// OpenStreetMap points mapped there (© OpenStreetMap contributors, ODbL).")
L.push("// Generated by scripts/maps/build-newham.mjs — edit that, not this.", "")
L.push("export const NUH_VENUE: Venue = {")
L.push('  id: "newham-university-hospital",')
L.push('  slug: "newham-university-hospital",')
L.push('  name: "Newham Hospital",')
L.push('  subtitle: "Barts Health NHS Trust · Glen Road, Plaistow, London E13 8SL",')
L.push('  category: "hospital",')
L.push(`  center: ${ll(center)},`)
L.push("  defaultZoom: 18,")
L.push('  visibility: "public",')
L.push("  verified: false,")
L.push('  country: "GB",')
L.push(`  accessibility: { stepFreeRoute: true, accessibleToilets: true, notes: ${q("Lifts beside Zones 1, 3, 5, 9 and 11 on both floors of the main building, and in St Andrews Wing. Disabled parking by the main entrance and the West Entrance.")} },`)
L.push(`  quickAccess: ${q(["Main Entrance", "Emergency Department", "Urgent Treatment Centre (UTC)", "Main Reception", "Pharmacy (Lloyds Outpatient Pharmacy)"])},`)
L.push("  floorPlans: [")
for (const p of plans) L.push(`    { id: "f${p.floor}", floor: ${p.floor}, label: ${q(floorName(p.floor))}, imageUrl: "/floorplans/nuh/${p.floor === 0 ? "ground" : "first"}.svg", bounds: [[${p.bounds[0].join(", ")}], [${p.bounds[1].join(", ")}]] },`)
L.push("  ],")
L.push("  waypoints: [")
for (const w of waypoints) {
  const extra = [w.building ? `building: ${q(w.building)}` : null, w.description ? `description: ${q(w.description)}` : null].filter(Boolean)
  L.push(`    { id: ${q(w.id)}, name: ${q(w.name)}, type: ${q(w.type)}, coordinates: ${ll(w.at)}, floor: ${w.floor}${extra.length ? ", " + extra.join(", ") : ""} },`)
}
L.push("  ],")
L.push("  trails: [")
let tn = 0
for (const t of trails) L.push(`    { id: ${q(t.id ?? `c${t.floor}-${++tn}`)}, floor: ${t.floor}, points: [${t.pts.map(([u, v]) => ll(LL(u, v))).join(", ")}]${t.access ? `, access: "staff"` : ""} },`)
L.push("  ],")
L.push("  restrictedAreas: [")
STAFF_AREAS.forEach((a, i) => {
  const [u0, v0, u1, v1] = a.rect
  L.push(`    { id: "staff-${i + 1}", floor: ${a.floor}, kind: "staff", label: ${q(a.label)}, polygon: [${[[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => ll(LL(u, v))).join(", ")}], source: "map" },`)
})
L.push("  ],")
L.push("}", "")
writeFileSync(join(ROOT, "src", "lib", "venues", "nuh.ts"), L.join("\n"))

// ---- report -------------------------------------------------------------------

console.log(`newham: ${waypoints.length} places, ${trails.length} corridor lines (${trails.filter((t) => t.access).length} staff only), ${STAFF_AREAS.length} staff-only areas`)
console.log(`  placement: ${FIT.scale.toFixed(3)} m per board pixel, turned ${FIT.turn.toFixed(1)}°; main corridor zone 1 to 12 is ${Math.round(Math.hypot(...[0, 1].map((k) => M(0, ZONE_V[1])[k] - M(0, ZONE_V[12])[k])))} m`)
for (const a of ANCHORS) {
  const p = M(a.u, a.v), w = toM(a.world)
  console.log(`    ${Math.hypot(p[0] - w[0], p[1] - w[1]).toFixed(1)} m  ${a.note}`)
}
