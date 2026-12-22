"use client"

import Link from "next/link"
import { t } from "@/lib/i18n/ui"
import { useT } from "@/lib/i18n/strings"
import { StepText } from "./StepText"
import { useSheetDrag } from "@/lib/use-sheet-drag"
import { LanguageButton } from "./LanguagePicker"
import { useState } from "react"
import type { HospitalRole } from "@/lib/audience"
import {
  Building, ChevronsUpDown, Search, BadgeCheck, X, Navigation, Share2, ChevronRight,
  Loader2, PersonStanding, Bike, Car, ClipboardList, UploadCloud, QrCode, Camera,
  ArrowUp, ArrowDown, ArrowUpLeft, ArrowUpRight, ArrowLeft, ArrowRight, ArrowUpDown, CheckCircle2,
  Info, MapPin, Pencil, Volume2, Flag, ChevronLeft, ChevronDown, ListOrdered, ExternalLink,
} from "lucide-react"
import { Waypoint, Route, RouteStep, TravelMode, Venue, RoutePreference, FloorNaming } from "@/lib/types"
import { WAYPOINT_TYPE_ICONS, floorLabel, waypointDetail } from "@/lib/waypoint-meta"
import { isOutdoorDestination, placeName } from "@/lib/routing"
import type { BlockReason } from "@/lib/nav-signals"
import { formatMinutes, startIsReal, UNKNOWN, type RouteStart } from "@/lib/route-start"
import { MAPS_PROVIDER_NAMES, mapsDirectionsUrl, preferredMapsProvider, type MapsProvider } from "@/lib/maps-handoff"
import Toggle from "@/components/Toggle"
import SiriTip from "@/components/SiriTip"
import AuthButton from "@/components/AuthButton"
import { hospitalSignupUrl, officialLogoUrl, showHospitalSignup, useOfficialListings } from "@/lib/official"

interface NearbyItem extends Waypoint {
  distanceM: number
}

interface RouteOptionPair {
  fastest: Route
  stepfree: Route
}

interface Props {
  venue: Venue
  userInitials: string | null
  onOpenVenues: () => void
  // Set when the open place was published by a person rather than mapped by
  // Findway: "you", or "someone" else (who can be reported).
  sharedBy: "you" | "someone" | null
  onReportPlace: () => void
  onOpenSearch: () => void
  quickAccess: Waypoint[]
  onSelectDestination: (w: Waypoint) => void
  nearby: NearbyItem[]
  currentFloor: number
  // The user-chosen starting point, or null to route from their live location.
  start: RouteStart
  onEditOrigin: () => void
  onResetOrigin: () => void
  onSwapEnds: () => void
  destination: Waypoint | null
  route: Route | null
  routeLoading: boolean
  isNavigating: boolean
  currentStepIndex: number
  travelMode: TravelMode
  onTravelModeChange: (mode: TravelMode) => void
  routePreference: RoutePreference
  onChangeRoutePreference: (p: RoutePreference) => void
  alwaysStepFree: boolean
  onChangeAlwaysStepFree: (v: boolean) => void
  // "I work here": null where the venue has no staff-only areas.
  staffRoutes: { on: boolean; onChange: (v: boolean) => void } | null
  routeOptions: RouteOptionPair | null
  onStart: () => void
  onStop: () => void
  // "Can't go this way" while navigating: the reason, sent as evidence and
  // used to find another way at once.
  onBlocked?: (reason: BlockReason) => void
  onShare: () => void
  showMapTools: boolean
  onMapArea: () => void
  onUploadPlan: () => void
  // A visitor photographs the hospital's wall map for Findway to read
  // (src/lib/photo-maps.ts); absent where the mapping tools are shown.
  onSnapMap?: () => void
  // The hospital has no inside map at all, so the offer is made plainly.
  snapMapUnmapped?: boolean
  // Only part of it is mapped (a single plan: often the site map, without the
  // floors inside), so the offer stays on the first screen as one line.
  snapMapPartial?: boolean
  gpsStatus: "requesting" | "active" | "denied"
  // Reported accuracy of the live position in metres; 0 means the demo fix.
  positionAccuracy: number
  // Compass heading, so the current-step arrow can point relative to the way
  // the phone is facing. Null when the compass is off or unavailable.
  heading: number | null
  spokenDirections: boolean
  speechSupported: boolean
  onChangeSpokenDirections: (on: boolean) => void
  onUseDemo: () => void
  onScanQR: () => void
  onOpenCamera: () => void
  // Moves guidance to another step (Back, Next, or a pick from the list).
  onStepChange: (index: number) => void
  // Set when the user's live position is a long way from the venue and they've
  // picked an indoor destination — the panel offers alternatives instead of a
  // straight-faced multi-hour walking route.
  farFromVenue: { distanceM: number } | null
  onPreviewFromVenue: () => void
  onRouteFromHereAnyway: () => void
  // "Where are you now?": places to tap when the start is a guess
  // (src/lib/route-start.ts nearbyStarts), and reading a sign by photo.
  nearStarts?: Waypoint[]
  onPickStart?: (w: Waypoint) => void
  onSnapSign?: () => void
  // Visiting or working here (src/lib/audience.ts): null where it does not
  // apply (not a mapped hospital). `asked` is false until the person has chosen.
  role?: { value: HospitalRole; asked: boolean; onChange: (r: HospitalRole) => void } | null
  // Set for a manager of this hospital's Official listing: opens Edit place
  // for the chosen destination.
  onEditPlace?: () => void
}

