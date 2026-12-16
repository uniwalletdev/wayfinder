"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { Waypoint, Coordinates, FloorNaming, VenueSummary } from "@/lib/types"
import { WAYPOINT_TYPE_ICONS, WAYPOINT_TYPE_LABELS, waypointDetail } from "@/lib/waypoint-meta"
import { rankWaypoints, rankNearMisses, scoreWaypoint } from "@/lib/search"
import type { CrossVenueHit } from "@/lib/cross-venue-search"
import Overlay from "@/components/Overlay"
import { Search, X, ChevronRight, MapPin, Loader2, Building2, ArrowRightLeft, LocateFixed, Camera } from "lucide-react"
import { mainEntrance } from "@/lib/route-start"
import { apiUrl } from "@/lib/app-shell"
import { useT } from "@/lib/i18n/strings"
import { floorIn } from "@/lib/i18n/directions"

interface Props {
  // Which venue the search ran against — recorded with unmatched queries so
  // the venue's mappers can see what visitors looked for and didn't find.
  venueId: string
  // The hospital's name: in a search it says nothing ("MRI Stratford").
  venueName?: string
  waypoints: Waypoint[]
  // Waypoint names to surface as shortcuts, supplied by the active venue.
  quickAccess?: string[]
  // The active venue's storey numbering (e.g. GOSH's "Level 2" ground floor).
  floorNaming?: FloorNaming
  // The active venue's centre: street and place search looks only around it.
  proximity?: Coordinates
  // What the picked place is for. "destination" (default) is the everyday
  // "where to?" search; "origin" is picking a custom starting point, which only
  // changes the wording so it's clear which end of the journey is being set.
  purpose?: "origin" | "destination"
  // When choosing a starting point: whether the walker's live position is
  // known (a GPS fix, or the demo or poster anchor), and the way to start from
  // it again after a place was chosen instead.
  liveLocationAvailable?: boolean
  onUseLiveLocation?: () => void
  // Every other place the app knows, so a search for a hospital that is not
  // the open one offers to switch to it instead of "no results".
  otherVenues?: VenueSummary[]
  // The visitor's country: only hospitals in it are offered, here and from
  // the server's across-every-hospital search.
  country?: string
  onSwitchVenue?: (id: string) => void
  // Picking a place found at ANOTHER hospital (served by /api/search): the app
  // switches venue and routes to it. Only offered when choosing a destination.
  onSelectRemote?: (venueId: string, waypointId: string) => void
  // Snap the hospital map: offered where a search finds nothing, the moment a
  // visitor learns the place is missing. Absent where it does not apply.
  onSnapMap?: () => void
  onSelect: (waypoint: Waypoint) => void
  onClose: () => void
}

// A place's kind in the reader's language (the English labels in
// WAYPOINT_TYPE_LABELS stay what search matches on).
function typeLabel(type: string, tr: (en: string) => string): string {
  switch (type) {
    case "ward":
      return tr("Ward")
    case "department":
      return tr("Department")
    case "lift":
      return tr("Lift")
    case "stairs":
      return tr("Stairs")
    case "toilet":
      return tr("Toilets")
    case "exit":
      return tr("Exit / Entrance")
    case "reception":
      return tr("Reception")
    case "canteen":
      return tr("Café / Restaurant")
    case "pharmacy":
      return tr("Pharmacy")
    case "other":
      return tr("Other")
    default:
      return WAYPOINT_TYPE_LABELS[type] ?? type
  }
}

// How many other hospitals to offer for a query.
const MAX_VENUE_HITS = 5

// Searches already reported as missed while the app is open ("<venue>:<query>"),
// so searching the same thing again, even after closing search, counts once.
const loggedMisses = new Set<string>()

// Fire-and-forget: a missed search is telemetry for the venue's mappers, never
// something the visitor should wait on or see fail.
function reportSearchMiss(venueId: string, query: string, suggested: boolean) {
  void fetch(apiUrl("/api/search-misses"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ venueId, query, suggested }),
  }).catch(() => {})
}

interface GeoResult {
  id: string
  name: string
  description: string
  lat: number
  lng: number
}

