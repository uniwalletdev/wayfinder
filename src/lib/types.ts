export interface Coordinates {
  lat: number
  lng: number
}

export interface Waypoint {
  id: string
  name: string
  type: WaypointType
  coordinates: Coordinates
  floor: number
  description?: string
  // The building on a multi-building site ("Nurses Home"), when known. Absent
  // for most waypoints: src/lib/buildings.ts falls back to reading it off a
  // description written "<Building>, Level N", which is how GOSH records it.
  building?: string
  // The storey as this place's own building signs it and its lift buttons
  // show it ("1", "G", "LG"), when that differs from the venue's floor naming:
  // a building another organisation runs on a shared site (UCLH's Royal London
  // Hospital for Integrated Medicine at GOSH, whose "1" is GOSH's Level 3).
  // Lift directions name it, so nobody presses the venue's number instead.
  storey?: string
  qrCode?: string
  // Which side of the walking direction the place sits on, as read from the
  // survey footage. Drives which side of the corridor its room is drawn on in
  // the generated floor schematic. Absent when unknown.
  side?: "left" | "right" | "ahead"
  // Venue-authored arrival context, shown on the destination card once someone
  // is on their way. All optional — most waypoints won't have any of this.
  hours?: string
  arrivalNotes?: string
  typicalWait?: string
  // What directions call the place, when its name is a label for an action
  // instead ("Directions to the hospital" is the hospital): "Head north toward
  // St Nicholas Hospital", not "toward Directions to the hospital".
  placeName?: string
  // Staff only (true) or open to everyone (false), as the hospital says.
  // Unset: read from the name (src/lib/audience.ts isStaffOnlyPlace).
  staffOnly?: boolean
}

export type WaypointType =
  | "ward"
  | "department"
  | "lift"
  | "stairs"
  | "toilet"
  | "exit"
  | "reception"
  | "canteen"
  | "pharmacy"
  | "other"

// A fixed facility element placed at a precise point — the kind of thing a
// "proper" CAD/BIM plan carries as located symbols: plug sockets, data points,
// fire equipment, etc. Assets are NOT wayfinding destinations and never take
// part in routing or search; they render as a separate, toggleable overlay for
// facilities/estates views. Kept deliberately separate from Waypoint so mapping
// a socket can't accidentally become "navigate me to a socket".
export type AssetCategory =
  | "power"
  | "data"
  | "lighting"
  | "fire"
  | "plumbing"
  | "hvac"
  | "security"
  | "other"

export interface Asset {
  id: string
  name: string
  category: AssetCategory
  coordinates: Coordinates
  floor: number
  // Where it came from, e.g. the CAD layer/block it was read off.
  source?: string
}

export interface FloorPlan {
  id: string
  floor: number
  label: string
  imageUrl: string
  bounds: [[number, number], [number, number]]
  // Clockwise degrees to turn the image about the centre of `bounds` so it
  // matches the world. Absent or 0 for a plan drawn north-up.
  //
  // Trusts draw site maps to suit the page, not to suit north, and `bounds`
  // alone can only describe an axis-aligned rectangle — so without this a sheet
  // is pinned at whatever angle it happened to be drawn at, and the live
  // position, every route bearing and the AR overlay all disagree with the
  // picture. scripts/signals/ derives the angle from the paths people walked.
  //
  // This turns the IMAGE only. A placement correction also rotates the venue's
  // waypoints and trails, which are ordinary world coordinates; the two are
  // applied together or the pins slide off the drawing.
  rotation?: number
}

// A mappable place. Replaces the single hard-coded hospital: anywhere — public
// (a mall, station, hospital) or private (an office, clinic, home) — is modelled
// as a Venue, which is what makes "map any place" possible.
export type VenueVisibility = "public" | "unlisted" | "private"

export type VenueCategory =
  | "hospital"
  | "mall"
  | "airport"
  | "station"
  | "university"
  | "office"
  | "home"
  | "other"

// Accessibility & safety facts a place may need to surface. Optional everywhere
// so a quick survey isn't blocked, but encouraged for public venues people rely on.
export interface AccessibilityInfo {
  stepFreeRoute?: boolean
  accessibleToilets?: boolean
  hearingLoop?: boolean
  notes?: string
}