function fmtDistance(m: number): string {
  return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`
}

// Desktop (lg+): the fixed 392px side column of the app-home layout.
// Phones: a bottom sheet over a full-bleed map — collapsed it peeks just the
// search field and quick chips (or the active route card), the grab handle
// expands it to the full panel. This is what keeps the floating map controls
// and the panel from ever fighting over the same pixels on small screens.
export default function LeftPanel({
  venue,
  userInitials,
  onOpenVenues,
  sharedBy,
  onReportPlace,
  onOpenSearch,
  quickAccess,
  onSelectDestination,
  nearby,
  currentFloor,
  start,
  onEditOrigin,
  onResetOrigin,
  onSwapEnds,
  destination,
  route,
  routeLoading,
  isNavigating,
  currentStepIndex,
  travelMode,
  onTravelModeChange,
  routePreference,
  onChangeRoutePreference,
  alwaysStepFree,
  onChangeAlwaysStepFree,
  staffRoutes,
  routeOptions,
  onStart,
  onStop,
  onBlocked,
  onShare,
  showMapTools,
  onMapArea,
  onUploadPlan,
  onSnapMap,
  snapMapUnmapped = false,
  snapMapPartial = false,
  gpsStatus,
  positionAccuracy,
  heading,
  spokenDirections,
  speechSupported,
  onChangeSpokenDirections,
  onUseDemo,
  onScanQR,
  onOpenCamera,
  onStepChange,
  farFromVenue,
  onPreviewFromVenue,
  onRouteFromHereAnyway,
  nearStarts = [],
  onPickStart,
  onSnapSign,
  role = null,
  onEditPlace,
}: Props) {
  const { tr, lang } = useT()
  const [expanded, setExpanded] = useState(false)
  // At a hospital, the first thing is Visiting or Working here: until then
  // there is no search, no quick buttons and no route to start.
  const roleGate = !!role && !role.asked
  // The grab bar follows the finger to any height and stays there; a tap
  // opens or closes the panel; let go near the bottom and it tucks away.
  const { sheetRef, height: dragHeight, setHeight: setDragHeight, dragging, handleProps } = useSheetDrag({
    minPx: 140,
    onTap: (dragged) => setExpanded((v) => (dragged ? true : !v)),
    onDragStart: () => setExpanded(true),
    onCollapse: () => setExpanded(false),
  })

  // Collapse the sheet whenever a destination is picked or guidance starts, so
  // the route being talked about is actually visible on the map behind it.
  // (State adjusted during render rather than in an effect — see the React
  // docs on adjusting state when props change.)
  const collapseKey = `${destination?.id ?? ""}:${isNavigating}`
  const [prevCollapseKey, setPrevCollapseKey] = useState(collapseKey)
  if (collapseKey !== prevCollapseKey) {
    setPrevCollapseKey(collapseKey)
    setExpanded(false)
    setDragHeight(null)
  }

  // Listed and kept up to date by the hospital itself.
  const official = useOfficialListings()[venue.id]
  const officialLogo = official ? officialLogoUrl(official) : null
  // Hospital staff use the map like everyone else, so the invitation to make
  // it Official is here, on their own hospital: one quiet line, expanded
  // panel only.
  const inviteHospital = !official && venue.category === "hospital" && !venue.illustrative && sharedBy !== "you" && showHospitalSignup()

  // Peek-state sections only hide on phones; lg+ always shows everything.
  const expandable = `${expanded ? "flex" : "hidden"} lg:flex`

  return (
    <div
      ref={sheetRef as React.RefObject<HTMLDivElement>}
      style={dragHeight != null ? { height: dragHeight, maxHeight: "none" } : undefined}
      className={`wf-sheet-glass ${dragging ? "" : "wf-sheet-anim"} pointer-events-auto absolute inset-x-2 bottom-2 z-40 flex ${destination || isNavigating ? "max-h-[85dvh]" : "max-h-[70dvh]"} flex-col overflow-hidden rounded-[28px] pb-safe-snug shadow-[0_-12px_40px_rgba(11,27,46,0.18)] lg:static lg:h-full lg:max-h-none lg:w-[392px] lg:flex-shrink-0 lg:rounded-none lg:pb-0 lg:shadow-[8px_0_32px_rgba(11,27,46,0.10)]`}
    >
      {/* Grab bar (phones): drag to any height, or tap to open or close */}
      <button
        type="button"
        aria-label={expanded ? tr("Collapse panel") : tr("Expand panel")}
        {...handleProps}
        className="flex w-full flex-shrink-0 cursor-grab items-center justify-center pb-2 pt-3 lg:hidden"
      >
        <span className="h-1 w-10 rounded-full bg-wf-border" />
      </button>

      {/* Brand row */}
      <div className={`${expandable} items-center justify-between px-6 pt-1 lg:pt-[22px]`}>
        <Link href="/" className="flex items-center gap-2.5" title={tr("Back to home")}>
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[10px] bg-gradient-to-br from-wf-primary to-wf-teal">
            <Navigation size={15} className="text-white" />
          </span>
          <span className="font-display text-lg font-bold text-wf-ink">Findway</span>
        </Link>
        <AuthButton initials={userInitials} />
      </div>

      {gpsStatus !== "active" && (
        <div className="mx-6 mt-3 flex items-center gap-2 rounded-xl bg-wf-surface px-3 py-2 text-xs">
          {gpsStatus === "requesting" ? (
            <span className="text-wf-muted" lang={lang} dir="auto">{tr("Finding your location…")}</span>
          ) : (
            <>
              <span className="flex-1 text-wf-muted" lang={lang} dir="auto">{tr("GPS unavailable")}</span>
              <button onClick={onUseDemo} className="font-semibold text-wf-primary">{tr("Use demo")}</button>
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 px-6 pt-3 lg:pt-4">
        {/* Venue switcher. On a phone, once a place is picked the route is
            what matters: the hospital is known, and the map gets the room. */}
        <button
          onClick={onOpenVenues}
          aria-label={tr("{venue}. Change hospital", { venue: venue.name })}
          className={`wf-glass-row ${destination ? "hidden lg:flex" : "flex"} items-center gap-2.5 rounded-[16px] px-3.5 py-3 text-left`}
        >
          <span className="flex h-[38px] w-[38px] flex-shrink-0 items-center justify-center overflow-hidden rounded-[11px] bg-[#E7F2FF]">
            {officialLogo ? (
              // eslint-disable-next-line @next/next/no-img-element -- served by our own API, sized here
              <img src={officialLogo} alt="" className="h-full w-full bg-white object-contain p-0.5" />
            ) : (
              <Building size={17} className="text-wf-primary" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14.5px] font-semibold text-wf-ink">{venue.name}</p>
            {official && !venue.illustrative ? (
              <p className="flex items-center gap-1 truncate text-xs text-wf-muted" title={tr("Kept up to date by {org}", { org: official.org })}>
                <BadgeCheck size={12} style={{ color: official.brandColor ?? undefined }} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
                <span className="font-semibold text-wf-ink">{tr("Official")}</span> · {official.org}
              </p>
            ) : venue.illustrative ? (
              <p className="truncate text-xs font-medium text-amber-700" lang={lang} dir="auto">{tr("Illustrative layout · not the real building")}</p>
            ) : venue.visibility === "public" && venue.verified && (
              <p className="flex items-center gap-1 truncate text-xs text-wf-muted">
                {tr("Public")} <BadgeCheck size={12} className="text-wf-primary" /> {tr("Verified")}
              </p>
            )}
          </div>
          <ChevronsUpDown size={15} className="flex-shrink-0 text-wf-faint" />
        </button>
        {sharedBy && (
          <div className={`${expandable} -mt-1.5 items-center justify-between gap-2 px-1 text-xs text-wf-muted`}>
            <span className="min-w-0 truncate" lang={lang} dir="auto">
              {sharedBy === "you" ? tr("You published this place") : venue.verified ? tr("Shared by a Findway user") : tr("Shared by a Findway user · not yet verified")}
            </span>
            {sharedBy === "someone" && (
              <button onClick={onReportPlace} className="flex flex-shrink-0 items-center gap-1 font-semibold text-wf-muted hover:text-red-600">
                <Flag size={12} aria-hidden="true" /> {tr("Report")}
              </button>
            )}
          </div>
        )}

        {role && !role.asked && !destination && !isNavigating && (
          <RoleWelcome venueName={venue.name} onChoose={role.onChange} />
        )}

        {!isNavigating && !roleGate && (
          <>
            {/* Search field, with the poster scanner at its end: a QR code
                at an entrance or lift lobby says where you are standing. Live
                camera is offered with a route, where it has something to show. */}
            <div className={`${destination ? "hidden lg:flex" : "flex"} items-center rounded-[14px] border-[1.5px] border-wf-primary shadow-[0_4px_14px_rgba(10,93,194,0.12)]`}>
              <button
                onClick={onOpenSearch}
                className="flex min-w-0 flex-1 items-center gap-3 py-[13px] pl-4 pr-2 text-left"
              >
                <Search size={17} className="flex-shrink-0 text-wf-primary" />
                <span className="flex-1 truncate text-sm text-wf-faint">
                  {destination ? destination.name : tr("Search a room, place or address…")}
                </span>
                <span className="hidden flex-shrink-0 rounded-md border border-wf-border px-1.5 py-0.5 text-[11px] text-wf-faint lg:block">/</span>
              </button>
              <span className="h-6 w-px flex-shrink-0 bg-wf-border" aria-hidden="true" />
              <button
                onClick={onScanQR}
                aria-label={tr("Scan QR code")}
                title={tr("Scan QR code")}
                className="mx-1.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] text-wf-primary transition-colors hover:bg-[#EEF5FD]"
              >
                <QrCode size={18} aria-hidden="true" />
              </button>
            </div>

            {role && role.asked && !destination && <RoleSwitch value={role.value} onChange={role.onChange} />}

            {/* Quick chips: one scrollable row in the peek sheet, wrapping on lg */}
            {quickAccess.length > 0 && (
              <div className={`${destination ? "hidden lg:flex" : "flex"} gap-2 overflow-x-auto lg:flex-wrap lg:overflow-visible`}>
                {quickAccess.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => onSelectDestination(w)}
                    className="flex-shrink-0 whitespace-nowrap rounded-full border border-wf-border bg-white px-[13px] py-[7px] text-[13px] font-medium text-wf-body transition-colors hover:border-wf-primary hover:text-wf-primary"
                  >
                    {WAYPOINT_TYPE_ICONS[w.type]} {w.name}
                  </button>
                ))}
              </div>
            )}

            {/* A hospital with no inside map says what it can do (take you to
                the site; then its signs) before it asks for anything. Sending a
                photo of its wall map is one tap and a second thought, not the
                first thing a patient on their way to an appointment sees. */}
            {!destination && snapMapUnmapped && (
              <p className="rounded-[14px] bg-wf-ink/[0.04] px-3.5 py-2.5 text-[13px] leading-snug text-wf-muted" lang={lang} dir="auto">
                {tr("Findway doesn't map the inside of this hospital yet. It can take you to the site; follow the signs inside.")}
              </p>
            )}
            {!destination && onSnapMap && snapMapUnmapped && (
              <button
                onClick={onSnapMap}
                className="flex w-full items-center gap-3 rounded-[14px] px-3.5 py-2 text-left"
              >
                <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#EEF5FD] text-wf-primary">
                  <Camera size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1" lang={lang} dir="auto">
                  <span className="block text-[13px] font-semibold text-wf-primary">{tr("Seen a map on the wall? Send us a photo")}</span>
                  <span className="block text-[12px] leading-snug text-wf-muted">{tr("We’ll use it to map this hospital.")}</span>
                </span>
                <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
              </button>
            )}
            {!destination && onSnapMap && snapMapPartial && !snapMapUnmapped && (
              <button
                onClick={onSnapMap}
                className="flex w-full items-center gap-2 px-1 py-0.5 text-left text-[13px] text-wf-muted hover:text-wf-primary"
                lang={lang}
                dir="auto"
              >
                <Camera size={14} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  {tr("Missing a ward or floor?")} <span className="font-semibold text-wf-primary">{tr("Send us a photo")}</span>
                </span>
              </button>
            )}
          </>
        )}
      </div>

      <div className={`${destination ? "mt-1 lg:mt-4" : "mt-4"} flex-1 overflow-y-auto px-6 pb-4 ${destination || expanded ? "" : "hidden lg:block"}`}>
        {isNavigating && destination && route ? (
          <NavigatingSummary
            destination={destination}
            route={route}
            currentStepIndex={currentStepIndex}
            floorNaming={venue.floorNaming}
            expanded={expanded}
            heading={heading}
            spokenDirections={spokenDirections}
            speechSupported={speechSupported}
            onChangeSpokenDirections={onChangeSpokenDirections}
            onStop={onStop}
            onBlocked={onBlocked}
            onScanQR={onScanQR}
            onOpenCamera={onOpenCamera}
            onStepChange={onStepChange}
          />
        ) : destination && route && farFromVenue ? (
          <FarFromVenueCard
            venue={venue}
            destination={destination}
            distanceM={farFromVenue.distanceM}
            onPreviewFromVenue={onPreviewFromVenue}
            onRouteFromHereAnyway={onRouteFromHereAnyway}
            onStop={onStop}
          />
        ) : destination && route ? (
          <>
          {onEditPlace && (
            <button
              onClick={onEditPlace}
              className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-wf-primary/40 bg-[#F4F8FD] px-3.5 py-2.5 text-left text-[13px] text-wf-body hover:border-wf-primary"
            >
              <span>
                <span className="font-semibold text-wf-primary">Edit this place</span> · on your Official map
              </span>
              <ChevronRight size={14} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
            </button>
          )}
          <RoutePreviewCard
            roleGate={roleGate && role ? role.onChange : undefined}
            forStaff={role?.value === "working"}
            nearStarts={nearStarts}
            onPickStart={onPickStart}
            onSnapSign={onSnapSign}
            onScanQR={onScanQR}
            start={start}
            onEditOrigin={onEditOrigin}
            onResetOrigin={onResetOrigin}
            onSwapEnds={onSwapEnds}
            destination={destination}
            route={route}
            routeLoading={routeLoading}
            floorNaming={venue.floorNaming}
            expanded={expanded}
            gpsStatus={gpsStatus}
            positionAccuracy={positionAccuracy}
            travelMode={travelMode}
            onTravelModeChange={onTravelModeChange}
            routePreference={routePreference}
            onChangeRoutePreference={onChangeRoutePreference}
            alwaysStepFree={alwaysStepFree}
            onChangeAlwaysStepFree={onChangeAlwaysStepFree}
            staffRoutes={staffRoutes}
            routeOptions={routeOptions}
            onStart={onStart}
            onStop={onStop}
            onShare={onShare}
          />
          </>
        ) : (
          <>
            {!isNavigating && <SiriTip />}
            {!roleGate && <NearbyList nearby={nearby} currentFloor={currentFloor} floorNaming={venue.floorNaming} onSelect={onSelectDestination} />}
            {/* The asks come after what a visitor came for: one quiet line
                each, under the list. */}
            {(!isNavigating && onSnapMap && !snapMapUnmapped && !snapMapPartial) || inviteHospital ? (
              <div className="mt-3 flex flex-col gap-0.5 border-t border-wf-border-faint pt-2">
                {!isNavigating && onSnapMap && !snapMapUnmapped && !snapMapPartial && (
                  <button onClick={onSnapMap} className="flex items-center gap-2 py-1.5 text-left text-xs text-wf-muted hover:text-wf-primary" lang={lang} dir="auto">
                    <Camera size={13} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      {tr("Something missing from this map?")} <span className="font-semibold text-wf-primary">{tr("Send us a photo")}</span>
                    </span>
                  </button>
                )}
                {inviteHospital && (
                  <a
                    href={hospitalSignupUrl(venue.id)}
                    {...(hospitalSignupUrl(venue.id).startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                    className="flex items-center gap-2 py-1.5 text-xs text-wf-muted hover:text-wf-primary"
                  >
                    <BadgeCheck size={13} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      Work here? <span className="font-semibold text-wf-primary">Make this map Official</span>
                    </span>
                  </a>
                )}
              </div>
            ) : null}
          </>
        )}
      </div>

      {showMapTools && !isNavigating && (
        <div className="flex flex-col border-t border-wf-border-faint">
          <button onClick={onMapArea} className="flex items-center gap-3 px-6 py-3.5 text-left">
            <span className="flex h-[38px] w-[38px] flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-wf-primary to-wf-teal">
              <ClipboardList size={17} className="text-white" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-wf-ink">Map area</p>
              <p className="truncate text-xs text-wf-muted">Walk through with your camera</p>
            </div>
            <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" />
          </button>
          <button onClick={onUploadPlan} className="flex items-center gap-3 px-6 py-3.5 text-left">
            <span className="flex h-[38px] w-[38px] flex-shrink-0 items-center justify-center rounded-full bg-wf-surface">
              <UploadCloud size={17} className="text-wf-primary" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-wf-ink">Upload plan</p>
              <p className="truncate text-xs text-wf-muted">Add an existing floor plan</p>
            </div>
            <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" />
          </button>
        </div>
      )}
    </div>
  )
}

function NearbyList({
  nearby,
  currentFloor,
  floorNaming,
  onSelect,
}: {
  nearby: NearbyItem[]
  currentFloor: number
  floorNaming?: FloorNaming
  onSelect: (w: Waypoint) => void
}) {
  const { tr } = useT()
  if (nearby.length === 0) return null
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-wf-faint">{tr("Nearby on this floor")}</p>
      <div className="flex flex-col">
        {nearby.map((w) => (
          <button
            key={w.id}
            onClick={() => onSelect(w)}
            className="flex items-center gap-3 border-b border-wf-border-faint py-2.5 text-left last:border-b-0 hover:bg-[#F7FAFD]"
          >
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[11px] bg-wf-surface text-base">
              {WAYPOINT_TYPE_ICONS[w.type]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-wf-ink">{w.name}</p>
              <p className="truncate text-xs text-wf-muted">{floorLabel(currentFloor, floorNaming)}{waypointDetail(w) ? ` · ${waypointDetail(w)}` : ""}</p>
            </div>
            <span className="flex-shrink-0 font-display text-[12.5px] font-semibold text-wf-primary">
              {fmtDistance(w.distanceM)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

// Shown instead of the route preview when the walker's live GPS fix is far from
// the venue but they picked somewhere *inside* it — a 27km "walking route" into
// a hospital ward helps nobody. Offers a preview from the venue itself, or an
// explicit opt-in to the long route (they might genuinely be walking there).
function FarFromVenueCard({
  venue,
  destination,
  distanceM,
  onPreviewFromVenue,
  onRouteFromHereAnyway,
  onStop,
}: {
  venue: Venue
  destination: Waypoint
  distanceM: number
  onPreviewFromVenue: () => void
  onRouteFromHereAnyway: () => void
  onStop: () => void
}) {
  const { tr, lang } = useT()
  return (
    <div className="rounded-[18px] border border-wf-border p-[18px] shadow-[0_10px_30px_rgba(11,27,46,0.08)]">
      <div className="mb-3.5 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-wf-teal-tint text-lg">
            {WAYPOINT_TYPE_ICONS[destination.type]}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15.5px] font-semibold text-wf-ink">{destination.name}</p>
            <p className="truncate text-xs text-wf-muted">{floorLabel(destination.floor, venue.floorNaming)} · {venue.name}</p>
          </div>
        </div>
        <button onClick={onStop} aria-label={tr("Clear destination")} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <X size={15} />
        </button>
      </div>

      <div className="mb-4 rounded-[14px] border border-[#F0E3B4] bg-[#FFFAEA] px-3.5 py-3">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#8A6D1A]" lang={lang} dir="auto">
          <MapPin size={14} /> {tr("You’re {distance} from {venue}", { distance: fmtDistance(distanceM), venue: venue.name })}
        </p>
        <p className="mt-1 text-[12.5px] leading-snug text-[#9C8137]" lang={lang} dir="auto">
          {tr("Indoor directions start making sense once you arrive. Preview the route from the venue, or keep routing from where you are now.")}
        </p>
      </div>

      <div className="flex flex-col gap-2.5">
        <button
          onClick={onPreviewFromVenue}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-wf-primary py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)]"
        >
          <Building size={16} />
          {tr("Preview from {venue}", { venue: venue.name })}
        </button>
        <button
          onClick={onRouteFromHereAnyway}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-wf-border py-3 text-sm font-semibold text-wf-ink"
        >
          <Navigation size={16} />
          {tr("Route from my location anyway")}
        </button>
      </div>
    </div>
  )
}

const TRAVEL_MODES: { mode: TravelMode; Icon: typeof PersonStanding }[] = [
  { mode: "walking", Icon: PersonStanding },
  { mode: "cycling", Icon: Bike },
  { mode: "driving", Icon: Car },
]

function RoutePreviewCard({
  roleGate,
  forStaff = false,
  nearStarts,
  onPickStart,
  onSnapSign,
  onScanQR,
  start,
  onEditOrigin,
  onResetOrigin,
  onSwapEnds,
  destination,
  route,
  routeLoading,
  floorNaming,
  expanded,
  gpsStatus,
  positionAccuracy,
  travelMode,
  onTravelModeChange,
  routePreference,
  onChangeRoutePreference,
  alwaysStepFree,
  onChangeAlwaysStepFree,
  staffRoutes,
  routeOptions,
  onStart,
  onStop,
  onShare,
}: {
  // Set while the person has not said Visiting or Working here (a shared
  // link opened straight to a place): they say so here before starting.
  roleGate?: (r: HospitalRole) => void
  // Working here: sending a family the directions is one tap.
  forStaff?: boolean
  nearStarts: Waypoint[]
  onPickStart?: (w: Waypoint) => void
  onSnapSign?: () => void
  onScanQR: () => void
  start: RouteStart
  onEditOrigin: () => void
  onResetOrigin: () => void
  onSwapEnds: () => void
  destination: Waypoint
  route: Route
  routeLoading: boolean
  floorNaming?: FloorNaming
  expanded: boolean
  gpsStatus: "requesting" | "active" | "denied"
  positionAccuracy: number
  travelMode: TravelMode
  onTravelModeChange: (m: TravelMode) => void
  routePreference: RoutePreference
  onChangeRoutePreference: (p: RoutePreference) => void
  alwaysStepFree: boolean
  onChangeAlwaysStepFree: (v: boolean) => void
  // "I work here": null where the venue has no staff-only areas.
  staffRoutes: { on: boolean; onChange: (v: boolean) => void } | null
  routeOptions: RouteOptionPair | null
  onStart: () => void
  onStop: () => void
  onShare: () => void
}) {
  const { tr, lang } = useT()
  const modeButton: Record<TravelMode, string> = { walking: tr("Walk"), cycling: tr("Cycle"), driving: tr("Drive") }
  const modeLabel: Record<TravelMode, string> = { walking: tr("walking"), cycling: tr("cycling"), driving: tr("driving") }
  const hasArrivalInfo = !!(destination.hours || destination.arrivalNotes || destination.typicalWait)
  const isOpen = destination.hours?.toLowerCase().includes("open") ?? false
  // Phones peek the destination header + Start button and fold away the options
  // so the previewed route is visible on the map; the grab handle expands them.
  const detail = expanded ? "" : "hidden lg:block"
  // A journey out of the building (an address, or directions to the hospital)
  // is handed to the phone's maps app (src/lib/maps-handoff.ts), and its time
  // and distance count only from where the walker really is. Without that,
  // the card says it does not know rather than showing a route of no length.
  const outdoor = isOutdoorDestination(destination)
  const known = !outdoor || startIsReal(start, positionAccuracy)
  const timeText = routeLoading ? "…" : known ? formatMinutes(route) : UNKNOWN
  const distanceText = routeLoading ? "…" : known && route.totalDistance > 0 ? fmtDistance(route.totalDistance) : UNKNOWN
  const provider: MapsProvider = preferredMapsProvider(typeof navigator === "undefined" ? "" : navigator.userAgent)
  const other: MapsProvider = provider === "apple" ? "google" : "apple"

  return (
    <div className="rounded-[18px] border border-wf-border p-[18px] shadow-[0_10px_30px_rgba(11,27,46,0.08)]">
      <div className="mb-3.5 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-wf-teal-tint text-lg">
            {WAYPOINT_TYPE_ICONS[destination.type]}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15.5px] font-semibold text-wf-ink">{outdoor ? placeName(destination) : destination.name}</p>
            <p className="truncate text-xs text-wf-muted">
              {outdoor
                ? destination.description ?? destination.name
                : `${floorLabel(destination.floor, floorNaming)}${waypointDetail(destination) ? ` · ${waypointDetail(destination)}` : ""}`}
            </p>
          </div>
        </div>
        <button onClick={onStop} aria-label={tr("Clear destination")} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <X size={15} />
        </button>
      </div>

      {/* Folded on a phone, the card still says where the walk starts and how
          long it is — the two things that were hidden until now — and the start
          is a tap away. Unfolded, the From/To block below carries this. */}
      {!expanded && outdoor && (
        <p className="mb-3.5 rounded-xl bg-wf-surface px-3 py-2 text-[13px] text-wf-body lg:hidden" lang={lang} dir="auto">
          {known ? (
            <>
              {tr("From")} <span className="font-semibold text-wf-ink">{start.label}</span> · <span className="font-semibold text-wf-ink">{timeText} · {distanceText}</span>
            </>
          ) : (
            tr("Turn on location to see how far you are")
          )}
        </p>
      )}
      {!expanded && !outdoor && (
        <button
          onClick={onEditOrigin}
          className="mb-3.5 flex w-full items-center gap-2 rounded-xl bg-wf-surface px-3 py-2 text-left lg:hidden"
        >
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full border-2 border-[#CFE3FA] bg-wf-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-[13px] text-wf-body" dir="auto">
            {tr("From")} <span className="font-semibold text-wf-ink">{start.label}</span>
          </span>
          <span className="flex-shrink-0 text-[13px] font-semibold text-wf-ink">
            {routeLoading ? "…" : `${timeText} · ${distanceText}`}
          </span>
          <Pencil size={12} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
        </button>
      )}

      {/* One question at a time: who they are first, then where. */}
      {!outdoor && !roleGate && start.uncertain && onPickStart && (
        <WhereAreYou start={start} places={nearStarts.filter((w) => w.id !== destination.id && w.id !== start.waypoint?.id)} onPick={onPickStart} onSnapSign={onSnapSign} onScanQR={onScanQR} />
      )}

      <div className={detail}>
      {hasArrivalInfo && (
        <div className="mb-4">
          {destination.hours && (
            <div className="mb-2 flex items-center gap-2">
              <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                isOpen ? "bg-wf-green-tint text-wf-green-text" : "bg-wf-surface text-wf-muted"
              }`}>
                {isOpen && <span className="h-1.5 w-1.5 rounded-full bg-wf-green" />}
                {destination.hours}
              </span>
            </div>
          )}
          {destination.arrivalNotes && (
            <div className="rounded-[14px] border border-[#D9E9FB] bg-[#F2F8FF] px-3.5 py-3">
              <p className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-wf-primary">
                <Info size={13} /> {tr("When you arrive")}
              </p>
              <p className="text-[13.5px] leading-snug text-wf-body">{destination.arrivalNotes}</p>
            </div>
          )}
          {destination.typicalWait && (
            <div className="mt-2 flex items-center justify-between rounded-[14px] border border-wf-border px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-[13.5px] text-wf-body">🕐 {tr("Typical wait")}</span>
              <span className="font-display text-[13px] font-semibold text-wf-ink">{destination.typicalWait}</span>
            </div>
          )}
        </div>
      )}

      {(outdoor || route.outdoor) && (
        <div className="mb-3 flex gap-2">
          {TRAVEL_MODES.map(({ mode, Icon }) => {
            const active = mode === travelMode
            return (
              <button
                key={mode}
                onClick={() => onTravelModeChange(mode)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-colors ${
                  active ? "border-wf-primary bg-wf-primary text-white" : "border-wf-border text-wf-muted"
                }`}
              >
                <Icon size={14} />
                {modeButton[mode]}
              </button>
            )
          })}
        </div>
      )}

      {/* The maps app starts from the phone's own location, so a From row
          would only mislead on a journey that leaves the building. */}
      {!outdoor && (
        <RouteEndpoints
          start={start}
          destination={destination}
          floorNaming={floorNaming}
          onEditOrigin={onEditOrigin}
          onResetOrigin={onResetOrigin}
          onSwapEnds={onSwapEnds}
        />
      )}

      {routeOptions ? (
        <RouteChoice
          routeOptions={routeOptions}
          routePreference={routePreference}
          onChangeRoutePreference={onChangeRoutePreference}
          alwaysStepFree={alwaysStepFree}
          onChangeAlwaysStepFree={onChangeAlwaysStepFree}
          staffRoutes={staffRoutes}
          activeSteps={route.steps}
        />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2">
            <StatTile label={routeLoading ? "…" : outdoor ? modeLabel[travelMode] : tr("walking")} value={timeText} />
            <StatTile
              label={outdoor ? tr("distance") : route.floorChanges > 1 ? tr("{n} floor changes", { n: route.floorChanges }) : route.floorChanges === 1 ? tr("1 floor change") : tr("same floor")}
              value={distanceText}
            />
            {/* The real fix, not a number typed into the design: what the
                positioning actually reports right now. */}
            <StatTile
              label={gpsStatus !== "active" ? tr("location") : positionAccuracy === 0 ? tr("demo position") : tr("position")}
              value={gpsStatus === "requesting" ? tr("finding…") : gpsStatus === "denied" ? tr("off") : positionAccuracy === 0 ? tr("virtual") : tr("±{n} m", { n: Math.round(positionAccuracy) })}
            />
          </div>
          {/* The drawn line is a direction guide, not a precise path: indoors
              because this venue has no mapped corridors on this leg; outdoors
              (an address, or directions to a hospital's site) because street
              routing is not configured on this deployment. Say which. */}
          {outdoor && !routeLoading && (
            <p className="mb-4 rounded-xl bg-wf-surface px-3 py-2.5 text-[12.5px] leading-snug text-wf-body" lang={lang} dir="auto">
              {known ? "" : `${tr("Turn on location to see how far you are.")} `}
              {tr("{app} gives step-by-step directions there, with live traffic and public transport.", { app: MAPS_PROVIDER_NAMES[provider] })}
            </p>
          )}
          {!outdoor && route.approximate && !routeLoading && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5">
              <MapPin size={14} className="mt-0.5 flex-shrink-0 text-amber-600" aria-hidden="true" />
              <p className="text-[12px] leading-snug text-amber-700" lang={lang} dir="auto">
                {tr("Approximate direction — corridors aren’t mapped inside this building yet, so follow the on-site signs for the exact route.")}
              </p>
            </div>
          )}
        </>
      )}
      </div>

      {roleGate && !outdoor && <RoleAsk onChoose={roleGate} />}

      <div className="flex gap-2.5">
        {outdoor ? (
          <a
            href={mapsDirectionsUrl(provider, destination.coordinates, travelMode)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-wf-primary py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)]"
          >
            <Navigation size={16} aria-hidden="true" />
            {tr("Open in {app}", { app: MAPS_PROVIDER_NAMES[provider] })}
          </a>
        ) : (
          <button
            onClick={onStart}
            disabled={!!roleGate}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-wf-primary py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)] disabled:bg-[#9DB9DD] disabled:shadow-none"
          >
            {routeLoading ? <Loader2 size={16} className="animate-spin" /> : <Navigation size={16} />}
            {routeLoading ? tr("Finding route…") : routeOptions ? (routePreference === "fastest" ? tr("Start fastest route") : tr("Start step-free route")) : tr("Start")}
          </button>
        )}
        <button
          onClick={onShare}
          aria-label={tr("Share this destination")}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-wf-border text-wf-ink"
        >
          <Share2 size={17} />
        </button>
      </div>
      {forStaff && !outdoor && (
        <button
          onClick={onShare}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-wf-border py-2.5 text-[13px] font-semibold text-wf-ink hover:border-wf-primary hover:text-wf-primary"
        >
          <Share2 size={14} aria-hidden="true" />
          <span lang={lang} dir="auto">{tr("Send these directions to a patient or family")}</span>
        </button>
      )}
      {outdoor && (
        <a
          href={mapsDirectionsUrl(other, destination.coordinates, travelMode)}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2.5 flex items-center justify-center gap-1.5 text-[12.5px] font-semibold text-wf-muted hover:text-wf-primary"
        >
          {tr("Or open in {app}", { app: MAPS_PROVIDER_NAMES[other] })} <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
    </div>
  )
}

// The first thing at a hospital: who the map is for. Two clear cards, no
// wrong answer, and a word that it can be changed later. Search, the quick
// buttons and starting a route wait for it (src/lib/audience.ts).
function RoleWelcome({ venueName, onChoose }: { venueName: string; onChoose: (r: HospitalRole) => void }) {
  const { tr, lang } = useT()
  return (
    <section aria-labelledby="role-welcome-title" className="rounded-[18px] border border-[#DCE8F6] bg-gradient-to-b from-[#F4F8FD] to-white p-4">
      <p id="role-welcome-title" className="text-[16px] font-semibold leading-snug text-wf-ink" lang={lang} dir="auto">
        {tr("Welcome to {venue}", { venue: venueName })}
      </p>
      <p className="mt-1 text-[13px] leading-snug text-wf-muted" lang={lang} dir="auto">
        {tr("Who are you here as? Findway will show you the right places and the right ways.")}
      </p>
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <RoleCard
          emoji="👨‍👩‍👧"
          tint="bg-[#E3F7F5]"
          title={tr("Visiting")}
          detail={tr("Patients, family and friends")}
          onClick={() => onChoose("visiting")}
        />
        <RoleCard
          emoji="🩺"
          tint="bg-[#E7F0FC]"
          title={tr("Working here")}
          detail={tr("Staff, students and volunteers")}
          onClick={() => onChoose("working")}
        />
      </div>
      <p className="mt-3 text-center text-[11.5px] text-wf-faint" lang={lang} dir="auto">
        {tr("You can change this at any time.")}
      </p>
    </section>
  )
}

function RoleCard({ emoji, tint, title, detail, onClick }: { emoji: string; tint: string; title: string; detail: string; onClick: () => void }) {
  const { lang } = useT()
  return (
    <button
      onClick={onClick}
      className="group flex min-h-[132px] flex-col items-start rounded-[16px] border border-wf-border bg-white p-3.5 text-left shadow-[0_2px_10px_rgba(11,27,46,0.05)] transition hover:-translate-y-0.5 hover:border-wf-primary hover:shadow-[0_8px_22px_rgba(10,93,194,0.14)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wf-primary active:translate-y-0"
    >
      <span className={`flex h-11 w-11 items-center justify-center rounded-[13px] text-[22px] ${tint}`} aria-hidden="true">
        {emoji}
      </span>
      <span className="mt-2.5 text-[15px] font-semibold text-wf-ink" lang={lang} dir="auto">{title}</span>
      <span className="mt-0.5 text-[12px] leading-snug text-wf-muted" lang={lang} dir="auto">{detail}</span>
    </button>
  )
}

// A link opened straight to a place, before the choice: asked in the route
// card, and Start waits for it.
function RoleAsk({ onChoose }: { onChoose: (r: HospitalRole) => void }) {
  const { tr, lang } = useT()
  const btn = "flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-wf-border bg-white py-2.5 text-[13px] font-semibold text-wf-ink hover:border-wf-primary"
  return (
    <div className="mb-3 rounded-xl border border-[#DCE8F6] bg-[#F4F8FD] px-3 py-2.5">
      <p className="mb-2 text-[13px] font-semibold text-wf-ink" lang={lang} dir="auto">{tr("Who are you here as?")}</p>
      <div className="flex gap-2">
        <button onClick={() => onChoose("visiting")} className={btn}>
          <span aria-hidden="true">👨‍👩‍👧</span>
          <span lang={lang} dir="auto">{tr("Visiting")}</span>
        </button>
        <button onClick={() => onChoose("working")} className={btn}>
          <span aria-hidden="true">🩺</span>
          <span lang={lang} dir="auto">{tr("Working here")}</span>
        </button>
      </div>
    </div>
  )
}

// Once chosen: a small switch, so it can be changed in one tap.
function RoleSwitch({ value, onChange }: { value: HospitalRole; onChange: (r: HospitalRole) => void }) {
  const { tr, lang } = useT()
  const seg = (on: boolean) =>
    `flex-1 rounded-[9px] px-2.5 py-1 text-[12.5px] font-semibold transition-colors ${on ? "bg-white text-wf-ink shadow-[0_1px_4px_rgba(11,27,46,0.12)]" : "text-wf-muted hover:text-wf-ink"}`
  return (
    <div role="radiogroup" aria-label={tr("Who is the map for?")} className="flex rounded-[11px] bg-wf-surface p-0.5" lang={lang}>
      <button role="radio" aria-checked={value === "visiting"} onClick={() => onChange("visiting")} className={seg(value === "visiting")} dir="auto">
        <span aria-hidden="true">👨‍👩‍👧 </span>
        {tr("Visiting")}
      </button>
      <button role="radio" aria-checked={value === "working"} onClick={() => onChange("working")} className={seg(value === "working")} dir="auto">
        <span aria-hidden="true">🩺 </span>
        {tr("Working here")}
      </button>
    </div>
  )
}

// "Where are you now?": shown when the start is a guess (location rough or off
// indoors, or the entrance they came in by). One tap on a place they can see,
// a photo of the nearest sign, or a poster's code makes it exact.
function WhereAreYou({
  start,
  places,
  onPick,
  onSnapSign,
  onScanQR,
}: {
  start: RouteStart
  places: Waypoint[]
  onPick: (w: Waypoint) => void
  onSnapSign?: () => void
  onScanQR: () => void
}) {
  const { tr, lang } = useT()
  const chip = "flex flex-shrink-0 items-center gap-1.5 rounded-full border border-wf-border bg-white px-3 py-1.5 text-[12.5px] font-medium text-wf-ink hover:border-wf-primary"
  return (
    <div className="mb-3.5 rounded-xl border border-[#D6E6FA] bg-[#F4F8FD] px-3 py-2.5">
      <p className="text-[13px] font-semibold text-wf-ink" lang={lang} dir="auto">
        {start.kind === "arrived" ? tr("Still near {place}?", { place: start.label }) : tr("Where are you now?")}
      </p>
      <p className="mb-2 text-[11.5px] text-wf-muted" lang={lang} dir="auto">
        {start.kind === "arrived" ? tr("If not, tap where you are, or photograph the nearest sign.") : tr("Tap a place you can see, or photograph the nearest sign.")}
      </p>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
        {onSnapSign && (
          <button onClick={onSnapSign} className={`${chip} border-wf-primary text-wf-primary`}>
            <Camera size={13} aria-hidden="true" /> {tr("Snap a sign")}
          </button>
        )}
        {places.map((w) => (
          <button key={w.id} onClick={() => onPick(w)} className={chip} dir="auto">
            <span aria-hidden="true">{WAYPOINT_TYPE_ICONS[w.type]}</span>
            <span className="max-w-[150px] truncate">{w.name}</span>
          </button>
        ))}
        <button onClick={onScanQR} className={chip}>
          <QrCode size={13} aria-hidden="true" /> {tr("Scan a code")}
        </button>
      </div>
    </div>
  )
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-wf-surface px-2.5 py-2.5 text-center">
      <p className="font-display text-[15px] font-bold text-wf-ink">{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-wf-muted" dir="auto">{label}</p>
    </div>
  )
}

// The route's two ends, each said plainly. The From row is a button: tap it to
// start somewhere else — the Main Entrance before you've arrived, or a ward
// you're leaving — and when the start is a stand-in for an unknown position
// (location off), it says so rather than claiming to be "Your location". A
// swap turns the journey round; a reset returns the start to the default.
function RouteEndpoints({
  start,
  destination,
  floorNaming,
  onEditOrigin,
  onResetOrigin,
  onSwapEnds,
}: {
  start: RouteStart
  destination: Waypoint
  floorNaming?: FloorNaming
  onEditOrigin: () => void
  onResetOrigin: () => void
  onSwapEnds: () => void
}) {
  const { tr } = useT()
  const canSwap = !!start.waypoint
  return (
    <div className="mb-4 flex items-stretch gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0">
        <div className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full border-2 border-[#CFE3FA] bg-wf-primary" aria-hidden="true" />
          <button
            onClick={onEditOrigin}
            aria-label={tr("Starting point: {place}. Change", { place: start.label })}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-left hover:bg-[#F7FAFD]"
          >
            <span className="w-9 flex-shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-wf-muted">{tr("From")}</span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-[13.5px] ${start.kind === "live" ? "text-wf-body" : "font-medium text-wf-ink"}`}>{start.label}</span>
              {(start.note || start.waypoint) && (
                <span className="block truncate text-[11.5px] text-wf-muted">
                  {start.note ? tr("{note} · tap to change", { note: tr(start.note) }) : floorLabel(start.waypoint!.floor, floorNaming)}
                </span>
              )}
            </span>
            <Pencil size={12} className="flex-shrink-0 text-wf-faint group-hover:text-wf-primary" aria-hidden="true" />
          </button>
          {start.kind === "chosen" && (
            <button
              onClick={onResetOrigin}
              aria-label={tr("Start from my location instead")}
              className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-wf-faint hover:bg-wf-surface hover:text-wf-ink"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <div className="ml-[5px] h-[14px] w-0.5 bg-wf-border" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full border-2 border-[#CFF3EF] bg-wf-teal" aria-hidden="true" />
          <span className="flex min-w-0 flex-1 items-center gap-2 py-1">
            <span className="w-9 flex-shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-wf-muted">{tr("To")}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-wf-ink">{destination.name}</span>
              <span className="block truncate text-[11.5px] text-wf-muted">{floorLabel(destination.floor, floorNaming)}</span>
            </span>
          </span>
        </div>
      </div>
      <button
        onClick={onSwapEnds}
        disabled={!canSwap}
        aria-label={tr("Swap start and destination")}
        title={canSwap ? tr("Swap start and destination") : tr("Pick a starting place to swap")}
        className="flex w-9 flex-shrink-0 items-center justify-center self-center rounded-full border border-wf-border text-wf-body hover:border-wf-primary hover:text-wf-primary disabled:cursor-not-allowed disabled:opacity-35 h-9"
      >
        <ArrowUpDown size={15} aria-hidden="true" />
      </button>
    </div>
  )
}

function RouteChoice({
  routeOptions,
  routePreference,
  onChangeRoutePreference,
  alwaysStepFree,
  onChangeAlwaysStepFree,
  staffRoutes,
  activeSteps,
}: {
  routeOptions: RouteOptionPair
  routePreference: RoutePreference
  onChangeRoutePreference: (p: RoutePreference) => void
  alwaysStepFree: boolean
  onChangeAlwaysStepFree: (v: boolean) => void
  // "I work here": null where the venue has no staff-only areas.
  staffRoutes: { on: boolean; onChange: (v: boolean) => void } | null
  activeSteps: RouteStep[]
}) {
  const { tr, lang } = useT()
  const cardClass = (on: boolean) =>
    `flex w-full items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-4 py-[13px] text-left transition-colors ${
      on ? "border-wf-teal bg-[#F2FBF9] shadow-[0_6px_18px_rgba(15,181,174,0.15)]" : "border-wf-border bg-white"
    }`

  const fastestFloorChange = routeOptions.fastest.steps.find((s) => s.floorChange)?.floorChange
  const stepfreeFloorChange = routeOptions.stepfree.steps.find((s) => s.floorChange)?.floorChange

  return (
    <div className="mb-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-wf-faint">{tr("Choose a route")}</p>
      <div className="flex flex-col gap-2.5">
        <button className={cardClass(routePreference === "fastest")} onClick={() => onChangeRoutePreference("fastest")}>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-wf-ink">{tr("Fastest")}</p>
            <p className="truncate text-xs text-wf-muted">
              {fastestFloorChange?.via === "stairs" ? tr("Includes stairs") : tr("Via lift")}
            </p>
          </div>
          <div className="flex-shrink-0 text-right">
            <p className="font-display text-[17px] font-bold text-wf-ink">{formatMinutes(routeOptions.fastest)}</p>
            <p className="text-[11.5px] text-wf-muted">{fmtDistance(routeOptions.fastest.totalDistance)}</p>
          </div>
        </button>
        <button className={cardClass(routePreference === "stepfree")} onClick={() => onChangeRoutePreference("stepfree")}>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold text-wf-ink">
              {tr("Step-free")}
              <span className="rounded-full bg-wf-teal px-2 py-[2px] text-[10.5px] font-bold text-white">{tr("RECOMMENDED")}</span>
            </p>
            <p className="truncate text-xs text-wf-muted">
              {stepfreeFloorChange ? tr("Via lift, no stairs") : tr("No floor change")}
            </p>
          </div>
          <div className="flex-shrink-0 text-right">
            <p className="font-display text-[17px] font-bold text-wf-ink">{formatMinutes(routeOptions.stepfree)}</p>
            <p className="text-[11.5px] text-wf-muted">{fmtDistance(routeOptions.stepfree.totalDistance)}</p>
          </div>
        </button>
      </div>

      <div className="mt-3 rounded-[14px] border border-wf-border-faint bg-[#F7FAFD] px-4 py-3.5">
        <div className="mb-2.5 flex justify-end">
          <LanguageButton />
        </div>
        {activeSteps.filter((s) => !s.instruction.startsWith("You have arrived")).map((s, i) => (
          <div key={i} className={`flex items-start gap-2.5 ${i > 0 ? "mt-2" : ""}`}>
            <span className="flex h-[22px] w-[22px] flex-shrink-0 items-center justify-center rounded-full bg-[#E7F2FF] font-display text-[11px] font-bold text-wf-primary">
              {i + 1}
            </span>
            <StepText step={s} lang={lang} className="block min-w-0 flex-1 text-[13.5px] leading-snug text-wf-body" />
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-[13.5px] text-wf-body" lang={lang} dir="auto">{tr("Always prefer step-free routes")}</span>
        <Toggle on={alwaysStepFree} onChange={onChangeAlwaysStepFree} />
      </div>
      {staffRoutes && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="min-w-0" lang={lang} dir="auto">
            <span className="block text-[13.5px] text-wf-body">{tr("I work here — use staff routes")}</span>
            <span className="block text-xs text-wf-muted">{tr("Includes staff-only corridors, and says when a step uses one")}</span>
          </span>
          <Toggle on={staffRoutes.on} onChange={staffRoutes.onChange} aria-label={tr("I work here — use staff routes")} />
        </div>
      )}
    </div>
  )
}

// "Can't go this way": a staff-only door, a locked one, a closed corridor.
// One tap on the reason finds another way at once and tells the map, which
// learns from it once enough people say the same (src/lib/learning).
const BLOCK_CHOICES: BlockReason[] = ["staff", "locked", "closed", "other"]

function BlockedWay({ onBlocked }: { onBlocked: (reason: BlockReason) => void }) {
  const { tr, lang } = useT()
  const blockLabel: Record<BlockReason, string> = { staff: tr("Staff only"), locked: tr("Locked"), closed: tr("Closed"), other: tr("Something else") }
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="-mt-2 mb-3 text-[12.5px] font-semibold text-wf-primary underline-offset-2 hover:underline">
        {tr("Can’t go this way?")}
      </button>
    )
  }
  return (
    <div className="-mt-1 mb-4 rounded-[14px] border border-wf-border-faint bg-[#F7FAFD] px-3.5 py-3">
      <p className="mb-2 text-[13px] text-wf-body" lang={lang} dir="auto">{tr("What’s in the way? We’ll find another route.")}</p>
      <div className="flex flex-wrap gap-2">
        {BLOCK_CHOICES.map((reason) => (
          <button
            key={reason}
            onClick={() => {
              setOpen(false)
              onBlocked(reason)
            }}
            className="rounded-full border border-wf-border bg-white px-3 py-1.5 text-[12.5px] font-semibold text-wf-ink hover:border-wf-primary"
          >
            {blockLabel[reason]}
          </button>
        ))}
        <button onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 text-[12.5px] text-wf-muted">
          {tr("Cancel")}
        </button>
      </div>
    </div>
  )
}

// Shortest signed turn from `heading` to `target`, in (-180, 180]: positive
// means the target is to the right of where the phone points.
function relativeAngle(target: number, heading: number): number {
  return ((((target - heading) % 360) + 540) % 360) - 180
}

// The current step's arrow. With a compass fix it points the way to go
// relative to the way the phone is facing — the same cue the camera overlay
// gives — and its label says so. Without one it falls back to the compass
// direction named in the instruction, so it is never just a generic icon.
function StepIcon({ step, heading }: { step: RouteStep; heading: number | null }) {
  if (step.instruction.includes("arrived")) return <CheckCircle2 size={24} className="text-white" aria-hidden="true" />
  if (step.floorChange) {
    const up = step.floorChange.to > step.floorChange.from
    const Icon = step.floorChange.to === step.floorChange.from ? ArrowUpDown : up ? ArrowUp : ArrowDown
    return <Icon size={24} className="text-white" aria-hidden="true" />
  }
  const directional = step.distance > 0 || /^Head/.test(step.instruction)
  if (directional && heading != null) {
    const rel = relativeAngle(step.heading, heading)
    return (
      <ArrowUp
        size={24}
        className="text-white transition-transform duration-300 ease-out"
        style={{ transform: `rotate(${rel}deg)` }}
        aria-hidden="true"
      />
    )
  }
  const t = step.instruction.toLowerCase()
  if (t.includes("north-east") || t.includes("south-east")) return <ArrowUpRight size={24} className="text-white" aria-hidden="true" />
  if (t.includes("north-west") || t.includes("south-west")) return <ArrowUpLeft size={24} className="text-white" aria-hidden="true" />
  if (t.includes("north")) return <ArrowUp size={24} className="text-white" aria-hidden="true" />
  if (t.includes("south")) return <ArrowDown size={24} className="text-white" aria-hidden="true" />
  if (t.includes("east")) return <ArrowRight size={24} className="text-white" aria-hidden="true" />
  if (t.includes("west")) return <ArrowLeft size={24} className="text-white" aria-hidden="true" />
  return <Navigation size={24} className="text-white" aria-hidden="true" />
}

function NavigatingSummary({
  destination,
  route,
  currentStepIndex,
  floorNaming,
  expanded,
  heading,
  spokenDirections,
  speechSupported,
  onChangeSpokenDirections,
  onStop,
  onBlocked,
  onScanQR,
  onOpenCamera,
  onStepChange,
}: {
  destination: Waypoint
  route: Route
  currentStepIndex: number
  floorNaming?: FloorNaming
  expanded: boolean
  heading: number | null
  spokenDirections: boolean
  speechSupported: boolean
  onChangeSpokenDirections: (on: boolean) => void
  onStop: () => void
  onBlocked?: (reason: BlockReason) => void
  onScanQR: () => void
  onOpenCamera: () => void
  onStepChange: (index: number) => void
}) {
  const step = route.steps[currentStepIndex] ?? route.steps[route.steps.length - 1]
  const isArrived = step.instruction.includes("arrived")
  const { tr, lang } = useT()
  // Steps move on by themselves as the walker's position reaches each one, but
  // indoors the position often cannot tell, so they can also be stepped
  // through by hand, or picked from the list.
  const canBack = currentStepIndex > 0
  const canNext = currentStepIndex < route.steps.length - 1
  const [showSteps, setShowSteps] = useState(false)
  // On phones the sheet collapses to a peek so the map is visible while walking:
  // the destination header and the current-step banner stay, the details drop
  // away. The grab handle brings them back. lg+ always shows everything.
  const detail = expanded ? "" : "hidden lg:block"

  return (
    <div className="rounded-[18px] border border-wf-border p-[18px] shadow-[0_10px_30px_rgba(11,27,46,0.08)]">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-wf-teal-tint text-lg">
            {WAYPOINT_TYPE_ICONS[destination.type]}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15.5px] font-semibold text-wf-ink">{destination.name}</p>
            <p className="text-xs text-wf-muted" lang={lang} dir="auto">
              {t("stepOf", lang, { i: currentStepIndex + 1, n: route.steps.length })}
            </p>
          </div>
        </div>
        <LanguageButton compact className="ml-auto flex-shrink-0" />
        <button onClick={onStop} aria-label={tr("Stop navigating")} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <X size={15} />
        </button>
      </div>

      <div className={`mb-4 flex items-center gap-3 rounded-[14px] px-4 py-3.5 ${isArrived ? "bg-wf-green-tint" : "bg-wf-primary"}`}>
        <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full ${isArrived ? "bg-wf-green" : "bg-wf-primary-deep"}`}>
          <StepIcon step={step} heading={heading} />
        </span>
        <div className="min-w-0 flex-1">
          <StepText
            step={step}
            lang={lang}
            english
            className={`line-clamp-3 block text-[14.5px] font-semibold leading-snug ${isArrived ? "text-wf-green-text" : "text-white"}`}
            englishClassName={`mt-0.5 block text-[11.5px] leading-snug ${isArrived ? "text-wf-green-text/80" : "text-white/75"}`}
          />
          {step.distance > 0 && <p className={`text-xs ${isArrived ? "text-wf-green-text" : "text-white/80"}`}>{fmtDistance(step.distance)}</p>}
        </div>
      </div>

      <div className="mb-4 flex gap-2">
        <button
          onClick={() => onStepChange(currentStepIndex - 1)}
          disabled={!canBack}
          aria-label={tr("Previous step")}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl border border-wf-border text-[13px] font-semibold text-wf-ink disabled:opacity-40"
        >
          <ChevronLeft size={16} aria-hidden="true" /> {t("back", lang)}
        </button>
        <button
          onClick={() => onStepChange(currentStepIndex + 1)}
          disabled={!canNext}
          aria-label={tr("Next step")}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl border border-wf-primary text-[13px] font-semibold text-wf-primary disabled:border-wf-border disabled:text-wf-ink disabled:opacity-40"
        >
          {t("next", lang)} <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      {onBlocked && !isArrived && !route.outdoor && <BlockedWay onBlocked={onBlocked} />}

      <div className={detail}>
        <div className="mb-4 grid grid-cols-3 gap-2">
          <StatTile label={tr("time")} value={formatMinutes(route)} />
          <StatTile label={tr("distance")} value={route.totalDistance > 0 ? fmtDistance(route.totalDistance) : UNKNOWN} />
          <StatTile label={tr("floor")} value={floorLabel(destination.floor, floorNaming)} />
        </div>

        <button
          onClick={() => setShowSteps((v) => !v)}
          aria-expanded={showSteps}
          className="mb-3 flex w-full items-center justify-between gap-3 rounded-[14px] border border-wf-border-faint bg-[#F7FAFD] px-3.5 py-2.5 text-[13.5px] text-wf-body"
        >
          <span className="flex items-center gap-2">
            <ListOrdered size={15} className="text-wf-primary" aria-hidden="true" />
            {t("allSteps", lang)}
          </span>
          <span className="flex items-center gap-1.5 text-wf-muted">
            {route.steps.length}
            <ChevronDown size={15} className={`transition-transform ${showSteps ? "rotate-180" : ""}`} aria-hidden="true" />
          </span>
        </button>
        {showSteps && (
          <ol className="mb-4 flex flex-col gap-1">
            {route.steps.map((s, i) => (
              <li key={i}>
                <button
                  onClick={() => onStepChange(i)}
                  aria-current={i === currentStepIndex ? "step" : undefined}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left ${
                    i === currentStepIndex ? "bg-[#EEF5FD]" : "hover:bg-wf-surface"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      i === currentStepIndex ? "bg-wf-primary text-white" : i < currentStepIndex ? "bg-wf-surface text-wf-faint" : "bg-wf-surface text-wf-muted"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <StepText step={s} lang={lang} className={`block min-w-0 flex-1 text-[13px] leading-snug ${i < currentStepIndex ? "text-wf-faint" : "text-wf-ink"}`} />
                  {s.distance > 0 && <span className="flex-shrink-0 text-[12px] text-wf-muted">{fmtDistance(s.distance)}</span>}
                </button>
              </li>
            ))}
          </ol>
        )}

        {speechSupported && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-[14px] border border-wf-border-faint bg-[#F7FAFD] px-3.5 py-2.5">
            <span className="flex items-center gap-2 text-[13.5px] text-wf-body">
              <Volume2 size={15} className="text-wf-primary" aria-hidden="true" />
              {t("spoken", lang)}
            </span>
            <Toggle on={spokenDirections} onChange={onChangeSpokenDirections} aria-label={t("spoken", lang)} />
          </div>
        )}

        <div className="mb-2.5 flex gap-2.5">
          <button
            onClick={onScanQR}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-wf-primary py-2.5 text-xs font-semibold text-white"
          >
            <QrCode size={14} /> {tr("Scan to locate me")}
          </button>
          <button
            onClick={onOpenCamera}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-wf-border py-2.5 text-xs font-semibold text-wf-ink"
          >
            <Camera size={14} /> {tr("Live camera")}
          </button>
        </div>

        <button
          onClick={onStop}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-wf-border py-3 text-sm font-semibold text-wf-ink"
        >
          {tr("Stop navigating")}
        </button>
      </div>
    </div>
  )
}