// A geocoded hit is outside the venue's mapped floors, so it lands on the
// ground floor as a generic point the router can still head toward.
function geoToWaypoint(r: GeoResult): Waypoint {
  return {
    id: r.id,
    name: r.name,
    type: "other",
    coordinates: { lat: r.lat, lng: r.lng },
    floor: 0,
    description: r.description,
  }
}

// One row the keyboard can land on, whichever list it belongs to. The visible
// lists are rendered from these so arrow keys and taps agree on the order.
interface Item {
  id: string
  select: () => void
  render: (active: boolean, id: string) => React.ReactNode
}

export default function SearchModal({ venueId, venueName, waypoints, quickAccess = [], floorNaming, proximity, purpose = "destination", liveLocationAvailable = false, onUseLiveLocation: onUseLiveLocationProp, otherVenues = [], country, onSwitchVenue: onSwitchVenueProp, onSelectRemote: onSelectRemoteProp, onSnapMap, onSelect: onSelectProp, onClose }: Props) {
  // Whether anything was picked from this search: a place here, a street, a
  // ward at another hospital, another hospital. Searches that end with a pick
  // are finds, whatever the map had.
  const pickedRef = useRef(false)
  const onSelect = useCallback((w: Waypoint) => {
    pickedRef.current = true
    onSelectProp(w)
  }, [onSelectProp])
  const onSelectRemote = useCallback((venue: string, waypoint: string) => {
    pickedRef.current = true
    onSelectRemoteProp?.(venue, waypoint)
  }, [onSelectRemoteProp])
  const onSwitchVenue = useCallback((id: string) => {
    pickedRef.current = true
    onSwitchVenueProp?.(id)
  }, [onSwitchVenueProp])
  const onUseLiveLocation = useCallback(() => {
    pickedRef.current = true
    onUseLiveLocationProp?.()
  }, [onUseLiveLocationProp])
  const { tr, lang } = useT()
  const isOrigin = purpose === "origin"
  const searchPlaceholder = isOrigin ? tr("Where are you starting from?") : tr("Search a room, place or address…")
  const [query, setQuery] = useState("")
  const [geoResults, setGeoResults] = useState<GeoResult[]>([])
  const [geoLoading, setGeoLoading] = useState(false)
  const [geoError, setGeoError] = useState<string | null>(null)
  // Places found at other hospitals, from the server's full registry.
  const [remoteResults, setRemoteResults] = useState<CrossVenueHit[]>([])
  const [remoteLoading, setRemoteLoading] = useState(false)
  // Which query "Suggest this place" was pressed for — deriving the sent state
  // from the live query means it resets naturally as the visitor types.
  const [suggestedQuery, setSuggestedQuery] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const listId = useId()

  // Latest proximity, read at fetch time so a moving GPS fix doesn't re-trigger
  // the debounced geocode on every position update.
  const proximityRef = useRef(proximity)
  useEffect(() => {
    proximityRef.current = proximity
  }, [proximity])

  const trimmed = query.trim()

  // Ranked best-match-first, so the closest name wins among similar ones.
  const filtered = useMemo(
    () => (trimmed ? rankWaypoints(trimmed, waypoints, (w) => WAYPOINT_TYPE_LABELS[w.type], venueName) : []),
    [trimmed, waypoints, venueName]
  )

  const quickWaypoints = useMemo(() => waypoints.filter((w) => quickAccess.includes(w.name)), [waypoints, quickAccess])

  // Choosing where to start: the entrances come first, the main one at the
  // top, since that is where most journeys begin — and the live position above
  // them when there is one.
  const entrances = useMemo(() => {
    if (!isOrigin) return []
    const main = mainEntrance(waypoints)
    const rest = waypoints.filter((w) => w.type === "exit" && w !== main).sort((a, b) => a.name.localeCompare(b.name))
    return main ? [main, ...rest] : rest
  }, [waypoints, isOrigin])

  // Other hospitals whose name matches: someone at the wrong hospital, or
  // planning from home, types the hospital's name and used to get nothing.
  const venueHits = useMemo(() => {
    if (trimmed.length < 2 || !onSwitchVenueProp) return []
    return otherVenues
      .filter((v) => v.id !== venueId && v.visibility === "public" && (!country || !v.country || v.country === country))
      .map((v) => ({ v, score: scoreWaypoint(trimmed, v.name, v.subtitle, "") }))
      .filter((x) => x.score > 0)
      // Mapped hospitals before location-only pins, then by match.
      .sort((a, b) => Number(b.v.mapped) - Number(a.v.mapped) || b.score - a.score || a.v.name.localeCompare(b.v.name))
      .slice(0, MAX_VENUE_HITS)
      .map((x) => x.v)
  }, [trimmed, otherVenues, venueId, country, onSwitchVenueProp])

  // The full directory, grouped by floor and alphabetical within each: a
  // visitor who cannot spell the ward can still find it by browsing the floor
  // they were told. Three hundred rows in arbitrary array order was no use.
  const byFloor = useMemo(() => {
    const groups = new Map<number, Waypoint[]>()
    for (const w of waypoints) {
      const list = groups.get(w.floor) ?? []
      list.push(w)
      groups.set(w.floor, list)
    }
    return [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([floor, list]) => [floor, list.slice().sort((a, b) => a.name.localeCompare(b.name))] as const)
  }, [waypoints])

  // Geocode anything the user types that the indoor list doesn't already cover,
  // so destinations beyond the venue's mapped points are still navigable.
  // Debounced, and any in-flight request is abandoned when the query changes.
  useEffect(() => {
    if (trimmed.length < 3) return
    const controller = new AbortController()
    const handle = setTimeout(async () => {
      setGeoLoading(true)
      setGeoError(null)
      try {
        const params = new URLSearchParams({ q: trimmed })
        const prox = proximityRef.current
        if (prox) {
          params.set("lat", String(prox.lat))
          params.set("lng", String(prox.lng))
          // Only places near the hospital, matching what was typed.
          params.set("near", "1")
        }
        const res = await fetch(apiUrl(`/api/geocode?${params}`), { signal: controller.signal })
        const data = (await res.json()) as { results?: GeoResult[]; error?: string }
        setGeoResults(Array.isArray(data.results) ? data.results : [])
        setGeoError(data.error ?? null)
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          setGeoResults([])
          setGeoError("unreachable")
        }
      } finally {
        setGeoLoading(false)
      }
    }, 350)
    return () => {
      controller.abort()
      clearTimeout(handle)
    }
  }, [trimmed])

  // Ask the server what other hospitals have under this name. Debounced like
  // the geocoder, abandoned when the query moves on, and never shown as an
  // error: with no server the section simply does not appear.
  useEffect(() => {
    if (!onSelectRemoteProp || trimmed.length < 3) return
    const controller = new AbortController()
    const handle = setTimeout(async () => {
      setRemoteLoading(true)
      try {
        const params = new URLSearchParams({ q: trimmed, exclude: venueId })
        if (country) params.set("country", country)
        const res = await fetch(apiUrl(`/api/search?${params}`), { signal: controller.signal })
        const data = (await res.json()) as { results?: CrossVenueHit[] }
        setRemoteResults(Array.isArray(data.results) ? data.results : [])
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) setRemoteResults([])
      } finally {
        setRemoteLoading(false)
      }
    }, 400)
    return () => {
      controller.abort()
      clearTimeout(handle)
    }
  }, [trimmed, venueId, country, onSelectRemoteProp])

  // Only surface geocoding state once the query is long enough to have been
  // searched; below that the stored results belong to an earlier, longer query.
  const geoActive = trimmed.length >= 3
  // Hide geocoded hits that just duplicate an indoor result by name.
  const indoorNames = new Set(filtered.map((w) => w.name.toLowerCase()))
  const extraResults = geoActive ? geoResults.filter((r) => !indoorNames.has(r.name.toLowerCase())) : []
  const remoteActive = !!onSelectRemoteProp && trimmed.length >= 3
  const remoteHits = remoteActive ? remoteResults : []
  const showLoading = (geoActive && geoLoading) || (remoteActive && remoteLoading)

  const showEmpty = trimmed !== "" && filtered.length === 0 && extraResults.length === 0 && venueHits.length === 0 && remoteHits.length === 0 && !showLoading

  // Close near-misses to offer as "Did you mean …?" when nothing matched.
  const nearMisses = showEmpty ? rankNearMisses(trimmed, waypoints) : []

  const suggestSent = suggestedQuery !== null && suggestedQuery === trimmed

  // A missed search is recorded once, when search closes (or the app is put
  // away): the last thing typed, when nothing on this hospital's map matched,
  // nothing at all was picked, it was not a hospital's name, and it was not
  // already sent with "Suggest this place". So "diabetes", "diabetes and e" and
  // "diabetes and endocrinology" typed on the way are one miss, not three.
  const missRef = useRef<string | null>(null)
  const missNow = purpose === "destination" && trimmed.length >= 3 && filtered.length === 0 && venueHits.length === 0 && !suggestSent ? trimmed : null
  useEffect(() => {
    missRef.current = missNow
  }, [missNow])
  useEffect(() => {
    const flush = () => {
      const q = missRef.current
      if (!q || pickedRef.current) return
      const key = `${venueId}:${q.toLowerCase()}`
      if (loggedMisses.has(key)) return
      loggedMisses.add(key)
      reportSearchMiss(venueId, q, false)
    }
    const onHide = () => {
      if (document.visibilityState === "hidden") flush()
    }
    document.addEventListener("visibilitychange", onHide)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      flush()
    }
  }, [venueId])

  // ── Keyboard navigation ──────────────────────────────────────────────────
  // Every selectable row, in visual order, so Up/Down/Enter work from the
  // search field without leaving it — the desktop convention "/" opens search
  // with, and the one a screen-reader user expects from a combobox.
  const wpItem = (w: Waypoint, prefix: string): Item => ({
    id: `${prefix}-${w.id}`,
    select: () => onSelect(w),
    render: (active, id) => <WaypointRow id={id} active={active} waypoint={w} floorNaming={floorNaming} onSelect={onSelect} />,
  })
  const sections: { label: React.ReactNode; items: Item[]; tone?: "primary" }[] = []
  if (trimmed === "") {
    if (isOrigin) {
      const items: Item[] = []
      if (onUseLiveLocationProp) {
        // The row's handler notes the pick (pickedRef) when tapped, not while rendering.
        // eslint-disable-next-line react-hooks/refs
        items.push({
          id: "start-live",
          select: () => { if (liveLocationAvailable) onUseLiveLocation() },
          render: (active, id) => <LiveLocationRow id={id} active={active} available={liveLocationAvailable} onSelect={() => onUseLiveLocation()} />,
        })
      }
      items.push(...entrances.map((w) => wpItem(w, "door")))
      if (items.length > 0) sections.push({ label: tr("Start from"), items, tone: "primary" })
    }
    const quick = isOrigin ? quickWaypoints.filter((w) => w.type !== "exit") : quickWaypoints
    if (quick.length > 0) sections.push({ label: tr("Quick access"), items: quick.map((w) => wpItem(w, "quick")) })
    for (const [floor, list] of byFloor) {
      sections.push({ label: floorIn(floor, floorNaming, lang), items: list.map((w) => wpItem(w, `f${floor}`)) })
    }
  } else {
    if (filtered.length > 0) {
      sections.push({
        label: filtered.length === 1 ? tr("In this place · 1 result") : tr("In this place · {n} results", { n: filtered.length }),
        items: filtered.map((w) => wpItem(w, "hit")),
        tone: "primary",
      })
    }
    if (remoteHits.length > 0 && onSelectRemoteProp) {
      sections.push({
        label: tr("At other hospitals"),
        items: remoteHits.map((h) => ({
          id: `remote-${h.venueId}-${h.waypoint.id}`,
          select: () => onSelectRemote(h.venueId, h.waypoint.id),
          render: (active, id) => <RemoteRow id={id} active={active} hit={h} onSelect={() => onSelectRemote(h.venueId, h.waypoint.id)} />,
        })),
      })
    }
    if (extraResults.length > 0) {
      sections.push({
        label: tr("On the map"),
        items: extraResults.map((r) => ({
          id: `geo-${r.id}`,
          select: () => onSelect(geoToWaypoint(r)),
          render: (active, id) => <GeoRow id={id} active={active} result={r} onSelect={() => onSelect(geoToWaypoint(r))} />,
        })),
      })
    }
    if (venueHits.length > 0 && onSwitchVenueProp) {
      sections.push({
        label: tr("Other hospitals"),
        items: venueHits.map((v) => ({
          id: `venue-${v.id}`,
          select: () => onSwitchVenue(v.id),
          render: (active, id) => <VenueHitRow id={id} active={active} venue={v} onSelect={() => onSwitchVenue(v.id)} />,
        })),
      })
    }
    if (showEmpty && nearMisses.length > 0) {
      sections.push({ label: tr("Did you mean…"), items: nearMisses.map((w) => wpItem(w, "near")) })
    }
  }
  const flat = sections.flatMap((s) => s.items)

  const [activeIndex, setActiveIndex] = useState(-1)
  // A new result set restarts keyboard focus at the top when there is a query
  // (the best match), and nowhere when browsing.
  const resultKey = `${trimmed}|${flat.length}`
  const [prevResultKey, setPrevResultKey] = useState(resultKey)
  if (resultKey !== prevResultKey) {
    setPrevResultKey(resultKey)
    setActiveIndex(trimmed && flat.length > 0 ? 0 : -1)
  }
  const activeId = activeIndex >= 0 && activeIndex < flat.length ? flat[activeIndex].id : undefined

  useEffect(() => {
    if (!activeId) return
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" })
  }, [activeId])

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (flat.length === 0) return
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActiveIndex((i) => Math.min(flat.length - 1, i + 1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActiveIndex((i) => Math.max(0, i - 1))
    } else if (e.key === "Home" && activeIndex >= 0) {
      e.preventDefault()
      setActiveIndex(0)
    } else if (e.key === "End" && activeIndex >= 0) {
      e.preventDefault()
      setActiveIndex(flat.length - 1)
    } else if (e.key === "Enter" && activeIndex >= 0 && activeIndex < flat.length) {
      e.preventDefault()
      flat[activeIndex].select()
    }
  }

  const header = (
    <>
      <h2 id={titleId} className="sr-only">{isOrigin ? tr("Choose a starting point") : tr("Search this place")}</h2>
      <div className="flex items-center gap-2 rounded-[14px] border-[1.5px] border-wf-primary bg-white px-3.5 shadow-[0_4px_14px_rgba(10,93,194,0.12)]">
        <Search size={17} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
        <input
          autoFocus
          data-autofocus
          type="search"
          role="combobox"
          aria-expanded={flat.length > 0}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-label={isOrigin ? tr("Starting point") : tr("Search a room, place or address")}
          dir="auto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={searchPlaceholder}
          enterKeyHint="search"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-[11px] text-[15px] text-wf-ink outline-none placeholder:text-wf-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={tr("Clear search")}
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-wf-faint hover:bg-wf-surface hover:text-wf-ink"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </>
  )

  return (
    <Overlay header={header} labelledBy={titleId} onClose={onClose} dismissLabel={isOrigin ? tr("Close starting point picker") : tr("Close search")}>
      <div ref={listRef} id={listId} role="listbox" aria-label={isOrigin ? tr("Starting points") : tr("Places")} className="flex-1 overflow-y-auto pb-safe-bar">
        {sections.map((section, i) => (
          <div key={i} role="group" aria-label={typeof section.label === "string" ? section.label : undefined}>
            <p
              lang={lang}
              dir="auto"
              className={`sticky top-0 z-10 border-b border-wf-border-faint bg-white/95 px-4 pb-1.5 pt-3 text-[11.5px] font-semibold uppercase tracking-[0.08em] backdrop-blur lg:px-6 ${
                section.tone === "primary" ? "text-wf-primary" : "text-wf-muted"
              }`}
            >
              {section.label}
            </p>
            {section.items.map((item) => (
              <div key={item.id}>{item.render(item.id === activeId, item.id)}</div>
            ))}
          </div>
        ))}

        {trimmed === "" && waypoints.length === 0 && (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <p lang={lang} dir="auto" className="text-sm text-wf-muted">
              {tr("Nothing is mapped inside this place yet. Type an address to route to it from outside.")}
            </p>
            {onSnapMap && !isOrigin && <SnapMapButton onSnapMap={onSnapMap} />}
          </div>
        )}

        {showLoading && (
          <div className="flex items-center justify-center gap-2 py-6 text-wf-muted" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            <span lang={lang} dir="auto" className="text-sm">
              {tr("Searching the map…")}
            </span>
          </div>
        )}

        {showEmpty && (
          <div lang={lang} dir="auto" className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-wf-surface text-wf-primary" aria-hidden="true">
              <Search size={24} />
            </span>
            <p className="font-display text-[16px] font-semibold text-wf-ink">{tr("No results for “{query}”", { query })}</p>
            {geoError === "not_configured" ? (
              <p className="mt-1 max-w-xs text-sm text-wf-muted">
                {tr("It isn’t mapped here yet, and address search isn’t enabled on this deployment — only mapped places can be found.")}
              </p>
            ) : geoError ? (
              <p className="mt-1 max-w-xs text-sm text-wf-muted">
                {tr("Couldn’t reach the map search just now — check your connection, or try a room, place or floor number.")}
              </p>
            ) : (
              <p className="mt-1 max-w-xs text-sm text-wf-muted">
                {tr("It may not be mapped yet. Try another name, or a nearby address.")}
              </p>
            )}

            {quickWaypoints.length > 0 && (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {quickWaypoints.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => onSelect(w)}
                    className="rounded-full border border-wf-border bg-white px-3.5 py-2 text-[13px] font-medium text-wf-body transition-colors hover:border-wf-primary hover:text-wf-primary"
                  >
                    <span aria-hidden="true">{WAYPOINT_TYPE_ICONS[w.type]} </span>
                    {w.name}
                  </button>
                ))}
              </div>
            )}

            <button
              onClick={() => {
                if (suggestSent) return
                setSuggestedQuery(trimmed)
                reportSearchMiss(venueId, trimmed, true)
              }}
              disabled={suggestSent}
              className={`mt-6 flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition-colors ${
                suggestSent ? "bg-wf-teal-tint text-wf-teal-text" : "bg-wf-primary text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)]"
              }`}
            >
              <MapPin size={15} aria-hidden="true" />
              {suggestSent ? tr("Thanks — noted for the venue team") : tr("Suggest this place to the venue team")}
            </button>
            {onSnapMap && !isOrigin && <SnapMapButton onSnapMap={onSnapMap} />}
          </div>
        )}
      </div>
    </Overlay>
  )
}