// How a venue numbers its storeys for display. Most places use the generic
// Ground Floor / Floor N scheme, so they set nothing. Some number differently:
// Great Ormond Street Hospital's street-level main entrance is "Level 2" (the
// site slopes, with levels below it), so it sets { word: "Level", groundLevel: 2 }
// and its floors read Level 2 (the entrance) upward. This only changes the
// labels shown to people — internal floor indices stay 0-based for routing,
// geometry and floor plans.
export interface FloorNaming {
  // The word shown before the number, e.g. "Level". Defaults to "Level" when a
  // groundLevel is given.
  word?: string
  // The level number displayed for internal floor 0 (the entrance/ground floor).
  groundLevel: number
  // Storeys the building's signs and lift buttons name with letters, not a
  // number, keyed by internal floor: University College Hospital's lifts run
  // B, LG, G, 1-16, so it sets { "-2": "B", "-1": "LG", "0": "G" } with word
  // "Floor" and groundLevel 0, and reads Floor LG, Floor G, Floor 7 - where the
  // generic scheme would have called LG "Basement 1". With signs, the floor
  // rail shows the bare names, as the lift buttons do.
  signs?: Record<string, string>
}

export interface Venue {
  id: string
  slug: string
  name: string
  // Optional second line, e.g. the full official name of the place.
  subtitle?: string
  category: VenueCategory
  center: Coordinates
  defaultZoom: number
  floorPlans: FloorPlan[]
  waypoints: Waypoint[]
  // Who can find and navigate this venue. Drives the "measures required
  // accordingly": discovery, consent, and (with accounts) access enforcement.
  visibility: VenueVisibility
  // Ownership/authority confirmed — public venues earn a "verified" badge.
  verified: boolean
  // The floor plans are a stand-in drawn to exercise the app, not a map of the
  // real building: rooms are where the drawing put them, not where they are.
  // Shown to the user on the venue header and in the picker, and never
  // combined with `verified` — a placeholder cannot be a checked map.
  illustrative?: boolean
  // Set once accounts exist; until then venues are anonymous/local.
  ownerId?: string
  accessibility?: AccessibilityInfo
  // Non-standard storey numbering (e.g. GOSH's "Level 2" ground floor). Absent
  // for venues that use the plain Ground Floor / Floor N scheme.
  floorNaming?: FloorNaming
  // Located facility fixtures (plug sockets, data points, fire equipment…),
  // typically read off a CAD plan. A separate overlay layer — not routable.
  assets?: Asset[]
  // The venue's own walkable corridor network (corridor centre-lines per
  // floor), in the same shape Survey Mode records. Routing merges these with
  // the user's walked trails so indoor routes follow the mapped corridors
  // instead of cutting through rooms. Unlike walked trails they are not drawn
  // on the map — the floor-plan image already shows the corridors.
  trails?: SurveyTrail[]
  // Staff-only and closed parts of the floors, which routing keeps visitors
  // (and, when closed, everyone) out of. From the hospital's map when it shows
  // them; the hospital's own Official edits and confirmed reports add more.
  restrictedAreas?: RestrictedArea[]
  // Waypoint names to surface as shortcuts in search.
  quickAccess?: string[]
  // Where this venue's location came from. Set for venues generated from open
  // data (the NHS site directory); absent for hand-built and user-created ones,
  // which have no external record to point at. Having the ODS code on the venue
  // is what lets a directory pin be reconciled against a later data refresh
  // instead of being matched on its name.
  odsCode?: string
  postcode?: string
  address?: string[]
  dataSource?: string
  // ISO 3166-1 alpha-2 code of the country the venue is in ("GB", "LU"). The
  // app shows a visitor the places of the country they are in (see
  // src/lib/country.ts), so every public seed venue carries one. Absent on a
  // user-created venue, which is listed regardless.
  country?: string
  createdAt?: string
  updatedAt?: string
  // Town or city, where the data gives one (the world directory does).
  city?: string
  // Has an emergency department (A&E), where the data says so. Absent means
  // unknown, not "no".
  emergency?: boolean
}

// What the app needs to know about a venue before opening it: enough to list
// it, search it by name, put it on the map and resolve a link to it. Full
// venues — floor plans, waypoints, corridors — load on demand (see
// venues/catalog.ts), because shipping every hospital's interior to someone
// looking for one ward was most of the map's download.
export interface VenueSummary {
  id: string
  slug: string
  name: string
  subtitle?: string
  category: VenueCategory
  center: Coordinates
  defaultZoom: number
  visibility: VenueVisibility
  verified: boolean
  illustrative?: boolean
  odsCode?: string
  country?: string
  // True when it can be walked inside: it ships a floor plan or mapped points.
  mapped: boolean
  city?: string
  postcode?: string
  emergency?: boolean
  // Floor plans it ships, and the opening floor's plan image, for a preview
  // card before the venue is opened.
  floors?: number
  preview?: string
}

