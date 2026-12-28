"use client"

import { watchLocation } from "@/lib/watch-location"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { Waypoint, NavigationState, SurveyTrail, Coordinates, Venue, VenueSummary, FloorPlan, RoutePreference, Asset, RouteAccess, RestrictedArea, CostZone } from "@/lib/types"
import { getAvailableFloors, floorLabel } from "@/lib/waypoint-meta"
import { venueBuildings, buildingAt } from "@/lib/buildings"
import { DEFAULT_VENUE, openingFloor, createVenue, type NewVenueInput } from "@/lib/venues/core"
import { loadVenue, loadCatalog, catalogLoaded, catalogSnapshot, summaryOf, prefetchLiveMaps } from "@/lib/venues/catalog"
import { track } from "@/lib/usage-client"
import { HOME_COUNTRY, detectCountry, saveCountry, countryName } from "@/lib/country"
import { GOOD_FIX_M, INDOOR_TRUST_M, arrivalEntrance, mainEntrance, nearbyStarts, resolveRouteStart, startIsReal, type TimedFix } from "@/lib/route-start"
import { clearTrip, readTrip, saveTrip, type SavedTrip } from "@/lib/trip-memory"
import { readSignPhoto } from "@/lib/sign-reader-client"
import { placesFor, quickPlacesFor, type HospitalRole } from "@/lib/audience"
import { recordPick } from "@/lib/pick-client"
import { Navigation, X } from "lucide-react"
import { IS_APP_SHELL, apiUrl } from "@/lib/app-shell"
import { worldVenueId, type WorldHospitalRow } from "@/lib/venues/catalog"
import { movedDirectoryVenue } from "@/lib/venues/directory-moved"
import { isSiteOnly, siteDestination } from "@/lib/site-destination"
import {
  loadUserVenues, saveUserVenues, loadActiveVenueId, saveActiveVenueId, loadVenueChoice, saveVenueChoice,
  loadVenueWaypoints, saveVenueWaypoints, loadVenueTrails, saveVenueTrails,
  loadVenueFloorPlans, saveVenueFloorPlans, loadVenueAssets, saveVenueAssets,
  migrateLegacyData, deleteUserVenue,
} from "@/lib/venue-store"
import { buildRoute, distanceMeters, distanceToPath, fetchOutdoorRoute, isOutdoorDestination, shouldRouteOutdoors } from "@/lib/routing"
import { linkFromSearchParams, parseWayfinderLink, type WayfinderLink } from "@/lib/share-link"
import { useGuidanceAnnouncer } from "@/lib/use-guidance-announcer"
import ToastHost, { toast } from "@/components/Toast"
import type { TravelMode } from "@/lib/types"
import type { SurveyResult } from "@/components/SurveyMode"
import type { UploadPlanResult } from "@/components/UploadPlanMode"
import { checkSentPhotos, sendMapPhotos } from "@/lib/photo-map-client"
import LeftPanel from "@/components/LeftPanel"
import ExploreSheet, { type ExploreFocus } from "@/components/ExploreSheet"
import { HelpButton, HelpSheet, helpNudgeDue, markHelpNudged } from "@/components/HelpImprove"
import { addRecent, type PlaceRef } from "@/lib/places-memory"
import { nearestHospitals, placeLine } from "@/lib/explore"
import type { HospitalPin } from "@/components/FloorPlanMap"
import MapControls from "@/components/MapControls"
import ShareDialog from "@/components/ShareDialog"
import SearchModal from "@/components/SearchModal"
import CameraOverlay from "@/components/CameraOverlay"
import SurveyModeComponent from "@/components/SurveyMode"
import VenuePicker from "@/components/VenuePicker"
import ReportPlaceDialog from "@/components/ReportPlaceDialog"
import LearningSuggestions from "@/components/LearningSuggestions"
import EditPlaceDialog, { type PlaceEdit } from "@/components/EditPlaceDialog"
import { applyOfficialEdits, type OfficialEdits } from "@/lib/official-edits"
import { useOfficialListingsState } from "@/lib/official"
import {
  cachedEdits,
  editAccess,
  loadEdits,
  publishErrorText,
  publishPlaceChange,
  publishPlaceRemoval,
  publishPlaces,
  publishArea,
  publishAreaRemoval,
  publishPlan,
  publishTrails,
} from "@/lib/official-edits-client"
import { loadHiddenPlaces, saveHiddenPlaces } from "@/lib/hidden-places"
import { useDeviceHeading } from "@/lib/use-heading"
import { usePedestrianPosition } from "@/lib/use-pedestrian-position"
import { setGuiding } from "@/lib/guiding"
import { useTrailRecorder } from "@/lib/use-trail-recorder"
import { AHEAD_M, arrivalSignal, offRouteSignal, pointAlong, postSignal, type Audience, type BlockReason } from "@/lib/nav-signals"
import { motionNeedsPermission, motionRefused } from "@/lib/motion-permission"
import { useArSupport } from "@/lib/use-ar-support"
import { useT } from "@/lib/i18n/strings"
import { fetchServerVenues, createServerVenue, addServerWaypoints, deleteServerVenue, ownsVenue, isServerVenueId, type PublishRefusal } from "@/lib/venues-server"

// While a map chunk loads (Leaflet on first visit, three.js on the first
// switch to 3D) the canvas is not left blank: a quiet placeholder says what is
// happening, so a slow hospital connection does not look like a broken app.
function MapLoading() {
  const { tr, lang } = useT()
  return (
    <div className="flex h-full w-full items-center justify-center bg-wf-map-light-bg" role="status" aria-live="polite">
      <div lang={lang} dir="auto" className="flex items-center gap-2.5 rounded-full bg-white/96 px-4 py-2.5 text-[13px] font-medium text-wf-muted shadow-[0_8px_24px_rgba(11,27,46,0.16)]">
        <span className="h-2 w-2 animate-pulse rounded-full bg-wf-primary" aria-hidden="true" />
        {tr("Loading the map…")}
      </div>
    </div>
  )
}

const FloorPlanMap = dynamic(() => import("@/components/FloorPlanMap"), { ssr: false, loading: MapLoading })
// The 3D half of the map's 2D/3D toggle. three.js is browser-only, and the
// chunk loads lazily the first time the user switches to 3D.
const Map3DView = dynamic(() => import("@/components/Map3DView"), { ssr: false, loading: MapLoading })
// WebXR + three.js: only ever loaded in the browser, and only when the device
// actually supports immersive AR.
const ArNavView = dynamic(() => import("@/components/ArNavView"), { ssr: false })
// Statically imports Leaflet for the georeferencing mini-map, so — like
// FloorPlanMap — it must never be pulled into the server bundle.
const UploadPlanMode = dynamic(() => import("@/components/UploadPlanMode"), { ssr: false })

type OverlayMode = "none" | "search" | "search-origin" | "qr" | "live-camera" | "ar-camera" | "survey" | "upload-plan" | "venues" | "share"
type GpsStatus = "requesting" | "active" | "denied"

// Minimal interface — avoids importing Leaflet types on the server. Both map
// views (2D Leaflet, 3D three.js) implement it, so callers fly the camera the
// same way whichever one is mounted.
interface MapHandle {
  flyTo: (latlng: [number, number], zoom: number) => void
  zoomIn: () => void
  zoomOut: () => void
}

// Remembered across visits, like the active venue.
const MAP_VIEW_KEY = "wayfinder.mapView"
// The 3D view is hidden while it is improved: the map is 2D, and a 3D choice
// saved on a phone is not restored. true brings the switch back.
const SHOW_3D_SWITCH = false
const MAP_STYLE_KEY = "wayfinder.mapStyle"
const ALWAYS_STEPFREE_KEY = "wayfinder.alwaysStepFree"
// "I work here" (staff routes), per hospital: wayfinder.staffRoutes.<venue id>.
const STAFF_ROUTES_KEY = "wayfinder.staffRoutes."
// A GPS fix older than this says little about where a wall-map photo was taken.
const PHOTO_FIX_MAX_AGE_MS = 5 * 60 * 1000

// "navigate" opens straight into the search/route flow; "map" opens the
// self-survey overlay so the user starts mapping an area immediately. The
// landing page (src/app/page.tsx) routes to /navigate or /map, which render
// this component with the matching mode.
export type WayfinderMode = "navigate" | "map"

// While navigating, recompute the route once the walker strays this far (metres)
// from the drawn line — a wrong turn or a deliberate diversion. The trigger is
// widened by the GPS fix's reported accuracy so ordinary jitter doesn't
// needlessly re-route.
const OFF_ROUTE_TRIGGER_M = 25
// Within this of the route line, the walker is on it (for where they left it).
const ON_ROUTE_M = 10

// Beyond this distance from the venue, an indoor destination gets the
// "you're far from the venue" card instead of a straight-faced multi-hour
// walking route computed from the user's sofa.
const FAR_FROM_VENUE_M = 2000

// What to tell someone whose place or points the server would not publish
// (src/lib/venues-server.ts).
function refusalTitle(r: PublishRefusal): string {
  return r === "blocked" ? "You can’t share places" : "That name isn’t allowed"
}
function refusalBody(r: PublishRefusal): string {
  return r === "blocked"
    ? "Sharing was turned off for this device after a place broke the rules. Contact support if you think this is a mistake."
    : "Names with offensive words can’t be shared. Change the name and try again."
}