const rowClass = (active: boolean) =>
  `flex w-full items-center gap-3 border-b border-wf-border-faint px-4 py-3 text-left transition-colors lg:px-6 ${
    active ? "bg-[#EEF5FD]" : "hover:bg-[#F7FAFD] active:bg-wf-surface"
  }`

function WaypointRow({ id, active, waypoint, floorNaming, onSelect }: { id: string; active: boolean; waypoint: Waypoint; floorNaming?: FloorNaming; onSelect: (w: Waypoint) => void }) {
  const { tr, lang } = useT()
  return (
    <button id={id} role="option" aria-selected={active} tabIndex={-1} onClick={() => onSelect(waypoint)} className={rowClass(active)}>
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-wf-surface text-xl" aria-hidden="true">
        {WAYPOINT_TYPE_ICONS[waypoint.type]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold text-wf-ink">{waypoint.name}</span>
        <span lang={lang} dir="auto" className="block truncate text-xs text-wf-muted">
          {typeLabel(waypoint.type, tr)} · {floorIn(waypoint.floor, floorNaming, lang)}
          {waypointDetail(waypoint) ? ` · ${waypointDetail(waypoint)}` : ""}
        </span>
      </span>
      <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
    </button>
  )
}

// "Your location" as a starting point. Greyed when there is no position to
// start from, with the reason, rather than hidden: it tells the walker why the
// route starts at the entrance, and what would change that.
function LiveLocationRow({ id, active, available, onSelect }: { id: string; active: boolean; available: boolean; onSelect: () => void }) {
  const { tr, lang } = useT()
  return (
    <button
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={!available}
      tabIndex={-1}
      onClick={() => { if (available) onSelect() }}
      className={`${rowClass(active)} ${available ? "" : "cursor-default"}`}
    >
      <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] ${available ? "bg-[#E7F2FF]" : "bg-wf-surface"}`} aria-hidden="true">
        <LocateFixed size={18} className={available ? "text-wf-primary" : "text-wf-faint"} />
      </span>
      <span lang={lang} dir="auto" className="min-w-0 flex-1">
        <span className={`block truncate text-[14.5px] font-semibold ${available ? "text-wf-ink" : "text-wf-muted"}`}>{tr("Your location")}</span>
        <span className="block truncate text-xs text-wf-muted">
          {available ? tr("Where you are now") : tr("Location is off — turn it on to start from where you stand")}
        </span>
      </span>
      {available && <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />}
    </button>
  )
}

function GeoRow({ id, active, result, onSelect }: { id: string; active: boolean; result: GeoResult; onSelect: () => void }) {
  return (
    <button id={id} role="option" aria-selected={active} tabIndex={-1} onClick={onSelect} className={rowClass(active)}>
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-[#E7F2FF]" aria-hidden="true">
        <MapPin size={18} className="text-wf-primary" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold text-wf-ink">{result.name}</span>
        <span className="block truncate text-xs text-wf-muted">{result.description}</span>
      </span>
      <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
    </button>
  )
}

function VenueHitRow({ id, active, venue, onSelect }: { id: string; active: boolean; venue: VenueSummary; onSelect: () => void }) {
  const { tr, lang } = useT()
  return (
    <button id={id} role="option" aria-selected={active} tabIndex={-1} onClick={onSelect} className={rowClass(active)}>
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-[#E7F2FF]" aria-hidden="true">
        <Building2 size={18} className="text-wf-primary" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold text-wf-ink">{venue.name}</span>
        <span lang={lang} dir="auto" className="block truncate text-xs text-wf-muted">
          {venue.mapped ? tr("Mapped · switch to this hospital") : tr("Location only · switch to this hospital")}
          {venue.subtitle ? ` · ${venue.subtitle}` : ""}
        </span>
      </span>
      <ArrowRightLeft size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
    </button>
  )
}

function RemoteRow({ id, active, hit, onSelect }: { id: string; active: boolean; hit: CrossVenueHit; onSelect: () => void }) {
  return (
    <button id={id} role="option" aria-selected={active} tabIndex={-1} onClick={onSelect} className={rowClass(active)}>
      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[12px] bg-wf-surface text-xl" aria-hidden="true">
        {WAYPOINT_TYPE_ICONS[hit.waypoint.type]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-semibold text-wf-ink">{hit.waypoint.name}</span>
        <span className="block truncate text-xs text-wf-muted">
          <span className="font-medium text-wf-primary">{hit.venueName}</span> · {hit.typeLabel} · {hit.floorLabel}
        </span>
      </span>
      <ArrowRightLeft size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
    </button>
  )
}

// Seen the place on the hospital's own wall map? One tap opens the camera.
function SnapMapButton({ onSnapMap }: { onSnapMap: () => void }) {
  const { tr, lang } = useT()
  return (
    <button
      onClick={onSnapMap}
      lang={lang}
      dir="auto"
      className="mt-3 flex items-center gap-2 rounded-xl border border-wf-border px-4 py-2.5 text-sm font-semibold text-wf-primary transition-colors hover:border-wf-primary"
    >
      <Camera size={15} aria-hidden="true" />
      {tr("Send a photo of a wall map")}
    </button>
  )
}