export interface Route {
  steps: RouteStep[]
  totalDistance: number
  estimatedMinutes: number
  floorChanges: number
  // The line to actually draw on the map: real street/footpath geometry
  // outdoors, or a connected multi-point indoor path. Always has ≥2 points.
  geometry: Coordinates[]
  mode: TravelMode
  // True when the path came from real street routing (Mapbox Directions),
  // false for indoor waypoint-to-waypoint paths.
  outdoor: boolean
  // True when an indoor leg had no mapped corridor to follow, so the drawn line
  // is a straight-line direction guide rather than a precise walkable path. The
  // map renders these dashed and the UI tells the walker to follow local signs.
  approximate?: boolean
  // "staff-path": a staff route that uses a staff-only corridor (only when the
  // person said they work here). "no-public-path": the only mapped way passes
  // through a staff-only or closed area, so the route is a direction guide and
  // tells the visitor to ask.
  restricted?: "staff-path" | "no-public-path"
}

export type TravelMode = "walking" | "cycling" | "driving"

// Floor-change strategy: always use a lift ("stepfree"), or allow stairs when
// they're the quicker option ("fastest").
export type RoutePreference = "fastest" | "stepfree"

export interface RouteStep {
  // In English; also read by code ("arrived"). `say` is what it means, for
  // writing it in the walker's language (src/lib/i18n/directions.ts).
  instruction: string
  say?: import("./i18n/directions").StepSay
  distance: number
  heading: number
  waypoint?: Waypoint
  floorChange?: { from: number; to: number; via: "lift" | "stairs" }
}

export interface SurveyFrame {
  timestamp: number
  imageData: string
  coordinates: Coordinates
  heading: number
  floor: number
  annotation?: string
}

export interface SurveyTrail {
  id: string
  floor: number
  points: Coordinates[]
  // A corridor only staff may use (a back corridor, a staff link bridge).
  // Routing leaves it out of a visitor's route. Absent means anyone may.
  access?: "staff"
}

// Part of a floor routing must not pass through: "staff" for visitors only
// (staff who say they work there are routed through it), "closed" for
// everyone (building works, a door locked off). A route may still start or
// end inside one: a visitor can be sent to a clinic behind a staff door, just
// never through it to somewhere else.
export interface RestrictedArea {
  id: string
  floor: number
  // The outline, at least three points, not closed (the last point does not
  // repeat the first).
  polygon: Coordinates[]
  kind: "staff" | "closed"
  label?: string
  // ISO time after which the area no longer applies: a closure that lifts on
  // its own unless someone confirms it.
  until?: string
  // Who said so. The hospital's map and its own staff outrank what the map
  // learned from people using it.
  source?: "map" | "official" | "learned"
}

// A spot where, from how people actually walk, routing should prefer another
// way: a corridor routed visitors keep turning back from costs more for
// visitors, one people take on their own costs less. Each multiplier scales
// the length of any corridor inside the circle, and stays within
// LEARNED_COST_MIN..LEARNED_COST_MAX (routing.ts), so learning steers a route
// but can never cut one.
export interface CostZone {
  floor: number
  center: Coordinates
  radiusM: number
  visitor: number
  staff: number
}

// Who a route is for and what it must respect. Everyone shares one map and one
// routing engine; this is the only thing that differs between them.
export interface RouteAccess {
  areas?: RestrictedArea[]
  // The person works here and may use staff-only corridors.
  staff?: boolean
  // Learned preferences (src/lib/learning).
  zones?: CostZone[]
  // For expiring areas; defaults to the current time.
  now?: number
}

export interface NavigationState {
  currentPosition: Coordinates | null
  currentFloor: number
  // An optional user-chosen starting point. Null (the default) means routes
  // start from the walker's live position — the everyday case. When someone
  // picks a specific place to start from (e.g. to plan "Main Entrance → Ward 5"
  // before they've arrived), routes are built from this waypoint's coordinates
  // and floor instead.
  origin: Waypoint | null
  destination: Waypoint | null
  route: Route | null
  currentStepIndex: number
  isNavigating: boolean
  positionAccuracy: number
  travelMode: TravelMode
}