export default function WayfinderApp({ initialMode = "navigate" }: { initialMode?: WayfinderMode }) {
  const router = useRouter()
  const { tr } = useT()
  // Messages raised from callbacks and effects read the current language
  // through this, so changing language does not re-run them.
  const trRef = useRef(tr)
  // "Send us a photo of the hospital's map": a visitor picks or takes photos
  // and they go to Findway's staff as they are (src/lib/photo-map-client.ts).
  const mapPhotoInputRef = useRef<HTMLInputElement>(null)
  // "Snap a sign": a photo of the sign nearest the visitor says where they are.
  const signInputRef = useRef<HTMLInputElement>(null)
  const [readingSign, setReadingSign] = useState(false)
  useEffect(() => {
    trRef.current = tr
  }, [tr])
  const mapHandleRef = useRef<MapHandle | null>(null)
  const gpsActiveRef = useRef(false)
  // The latest GPS fix, sent with a wall-map photo as where it was taken.
  const lastFixRef = useRef<{ lat: number; lng: number; accuracy: number; at: number } | null>(null)
  // The last GPS fix good enough to say where someone was outside, and the
  // entrance it says they came in by once GPS went rough (they are inside).
  const lastGoodFixRef = useRef<TimedFix | null>(null)
  const [arrivedBy, setArrivedBy] = useState<Waypoint | null>(null)
  const arrivedByRef = useRef<Waypoint | null>(null)
  const allWaypointsRef = useRef<Waypoint[]>([])

  // Which map rendering the user is looking at: the flat Leaflet plan or the
  // rotatable three.js building model. Both read the same navigation state.
  const [mapView, setMapView] = useState<"2d" | "3d">("2d")
  const changeMapView = useCallback((next: "2d" | "3d") => {
    setMapView(next)
    try { window.localStorage.setItem(MAP_VIEW_KEY, next) } catch {}
  }, [])

  // Basemap/scene style — the map-style floating control toggles between a light
  // street map and a dark one. This is an indoor-navigation app: satellite
  // imagery only ever shows a building's *roof*, over which the floor plan had to
  // be faded to a ghost to stay visible, so it was dropped as unhelpful. The
  // clean street maps let the floor plan render crisp and full-strength on top —
  // the actual thing you navigate by indoors, the way Google/Apple indoor maps
  // do it. A returning user's saved choice still overrides the default.
  const [mapStyle, setMapStyle] = useState<"light" | "dark">("light")
  const toggleMapStyle = useCallback(() => {
    setMapStyle((v) => {
      const next = v === "light" ? "dark" : "light"
      try { window.localStorage.setItem(MAP_STYLE_KEY, next) } catch {}
      return next
    })
  }, [])

  // Accessibility-first routing (2b): "stepfree" only ever uses a lift for a
  // floor change; "fastest" also considers stairs. alwaysStepFree is the
  // persisted default applied whenever a new destination is picked; the user
  // can still override per-destination via the route-choice cards.
  const [routePreference, setRoutePreference] = useState<RoutePreference>("stepfree")
  const [alwaysStepFree, setAlwaysStepFree] = useState(true)
  const handleChangeAlwaysStepFree = useCallback((v: boolean) => {
    setAlwaysStepFree(v)
    try { window.localStorage.setItem(ALWAYS_STEPFREE_KEY, String(v)) } catch {}
  }, [])

  // Live compass heading for the facing beam. The sensor is permission-gated on
  // iOS and must be unlocked from a user gesture, so we call enableHeading() from
  // taps (Start navigation, re-centre).
  const { heading, enable: enableHeading } = useDeviceHeading()

  // Indoor positioning. GPS, QR scans and the demo fix feed in as anchors;
  // between fixes the position is carried forward by dead-reckoning (step count
  // × compass heading), which is what makes the dot move indoors where GPS can't.
  const { position: fusedPosition, accuracy: fusedAccuracy, setAnchor, enableMotion } =
    usePedestrianPosition(heading)

  // Both motion sensors are gesture-gated on iOS, so unlock them together from a
  // tap (Start navigation, re-centre, Scan to locate me).
  const enableSensors = useCallback(() => {
    void enableHeading()
    void enableMotion()
  }, [enableHeading, enableMotion])

  // Turn them on without waiting for Start: straight away where no permission
  // is needed (Android, desktop) or it was already given, and otherwise on the
  // first tap anywhere, which is all iOS asks for. The app's web view grants
  // it without a prompt; Safari asks once.
  useEffect(() => {
    enableSensors()
    if (!motionNeedsPermission()) return
    const onTap = () => {
      enableSensors()
      if (motionRefused()) window.removeEventListener("pointerup", onTap, true)
    }
    const stopWhenOn = () => {
      window.removeEventListener("pointerup", onTap, true)
      window.removeEventListener("deviceorientation", stopWhenOn, true)
    }
    window.addEventListener("pointerup", onTap, true)
    window.addEventListener("deviceorientation", stopWhenOn, true)
    return stopWhenOn
  }, [enableSensors])

  // The place currently being navigated. The user can switch between seed
  // venues and ones they create, or map a brand-new place. Everything below
  // reads the active venue rather than hard-coded constants, so any mapped
  // place — public or private — renders and routes the same way.
  // The venue on screen, as a full object. The default ships with the app; any
  // other seed venue's module is fetched the first time it is opened (see
  // venues/catalog.ts), so the map no longer downloads every hospital.
  const [venue, setVenue] = useState<Venue>(DEFAULT_VENUE)
  const activeVenueId = venue.id
  // The venue as it ships, before the hospital's own Official edits are laid
  // over it (src/lib/official-edits.ts); `venue` is what everyone sees.
  const baseVenueRef = useRef<Venue>(DEFAULT_VENUE)
  const showOfficialEdits = useCallback((edits: OfficialEdits | null) => {
    const base = baseVenueRef.current
    if (edits && edits.venueId !== base.id) return
    setVenue(applyOfficialEdits(base, edits))
  }, [])
  // Set when the signed-in person manages this hospital's Official listing:
  // what they map is then published for everyone, not kept on the device.
  const [mapEditor, setMapEditor] = useState<{ venueId: string; orgName: string } | null>(null)
  const editingOfficial = mapEditor?.venueId === activeVenueId ? mapEditor : null
  // Snap the hospital map: a visitor's photo of the wall map, for a real
  // hospital, outside the mapping tools and the hospital's own editing.
  const snapMapAllowed = initialMode !== "map" && !editingOfficial && venue.category === "hospital" && !venue.illustrative
  const officialState = useOfficialListingsState()
  const officialListing = officialState.listings[activeVenueId]
  // The venue whose Official edits (if any) are on screen: a link to one of
  // its places waits for them.
  const [officialReadyFor, setOfficialReadyFor] = useState<string | null>(null)
  // The place an Official map manager is editing, or moving by tapping the map.
  const [editingPlace, setEditingPlace] = useState<Waypoint | null>(null)
  const [movingPlace, setMovingPlace] = useState<Waypoint | null>(null)
  // An Official map manager marking a staff-only or closed area: two taps on
  // the map, at opposite corners.
  const [markingArea, setMarkingArea] = useState<{ kind: RestrictedArea["kind"]; first: Coordinates | null } | null>(null)
  // The map's suggestions from how people use it, open for a manager.
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [userVenues, setUserVenues] = useState<Venue[]>([])
  // The latest user venues, for async work that must not read a stale list.
  const userVenuesRef = useRef<Venue[]>([])
  useEffect(() => {
    userVenuesRef.current = userVenues
  }, [userVenues])
  // The seed venue whose module is being fetched right now, so the link
  // handling below can tell "still loading" from "not here".
  const venueLoadingRef = useRef<string | null>(null)
  // Ignore a slow switch that resolves after a later one.
  const switchSeqRef = useRef(0)
  // The country whose hospitals the visitor sees (src/lib/country.ts): read
  // from the device on mount — the server render cannot know it — and changed
  // only by the visitor searching for another country in the places list.
  const [country, setCountry] = useState(HOME_COUNTRY)
  const countryRef = useRef(HOME_COUNTRY)
  // Summaries of every seed venue for the places list and hospital search. The
  // mapped venues are known at once; the country's directory loads the first
  // time either list opens, or at once for a visitor outside the home country,
  // whose opening venue comes from it.
  const [catalog, setCatalog] = useState<VenueSummary[]>(() => catalogSnapshot())
  const [catalogReady, setCatalogReady] = useState(false)
  // The directory failed to load (no signal, a timeout, a server error): the
  // lists say so and offer a retry, which bumps catalogAttempt.
  const [catalogFailed, setCatalogFailed] = useState(false)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const retryCatalog = useCallback(() => setCatalogAttempt((n) => n + 1), [])
  const catalogRef = useRef<VenueSummary[]>(catalog)
  useEffect(() => {
    catalogRef.current = catalog
  }, [catalog])
  // True while the open venue is one the app chose for the visitor (the
  // nearest in their country), not one they picked: the first GPS fix may
  // then move them to the hospital they are actually at.
  const autoVenueRef = useRef(false)
  // The nearest-hospital query is asked once per fix-and-country; if it
  // fails (offline, no database) the country's list decides instead.
  const nearestAskedRef = useRef<string | null>(null)
  // Whether a shared-venue backend is reachable. When true, user-created venues
  // and their surveyed/AI-read points live on the server (reusable across
  // devices) instead of only in this browser's localStorage.
  const [serverConfigured, setServerConfigured] = useState(false)
  // True once the server has answered (configured or not), so a link to a venue
  // that is not on this device can stop waiting for the server's list.
  const [serverChecked, setServerChecked] = useState(false)
  // A link the app was opened with (shared URL, QR poster) that still needs its
  // venue switched to or its destination picked — applied by the effect below
  // once the venue's waypoints are in hand.
  const pendingLinkRef = useRef<WayfinderLink | null>(null)
  // Set once the saved state and any link have been read, so the URL sync does
  // not overwrite a shared link before it has been acted on.
  const hydratedRef = useRef(false)
  // Places this person chose not to see (src/lib/hidden-places.ts): left out
  // of the places list, unless one is open right now.
  const [hiddenPlaces, setHiddenPlaces] = useState<string[]>([])
  const allVenues = useMemo<VenueSummary[]>(() => {
    const seen = new Set(catalog.map((v) => v.id))
    const hidden = new Set(hiddenPlaces)
    return [...catalog, ...userVenues.filter((v) => !seen.has(v.id)).map(summaryOf)].filter((v) => !hidden.has(v.id) || v.id === venue.id)
  }, [catalog, userVenues, hiddenPlaces, venue.id])
  // A place someone else published, being reported (ReportPlaceDialog).
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null)

  // Whether this phone can run immersive WebXR AR (native SLAM). Decides whether
  // "Live camera" opens the floor-anchored AR view or the compass overlay.
  const arSupported = useArSupport()

  const [navState, setNavState] = useState<NavigationState>({
    currentPosition: null,
    // Not 0 — a venue whose plans start above ground opens on its lowest floor.
    currentFloor: openingFloor(DEFAULT_VENUE),
    origin: null,
    destination: null,
    route: null,
    currentStepIndex: 0,
    isNavigating: false,
    positionAccuracy: 0,
    travelMode: "walking",
  })
  const [routeLoading, setRouteLoading] = useState(false)
  const dirAbortRef = useRef<AbortController | null>(null)

  const [overlay, setOverlay] = useState<OverlayMode>(initialMode === "map" ? "survey" : "none")
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("requesting")
  const [customWaypoints, setCustomWaypoints] = useState<Waypoint[]>([])
  const [surveyTrails, setSurveyTrails] = useState<SurveyTrail[]>([])
  const [customFloorPlans, setCustomFloorPlans] = useState<FloorPlan[]>([])
  const [customAssets, setCustomAssets] = useState<Asset[]>([])
  // Whether the facility-asset overlay (plug sockets, data points…) is shown.
  const [showAssets, setShowAssets] = useState(true)

  // The home sheet (ExploreSheet): what the map opens on, until a hospital is
  // opened. A link to a place skips it. `exploreSelected` is the hospital whose
  // card is showing; `exploreFocus` a city or address chosen in its search.
  const [exploring, setExploring] = useState(true)
  const exploringRef = useRef(true)
  useEffect(() => {
    exploringRef.current = exploring
  }, [exploring])
  const [exploreSelected, setExploreSelected] = useState<VenueSummary | null>(null)
  const [exploreFocus, setExploreFocus] = useState<ExploreFocus | null>(null)
  // "Feedback": the note the button springs open with, and its form.
  const [helpNudge, setHelpNudge] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  // True while a hospital is waiting for Visiting / Working here (below).
  const roleGateRef = useRef(false)

  // "/" focuses the search field (desktop convention), unless the user is
  // already typing somewhere or another overlay is open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      if (typing) return
      // At a hospital, nothing is searched for until the person has said
      // whether they are visiting or working here.
      if (!exploringRef.current && roleGateRef.current) return
      if (exploringRef.current) {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="Search hospitals and places"]')
        if (field) {
          e.preventDefault()
          field.focus()
          return
        }
      }
      setOverlay((o) => {
        if (o !== "none") return o
        e.preventDefault()
        return "search"
      })
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])


  // The places list and hospital search show every seed venue the visitor can
  // see, so the first time either opens the country's directory is fetched —
  // and straight away outside the home country, where the opening venue is
  // one of its hospitals rather than the bundled default.
  useEffect(() => {
    const wanted = exploring || overlay === "venues" || overlay === "search" || overlay === "search-origin" || country !== HOME_COUNTRY
    if (!wanted) return
    let active = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCatalog(catalogSnapshot(country))
    // Already loaded this session: no "Loading…" while the cached promise settles.
    setCatalogReady(catalogLoaded(country))
    setCatalogFailed(false)
    loadCatalog(country)
      .then((list) => {
        if (!active) return
        setCatalog(list)
        setCatalogReady(true)
      })
      .catch(() => {
        // Offline, a timeout or a server error: the mapped venues still list,
        // and the directory's place says it could not load, with a retry.
        if (active) setCatalogFailed(true)
      })
    return () => {
      active = false
    }
  }, [overlay, country, exploring, catalogAttempt])

  // Back online after a failed load: try again without being asked.
  useEffect(() => {
    if (!catalogFailed) return
    window.addEventListener("online", retryCatalog)
    return () => window.removeEventListener("online", retryCatalog)
  }, [catalogFailed, retryCatalog])

  // The visitor searched for another country in the places list: show that
  // country's hospitals from now on, and open its nearest one to them.
  const handleCountryChange = useCallback((code: string) => {
    if (code === countryRef.current) return
    countryRef.current = code
    saveCountry(code)
    setCountry(code)
    autoVenueRef.current = true
  }, [])

  // If a shared-venue backend is configured, fold the server's venues into the
  // list (each already carries its waypoints). Merged by id with the server
  // winning, so a venue this device created and synced shows once, not twice.
  // No backend → this is a no-op and everything stays device-local.
  useEffect(() => {
    let active = true
    fetchServerVenues().then(({ configured, venues }) => {
      if (!active) return
      setServerConfigured(configured)
      setServerChecked(true)
      if (configured && venues.length > 0) {
        setUserVenues((prev) => {
          const byId = new Map(prev.map((v) => [v.id, v]))
          for (const v of venues) byId.set(v.id, v)
          return [...byId.values()]
        })
      }
    })
    return () => { active = false }
  }, [])

  // A hospital with no interior yet still gets one destination: directions to
  // the site itself (see venues/site-destination.ts).
  const site = useMemo(() => (isSiteOnly(venue) ? siteDestination(venue) : null), [venue])
  const allWaypoints = useMemo(
    () => [...venue.waypoints, ...customWaypoints, ...(site ? [site] : [])],
    [venue, customWaypoints, site]
  )
  // Plans uploaded via "Upload plan" *override* whatever the venue already
  // ships with for that floor — a newer, more detailed plan replaces the seed
  // plan rather than being hidden behind it. Both map views pick a floor's plan
  // with .find (the first match), so an appended upload would otherwise never
  // show; keying by floor (venue first, uploads last) makes the upload win, and
  // a later upload wins over an earlier one for the same floor.
  const allFloorPlans = useMemo(() => {
    const byFloor = new Map<number, FloorPlan>()
    for (const fp of venue.floorPlans) byFloor.set(fp.floor, fp)
    for (const fp of customFloorPlans) byFloor.set(fp.floor, fp)
    return [...byFloor.values()]
  }, [venue, customFloorPlans])
  // Located fixtures layer on top of anything the venue already ships with,
  // mirroring how customWaypoints layer onto venue.waypoints.
  const allAssets = useMemo(() => [...(venue.assets ?? []), ...customAssets], [venue, customAssets])
  // The corridor network routing follows: the venue's own corridor
  // centre-lines plus whatever the user has walked in Survey Mode. Only the
  // walked trails are drawn on the map (the plan image already shows the
  // venue's corridors), so this merged list goes to buildRoute — not the views.
  // What this hospital's map has learned from being used (src/lib/learning):
  // preferences, closures in force, and areas and corridors people confirmed.
  // Fetched when the hospital opens; without it, routes are as shipped.
  const [learned, setLearned] = useState<{
    venueId: string
    zones: CostZone[]
    areas: RestrictedArea[]
    trails: SurveyTrail[]
    // What each audience goes to most, and who places are for as confirmed in
    // Map learning (src/lib/learning/store.ts layerForRouting).
    popular: { visitor: string[]; staff: string[] }
    staffOnly: Record<string, boolean>
  } | null>(null)
  useEffect(() => {
    const venueId = venue.id
    let live = true
    fetch(apiUrl(`/api/learning/${encodeURIComponent(venueId)}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { zones?: CostZone[]; areas?: RestrictedArea[]; trails?: SurveyTrail[]; popular?: unknown; staffOnly?: unknown } | null) => {
        if (!live || !d) return
        const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])
        const pop = (d.popular ?? {}) as { visitor?: unknown; staff?: unknown }
        const so = d.staffOnly && typeof d.staffOnly === "object" ? (d.staffOnly as Record<string, unknown>) : {}
        setLearned({
          venueId,
          zones: Array.isArray(d.zones) ? d.zones : [],
          areas: Array.isArray(d.areas) ? d.areas : [],
          trails: Array.isArray(d.trails) ? d.trails : [],
          popular: { visitor: ids(pop.visitor), staff: ids(pop.staff) },
          staffOnly: Object.fromEntries(Object.entries(so).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>,
        })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [venue.id])
  const learnedHere = learned?.venueId === venue.id ? learned : null

  const allTrails = useMemo(() => [...(venue.trails ?? []), ...(learnedHere?.trails ?? []), ...surveyTrails], [venue, learnedHere, surveyTrails])

  // Who routes are for. One map serves everyone; what differs is whether the
  // person works here. Someone who says so is routed through staff-only
  // corridors, and told when a step uses one; everyone else is kept out of
  // them, and everyone out of closed areas. Remembered per hospital on this
  // device; on by default for the hospital's own map managers. No proof is
  // asked: a staff door has its own badge or lock, and this only decides
  // which ways the app suggests.
  // null: read from the device and nothing stored yet (not asked).
  const [staffChoice, setStaffChoice] = useState<Record<string, boolean | null>>({})
  useEffect(() => {
    if (staffChoice[activeVenueId] !== undefined) return
    let stored: string | null = null
    try { stored = window.localStorage.getItem(STAFF_ROUTES_KEY + activeVenueId) } catch {}
    // localStorage only exists in the browser, so this cannot be initial state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStaffChoice((c) => ({ ...c, [activeVenueId]: stored === "true" ? true : stored === "false" ? false : null }))
  }, [activeVenueId, staffChoice])
  const staffRoutesOn = staffChoice[activeVenueId] ?? !!editingOfficial
  const handleChangeStaffRoutes = useCallback((v: boolean) => {
    setStaffChoice((c) => ({ ...c, [activeVenueId]: v }))
    try { window.localStorage.setItem(STAFF_ROUTES_KEY + activeVenueId, String(v)) } catch {}
  }, [activeVenueId])
  const hasStaffWays = useMemo(
    () =>
      [...(venue.restrictedAreas ?? []), ...(learnedHere?.areas ?? [])].some((a) => a.kind === "staff") ||
      (venue.trails ?? []).some((t) => t.access === "staff"),
    [venue, learnedHere]
  )
  // Ways this person said they could not go ("Can't go this way"), avoided on
  // this device for a couple of hours whatever the map has learned yet.
  const [localBlocks, setLocalBlocks] = useState<RestrictedArea[]>([])
  const shownAreas = useMemo(
    () => [...(venue.restrictedAreas ?? []), ...(learnedHere?.areas ?? []), ...localBlocks.filter((b) => b.id.startsWith(`local-${venue.id}-`))],
    [venue.restrictedAreas, venue.id, learnedHere, localBlocks]
  )
  const routeAccess = useMemo<RouteAccess>(
    () => ({ areas: shownAreas, staff: staffRoutesOn, zones: learnedHere?.zones ?? [] }),
    [shownAreas, staffRoutesOn, learnedHere]
  )
  // Who the evidence this device sends is from, so the map learns what works
  // for visitors apart from what works for staff.
  const audience: Audience = staffRoutesOn ? "staff" : "visitor"
  // Visiting or working here (src/lib/audience.ts), the same choice in words
  // people use. Asked once per hospital, on a hospital with an inside map.
  const role: HospitalRole = staffRoutesOn ? "working" : "visiting"
  const roleAsked = staffChoice[activeVenueId] !== null || !!editingOfficial
  const handleChangeRole = useCallback((r: HospitalRole) => handleChangeStaffRoutes(r === "working"), [handleChangeStaffRoutes])
  const roleControl = useMemo(
    () => (venue.category === "hospital" && venue.waypoints.length > 0 ? { value: role, asked: roleAsked, onChange: handleChangeRole } : null),
    [venue.category, venue.waypoints.length, role, roleAsked, handleChangeRole]
  )
  // Nothing is searched for, and no route started, until the choice is made.
  const roleGate = !!roleControl && !roleControl.asked
  useEffect(() => {
    roleGateRef.current = roleGate
  }, [roleGate])
  const staffRoutesControl = useMemo(
    () => (hasStaffWays ? { on: staffRoutesOn, onChange: handleChangeStaffRoutes } : null),
    [hasStaffWays, staffRoutesOn, handleChangeStaffRoutes]
  )

  // Where a route starts (src/lib/route-start.ts): the place the walker chose,
  // else their live position, else — location off, or no fix yet — the main
  // entrance, labelled as such, so a route never starts from a point the
  // walker cannot see. Every route build below reads this one answer.
  const resolveStart = useCallback(
    (origin: Waypoint | null) =>
      resolveRouteStart({
        origin,
        position: navState.currentPosition,
        location: gpsStatus,
        currentFloor: navState.currentFloor,
        waypoints: allWaypoints,
        venueCenter: venue.center,
        venueName: venue.name,
        openingFloor: openingFloor(venue),
        positionAccuracy: navState.positionAccuracy,
        // Only a door of the hospital on screen.
        arrivedBy: arrivedBy && allWaypoints.some((w) => w.id === arrivedBy.id) ? arrivedBy : null,
      }),
    [navState.currentPosition, navState.currentFloor, navState.positionAccuracy, gpsStatus, allWaypoints, venue, arrivedBy]
  )
  const start = useMemo(() => resolveStart(navState.origin), [resolveStart, navState.origin])
  // What this person is offered to search and tap: visitors are not shown
  // staff-only places (src/lib/audience.ts). Routes still use every place.
  // Who a place is for: the hospital's word first, then what Map learning
  // confirmed, then its name (src/lib/audience.ts).
  const audienceWaypoints = useMemo(() => {
    const confirmed = learnedHere?.staffOnly ?? {}
    return allWaypoints.map((w) => (w.staffOnly === undefined && confirmed[w.id] !== undefined ? { ...w, staffOnly: confirmed[w.id] } : w))
  }, [allWaypoints, learnedHere])
  const shownWaypoints = useMemo(() => placesFor(role, audienceWaypoints), [role, audienceWaypoints])
  useEffect(() => {
    allWaypointsRef.current = allWaypoints
  }, [allWaypoints])
  // "Where are you now?": places around where the walker roughly is (their
  // rough fix on site, else the guessed start) to tap when the start is a guess.
  const nearStarts = useMemo(() => {
    if (!start.uncertain) return []
    const here = navState.currentPosition && distanceMeters(navState.currentPosition, venue.center) < 400 ? navState.currentPosition : start.coordinates
    return nearbyStarts(here, start.floor, shownWaypoints)
  }, [start, navState.currentPosition, venue.center, shownWaypoints])
  const availableFloors = useMemo(() => getAvailableFloors(allFloorPlans, allWaypoints), [allFloorPlans, allWaypoints])
  // Which building you are in decides which floors the rail offers first.
  const buildings = useMemo(() => venueBuildings(allWaypoints), [allWaypoints])
  const currentBuilding = useMemo(
    () => buildingAt(navState.currentPosition, navState.currentFloor, allWaypoints, buildings),
    [navState.currentPosition, navState.currentFloor, allWaypoints, buildings]
  )
  const assetsOnCurrentFloor = useMemo(
    () => allAssets.some((a) => a.floor === navState.currentFloor),
    [allAssets, navState.currentFloor]
  )

  // Location from the browser, or in the apps from the phone's own location
  // service, so the prompt names Findway (src/lib/watch-location.ts).
  useEffect(
    () =>
      watchLocation(
        (fix) => {
          const firstFix = !gpsActiveRef.current
          gpsActiveRef.current = true
          setGpsStatus("active")
          const now = Date.now()
          lastFixRef.current = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, at: now }
          if (fix.accuracy <= GOOD_FIX_M) {
            lastGoodFixRef.current = lastFixRef.current
            // Outside again: whichever door they used is behind them.
            if (arrivedByRef.current) {
              arrivedByRef.current = null
              setArrivedBy(null)
            }
          } else if (fix.accuracy > INDOOR_TRUST_M) {
            // GPS has gone rough: inside. The last good fix says which door.
            const door = arrivalEntrance(lastGoodFixRef.current, lastFixRef.current, allWaypointsRef.current, now)
            if (door && arrivedByRef.current?.id !== door.id) {
              arrivedByRef.current = door
              setArrivedBy(door)
              // Steps are counted from the door, not from the rough fix. Its
              // accuracy stays above INDOOR_TRUST_M: still a guess to confirm.
              setAnchor({ position: door.coordinates, accuracy: INDOOR_TRUST_M + 5, source: "entrance" })
            }
          }
          // Feed GPS in as an anchor; indoors it's ignored in favour of
          // dead-reckoning, outdoors it (re-)anchors the estimate.
          setAnchor({ position: { lat: fix.lat, lng: fix.lng }, accuracy: fix.accuracy, source: "gps" })
          // Centre the map on the user the first time we get a real fix, so it works anywhere
          if (firstFix) mapHandleRef.current?.flyTo([fix.lat, fix.lng], 18)
        },
        () => {
          // Don't downgrade to denied once we have a live fix
          if (!gpsActiveRef.current) setGpsStatus("denied")
        }
      ),
    [setAnchor]
  )

  // Mirror the fused (dead-reckoned) estimate into navigation state, so the rest
  // of the app — the map dot, off-route checks, step advance — reads one position.
  useEffect(() => {
    if (!fusedPosition) return
    // The fused estimate comes from sensor callbacks in usePedestrianPosition;
    // navState is the single position the rest of the app reads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNavState((s) =>
      s.currentPosition?.lat === fusedPosition.lat &&
      s.currentPosition?.lng === fusedPosition.lng &&
      s.positionAccuracy === fusedAccuracy
        ? s
        : { ...s, currentPosition: fusedPosition, positionAccuracy: fusedAccuracy }
    )
  }, [fusedPosition, fusedAccuracy])

  // Keeps Findway's banner off the screen during a walk.
  useEffect(() => {
    setGuiding(navState.isNavigating)
    return () => setGuiding(false)
  }, [navState.isNavigating])

  // Passively record the path walked while navigating and post it to the shared
  // backend as a corridor 'trail' — the map learning from being used. Purely a
  // byproduct: it never changes what the navigator sees, and with no database
  // configured the signal is simply dropped (see /api/signals).
  useTrailRecorder({
    active: navState.isNavigating,
    venueId: activeVenueId,
    position: navState.currentPosition,
    floor: navState.currentFloor,
    audience,
  })

  const activateDemoLocation = useCallback(() => {
    setGpsStatus("active")
    setAnchor({ position: venue.center, accuracy: 0, source: "demo" })
    mapHandleRef.current?.flyTo([venue.center.lat, venue.center.lng], venue.defaultZoom)
  }, [venue, setAnchor])

  // Fetch a real street/footpath route for outdoor destinations and fold it in,
  // replacing the placeholder offline route. Aborts any earlier in-flight fetch.
  const refreshOutdoorRoute = useCallback(
    async (from: Coordinates, waypoint: Waypoint, mode: TravelMode) => {
      dirAbortRef.current?.abort()
      const ac = new AbortController()
      dirAbortRef.current = ac
      setRouteLoading(true)
      const real = await fetchOutdoorRoute(from, waypoint, mode, ac.signal)
      if (ac.signal.aborted) return
      setRouteLoading(false)
      if (real) {
        setNavState((s) => (s.destination?.id === waypoint.id ? { ...s, route: real } : s))
      }
    },
    []
  )

  // A far-off GPS fix plus an *indoor* destination triggers the LeftPanel's
  // "you're away from the venue" card; the user can dismiss it per-destination.
  const [farRouteOverride, setFarRouteOverride] = useState(false)
  const farFromVenue = useMemo(() => {
    const dest = navState.destination
    if (!dest || farRouteOverride || isOutdoorDestination(dest)) return null
    // A chosen starting point means the user is deliberately planning from that
    // point, not their live location — the "you're far away" prompt doesn't apply.
    if (navState.origin) return null
    // Accuracy 0 means the demo/QR anchor — the user is (virtually) on site.
    if (!navState.currentPosition || navState.positionAccuracy === 0) return null
    const d = distanceMeters(navState.currentPosition, venue.center)
    return d > FAR_FROM_VENUE_M ? { distanceM: d } : null
  }, [navState.destination, navState.origin, navState.currentPosition, navState.positionAccuracy, venue.center, farRouteOverride])

  // "Continue to Kangaroo Ward" (src/lib/trip-memory.ts): a place picked from
  // far away is remembered on this device, so that after Apple or Google Maps
  // has brought the visitor to the hospital, Findway offers it straight away.
  const [savedTrip, setSavedTrip] = useState<SavedTrip | null>(null)
  useEffect(() => {
    // Read once on opening: device storage is outside React.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSavedTrip(readTrip())
  }, [])
  const farDest = farFromVenue ? navState.destination : null
  useEffect(() => {
    if (!farDest || venue.illustrative) return
    saveTrip({ venueId: activeVenueId, venueName: venue.name, placeId: farDest.id, placeName: farDest.name })
  }, [farDest, activeVenueId, venue.name, venue.illustrative])

  // Put a venue on screen: its own data plus whatever this device has mapped
  // inside it. `floor` overrides the opening floor (a poster's anchor).
  const applyVenue = useCallback((v: Venue, opts?: { floor?: number }) => {
    baseVenueRef.current = v
    // The hospital's Official edits as last seen, until the fresh ones arrive.
    setVenue(applyOfficialEdits(v, cachedEdits(v.id)))
    setEditingPlace(null)
    setMovingPlace(null)
    saveActiveVenueId(v.id)
    setCustomWaypoints(loadVenueWaypoints(v.id))
    setSurveyTrails(loadVenueTrails(v.id))
    setCustomFloorPlans(loadVenueFloorPlans(v.id))
    setCustomAssets(loadVenueAssets(v.id))
    setNavState((s) => ({ ...s, currentFloor: opts?.floor ?? openingFloor(v) }))
  }, [])

  // An Official hospital's edits, fresh from the server, and whether the
  // signed-in person may make them. A hospital that is not (or no longer)
  // Official shows its map as shipped.
  const officialOrg = officialListing?.org ?? null
  const officialLoaded = officialState.loaded
  useEffect(() => {
    let live = true
    const venueId = activeVenueId
    // Every hospital's edits: an Official one's own, any other's only what
    // was approved from visitors' photos of its wall map (the server decides).
    void loadEdits(venueId).then((e) => {
      if (!live) return
      // Offline: what this device last saw.
      showOfficialEdits(e ?? cachedEdits(venueId))
      setOfficialReadyFor(venueId)
    })
    if (officialOrg) {
      void editAccess(venueId).then((a) => {
        if (live) setMapEditor(a ? { venueId, orgName: a.orgName } : null)
      })
    } else {
      Promise.resolve().then(() => {
        if (live) setMapEditor(null)
      })
    }
    return () => {
      live = false
    }
  }, [activeVenueId, officialOrg, officialLoaded, showOfficialEdits])

  const refreshOfficialEdits = useCallback(async () => {
    const e = await loadEdits(activeVenueId, true)
    if (e) showOfficialEdits(e)
  }, [activeVenueId, showOfficialEdits])

  // Switching place clears the current route and re-centres on the new venue, so
  // navigation state never leaks across venues.
  const goToVenue = useCallback((v: Venue, opts?: { floor?: number }) => {
    track("hospital_open")
    autoVenueRef.current = false
    saveVenueChoice("user")
    applyVenue(v, opts)
    setOverlay("none")
    setExploring(false)
    setExploreSelected(null)
    if (v.visibility === "public") {
      const where = placeLine({ city: v.city, subtitle: v.subtitle })
      addRecent({ venueId: v.id, venueName: v.name, name: v.name, ...(where ? { subtitle: where } : {}) })
    }
    setFarRouteOverride(false)
    setNavState((s) => ({ ...s, origin: null, destination: null, route: null, currentStepIndex: 0, isNavigating: false }))
    mapHandleRef.current?.flyTo([v.center.lat, v.center.lng], v.defaultZoom)
  }, [applyVenue])

  // Open a venue by id: one from this device's list (created here, or from the
  // server), or a seed venue whose module is fetched on first use. `silent`
  // (start-up) leaves the overlay and navigation state alone. Resolves to the
  // venue, or null when nothing by that id exists here yet.
  const switchToVenueId = useCallback(
    async (requested: string, opts?: { silent?: boolean; floor?: number }): Promise<Venue | null> => {
      const seq = ++switchSeqRef.current
      // A directory hospital one of Findway's maps has since taken over (a
      // saved hospital, a recent): that map, at the building when it is one.
      const moved = movedDirectoryVenue(requested)
      const id = moved?.venue ?? requested
      if (moved?.place && !pendingLinkRef.current) pendingLinkRef.current = { venueId: id, destinationId: moved.place }
      let target: Venue | null = userVenuesRef.current.find((v) => v.id === id) ?? null
      if (!target) {
        venueLoadingRef.current = id
        try {
          target = await loadVenue(id)
        } catch {
          target = null
          const tr = trRef.current
          toast.error(tr("Couldn’t load that hospital’s map"), tr("Check your connection and try again."))
        } finally {
          if (venueLoadingRef.current === id) venueLoadingRef.current = null
        }
      }
      if (seq !== switchSeqRef.current) return null
      if (target) {
        if (opts?.silent) applyVenue(target, opts)
        else goToVenue(target, opts)
      }
      return target
    },
    [applyVenue, goToVenue]
  )

  // On first load, fold any pre-multi-venue data into the default venue, restore
  // the user's saved venues and which one they last had open, and load the
  // points/trails/plans mapped inside it. Switching venues afterwards goes
  // through switchToVenueId, so this stays a one-time hydration on mount.
  useEffect(() => {
    migrateLegacyData(DEFAULT_VENUE.id)
    try {
      // localStorage only exists in the browser, so this cannot be a lazy
      // initial state without a server/client hydration mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (SHOW_3D_SWITCH && window.localStorage.getItem(MAP_VIEW_KEY) === "3d") setMapView("3d")
      const savedStyle = window.localStorage.getItem(MAP_STYLE_KEY)
      // "satellite" is a legacy value from before it was removed — fall back to dark.
      if (savedStyle === "dark" || savedStyle === "satellite") setMapStyle("dark")
      if (window.localStorage.getItem(ALWAYS_STEPFREE_KEY) === "false") setAlwaysStepFree(false)
    } catch {}
    const restored = loadUserVenues()
    userVenuesRef.current = restored
    setUserVenues(restored)
    setHiddenPlaces(loadHiddenPlaces())

    // A shared link or a scanned poster opens the app at a place: ?venue=&to=
    // plus, for a poster, the position it is posted at. The venue in the link
    // wins over the one last open; anything the link names that this device
    // does not know yet is left pending for the server's venue list.
    let link: WayfinderLink | null = null
    try {
      link = linkFromSearchParams(new URLSearchParams(window.location.search))
    } catch {}
    // A link to a directory hospital a map has since taken over opens the map.
    const linkMoved = movedDirectoryVenue(link?.venueId)
    if (link && linkMoved) link = { ...link, venueId: linkMoved.venue, destinationId: link.destinationId ?? linkMoved.place }
    if (link && (link.destinationId || link.venueId)) {
      pendingLinkRef.current = link
      setExploring(false)
    }
    const floor = link?.anchor?.floor

    // The default venue's own data goes on screen synchronously so the map is
    // right on first paint; any other venue is fetched, and the default stays
    // up until it lands.
    // Read before applyVenue below records the default as the open venue.
    const lastOpen = loadActiveVenueId()
    const saved = movedDirectoryVenue(lastOpen)?.venue ?? lastOpen
    applyVenue(DEFAULT_VENUE, { floor })
    // Inside the apps, ask the website now which built-in maps it has improved.
    prefetchLiveMaps()
    const wanted = link?.venueId ?? saved ?? DEFAULT_VENUE.id
    if (wanted !== DEFAULT_VENUE.id) void switchToVenueId(wanted, { silent: true, floor })
    else if (IS_APP_SHELL) {
      // The default hospital is on screen from the app's copy; if the website
      // has a newer map of it, that replaces it in place, on the same floor,
      // unless the person has moved on to another hospital by then.
      const seq = switchSeqRef.current
      void loadVenue(DEFAULT_VENUE.id).then(
        (v) => {
          if (!v || v === DEFAULT_VENUE || seq !== switchSeqRef.current || baseVenueRef.current.id !== v.id) return
          baseVenueRef.current = v
          setVenue(applyOfficialEdits(v, cachedEdits(v.id)))
        },
        () => {},
      )
    }

    // Which country's hospitals to show. A visitor outside the home country
    // who has not picked a place (nothing saved, or only what the app chose
    // last time) and has no link should not open on a London hospital: the
    // effect below opens one of their own country's instead, and the first
    // GPS fix narrows that to the nearest.
    const detected = detectCountry()
    countryRef.current = detected
    setCountry(detected)
    if (!link?.venueId && (!saved || loadVenueChoice() === "app") && detected !== HOME_COUNTRY) autoVenueRef.current = true

    // A poster's position fix: the walker is standing where the code is.
    if (link?.anchor) {
      const { lat, lng } = link.anchor
      setGpsStatus("active")
      setAnchor({ position: { lat, lng }, accuracy: 1, source: "qr" })
    }
    hydratedRef.current = true
    // setAnchor and the venue functions are stable; this is a one-time read of
    // storage and the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Open the visitor's own country's hospital when the app chose the venue
  // for them (see autoVenueRef): the nearest to their position once there is
  // a fix, and until then — or without one — a mapped hospital in the country
  // if there is one, else the first in its directory. Runs again when the fix
  // arrives or the directory lands, and stops once they pick a place.
  const gpsFix = gpsStatus === "active" && navState.positionAccuracy > 0 ? navState.currentPosition : null
  useEffect(() => {
    if (!autoVenueRef.current || exploring) return
    // With a fix, outside the home country, one small query names the
    // nearest hospital — no need to download the country's whole list first
    // (the US list is over a megabyte). The list is the fallback.
    if (gpsFix && country !== HOME_COUNTRY && nearestAskedRef.current !== country) {
      nearestAskedRef.current = country
      const params = new URLSearchParams({ country, lat: gpsFix.lat.toFixed(5), lng: gpsFix.lng.toFixed(5), limit: "1" })
      let cancelled = false
      void fetch(apiUrl(`/api/world/nearest?${params}`))
        .then((res) => (res.ok ? (res.json() as Promise<{ hospitals: WorldHospitalRow[] }>) : null))
        .then((data) => {
          const row = data?.hospitals?.[0]
          if (cancelled || !row || !autoVenueRef.current) return
          autoVenueRef.current = false
          const id = worldVenueId(country, row.id)
          if (id === activeVenueId) return
          void switchToVenueId(id, { silent: true }).then((v) => {
            if (!v) return
            saveVenueChoice("app")
            const tr = trRef.current
            toast.info(tr("Showing {name}", { name: v.name }), tr("The nearest hospital to you in {country}.", { country: countryName(country) }))
          })
        })
        .catch(() => {
          // The list below takes over once it is in.
        })
      return () => {
        cancelled = true
      }
    }
    // Not before the country's directory is in: with only the bundled
    // summaries to choose from, a visitor in Ohio was sent to the one
    // "mapped" US entry known at that moment, a demonstration building in
    // Wisconsin. Hospitals only, for the same reason.
    if (!catalogReady) return
    const local = catalog.filter((v) => v.visibility === "public" && v.country === country && v.category === "hospital")
    if (local.length === 0) return
    let pick: VenueSummary | undefined
    if (gpsFix) {
      let best = Infinity
      for (const v of local) {
        const d = distanceMeters(gpsFix, v.center)
        if (d < best) {
          best = d
          pick = v
        }
      }
      // A fix in hand means the choice is final, however it turned out.
      autoVenueRef.current = false
    } else {
      pick = local.find((v) => v.mapped) ?? local[0]
    }
    if (!pick || pick.id === activeVenueId) return
    const withFix = !!gpsFix
    void switchToVenueId(pick.id, { silent: true }).then((v) => {
      if (!v) return
      saveVenueChoice("app")
      const tr = trRef.current
      if (withFix) toast.info(tr("Showing {name}", { name: v.name }), tr("The nearest hospital to you in {country}.", { country: countryName(country) }))
    })
    // activeVenueId is read, not reacted to: a venue switch must not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, catalogReady, country, gpsFix, switchToVenueId, exploring])

  // Selecting a destination shows a route *preview* (overview + travel mode +
  // ETA) — the user taps Start to begin turn-by-turn, rather than jumping
  // straight into navigation.
  const handleDestinationSelect = useCallback(
    // `preferenceOverride` lets a shared link that asks for the step-free route
    // get it without changing the walker's own default.
    (waypoint: Waypoint, preferenceOverride?: RoutePreference) => {
      track("route_planned")
      setOverlay("none")
      setExploring(false)
      setFarRouteOverride(false)
      if (!waypoint.id.startsWith("geo-") && venue.visibility === "public") {
        addRecent({ venueId: venue.id, venueName: venue.name, waypointId: waypoint.id, name: waypoint.name, subtitle: floorLabel(waypoint.floor, venue.floorNaming) })
      }
      // From the resolved start: the chosen place, the live position, or the
      // entrance standing in for it.
      const position = start.coordinates
      const fromFloor = start.floor
      // Working here: the quickest way, stairs included; visiting: step-free
      // unless they turned that off (buggies and wheelchairs).
      const pref: RoutePreference = preferenceOverride ?? (alwaysStepFree && !staffRoutesOn ? "stepfree" : "fastest")
      setRoutePreference(pref)
      // Offline route renders instantly; outdoor destinations then upgrade to
      // real street geometry once Directions responds.
      const route = buildRoute(position, fromFloor, waypoint, allWaypoints, navState.travelMode, allTrails, pref, venue.floorNaming, routeAccess)
      setNavState((s) => ({
        ...s,
        destination: waypoint,
        route,
        currentStepIndex: 0,
        isNavigating: false,
      }))
      // A journey out of the building is only worth a street route from where
      // the walker really is; from the entrance standing in for an unknown
      // position it would be a route of no length (the card says so instead).
      if (shouldRouteOutdoors(position, fromFloor, waypoint, allTrails) && (!isOutdoorDestination(waypoint) || startIsReal(start, navState.positionAccuracy))) {
        void refreshOutdoorRoute(position, waypoint, navState.travelMode)
      }
    },
    [venue, start, navState.travelMode, navState.positionAccuracy, allWaypoints, allTrails, routeAccess, refreshOutdoorRoute, alwaysStepFree, staffRoutesOn]
  )

  // The user picked a specific place to start from (instead of their live
  // position). Rebuild the previewed route from there — including its floor, so
  // a cross-floor journey between two mapped points routes correctly.
  const handleOriginSelect = useCallback(
    (origin: Waypoint) => {
      setOverlay("none")
      setFarRouteOverride(false)
      const dest = navState.destination
      if (!dest) {
        setNavState((s) => ({ ...s, origin }))
        return
      }
      const route = buildRoute(origin.coordinates, origin.floor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
      setNavState((s) => ({ ...s, origin, route, currentStepIndex: 0 }))
      if (shouldRouteOutdoors(origin.coordinates, origin.floor, dest, allTrails)) {
        void refreshOutdoorRoute(origin.coordinates, dest, navState.travelMode)
      }
    },
    [venue, navState.destination, navState.travelMode, allWaypoints, allTrails, routeAccess, refreshOutdoorRoute, routePreference]
  )

  // "I'm here": a place tapped in "Where are you now?" (or read off a sign).
  // It becomes the start, and steps are counted on from it.
  const handlePickStart = useCallback(
    (w: Waypoint) => {
      setAnchor({ position: w.coordinates, accuracy: 5, source: "picked" })
      setNavState((s) => ({ ...s, currentFloor: w.floor }))
      handleOriginSelect(w)
    },
    [setAnchor, handleOriginSelect]
  )

  // A photo of the nearest sign: its place names, read on the server, matched
  // to this hospital's map (src/lib/sign-reader-client.ts).
  const handleSignPhoto = useCallback(
    async (file: File) => {
      const tr = trRef.current
      setReadingSign(true)
      toast.info(tr("Reading the sign…"))
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(String(r.result))
          r.onerror = () => reject(r.error)
          r.readAsDataURL(file)
        })
        const result = await readSignPhoto(dataUrl, venue.name, allWaypoints)
        if (result.ok) {
          handlePickStart(result.place)
          toast.success(tr("You're at {place}", { place: result.place.name }))
        } else if (result.error === "not_on_map") {
          toast.warning(tr("“{text}” isn't on this map yet", { text: result.read ?? "" }), tr("Tap the place nearest to you instead."))
        } else if (result.error === "unreadable") {
          toast.warning(tr("Couldn't read the sign"), tr("Try again closer, or tap the place nearest to you."))
        } else {
          toast.warning(tr("Couldn't read the sign just now"), tr("Tap the place nearest to you instead."))
        }
      } catch {
        toast.warning(tr("Couldn't read the sign just now"), tr("Tap the place nearest to you instead."))
      } finally {
        setReadingSign(false)
      }
    },
    [venue.name, allWaypoints, handlePickStart]
  )

  // Back to the default: the walker's live position again, or the entrance
  // standing in for it while there is none.
  const handleResetOrigin = useCallback(() => {
    setOverlay("none")
    const dest = navState.destination
    const from = resolveStart(null)
    if (!dest) {
      setNavState((s) => ({ ...s, origin: null }))
      return
    }
    const route = buildRoute(from.coordinates, from.floor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
    setNavState((s) => ({ ...s, origin: null, route, currentStepIndex: 0 }))
    if (shouldRouteOutdoors(from.coordinates, from.floor, dest, allTrails) && (!isOutdoorDestination(dest) || startIsReal(from, navState.positionAccuracy))) {
      void refreshOutdoorRoute(from.coordinates, dest, navState.travelMode)
    }
  }, [venue, navState.destination, navState.travelMode, navState.positionAccuracy, resolveStart, allWaypoints, allTrails, routeAccess, refreshOutdoorRoute, routePreference])

  // Swap the ends: the destination becomes the start and the start the
  // destination. Only when the start is a place (chosen, or the entrance
  // standing in) — a live position cannot be walked to.
  const handleSwapEnds = useCallback(() => {
    const dest = navState.destination
    const from = start.waypoint
    if (!dest || !from) return
    setFarRouteOverride(false)
    const route = buildRoute(dest.coordinates, dest.floor, from, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
    setNavState((s) => ({ ...s, origin: dest, destination: from, route, currentStepIndex: 0, isNavigating: false }))
    if (shouldRouteOutdoors(dest.coordinates, dest.floor, from, allTrails)) {
      void refreshOutdoorRoute(dest.coordinates, from, navState.travelMode)
    }
  }, [venue, navState.destination, navState.travelMode, start.waypoint, allWaypoints, allTrails, routeAccess, refreshOutdoorRoute, routePreference])

  const handleTravelModeChange = useCallback(
    (mode: TravelMode) => {
      setNavState((s) => ({ ...s, travelMode: mode }))
      const dest = navState.destination
      if (!dest) return
      const from = start.coordinates
      const fromFloor = start.floor
      if (shouldRouteOutdoors(from, fromFloor, dest, allTrails)) {
        if (!isOutdoorDestination(dest) || startIsReal(start, navState.positionAccuracy)) void refreshOutdoorRoute(from, dest, mode)
      } else {
        const route = buildRoute(from, fromFloor, dest, allWaypoints, mode, allTrails, routePreference, venue.floorNaming, routeAccess)
        setNavState((s) => ({ ...s, route }))
      }
    },
    [venue, navState.destination, navState.positionAccuracy, start, allWaypoints, allTrails, routeAccess, refreshOutdoorRoute, routePreference]
  )

  // Accessibility-first routing (2b): switch between the fastest and
  // step-free floor-change strategy for the destination already picked, and
  // re-run the (indoor) route build immediately so the step list/ETA follow.
  const handleChangeRoutePreference = useCallback(
    (pref: RoutePreference) => {
      setRoutePreference(pref)
      const dest = navState.destination
      if (!dest) return
      const route = buildRoute(start.coordinates, start.floor, dest, allWaypoints, navState.travelMode, allTrails, pref, venue.floorNaming, routeAccess)
      setNavState((s) => ({ ...s, route }))
    },
    [venue, navState.destination, start, navState.travelMode, allWaypoints, allTrails, routeAccess]
  )

  // Moving through the steps by hand (Back, Next, or a pick from the list).
  // Indoors the position often cannot tell which step the walker is on, and
  // they should never be stuck on the first; the steps still move on by
  // themselves when it can.
  const handleStepChange = useCallback((index: number) => {
    setNavState((s) => {
      if (!s.route) return s
      const i = Math.max(0, Math.min(index, s.route.steps.length - 1))
      return i === s.currentStepIndex ? s : { ...s, currentStepIndex: i }
    })
  }, [])

  const handleStartNavigation = useCallback(() => {
    track("route_start")
    // Counted for this hospital's quick buttons: the place and Visiting /
    // Working here, once a day on this phone, nothing about who.
    const dest = navState.destination
    if (dest && !isOutdoorDestination(dest) && venue.category === "hospital") recordPick(activeVenueId, dest.id, audience)
    clearTrip()
    setSavedTrip(null)
    enableSensors()
    setNavState((s) => (s.route ? { ...s, isNavigating: true } : s))
  }, [enableSensors, navState.destination, venue.category, activeVenueId, audience])

  // Advance through the route as the user moves. A step is "done" once they are
  // within a few metres of its target waypoint (or, for a lift step, once they
  // reach the destination floor), which lets the guidance progress all the way
  // to "You have arrived" instead of staying frozen on the first instruction.
  const ARRIVE_RADIUS_M = 12
  useEffect(() => {
    if (!navState.currentPosition) return
    // Step progress is a reaction to the walker moving (a sensor event), and
    // the updater bails out with the same object when nothing advanced.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNavState((s) => {
      if (!s.isNavigating || !s.route || !s.currentPosition) return s
      const steps = s.route.steps
      let idx = s.currentStepIndex
      while (idx < steps.length - 1) {
        const step = steps[idx]
        let reached: boolean
        if (step.floorChange) {
          reached = s.currentFloor === step.floorChange.to
        } else {
          const target = step.waypoint?.coordinates ?? s.destination?.coordinates
          reached = !!target && distanceMeters(s.currentPosition, target) <= ARRIVE_RADIUS_M
        }
        if (!reached) break
        idx++
      }
      return idx === s.currentStepIndex ? s : { ...s, currentStepIndex: idx }
    })
  }, [navState.currentPosition, navState.currentFloor])

  // Live re-routing: while navigating, if the walker drifts too far from the
  // drawn path, rebuild the route from where they actually are instead of
  // leaving them on a stale line. Indoor journeys recompute instantly via
  // buildRoute; outdoor ones re-fetch real street geometry. The arrival logic
  // above keeps advancing steps; this only fires on a genuine off-route gap.
  // The last place the walker was on the route: where they left it, if they do.
  const lastOnRouteRef = useRef<Coordinates | null>(null)
  useEffect(() => {
    lastOnRouteRef.current = null
  }, [navState.route])
  useEffect(() => {
    if (!navState.isNavigating || !navState.route || !navState.currentPosition) return
    if (distanceToPath(navState.currentPosition, navState.route.geometry) <= ON_ROUTE_M) lastOnRouteRef.current = navState.currentPosition
  }, [navState.isNavigating, navState.route, navState.currentPosition])

  useEffect(() => {
    if (!navState.isNavigating || !navState.route || !navState.destination || !navState.currentPosition) return
    // An outdoor recompute is already in flight — let it settle before judging.
    if (routeLoading) return

    const here = navState.currentPosition
    const dest = navState.destination
    const offBy = distanceToPath(here, navState.route.geometry)
    if (offBy <= OFF_ROUTE_TRIGGER_M + (navState.positionAccuracy || 0)) return

    // Evidence for the map: where an indoor route was left, and which way it
    // was going. Nothing near the destination is sent (nav-signals.ts).
    if (!navState.route.outdoor) {
      const signal = offRouteSignal({ geometry: navState.route.geometry, destination: dest.coordinates, at: here, leftAt: lastOnRouteRef.current, audience })
      if (signal) postSignal(activeVenueId, "off_route", navState.currentFloor, signal)
    }

    if (shouldRouteOutdoors(here, navState.currentFloor, dest, allTrails)) {
      // Off-route recovery reacts to position updates from the sensors.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNavState((s) => (s.isNavigating && s.destination?.id === dest.id ? { ...s, currentStepIndex: 0 } : s))
      void refreshOutdoorRoute(here, dest, navState.travelMode)
    } else {
      const rebuilt = buildRoute(here, navState.currentFloor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
      setNavState((s) => (s.isNavigating && s.destination?.id === dest.id ? { ...s, route: rebuilt, currentStepIndex: 0 } : s))
    }
  }, [
    navState.currentPosition, navState.isNavigating, navState.route, navState.destination,
    navState.currentFloor, navState.travelMode, navState.positionAccuracy,
    routeLoading, allWaypoints, allTrails, refreshOutdoorRoute, routePreference, venue.floorNaming, routeAccess,
    audience, activeVenueId,
  ])

  // "Can't go this way": the way ahead is avoided on this device at once and
  // the route rebuilt round it, and the map is told why. The spot is a small
  // square on the route a few metres ahead, so it never covers where the
  // person is standing.
  const handleBlocked = useCallback((reason: BlockReason) => {
    const route = navState.route
    const dest = navState.destination
    if (!navState.isNavigating || !route || !dest || route.outdoor) return
    const here = navState.currentPosition ?? route.geometry[0]
    const ahead = pointAlong(route.geometry, here, AHEAD_M)
    const signal = offRouteSignal({ geometry: route.geometry, destination: dest.coordinates, at: here, audience, reason, reported: true })
    if (signal) postSignal(activeVenueId, "off_route", navState.currentFloor, signal)
    const tr = trRef.current
    if (!ahead) {
      toast.info(tr("Thanks for telling us"), tr("There’s no other mapped way from here — ask a member of staff nearby."))
      return
    }
    const half = 4
    const dLat = half / 111320
    const dLng = half / (111320 * Math.cos((ahead.lat * Math.PI) / 180))
    const block: RestrictedArea = {
      id: `local-${venue.id}-${Date.now()}`,
      floor: navState.currentFloor,
      polygon: [
        { lat: ahead.lat - dLat, lng: ahead.lng - dLng },
        { lat: ahead.lat - dLat, lng: ahead.lng + dLng },
        { lat: ahead.lat + dLat, lng: ahead.lng + dLng },
        { lat: ahead.lat + dLat, lng: ahead.lng - dLng },
      ],
      kind: "closed",
      label: "where you couldn’t get through",
      until: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      source: "learned",
    }
    const access = { ...routeAccess, areas: [...(routeAccess.areas ?? []), block] }
    setLocalBlocks((b) => [...b, block])
    const rebuilt = buildRoute(here, navState.currentFloor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, access)
    setNavState((s) => (s.isNavigating && s.destination?.id === dest.id ? { ...s, route: rebuilt, currentStepIndex: 0 } : s))
    if (rebuilt.restricted === "no-public-path" || rebuilt.approximate) toast.info(tr("Thanks for telling us"), tr("There’s no other mapped way from here — ask a member of staff nearby."))
    else toast.success(tr("Found another way"), tr("Thanks — this helps the map for the next person."))
  }, [navState.isNavigating, navState.route, navState.destination, navState.currentPosition, navState.currentFloor, navState.travelMode, audience, activeVenueId, venue.id, venue.floorNaming, routeAccess, allWaypoints, allTrails, routePreference])

  const handleStopNavigation = useCallback(() => {
    // Cleared on purpose: not a trip to offer again.
    clearTrip()
    setSavedTrip(null)
    dirAbortRef.current?.abort()
    setRouteLoading(false)
    setNavState((s) => ({
      ...s,
      origin: null,
      destination: null,
      route: null,
      currentStepIndex: 0,
      isNavigating: false,
    }))
  }, [])

  // From the far-from-venue card: move the demo anchor onto the venue and
  // rebuild the route from its main entrance, as a chosen start the From row
  // names, so the preview shows the indoor journey the user actually asked
  // about rather than the trek to reach the building.
  const handlePreviewFromVenue = useCallback(() => {
    const dest = navState.destination
    activateDemoLocation()
    if (!dest) return
    const door = mainEntrance(allWaypoints, openingFloor(venue))
    const from = door?.coordinates ?? venue.center
    const fromFloor = door?.floor ?? navState.currentFloor
    const route = buildRoute(from, fromFloor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
    setNavState((s) => ({ ...s, origin: door, route, currentStepIndex: 0 }))
  }, [venue, navState.destination, navState.currentFloor, navState.travelMode, allWaypoints, allTrails, routeAccess, routePreference, activateDemoLocation])

  // A destination picked before the walker's position was known routes from
  // the entrance standing in; when the position arrives (or goes), or the
  // start is otherwise another place, the preview follows it. Guidance under
  // way re-routes on its own terms (the off-route check below), and an
  // outdoor route is street geometry that a rebuild would throw away.
  const startKey = `${start.kind}:${start.coordinates.lat.toFixed(4)},${start.coordinates.lng.toFixed(4)}:${start.floor}`
  const previewBuiltFor = useRef("")
  useEffect(() => {
    const dest = navState.destination
    if (!dest || navState.isNavigating || navState.route?.outdoor || routeLoading) return
    const key = `${dest.id}|${startKey}|${startIsReal(start, navState.positionAccuracy)}`
    if (previewBuiltFor.current === key) return
    previewBuiltFor.current = key
    if (shouldRouteOutdoors(start.coordinates, start.floor, dest, allTrails)) {
      // The position arrived after a journey out of the building was picked:
      // now there is a real start to route the streets from. This, and the
      // rebuild below, react to the start moving (a sensor event or a pick).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (isOutdoorDestination(dest) && startIsReal(start, navState.positionAccuracy)) void refreshOutdoorRoute(start.coordinates, dest, navState.travelMode)
      return
    }
    const route = buildRoute(start.coordinates, start.floor, dest, allWaypoints, navState.travelMode, allTrails, routePreference, venue.floorNaming, routeAccess)
    setNavState((s) => (s.destination?.id === dest.id && !s.isNavigating ? { ...s, route, currentStepIndex: 0 } : s))
  }, [startKey, start, navState.destination, navState.isNavigating, navState.route?.outdoor, navState.travelMode, navState.positionAccuracy, routeLoading, allWaypoints, allTrails, routeAccess, routePreference, venue.floorNaming, refreshOutdoorRoute])

  // A scanned code is a Findway link (see share-link.ts): a URL from a
  // printed poster or a shared screen, or the older bare `floor:…:lat:…:lng:…`
  // anchor. Either can re-anchor the walker where the code is posted and pick
  // the destination it advertises. Anything else — a Wi-Fi code, a menu — is
  // said so, not silently ignored, and a malformed number never reaches the
  // position pipeline (the parser drops it).
  const handleQRDetected = useCallback((data: string) => {
    let link = parseWayfinderLink(data)
    const moved = movedDirectoryVenue(link?.venueId)
    if (link && moved) link = { ...link, venueId: moved.venue, destinationId: link.destinationId ?? moved.place }
    const tr = trRef.current
    if (!link) {
      toast.warning(tr("That isn’t a Findway code"), tr("Look for a Findway poster at an entrance or lift lobby."))
      return
    }
    track("qr_scan")
    if (link.anchor) {
      const { floor, lat, lng } = link.anchor
      setGpsStatus("active")
      setNavState((s) => ({ ...s, currentFloor: floor }))
      // An exact known fix — re-anchor dead-reckoning here and clear drift.
      setAnchor({ position: { lat, lng }, accuracy: 1, source: "qr" })
    }
    if (link.venueId && link.venueId !== activeVenueId) {
      // A poster from another mapped place: switch to it, then pick the
      // destination once its points are loaded.
      pendingLinkRef.current = link
      void switchToVenueId(link.venueId, { floor: link.anchor?.floor })
      return
    }
    if (link.destinationId) {
      const wp = allWaypoints.find((w) => w.id === link.destinationId)
      if (wp) handleDestinationSelect(wp, link.stepFree ? "stepfree" : undefined)
      else toast.warning(tr("That place isn’t on this map"), tr("The code points somewhere this map doesn’t have yet."))
    } else if (link.anchor) {
      toast.success(tr("Position updated"), tr("You’re now placed where this code is posted."))
    }
  }, [setAnchor, allWaypoints, activeVenueId, handleDestinationSelect, switchToVenueId])

  // Persist points added by surveying / AI sign-reading. For a server venue this
  // device owns, they go to the shared backend (and are shown from the returned
  // rows, not re-saved locally, so they don't double up against the venue's
  // server-loaded points). Otherwise — seed venues, someone else's venue, or
  // local mode — they stay on this device.
  const persistNewWaypoints = useCallback(
    async (newWaypoints: Waypoint[]) => {
      // A manager of this hospital's Official listing: published for everyone.
      if (editingOfficial) {
        const r = await publishPlaces(activeVenueId, newWaypoints)
        if (!r.ok) {
          toast.error("Not published", publishErrorText(r.error))
          // Kept on this device so the work is not lost.
          setCustomWaypoints((prev) => {
            const next = [...prev, ...newWaypoints]
            saveVenueWaypoints(activeVenueId, next)
            return next
          })
          return
        }
        if (r.rejected) toast.warning(`${r.rejected} place${r.rejected === 1 ? " wasn’t" : "s weren’t"} published`, "Names with offensive words aren’t allowed on a public map.")
        await refreshOfficialEdits()
        return
      }
      // Owned by this device's token, or by the signed-in account (the server
      // reveals ownerId only to its owner).
      if (serverConfigured && (ownsVenue(activeVenueId) || !!venue.ownerId)) {
        const { ok, saved, rejected, refused } = await addServerWaypoints(activeVenueId, newWaypoints)
        // Refused by moderation: nothing was saved, so nothing is shown as if
        // it had been.
        if (refused) {
          toast.error(refusalTitle(refused), refusalBody(refused))
          return
        }
        if (ok && rejected > 0) {
          toast.warning(
            `${rejected} point${rejected === 1 ? " wasn’t" : "s weren’t"} saved`,
            "Names with offensive words aren’t allowed on shared places."
          )
        }
        setCustomWaypoints((prev) => [...prev, ...(ok && saved.length ? saved : ok ? [] : newWaypoints)])
        return
      }
      setCustomWaypoints((prev) => {
        const next = [...prev, ...newWaypoints]
        saveVenueWaypoints(activeVenueId, next)
        return next
      })
    },
    [activeVenueId, serverConfigured, venue.ownerId, editingOfficial, refreshOfficialEdits]
  )

  const handleSurveyComplete = useCallback(async (result: SurveyResult) => {
    setOverlay("none")
    const newWaypoints = [...result.markedWaypoints, ...result.aiWaypoints]
    if (newWaypoints.length > 0) {
      await persistNewWaypoints(newWaypoints)
    }
    const trailsPublished = editingOfficial && result.trails.length > 0 ? (await publishTrails(activeVenueId, result.trails)).ok : false
    if (trailsPublished) await refreshOfficialEdits()
    if (result.trails.length > 0 && !trailsPublished) {
      setSurveyTrails((prev) => {
        const next = [...prev, ...result.trails]
        saveVenueTrails(activeVenueId, next)
        return next
      })
    }

    const marked = result.markedWaypoints.length
    const detected = result.aiWaypoints.length
    const parts: string[] = []
    if (marked > 0) parts.push(`${marked} marked`)
    if (detected > 0) parts.push(`${detected} read from the footage`)

    // A multi-point walk on a floor with no pre-drawn plan becomes a corridor
    // layout, so call that out rather than just listing points.
    const drewLayout = result.trails.some((t) => t.points.length >= 2)
    const layoutNote = drewLayout ? " Your walk was drawn as the floor layout." : ""

    if (parts.length > 0) {
      toast.success(
        `Survey complete — ${parts.join(" and ")} location${marked + detected !== 1 ? "s" : ""} ${editingOfficial ? "published to everyone" : "added"}`,
        layoutNote.trim() || undefined
      )
    } else if (result.aiError === "not_configured") {
      toast.info("Survey saved", "AI sign-reading isn’t enabled on this server, so nothing was auto-detected. Use “Mark Location” to add points yourself.")
    } else if (result.aiError === "cancelled") {
      toast.info("Survey saved", "Sign-reading was skipped.")
    } else if (result.aiError) {
      toast.warning("Survey saved, but the footage couldn’t be read", "Try again, or use “Mark Location” to add points yourself.")
    } else {
      toast.info("Survey complete — no clear signs found", "Keep signs and door plates in view, or use “Mark Location”.")
    }
  }, [activeVenueId, persistNewWaypoints, editingOfficial, refreshOfficialEdits])

  // Mirrors handleSurveyComplete above for plans uploaded via UploadPlanMode:
  // any detected waypoints/corridors are persisted exactly the same way, plus
  // the plan image itself is saved so it renders as the floor's map layer.
  const handleUploadComplete = useCallback(async (result: UploadPlanResult) => {
    setOverlay("none")
    if (result.waypoints.length > 0) {
      await persistNewWaypoints(result.waypoints)
    }
    // A manager of this hospital's Official listing publishes the plan and
    // walked routes for everyone; anything that fails stays on this device.
    let plansToKeep = result.floorPlans
    let trailsToKeep = result.trails
    if (editingOfficial) {
      const failed: typeof plansToKeep = []
      for (const plan of result.floorPlans) {
        const r = await publishPlan(activeVenueId, plan)
        if (!r.ok) {
          failed.push(plan)
          toast.error(`Floor plan for ${plan.label} not published`, publishErrorText(r.error))
        }
      }
      plansToKeep = failed
      if (result.trails.length > 0 && (await publishTrails(activeVenueId, result.trails)).ok) trailsToKeep = []
      await refreshOfficialEdits()
    }
    if (trailsToKeep.length > 0) {
      setSurveyTrails((prev) => {
        const next = [...prev, ...trailsToKeep]
        saveVenueTrails(activeVenueId, next)
        return next
      })
    }
    // A new plan replaces any earlier upload for the same floor — the map only
    // ever shows one plan per floor, and hoarding superseded multi-hundred-KB
    // images is what used to blow through the localStorage quota (silently, so
    // re-uploads looked saved but were gone after a reload). A map-sheet import
    // may carry one plan per floor (the same artwork serving every floor).
    let planStored = true
    if (plansToKeep.length > 0) {
      const plans = plansToKeep
      const replaced = new Set(plans.map((p) => p.floor))
      const next = [...customFloorPlans.filter((p) => !replaced.has(p.floor)), ...plans]
      planStored = saveVenueFloorPlans(activeVenueId, next)
      setCustomFloorPlans(next)
    }

    if (result.assets.length > 0) {
      setCustomAssets((prev) => {
        const next = [...prev, ...result.assets]
        saveVenueAssets(activeVenueId, next)
        return next
      })
    }

    const parts: string[] = []
    if (result.waypoints.length > 0) parts.push(`${result.waypoints.length} location${result.waypoints.length !== 1 ? "s" : ""}`)
    if (result.assets.length > 0) parts.push(`${result.assets.length} fixture${result.assets.length !== 1 ? "s" : ""}`)
    if (result.floorPlans.length === 1) parts.push("the plan image")
    if (result.floorPlans.length > 1) parts.push(`the map on ${result.floorPlans.length} floors`)
    if (parts.length > 0) toast.success(`Upload complete — ${parts.join(", ")} ${editingOfficial ? "published to everyone" : "added to the map"}`)
    else toast.info("Upload complete", "Nothing usable was found on the plan.")
    if (!planStored) {
      toast.warning(
        "This device’s storage is full",
        "The plan image will only last until you close the app. Free up space (delete unused places) or upload a smaller file to keep it."
      )
    }
  }, [activeVenueId, customFloorPlans, persistNewWaypoints, editingOfficial, refreshOfficialEdits])

  // Photos a visitor chose of the hospital's wall map: sent as they are.
  const handleMapPhotos = useCallback(
    (files: FileList | null) => {
      const list = files ? Array.from(files) : []
      if (!list.length) return
      const tr = trRef.current
      toast.info(tr("Sending your photo…"))
      // Where the phone is, if it had a fix in the last few minutes.
      const fix = lastFixRef.current
      const here = fix && Date.now() - fix.at < PHOTO_FIX_MAX_AGE_MS ? { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } : null
      void sendMapPhotos({ id: activeVenueId, name: venue.name }, list, here).then((r) => {
        // The thanks says what the photo does: it helps the next person find
        // their way inside.
        if (r.ok)
          toast({
            kind: "success",
            title: tr("Thank you for helping!"),
            body: tr("Your photo will help patients and visitors find their way around {hospital}. We’ll tell you here when it’s on the map.", { hospital: venue.name }),
            duration: 10000,
          })
        else if (r.error === "rate_limited") toast.warning(tr("You’ve sent several photos today"), tr("Please try again tomorrow."))
        else if (r.error === "offline") toast.warning(tr("Your photo wasn’t sent"), tr("You seem to be offline. Please try again when you have signal."))
        else toast.warning(tr("Your photo wasn’t sent"), tr("Please try again later."))
      })
    },
    [activeVenueId, venue.name]
  )

  const handleSelectVenue = useCallback((id: string) => {
    void switchToVenueId(id)
  }, [switchToVenueId])

  // A photo this phone sent of a hospital's wall map is on the map now: say so,
  // with thanks, once. Checked when the app opens and when it comes back to
  // the front; nothing is asked when no photo was sent (photo-map-client.ts).
  useEffect(() => {
    if (initialMode === "map") return
    let cancelled = false
    const check = (opening: boolean) => {
      if (document.visibilityState !== "visible") return
      void checkSentPhotos(opening).then((done) => {
        if (cancelled) return
        const tr = trRef.current
        for (const p of done) {
          const n = p.addedPlaces ?? 0
          toast({
            kind: "success",
            title: n > 0 ? tr("Your map photo is on Findway") : tr("Your map photo was accepted"),
            body:
              n > 1
                ? tr("{n} places from your photo are now on the {hospital} map, helping people find their way. Thank you!", { n, hospital: p.venueName })
                : n === 1
                  ? tr("A place from your photo is now on the {hospital} map, helping people find their way. Thank you!", { hospital: p.venueName })
                  : tr("We’re using it to help people find their way around {hospital}. Thank you!", { hospital: p.venueName }),
            duration: 20000,
            action: { label: tr("Open the map"), onClick: () => void switchToVenueId(p.venueId) },
          })
        }
      })
    }
    const onVisible = () => check(false)
    const first = setTimeout(() => check(true), 4000)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      clearTimeout(first)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [initialMode, switchToVenueId])

  // A ward found at another hospital (see /api/search): open that hospital and
  // route to the ward once its points are in — the same path a shared link
  // takes.
  const handleSelectRemote = useCallback((requested: string, waypointId: string) => {
    const venueId = movedDirectoryVenue(requested)?.venue ?? requested
    pendingLinkRef.current = { venueId, destinationId: waypointId }
    setOverlay("none")
    void switchToVenueId(venueId)
  }, [switchToVenueId])

  // ── The home sheet ─────────────────────────────────────────────────────
  // Back to the home sheet from a hospital: the route is dropped, the hospital
  // stays loaded under the map.
  const openExplore = useCallback(() => {
    setOverlay("none")
    setNavState((s) => (s.isNavigating ? s : { ...s, origin: null, destination: null, route: null, currentStepIndex: 0 }))
    setExploreSelected(null)
    setExploring(true)
  }, [])

  const selectExploreHospital = useCallback((v: VenueSummary | null) => {
    setExploreSelected(v)
    if (v) mapHandleRef.current?.flyTo([v.center.lat, v.center.lng], Math.min(v.defaultZoom, 17))
  }, [])

  const exploreGoInside = useCallback(
    (v: VenueSummary, floor?: number) => {
      void switchToVenueId(v.id, floor === undefined ? undefined : { floor })
    },
    [switchToVenueId]
  )

  const exploreOpenRecent = useCallback(
    (p: PlaceRef) => {
      if (p.waypointId) handleSelectRemote(p.venueId, p.waypointId)
      else void switchToVenueId(p.venueId)
    },
    [handleSelectRemote, switchToVenueId]
  )

  const exploreFocusOn = useCallback(
    (f: ExploreFocus | null, inCountry?: string) => {
      setExploreFocus(f)
      setExploreSelected(null)
      if (f) mapHandleRef.current?.flyTo([f.center.lat, f.center.lng], 13)
      if (f && inCountry && inCountry !== countryRef.current) handleCountryChange(inCountry)
    },
    [handleCountryChange]
  )

  // The hospitals on the map behind the home sheet: those nearest where the
  // sheet is looking, as tappable pins.
  const explorePins = useMemo<HospitalPin[] | undefined>(() => {
    if (!exploring) return undefined
    const at = exploreFocus?.center ?? gpsFix ?? venue.center
    return nearestHospitals(allVenues, at, { limit: 30 }).map(({ venue: v }) => ({ id: v.id, name: v.name, center: v.center, mapped: v.mapped }))
    // venue.center only matters until there is a fix or a focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exploring, exploreFocus, gpsFix, allVenues])

  const onExplorePin = useCallback(
    (id: string) => {
      const v = allVenues.find((x) => x.id === id)
      if (v) setExploreSelected(v)
    },
    [allVenues]
  )

  // Now and then, without arriving anywhere: after a minute with the map
  // open, at most every few days (shared with the arrival nudge below).
  useEffect(() => {
    const t = setTimeout(() => {
      if (!helpNudgeDue()) return
      markHelpNudged()
      const tr = trRef.current
      setHelpNudge(tr("How is Findway working for you? Your feedback makes these maps better for everyone 🧭"))
    }, 60_000)
    return () => clearTimeout(t)
  }, [])

  // Arriving asks, now and then, how it went (HelpImprove).
  const arrived =
    navState.isNavigating && !!navState.route && navState.route.steps.length > 0 && navState.currentStepIndex >= navState.route.steps.length - 1
  const [askedFor, setAskedFor] = useState<string | null>(null)
  const arrivalKey = arrived ? `${venue.id}:${navState.destination?.id ?? ""}` : null
  // Counted once per arrival, for the Growth page (src/lib/usage.ts).
  const arrivalSentFor = useRef<string | null>(null)
  useEffect(() => {
    if (arrivalKey) track("arrival")
  }, [arrivalKey])
  // Where people stop at a public place's pin shows whether the pin is in the
  // right spot. Only places whose visit says nothing personal (nav-signals.ts).
  useEffect(() => {
    if (!arrivalKey || arrivalSentFor.current === arrivalKey) return
    const dest = navState.destination
    const at = navState.currentPosition
    if (!dest || !at) return
    arrivalSentFor.current = arrivalKey
    const signal = arrivalSignal(dest, at, audience)
    if (signal) postSignal(activeVenueId, "arrival", dest.floor, signal)
  }, [arrivalKey, navState.destination, navState.currentPosition, audience, activeVenueId])
  if (arrivalKey && arrivalKey !== askedFor) {
    setAskedFor(arrivalKey)
    if (helpNudgeDue()) {
      markHelpNudged()
      setHelpNudge(tr("You’ve arrived 🎉 How was today? Your feedback makes these maps better for the next visitor 🧭"))
    }
  }

  // Finish acting on a link (shared URL, scanned poster): switch to its venue
  // once that venue is known — it may only arrive with the server's list — and
  // pick its destination once the venue's points are loaded. With an anchor,
  // wait for the fix to land in navState so the route starts from where the
  // poster is, not from the venue's centre.
  useEffect(() => {
    const link = pendingLinkRef.current
    if (!link) return
    // The venue on its way to the screen, not only the one this render shows:
    // an effect left over from the render before a switch can run after the
    // switch has put the new venue in place (its module just landed) and
    // before that venue renders. Read from the render, the link's hospital
    // looked missing: "That place isn't available here" over its own map.
    const current = baseVenueRef.current.id
    if (link.venueId && link.venueId !== current) {
      // Its module is on the way: this effect re-runs when it lands.
      if (venueLoadingRef.current === link.venueId) return
      const target = userVenues.find((v) => v.id === link.venueId)
      if (target) {
        goToVenue(target)
        return
      }
      if (serverChecked) {
        pendingLinkRef.current = null
        const tr = trRef.current
        toast.warning(tr("That place isn’t available here"), tr("The link points at a venue this deployment doesn’t have."))
      }
      return
    }
    if (!link.destinationId) {
      pendingLinkRef.current = null
      return
    }
    // Its points are not on screen yet: this runs again when they are.
    if (current !== activeVenueId) return
    if (link.anchor && !navState.currentPosition) return
    // An Official hospital's edits may rename, move or add the place.
    if (officialReadyFor !== activeVenueId) return
    const wp = allWaypoints.find((w) => w.id === link.destinationId)
    if (wp) {
      pendingLinkRef.current = null
      handleDestinationSelect(wp, link.stepFree ? "stepfree" : undefined)
      return
    }
    if (serverChecked) {
      pendingLinkRef.current = null
      const tr = trRef.current
      toast.warning(tr("That place isn’t on this map"), tr("The link points somewhere this map doesn’t have yet."))
    }
  }, [activeVenueId, userVenues, allWaypoints, serverChecked, navState.currentPosition, goToVenue, handleDestinationSelect, officialReadyFor])

  // Keep the address bar shareable: the venue and destination on screen are
  // mirrored into ?venue=&to= (replaceState, so Back still leaves the page),
  // which is what makes copying the URL, or a browser refresh, land on the same
  // place. Not for typed addresses — they live outside the map.
  useEffect(() => {
    if (!hydratedRef.current || pendingLinkRef.current) return
    const dest = navState.destination
    const params = new URLSearchParams()
    if (activeVenueId !== DEFAULT_VENUE.id || dest) params.set("venue", activeVenueId)
    if (dest && !isOutdoorDestination(dest)) params.set("to", dest.id)
    const q = params.toString()
    const next = `${window.location.pathname}${q ? `?${q}` : ""}`
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, "", next)
    }
  }, [activeVenueId, navState.destination])

  // Spoken and screen-reader guidance for the step currently being walked.
  const { announcement, spoken: spokenDirections, speechSupported, setSpokenDirections } = useGuidanceAnnouncer({
    active: navState.isNavigating,
    route: navState.route,
    stepIndex: navState.currentStepIndex,
  })

  // Mapping tools (Survey Mode, Upload plan) only ever show on the /map screen,
  // so a venue created while browsing /navigate needs to hand off there —
  // otherwise "Tap Map area" below would point at a button that isn't on screen.
  const goMapNewVenue = useCallback(() => {
    if (initialMode !== "map") router.push("/map")
  }, [initialMode, router])

  const handleCreateVenue = useCallback(async (input: NewVenueInput) => {
    // With a backend, create the venue server-side so it's reusable across
    // devices; this device keeps its edit token. Fall back to a device-local
    // venue when there's no backend (or the create didn't land).
    if (serverConfigured) {
      const { configured, venue, refused } = await createServerVenue(input)
      if (configured && venue) {
        setUserVenues((prev) => [...prev, venue])
        goToVenue(venue)
        goMapNewVenue()
        toast.success(`“${venue.name}” created`, "Tap “Map area” to walk through and add points to it.")
        return
      }
      // Refused by moderation: keeping it on the device instead would look
      // like it had been published.
      if (refused) {
        toast.error(refusalTitle(refused), refusalBody(refused))
        return
      }
    }
    const v = createVenue(input)
    setUserVenues((prev) => {
      const next = [...prev, v]
      saveUserVenues(next)
      return next
    })
    goToVenue(v)
    goMapNewVenue()
    toast.success(`“${v.name}” created`, "Tap “Map area” to walk through and add points to it.")
  }, [serverConfigured, goToVenue, goMapNewVenue])

  const handleDeleteVenue = useCallback(async (id: string) => {
    // A server venue this device owns is deleted on the backend; a device-local
    // one is removed from storage. (A shared venue we don't own can't be deleted.)
    const ownedByAccount = !!userVenuesRef.current.find((v) => v.id === id)?.ownerId
    if (serverConfigured && (ownsVenue(id) || ownedByAccount)) {
      const { ok } = await deleteServerVenue(id)
      if (!ok) {
        toast.error("Couldn’t delete this place", "Check your connection and try again.")
        return
      }
      setUserVenues((prev) => prev.filter((v) => v.id !== id))
    } else {
      deleteUserVenue(id)
      setUserVenues(loadUserVenues())
    }
    // If the open venue was deleted, fall back to the default and reload its map.
    if (activeVenueId === id) goToVenue(DEFAULT_VENUE)
  }, [serverConfigured, activeVenueId, goToVenue])

  // A place is this person's own when this device made it (it holds the edit
  // token, or it never left the device) or their account owns it. Reporting
  // and hiding are for places someone else published.
  const accountOwnedIds = useMemo(() => new Set(userVenues.filter((v) => v.ownerId).map((v) => v.id)), [userVenues])
  const isOwnPlace = useCallback(
    (id: string) => id.startsWith("venue-") || ownsVenue(id) || accountOwnedIds.has(id) || (id === venue.id && !!venue.ownerId),
    [accountOwnedIds, venue.id, venue.ownerId]
  )
  const canReportPlace = useCallback((id: string) => isServerVenueId(id) && !isOwnPlace(id), [isOwnPlace])

  const handleReportPlace = useCallback((place: { id: string; name: string }) => {
    // One dialog at a time: Escape would otherwise close the places list too.
    setOverlay("none")
    setReportTarget(place)
  }, [])

  const handleHidePlace = useCallback((id: string) => {
    setHiddenPlaces((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id]
      saveHiddenPlaces(next)
      return next
    })
    if (activeVenueId === id) goToVenue(DEFAULT_VENUE)
  }, [activeVenueId, goToVenue])

  const handleShowHiddenPlaces = useCallback(() => {
    setHiddenPlaces([])
    saveHiddenPlaces([])
    const tr = trRef.current
    toast.success(tr("Hidden places are back in your list"))
  }, [])

  const currentStep = navState.route?.steps[navState.currentStepIndex] ?? null

  // Editing one place on the Official map. After a change the route to the
  // old place is cleared: it may have moved or gone.
  const afterPlaceChange = useCallback(async (message: string) => {
    toast.success(message, "Everyone sees it now.")
    handleStopNavigation()
    await refreshOfficialEdits()
  }, [handleStopNavigation, refreshOfficialEdits])

  const handleSavePlace = useCallback(async (edit: PlaceEdit) => {
    if (!editingPlace) return false
    const r = await publishPlaceChange(activeVenueId, editingPlace.id, edit)
    if (!r.ok) {
      toast.error("Not saved", publishErrorText(r.error))
      return false
    }
    setEditingPlace(null)
    await afterPlaceChange(`${edit.name} saved`)
    return true
  }, [activeVenueId, editingPlace, afterPlaceChange])

  const handleRemovePlace = useCallback(async () => {
    if (!editingPlace) return false
    const r = await publishPlaceRemoval(activeVenueId, editingPlace.id)
    if (!r.ok) {
      toast.error("Not removed", publishErrorText(r.error))
      return false
    }
    const name = editingPlace.name
    setEditingPlace(null)
    await afterPlaceChange(`${name} taken off the map`)
    return true
  }, [activeVenueId, editingPlace, afterPlaceChange])

  // A tap on the map while moving a place: it moves there, on the floor shown.
  const handleMoveTo = useCallback(async (at: Coordinates) => {
    const place = movingPlace
    if (!place) return
    setMovingPlace(null)
    const r = await publishPlaceChange(activeVenueId, place.id, { coordinates: at, floor: navState.currentFloor })
    if (!r.ok) {
      toast.error("Not moved", publishErrorText(r.error))
      return
    }
    await afterPlaceChange(`${place.name} moved`)
  }, [activeVenueId, movingPlace, navState.currentFloor, afterPlaceChange])

  // A tap while marking an area: the first sets a corner, the second the
  // opposite one, and the rectangle between them is published.
  const handleAreaCorner = useCallback(async (at: Coordinates) => {
    const marking = markingArea
    if (!marking) return
    if (!marking.first) {
      setMarkingArea({ ...marking, first: at })
      return
    }
    setMarkingArea(null)
    const a = marking.first
    const polygon = [a, { lat: a.lat, lng: at.lng }, at, { lat: at.lat, lng: a.lng }]
    const r = await publishArea(activeVenueId, { floor: navState.currentFloor, polygon, kind: marking.kind })
    if (!r.ok) {
      toast.error("Not marked", publishErrorText(r.error))
      return
    }
    await afterPlaceChange(marking.kind === "closed" ? "Closed area marked" : "Staff-only area marked")
  }, [activeVenueId, markingArea, navState.currentFloor, afterPlaceChange])

  // A manager tapping an area: the hospital's own can be taken off; one from
  // the published map is Findway's to change.
  const handleAreaClick = useCallback(async (area: RestrictedArea) => {
    if (area.source !== "official") {
      toast.info("From the hospital’s published map", "Ask Findway to change this area.")
      return
    }
    const what = area.kind === "closed" ? "closed area" : "staff-only area"
    if (!window.confirm(`Take this ${what} off the map? Routes will use it again.`)) return
    const r = await publishAreaRemoval(activeVenueId, area.id)
    if (!r.ok) {
      toast.error("Not removed", publishErrorText(r.error))
      return
    }
    await afterPlaceChange(`The ${what} is off the map`)
  }, [activeVenueId, afterPlaceChange])

  const quickAccessWaypoints = useMemo(
    () =>
      site
        ? [site]
        : venue.category === "hospital"
          ? quickPlacesFor(role, audienceWaypoints, venue.quickAccess ?? [], 8, venue.name, role === "working" ? learnedHere?.popular.staff : learnedHere?.popular.visitor)
          : (venue.quickAccess ?? []).map((name) => allWaypoints.find((w) => w.name === name)).filter((w): w is Waypoint => !!w),
    [venue.quickAccess, venue.category, venue.name, allWaypoints, audienceWaypoints, site, role, learnedHere]
  )

  const nearby = useMemo(() => {
    const pos = navState.currentPosition ?? venue.center
    return shownWaypoints
      .filter((w) => w.floor === navState.currentFloor && w.id !== navState.destination?.id)
      .map((w) => ({ ...w, distanceM: distanceMeters(pos, w.coordinates) }))
      .sort((a, b) => a.distanceM - b.distanceM)
      .slice(0, 6)
  }, [shownWaypoints, navState.currentFloor, navState.destination, navState.currentPosition, venue.center])

  // Accessibility-first routing (2b): when the destination sits on another
  // floor, compare the fastest and step-free strategies so the panel can
  // offer a real choice — but only surface it when they actually differ.
  const routeOptions = useMemo(() => {
    const dest = navState.destination
    const fromFloor = start.floor
    // Only the preview offers the choice, so there is nothing to compare while
    // guidance is running — and this would otherwise build two routes on every
    // position tick of the walk.
    if (!dest || navState.isNavigating || navState.route?.outdoor || dest.floor === fromFloor) return null
    const position = start.coordinates
    const fastest = buildRoute(position, fromFloor, dest, allWaypoints, navState.travelMode, allTrails, "fastest", venue.floorNaming, routeAccess)
    const stepfree = buildRoute(position, fromFloor, dest, allWaypoints, navState.travelMode, allTrails, "stepfree", venue.floorNaming, routeAccess)
    if (fastest.estimatedMinutes === stepfree.estimatedMinutes && fastest.totalDistance === stepfree.totalDistance) return null
    return { fastest, stepfree }
  }, [navState.destination, start, navState.isNavigating, navState.route?.outdoor, navState.travelMode, allWaypoints, allTrails, routeAccess, venue.floorNaming])

  // The map screen never scrolls as a page (it is exactly the screen's height),
  // but iOS still nudges the page up to keep a focused text field clear of the
  // keyboard, and with page scrolling switched off in the app nothing could
  // nudge it back. Put it back whenever a field loses focus.
  useEffect(() => {
    const settle = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      requestAnimationFrame(() => {
        if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) window.scrollTo(0, 0)
      })
    }
    document.addEventListener("focusout", settle)
    return () => document.removeEventListener("focusout", settle)
  }, [])

  const gpsLabel =
    gpsStatus === "requesting" ? tr("Locating…") :
    gpsStatus === "denied" ? tr("GPS unavailable") :
    navState.positionAccuracy === 0 ? tr("Demo mode") : tr("GPS ±{n}m", { n: Math.round(navState.positionAccuracy) })

  const gpsDotClass =
    gpsStatus !== "active" ? "bg-gray-300" :
    navState.positionAccuracy === 0 ? "bg-blue-400" :
    navState.positionAccuracy <= 5 ? "bg-wf-green" :
    navState.positionAccuracy <= 15 ? "bg-yellow-400" : "bg-red-400"

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-wf-map-light-bg">
      <h1 className="sr-only">Findway — {venue.name}</h1>
      {/* Screen readers hear each new instruction as the walk progresses. */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      <ToastHost />
      {savedTrip && !navState.destination && !navState.isNavigating && overlay === "none" && (
        <ContinueTripCard
          trip={savedTrip}
          onContinue={() => {
            setSavedTrip(null)
            handleSelectRemote(savedTrip.venueId, savedTrip.placeId)
          }}
          onDismiss={() => {
            clearTrip()
            setSavedTrip(null)
          }}
        />
      )}
      {exploring ? (
        <ExploreSheet
          country={country}
          venues={allVenues}
          catalogReady={catalogReady}
          catalogFailed={catalogFailed}
          onRetryCatalog={retryCatalog}
          position={gpsFix}
          gpsStatus={gpsStatus}
          focus={exploreFocus}
          onFocus={exploreFocusOn}
          selected={exploreSelected}
          onSelect={selectExploreHospital}
          onGoInside={exploreGoInside}
          onPickPlace={handleSelectRemote}
          onOpenRecent={exploreOpenRecent}
          onSeeAll={() => setOverlay("venues")}
          onScanQR={() => {
            enableSensors()
            setOverlay("qr")
          }}
          onFeedback={() => setHelpOpen(true)}
        />
      ) : (
        <>
        <input
          ref={signInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void handleSignPhoto(file)
          }}
        />
        <input
          ref={mapPhotoInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            handleMapPhotos(e.target.files)
            e.target.value = ""
          }}
        />
        <LeftPanel
          venue={venue}
          userInitials={null}
          onOpenVenues={openExplore}
          sharedBy={isServerVenueId(venue.id) ? (isOwnPlace(venue.id) ? "you" : "someone") : null}
          onReportPlace={() => handleReportPlace({ id: venue.id, name: venue.name })}
          onOpenSearch={() => {
            if (!roleGate) setOverlay("search")
          }}
          quickAccess={quickAccessWaypoints}
          onSelectDestination={handleDestinationSelect}
          nearby={nearby}
          currentFloor={navState.currentFloor}
          start={start}
          onEditOrigin={() => setOverlay("search-origin")}
          onResetOrigin={handleResetOrigin}
          onSwapEnds={handleSwapEnds}
          destination={navState.destination}
          route={navState.route}
          routeLoading={routeLoading}
          isNavigating={navState.isNavigating}
          currentStepIndex={navState.currentStepIndex}
          travelMode={navState.travelMode}
          onTravelModeChange={handleTravelModeChange}
          routePreference={routePreference}
          onChangeRoutePreference={handleChangeRoutePreference}
          alwaysStepFree={alwaysStepFree}
          onChangeAlwaysStepFree={handleChangeAlwaysStepFree}
          staffRoutes={staffRoutesControl}
          routeOptions={routeOptions}
          onStart={handleStartNavigation}
          onStop={handleStopNavigation}
          onBlocked={handleBlocked}
          onShare={() => {
            track("share")
            setOverlay("share")
          }}
          showMapTools={initialMode === "map"}
          onMapArea={() => setOverlay("survey")}
          onUploadPlan={() => setOverlay("upload-plan")}
          onSnapMap={snapMapAllowed ? () => mapPhotoInputRef.current?.click() : undefined}
          snapMapUnmapped={venue.floorPlans.length === 0 && venue.waypoints.length === 0}
          snapMapPartial={venue.floorPlans.length <= 1 && !(venue.floorPlans.length === 0 && venue.waypoints.length === 0)}
          gpsStatus={gpsStatus}
          positionAccuracy={navState.positionAccuracy}
          heading={heading}
          spokenDirections={spokenDirections}
          speechSupported={speechSupported}
          onChangeSpokenDirections={setSpokenDirections}
          onUseDemo={activateDemoLocation}
          farFromVenue={navState.isNavigating ? null : farFromVenue}
          onPreviewFromVenue={handlePreviewFromVenue}
          onRouteFromHereAnyway={() => setFarRouteOverride(true)}
          nearStarts={nearStarts}
          onPickStart={handlePickStart}
          role={exploring ? null : roleControl}
          onSnapSign={readingSign ? undefined : () => signInputRef.current?.click()}
          onEditPlace={editingOfficial && navState.destination && !navState.isNavigating ? () => setEditingPlace(navState.destination) : undefined}
          onScanQR={() => { enableSensors(); setOverlay("qr") }}
          onStepChange={handleStepChange}
          onOpenCamera={() => {
            enableSensors()
            // Prefer floor-anchored immersive AR when the device supports it and we
            // have a route to draw; otherwise the compass overlay (which also
            // prompts to pick a destination when there isn't one yet).
            setOverlay(arSupported && navState.route && navState.destination ? "ar-camera" : "live-camera")
          }}
        />
        </>
      )}

      <div className="relative flex-1">
        {mapView === "2d" ? (
          <FloorPlanMap
            currentFloor={navState.currentFloor}
            currentPosition={navState.currentPosition}
            heading={heading}
            origin={navState.origin ?? (start.kind !== "live" ? start.waypoint : null)}
            destination={navState.destination}
            route={navState.route}
            isNavigating={navState.isNavigating}
            center={venue.center}
            defaultZoom={venue.defaultZoom}
            floorPlans={allFloorPlans}
            waypoints={exploring ? [] : allWaypoints}
            trails={surveyTrails}
            assets={allAssets}
            showAssets={showAssets}
            onMapReady={() => {}}
            leafletMapRef={mapHandleRef}
            mapStyle={mapStyle}
            siteOdsCode={venue.odsCode}
            onMapClick={movingPlace ? handleMoveTo : markingArea ? handleAreaCorner : undefined}
            restrictedAreas={shownAreas}
            onAreaClick={editingOfficial && !markingArea && !movingPlace ? handleAreaClick : undefined}
            hospitalPins={explorePins}
            onHospitalPin={onExplorePin}
          />
        ) : (
          <Map3DView
            currentFloor={navState.currentFloor}
            currentPosition={navState.currentPosition}
            heading={heading}
            origin={navState.origin ?? (start.kind !== "live" ? start.waypoint : null)}
            destination={navState.destination}
            route={navState.route}
            isNavigating={navState.isNavigating}
            center={venue.center}
            defaultZoom={venue.defaultZoom}
            floorPlans={allFloorPlans}
            waypoints={allWaypoints}
            trails={surveyTrails}
            onMapReady={() => {}}
            mapHandleRef={mapHandleRef}
            dark={mapStyle === "dark"}
          />
        )}

        {editingOfficial && (initialMode === "map" || movingPlace || markingArea) && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-[45] flex justify-center px-4">
            <div role="status" className="pointer-events-auto flex max-w-[560px] items-center gap-3 rounded-2xl bg-wf-ink/90 px-4 py-2.5 text-[13px] text-white shadow-lg">
              {movingPlace ? (
                <>
                  <span>
                    Tap the new spot for <strong>{movingPlace.name}</strong> on this floor.
                  </span>
                  <button onClick={() => setMovingPlace(null)} className="flex-shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                    Cancel
                  </button>
                </>
              ) : markingArea ? (
                <>
                  <span>
                    {markingArea.first ? "Now tap the opposite corner." : <>Tap one corner of the <strong>{markingArea.kind === "closed" ? "closed" : "staff-only"}</strong> area on this floor.</>}
                  </span>
                  <button onClick={() => setMarkingArea(null)} className="flex-shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <span>
                    You’re editing the <strong>Official map</strong> of {editingOfficial.orgName}. What you add or change is shown to everyone.
                  </span>
                  <button onClick={() => setMarkingArea({ kind: "staff", first: null })} className="flex-shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                    Mark staff only
                  </button>
                  <button onClick={() => setMarkingArea({ kind: "closed", first: null })} className="flex-shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                    Mark closed
                  </button>
                  <button onClick={() => setShowSuggestions(true)} className="flex-shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                    Suggestions
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <MapControls
          mapView={mapView}
          showViewSwitch={SHOW_3D_SWITCH}
          onToggleMapView={changeMapView}
          mapStyle={mapStyle}
          onToggleMapStyle={toggleMapStyle}
          assetsPresent={mapView === "2d" && assetsOnCurrentFloor}
          showAssets={showAssets}
          onToggleAssets={() => setShowAssets((s) => !s)}
          onZoomIn={() => mapHandleRef.current?.zoomIn()}
          onZoomOut={() => mapHandleRef.current?.zoomOut()}
          onRecenter={() => {
            enableSensors()
            const pos = navState.currentPosition ?? venue.center
            mapHandleRef.current?.flyTo([pos.lat, pos.lng], venue.defaultZoom)
          }}
          showRecenter={!navState.isNavigating}
          gpsLabel={gpsLabel}
          gpsDotClass={gpsDotClass}
          floorLabel={floorLabel(navState.currentFloor, venue.floorNaming)}
          floors={availableFloors}
          currentFloor={navState.currentFloor}
          floorNaming={venue.floorNaming}
          onChangeFloor={(floor) => setNavState((s) => ({ ...s, currentFloor: floor }))}
          venueId={venue.id}
          buildings={buildings}
          currentBuilding={currentBuilding}
          destinationFloor={navState.destination?.floor ?? null}
          extra={<HelpButton nudge={helpNudge} onOpen={() => { setHelpNudge(null); setHelpOpen(true) }} onNudgeEnd={() => setHelpNudge(null)} />}
        />
      </div>

      {(overlay === "search" || overlay === "search-origin") && (
        <SearchModal
          venueId={activeVenueId}
          venueName={venue.name}
          waypoints={shownWaypoints}
          quickAccess={venue.quickAccess}
          floorNaming={venue.floorNaming}
          proximity={venue.center}
          purpose={overlay === "search-origin" ? "origin" : "destination"}
          liveLocationAvailable={!!navState.currentPosition}
          onUseLiveLocation={handleResetOrigin}
          otherVenues={allVenues}
          country={country}
          onSwitchVenue={handleSelectVenue}
          onSelectRemote={overlay === "search" ? handleSelectRemote : undefined}
          onSnapMap={
            snapMapAllowed && overlay === "search"
              ? () => {
                  setOverlay("none")
                  mapPhotoInputRef.current?.click()
                }
              : undefined
          }
          onSelect={overlay === "search-origin" ? handleOriginSelect : handleDestinationSelect}
          onClose={() => setOverlay("none")}
        />
      )}

      {overlay === "venues" && (
        <VenuePicker
          venues={allVenues}
          directoryLoading={!catalogReady && !catalogFailed}
          directoryFailed={catalogFailed}
          onRetryDirectory={retryCatalog}
          country={country}
          onCountryChange={handleCountryChange}
          activeVenueId={activeVenueId}
          currentCenter={navState.currentPosition ?? venue.center}
          hasGps={gpsStatus === "active" && navState.currentPosition !== null && navState.positionAccuracy > 0}
          onSelect={handleSelectVenue}
          onCreate={handleCreateVenue}
          onDelete={handleDeleteVenue}
          isOwnPlace={isOwnPlace}
          canReportPlace={canReportPlace}
          onReportPlace={handleReportPlace}
          hiddenCount={hiddenPlaces.length}
          onShowHidden={handleShowHiddenPlaces}
          onClose={() => setOverlay("none")}
        />
      )}

      {reportTarget && <ReportPlaceDialog place={reportTarget} onHide={handleHidePlace} onClose={() => setReportTarget(null)} />}
      {showSuggestions && editingOfficial && (
        <LearningSuggestions venueId={activeVenueId} onClose={() => setShowSuggestions(false)} onChanged={() => void refreshOfficialEdits()} />
      )}

      {(overlay === "qr" || overlay === "live-camera") && (
        <CameraOverlay
          mode={overlay === "qr" ? "qr" : "live"}
          onQRDetected={handleQRDetected}
          onClose={() => setOverlay("none")}
          nav={
            overlay === "live-camera"
              ? {
                  position: navState.currentPosition,
                  heading,
                  route: navState.route,
                  currentStep,
                  stepIndex: navState.currentStepIndex,
                  destination: navState.destination,
                  floorNaming: venue.floorNaming,
                  onPickDestination: () => {
                    if (!roleGateRef.current) setOverlay("search")
                  },
                  onScanQR: () => { enableSensors(); setOverlay("qr") },
                  // Offer the floor-anchored view only when the device can run it
                  // and there's a route to anchor.
                  onStartAr:
                    arSupported && navState.route && navState.destination
                      ? () => setOverlay("ar-camera")
                      : undefined,
                }
              : undefined
          }
        />
      )}

      {overlay === "ar-camera" && navState.route && navState.destination && (
        <ArNavView
          position={navState.currentPosition}
          heading={heading}
          route={navState.route}
          currentStep={currentStep}
          destination={navState.destination}
          onExit={() => setOverlay("none")}
          onScanQR={() => { enableSensors(); setOverlay("qr") }}
          // If the session can't start, drop to the compass overlay so the user
          // still gets guidance instead of a dead screen.
          onFallback={() => setOverlay("live-camera")}
        />
      )}

      {overlay === "survey" && (
        <SurveyModeComponent
          currentFloor={navState.currentFloor}
          currentPosition={navState.currentPosition}
          venueCenter={venue.center}
          venueName={venue.subtitle ?? venue.name}
          floorNaming={venue.floorNaming}
          onClose={() => setOverlay("none")}
          onSurveyComplete={handleSurveyComplete}
        />
      )}

      {overlay === "upload-plan" && (
        <UploadPlanMode
          currentFloor={navState.currentFloor}
          venueCenter={venue.center}
          venueName={venue.subtitle ?? venue.name}
          floorNaming={venue.floorNaming}
          onClose={() => setOverlay("none")}
          onUploadComplete={handleUploadComplete}
        />
      )}

      {editingPlace && editingOfficial && (
        <EditPlaceDialog
          place={editingPlace}
          orgName={editingOfficial.orgName}
          onSave={handleSavePlace}
          onRemove={handleRemovePlace}
          onMove={() => {
            setMovingPlace(editingPlace)
            setEditingPlace(null)
            if (mapView !== "2d") changeMapView("2d")
          }}
          onClose={() => setEditingPlace(null)}
        />
      )}

      {overlay === "share" && navState.destination && (
        <ShareDialog venue={venue} waypoint={navState.destination} onClose={() => setOverlay("none")} />
      )}

      {helpOpen && (
        <HelpSheet
          venueId={exploring ? undefined : venue.id}
          venueName={exploring ? undefined : venue.name}
          context={exploring ? undefined : floorLabel(navState.currentFloor, venue.floorNaming)}
          onClose={() => setHelpOpen(false)}
        />
      )}
    </div>
  )
}

// "Continue to Kangaroo Ward at Great Ormond Street Hospital": the trip
// planned before leaving (src/lib/trip-memory.ts), offered on the next visit.
function ContinueTripCard({ trip, onContinue, onDismiss }: { trip: SavedTrip; onContinue: () => void; onDismiss: () => void }) {
  const { tr, lang } = useT()
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-[46] flex justify-center px-4 pt-[env(safe-area-inset-top)]">
      <div role="status" className="pointer-events-auto flex w-full max-w-[440px] items-center gap-2 rounded-2xl border border-wf-border bg-white p-2 pl-3.5 shadow-[0_10px_30px_rgba(11,27,46,0.16)]">
        <button onClick={onContinue} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-wf-primary text-white">
            <Navigation size={16} aria-hidden="true" />
          </span>
          <span className="min-w-0" lang={lang} dir="auto">
            <span className="block truncate text-[14px] font-semibold text-wf-ink">{tr("Continue to {place}", { place: trip.placeName })}</span>
            <span className="block truncate text-[12px] text-wf-muted">{tr("At {venue} · directions inside", { venue: trip.venueName })}</span>
          </span>
        </button>
        <button onClick={onDismiss} aria-label={tr("Not now")} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-wf-muted hover:bg-wf-surface">
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
