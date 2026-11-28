"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Search, Mic, QrCode, ChevronRight, X, Phone, LocateFixed, MapPin, Clock3, Star, Navigation } from "lucide-react"
import type { Coordinates, VenueSummary } from "@/lib/types"
import { apiUrl } from "@/lib/app-shell"
import { scoreWaypoint } from "@/lib/search"
import { distanceMeters } from "@/lib/routing"
import { emergencyNumber, formatDistance, nearestHospitals, placeLine, usesMiles, type NearVenue } from "@/lib/explore"
import { loadRecents, loadSaved, placeKey, removeRecent, PLACES_EVENT, type PlaceRef } from "@/lib/places-memory"
import { useVoiceSearch } from "@/lib/use-voice-search"
import { countryName } from "@/lib/country"
import HospitalCard from "./HospitalCard"
import { LanguageSheet } from "./LanguagePicker"
import { useT } from "@/lib/i18n/strings"
import { langInfo } from "@/lib/i18n/languages"
import { GroupCard, GroupedNearby, HospitalBadge } from "./HospitalGroups"
import { groupMembers, groupNearby, groupOf, indexGroups, keysOf, matchGroups, type HospitalGroup } from "@/lib/hospital-groups"

// The map's home sheet, before a hospital is open: one search for hospitals
// and places anywhere, quick filters, the hospitals nearest the visitor as
// picture cards, what they saved and opened recently (kept on this device
// only), and a hospital's card when one is chosen. Glass over the map on a
// phone, a column beside it on a wide screen.

export interface ExploreFocus {
  label: string
  center: Coordinates
}

interface GeoHit {
  id: string
  name: string
  description: string
  lat: number
  lng: number
  kind?: string
  country?: string
}

const CITY_KINDS = new Set(["place", "locality", "region", "district", "country"])

type Size = "peek" | "half" | "full"
type Chip = "emergency" | "pharmacy" | "parking"

export default function ExploreSheet({
  country,
  venues,
  catalogReady,
  catalogFailed = false,
  onRetryCatalog,
  position,
  gpsStatus,
  focus,
  onFocus,
  selected,
  onSelect,
  onGoInside,
  onPickPlace,
  onOpenRecent,
  onSeeAll,
  onScanQR,
  onFeedback,
}: {
  country: string
  venues: VenueSummary[]
  catalogReady: boolean
  // The country's hospital list failed to load; onRetryCatalog tries again.
  catalogFailed?: boolean
  onRetryCatalog?: () => void
  position: Coordinates | null
  gpsStatus: "requesting" | "active" | "denied"
  focus: ExploreFocus | null
  onFocus: (focus: ExploreFocus | null, country?: string) => void
  selected: VenueSummary | null
  onSelect: (venue: VenueSummary | null) => void
  onGoInside: (venue: VenueSummary, floor?: number) => void
  onPickPlace: (venueId: string, waypointId: string) => void
  onOpenRecent: (place: PlaceRef) => void
  onSeeAll: () => void
  onScanQR: () => void
  onFeedback: () => void
}) {
  const miles = usesMiles(country)
  const [size, setSize] = useState<Size>("half")
  const [query, setQuery] = useState("")
  const [chip, setChip] = useState<Chip | null>(null)
  // Address-search results, with the query they answer: a stale answer is
  // never shown for a newer query.
  const [geoFor, setGeoFor] = useState<{ q: string; results: GeoHit[] }>({ q: "", results: [] })
  const [recents, setRecents] = useState<PlaceRef[]>([])
  const [saved, setSaved] = useState<PlaceRef[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Recent and saved places live in this browser's storage.
  useEffect(() => {
    const sync = () => {
      setRecents(loadRecents())
      setSaved(loadSaved())
    }
    sync()
    window.addEventListener(PLACES_EVENT, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(PLACES_EVENT, sync)
      window.removeEventListener("storage", sync)
    }
  }, [])

  // A chosen hospital opens its card half-way up, at the top.
  const [prevSelected, setPrevSelected] = useState(selected?.id)
  if (prevSelected !== selected?.id) {
    setPrevSelected(selected?.id)
    if (selected) setSize("half")
  }
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [selected?.id])

  const voice = useVoiceSearch((text) => {
    setQuery(text)
    setSize("full")
  })

  // NHS trusts with several hospitals, shown as one card (England for now;
  // loaded wherever the visitor is, since anyone may search for one).
  const [groupData, setGroupData] = useState<{ groups: HospitalGroup[]; skip: Set<string> } | null>(null)
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const { tr, lang } = useT()
  const [langOpen, setLangOpen] = useState(false)
  useEffect(() => {
    if (groupData) return
    let live = true
    import("@/lib/venues/hospital-groups-data")
      .then((m) => live && setGroupData({ groups: m.HOSPITAL_GROUPS, skip: new Set(m.NOT_SEPARATE_HOSPITALS) }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [groupData])
  const groupIndex = useMemo(() => indexGroups(groupData?.groups ?? []), [groupData])
  const venueByKey = useMemo(() => {
    const m = new Map<string, VenueSummary>()
    if (!groupData) return m
    for (const v of venues) for (const k of keysOf(v)) if (!m.has(k)) m.set(k, v)
    return m
  }, [venues, groupData])

  const ref = focus?.center ?? position
  const trimmed = query.trim()
  const searching = trimmed.length > 0

  // Places and cities from the address search, as the person types.
  const geoWanted = trimmed.length >= 3
  const geo = geoWanted && geoFor.q === trimmed ? geoFor.results : []
  const geoLoading = geoWanted && geoFor.q !== trimmed
  useEffect(() => {
    if (!geoWanted) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const near = ref ?? null
      const params = new URLSearchParams({ q: trimmed })
      if (near) {
        params.set("lat", String(near.lat))
        params.set("lng", String(near.lng))
      }
      fetch(apiUrl(`/api/geocode?${params}`), { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results?: GeoHit[] }) => setGeoFor({ q: trimmed, results: Array.isArray(data.results) ? data.results : [] }))
        .catch((err) => {
          if ((err as Error)?.name !== "AbortError") setGeoFor({ q: trimmed, results: [] })
        })
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // `ref` changes as GPS settles; the query is what should re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, geoWanted])

  const hospitalHits = useMemo<NearVenue[]>(() => {
    if (!searching) return []
    const scored: { venue: VenueSummary; score: number; d: number }[] = []
    for (const v of venues) {
      if (v.visibility !== "public") continue
      const score = scoreWaypoint(trimmed, v.name, `${v.subtitle ?? ""} ${v.city ?? ""}`, "")
      if (score <= 0) continue
      const d = ref ? distanceMeters(ref, v.center) : 0
      // The better match first; among similar matches, the nearer one.
      scored.push({ venue: v, score: score + (v.mapped ? 40 : 0) - Math.min(150, 40 * Math.log10(1 + d / 1000)), d })
    }
    scored.sort((a, b) => b.score - a.score || a.d - b.d)
    return scored.slice(0, 6).map((s) => ({ venue: s.venue, distanceM: s.d }))
  }, [searching, trimmed, venues, ref])

  // Groups a search names ("barts", "uclh"), the first one open.
  const groupHits = useMemo(() => (searching && groupData ? matchGroups(trimmed, groupData.groups) : []), [searching, trimmed, groupData])

  const cities = geo.filter((g) => g.kind && CITY_KINDS.has(g.kind)).slice(0, 3)
  const places = geo.filter((g) => !g.kind || !CITY_KINDS.has(g.kind)).slice(0, 5)

  const nearby = useMemo(
    () => (ref ? nearestHospitals(venues, ref, { limit: 10, emergencyOnly: chip === "emergency" && venues.some((v) => v.emergency) }) : []),
    [venues, ref, chip]
  )
  // The same hospitals with a trust's gathered into its card. Shown as a
  // list when a group is among them; otherwise the picture cards as before.
  const nearbyEntries = useMemo(
    () => (groupData && ref && chip !== "emergency" ? groupNearby(nearby, groupIndex, venueByKey, ref, groupData.skip).slice(0, 8) : []),
    [groupData, ref, chip, nearby, groupIndex, venueByKey]
  )
  const showGroups = nearbyEntries.some((e) => e.kind === "group")
  // Without a position: the country's hospitals with inside maps, or, where
  // there are none, the first of its directory.
  const inCountry = useMemo(() => {
    const local = venues.filter((v) => v.visibility === "public" && v.category === "hospital" && !v.illustrative && (!v.country || v.country === country))
    const mapped = local.filter((v) => v.mapped)
    return { mapped: mapped.length > 0, list: (mapped.length ? mapped : local).slice(0, 10) }
  }, [venues, country])

  function pickChip(c: Chip) {
    if (chip === c) {
      setChip(null)
      if (c !== "emergency") setQuery("")
      return
    }
    setChip(c)
    if (c === "pharmacy") setQuery("pharmacy")
    else if (c === "parking") setQuery("parking")
    else setQuery("")
    setSize("half")
  }

  function chooseGeo(g: GeoHit) {
    setQuery("")
    setChip(null)
    setSize("half")
    inputRef.current?.blur()
    onFocus({ label: g.name, center: { lat: g.lat, lng: g.lng } }, g.country)
  }

  function chooseHospital(v: VenueSummary) {
    setQuery("")
    setChip(null)
    inputRef.current?.blur()
    onSelect(v)
  }

  // A swipe on the handle moves between the three heights; a tap steps up.
  const touchY = useRef<number | null>(null)
  const order: Size[] = ["peek", "half", "full"]
  const step = (dir: 1 | -1) => setSize((s) => order[Math.min(2, Math.max(0, order.indexOf(s) + dir))])

  const sizeClass =
    size === "full" ? "max-lg:h-[calc(100dvh-56px)]" : size === "half" ? "max-lg:h-[54dvh]" : "max-lg:h-auto"
  const sectionTitle = "mb-2.5 mt-5 flex items-center gap-1 px-1 font-display text-[21px] font-bold text-wf-ink"

  const distanceOf = (d: number | null | undefined) => (d != null && ref ? formatDistance(d, miles) : "")

  const selectedDistance = selected && ref ? distanceMeters(ref, selected.center) : null

  return (
    <aside
      aria-label={tr("Find a hospital")}
      className={`wf-sheet-glass wf-sheet-anim pointer-events-auto absolute inset-x-2 bottom-2 z-40 flex flex-col overflow-hidden rounded-[28px] pb-safe-snug ${sizeClass} max-lg:max-h-[calc(100dvh-56px)] lg:static lg:h-full lg:w-[392px] lg:flex-shrink-0 lg:rounded-none lg:pb-0 lg:shadow-[8px_0_32px_rgba(11,27,46,0.08)]`}
    >
      <button
        type="button"
        aria-label={size === "full" ? tr("Make the panel smaller") : tr("Make the panel bigger")}
        onClick={() => setSize((s) => (s === "full" ? "half" : s === "half" ? "full" : "half"))}
        onTouchStart={(e) => (touchY.current = e.touches[0].clientY)}
        onTouchEnd={(e) => {
          if (touchY.current == null) return
          const dy = e.changedTouches[0].clientY - touchY.current
          touchY.current = null
          if (Math.abs(dy) > 30) {
            e.preventDefault()
            step(dy < 0 ? 1 : -1)
          }
        }}
        className="flex w-full flex-shrink-0 justify-center pb-1.5 pt-2.5 lg:hidden"
      >
        <span className="h-[5px] w-10 rounded-full bg-wf-ink/20" />
      </button>

      <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-3.5 pb-4 lg:px-5 lg:pt-5">
        <Link href="/" className="mb-4 hidden items-center gap-2.5 lg:flex" aria-label={tr("Findway home")}>
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-wf-primary to-wf-teal">
            <Navigation size={16} className="text-white" aria-hidden="true" />
          </span>
          <span className="font-display text-[19px] font-bold text-wf-ink">Findway</span>
        </Link>
        {selected ? (
          <HospitalCard
            venue={selected}
            distanceM={selectedDistance}
            miles={miles}
            onClose={() => onSelect(null)}
            onGoInside={(floor) => onGoInside(selected, floor)}
            onPickPlace={(waypointId) => onPickPlace(selected.id, waypointId)}
          />
        ) : (
          <>
            <div className="flex items-center gap-2">
              <label className="flex h-12 flex-1 items-center gap-2.5 rounded-full bg-white/70 px-4 shadow-[0_1px_3px_rgba(11,27,46,0.08)] focus-within:ring-2 focus-within:ring-wf-primary lg:bg-wf-surface">
                <Search size={18} className="flex-shrink-0 text-wf-muted" aria-hidden="true" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    if (chip === "pharmacy" || chip === "parking") setChip(null)
                  }}
                  onFocus={() => setSize("full")}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQuery("")
                      inputRef.current?.blur()
                      setSize("half")
                    }
                  }}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  placeholder={tr("Search hospitals and places")}
                  aria-label={tr("Search hospitals and places")}
                  dir="auto"
                  className="min-w-0 flex-1 bg-transparent text-[16.5px] text-wf-ink outline-none placeholder:text-wf-faint [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button type="button" aria-label={tr("Clear the search")} onClick={() => setQuery("")} className="text-wf-faint">
                    <X size={17} aria-hidden="true" />
                  </button>
                )}
                {voice.supported && !query && (
                  <button
                    type="button"
                    aria-label={voice.listening ? tr("Stop listening") : tr("Search by voice")}
                    aria-pressed={voice.listening}
                    onClick={() => (voice.listening ? voice.stop() : voice.start())}
                    className={voice.listening ? "animate-pulse text-red-600" : "text-wf-ink"}
                  >
                    <Mic size={19} aria-hidden="true" />
                  </button>
                )}
                {!query && (
                  <button type="button" aria-label={tr("Scan a hospital QR code")} onClick={onScanQR} className="text-wf-ink">
                    <QrCode size={19} aria-hidden="true" />
                  </button>
                )}
              </label>
              {(searching || size === "full") && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("")
                    setChip(null)
                    inputRef.current?.blur()
                    setSize("half")
                  }}
                  className="text-[15px] font-medium text-wf-primary lg:hidden"
                >
                  {tr("Cancel")}
                </button>
              )}
            </div>

            <div className="-mx-3.5 mt-3 flex gap-2 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] lg:-mx-5 lg:px-5">
              {(
                [
                  ["emergency", "🚑", tr("Emergency")],
                  ["hospitals", "🏥", tr("Hospitals")],
                  ["pharmacy", "💊", tr("Pharmacy")],
                  ["parking", "🅿️", tr("Parking")],
                ] as const
              ).map(([id, icon, label]) => {
                const on = chip === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={id === "hospitals" ? undefined : on}
                    onClick={() => (id === "hospitals" ? onSeeAll() : pickChip(id))}
                    className={`flex-shrink-0 rounded-full px-3.5 py-2 text-[14.5px] font-semibold shadow-[0_1px_3px_rgba(11,27,46,0.08)] ${
                      on ? "bg-wf-primary text-white" : "wf-glass-row text-wf-ink"
                    }`}
                  >
                    <span aria-hidden="true">{icon}</span> {label}
                  </button>
                )
              })}
            </div>

            {searching ? (
              <SearchResults
                hospitals={hospitalHits}
                cities={cities}
                places={places}
                loading={geoLoading}
                distanceOf={distanceOf}
                miles={miles}
                refPoint={ref}
                onHospital={chooseHospital}
                onGeo={chooseGeo}
                sectionTitle={sectionTitle}
                query={trimmed}
                groups={groupHits.map((g) => ({ group: g, members: groupMembers(g, venueByKey, ref) }))}
                groupFor={(v) => groupOf(v, groupIndex)}
              />
            ) : (
              <>
                {chip === "emergency" && (
                  <a
                    href={`tel:${emergencyNumber(country)}`}
                    className="mt-4 flex items-center gap-3 rounded-2xl bg-red-600 px-4 py-3 text-white shadow-[0_6px_18px_rgba(220,38,38,0.35)]"
                  >
                    <Phone size={20} aria-hidden="true" />
                    <span className="flex-1" lang={lang} dir="auto">
                      <b className="block text-[15.5px]">{tr("In an emergency, call {number}", { number: emergencyNumber(country) })}</b>
                      <span className="text-[13px] text-white/85">
                        {venues.some((v) => v.emergency)
                          ? tr("Below: the nearest hospitals with an emergency department.")
                          : tr("Not every hospital has an emergency department. Check before you go.")}
                      </span>
                    </span>
                  </a>
                )}

                {saved.length > 0 && chip !== "emergency" && (
                  <>
                    <h2 className={sectionTitle} lang={lang} dir="auto">
                      {tr("Saved")}
                    </h2>
                    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
                      {saved.map((p) => (
                        <button key={placeKey(p)} type="button" onClick={() => onOpenRecent(p)} className="w-[76px] flex-shrink-0 text-center">
                          <span className="mx-auto mb-1.5 flex h-[60px] w-[60px] items-center justify-center rounded-full bg-gradient-to-br from-[#FF6B6F] to-[#D93036] text-[22px] font-bold text-white shadow-[0_3px_10px_rgba(217,48,54,0.35)]">
                            {p.waypointId ? <Star size={22} fill="currentColor" aria-hidden="true" /> : "H"}
                          </span>
                          <span className="block truncate text-[13px] font-semibold text-wf-ink">{p.name}</span>
                          <span className="block truncate text-[12px] text-wf-muted">{p.waypointId ? p.venueName : p.subtitle ?? ""}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {recents.length > 0 && chip !== "emergency" && (
                  <>
                    <h2 className={sectionTitle} lang={lang} dir="auto">
                      {tr("Recents")}
                    </h2>
                    <ul className="wf-glass-row divide-y divide-wf-ink/10 overflow-hidden rounded-2xl">
                      {recents.slice(0, 4).map((p) => (
                        <li key={placeKey(p)} className="flex items-center">
                          <button type="button" onClick={() => onOpenRecent(p)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left">
                            {p.waypointId ? <RoundIcon kind="place" /> : <HospitalBadge name={p.name} />}
                            <span className="min-w-0">
                              <span className="block truncate text-[15.5px] font-semibold text-wf-ink">{p.name}</span>
                              <span className="block truncate text-[13px] text-wf-muted">
                                {p.waypointId ? [p.venueName, p.subtitle].filter(Boolean).join(" · ") : p.subtitle ?? tr("Hospital")}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={tr("Remove {name} from recents", { name: p.name })}
                            onClick={() => removeRecent(placeKey(p))}
                            className="px-3 py-3 text-wf-faint"
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {ref ? (
                  <>
                    <h2 className={sectionTitle} lang={lang} dir="auto">
                      <button type="button" onClick={onSeeAll} className="flex items-center gap-1">
                        {chip === "emergency"
                          ? tr("Nearest hospitals")
                          : focus
                            ? tr("Hospitals near {place}", { place: focus.label })
                            : tr("Hospitals near you")}
                        <ChevronRight size={20} className="text-wf-faint" aria-hidden="true" />
                      </button>
                      {focus && (
                        <button type="button" onClick={() => onFocus(null)} className="ml-auto text-[13px] font-medium text-wf-primary">
                          {tr("Near me")}
                        </button>
                      )}
                    </h2>
                    {nearby.length > 0 ? (
                      chip === "emergency" ? (
                        <HospitalList items={nearby.slice(0, 6)} distanceOf={distanceOf} onPick={chooseHospital} groupFor={(v) => groupOf(v, groupIndex)} />
                      ) : showGroups ? (
                        <GroupedNearby entries={nearbyEntries} openId={openGroup} onOpen={setOpenGroup} distanceOf={distanceOf} onPick={chooseHospital} />
                      ) : (
                        <Carousel items={nearby} distanceOf={distanceOf} onPick={chooseHospital} />
                      )
                    ) : (
                      catalogFailed && !catalogReady ? (
                        <p className="flex items-center gap-3 px-1 text-[14px] text-wf-muted" role="status" lang={lang} dir="auto">
                          <span className="min-w-0 flex-1">{tr("Couldn't load hospitals. Check your connection.")}</span>
                          {onRetryCatalog && (
                            <button
                              type="button"
                              onClick={onRetryCatalog}
                              className="flex-shrink-0 rounded-full bg-wf-primary px-3.5 py-1.5 text-[13px] font-semibold text-white"
                            >
                              {tr("Try again")}
                            </button>
                          )}
                        </p>
                      ) : (
                        <p className="px-1 text-[14px] text-wf-muted" lang={lang} dir="auto">
                          {catalogReady ? tr("No hospitals on the map near here yet.") : tr("Finding hospitals…")}
                        </p>
                      )
                    )}
                  </>
                ) : (
                  <>
                    <div className="wf-glass-row mt-4 flex items-center gap-3 rounded-2xl px-3.5 py-3">
                      <LocateFixed size={20} className="flex-shrink-0 text-wf-primary" aria-hidden="true" />
                      <p className="flex-1 text-[14px] leading-snug text-wf-body" lang={lang} dir="auto">
                        {gpsStatus === "requesting"
                          ? tr("Finding where you are…")
                          : tr("Turn on location to see hospitals near you, or search for a city or hospital.")}
                      </p>
                    </div>
                    {inCountry.list.length > 0 && (
                      <>
                        <h2 className={sectionTitle} lang={lang} dir="auto">
                          <button type="button" onClick={onSeeAll} className="flex items-center gap-1">
                            {inCountry.mapped ? tr("Hospitals with inside maps") : tr("Hospitals in {country}", { country: countryName(country) })}
                            <ChevronRight size={20} className="text-wf-faint" aria-hidden="true" />
                          </button>
                        </h2>
                        <Carousel items={inCountry.list.map((venue) => ({ venue, distanceM: NaN }))} distanceOf={() => ""} onPick={chooseHospital} />
                      </>
                    )}
                  </>
                )}

                <nav aria-label={tr("About Findway")} className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[13px] text-wf-muted">
                  <Link href="/support" className="hover:text-wf-primary">
                    {tr("Help")}
                  </Link>
                  <button type="button" onClick={onFeedback} className="hover:text-wf-primary">
                    {tr("Feedback")}
                  </button>
                  <button type="button" onClick={() => setLangOpen(true)} className="hover:text-wf-primary" lang={lang}>
                    {lang === "en" ? "Language" : `Language · ${langInfo(lang).native}`}
                  </button>
                  <Link href="/privacy" className="hover:text-wf-primary">
                    {tr("Privacy")}
                  </Link>
                  <Link href="/terms" className="hover:text-wf-primary">
                    {tr("Terms")}
                  </Link>
                </nav>
              </>
            )}
          </>
        )}
      </div>
      {langOpen && <LanguageSheet onClose={() => setLangOpen(false)} />}
    </aside>
  )
}

function RoundIcon({ kind }: { kind: "hospital" | "place" | "city" | "address" }) {
  const style =
    kind === "hospital"
      ? "from-[#FF6B6F] to-[#D93036] shadow-[0_2px_6px_rgba(217,48,54,0.35)]"
      : kind === "place"
        ? "from-[#3B8BEB] to-wf-primary shadow-[0_2px_6px_rgba(10,93,194,0.35)]"
        : kind === "city"
          ? "from-[#9AA9BC] to-[#6B7B91]"
          : "from-[#E7ECF2] to-[#D5DDE6]"
  return (
    <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${style} text-[15px] font-bold text-white`}>
      {kind === "hospital" ? "H" : kind === "place" ? <Clock3 size={16} aria-hidden="true" /> : kind === "city" ? <MapPin size={16} aria-hidden="true" /> : <MapPin size={16} className="text-wf-muted" aria-hidden="true" />}
    </span>
  )
}

function Carousel({ items, distanceOf, onPick }: { items: NearVenue[]; distanceOf: (d: number) => string; onPick: (v: VenueSummary) => void }) {
  const { tr } = useT()
  return (
    <div className="-mx-3.5 flex snap-x scroll-px-3.5 gap-3 overflow-x-auto px-3.5 pb-2 [scrollbar-width:none] lg:-mx-5 lg:scroll-px-5 lg:px-5">
      {items.map(({ venue, distanceM }) => {
        const where = placeLine(venue)
        const far = Number.isFinite(distanceM) ? distanceOf(distanceM) : ""
        return (
          <button
            key={venue.id}
            type="button"
            onClick={() => onPick(venue)}
            className="wf-glass-row w-[216px] flex-shrink-0 snap-start overflow-hidden rounded-[20px] text-left shadow-[0_4px_16px_rgba(11,27,46,0.08)]"
          >
            <span className="relative block h-[104px] bg-gradient-to-br from-[#EAF2FD] to-[#E9FBF6]">
              {venue.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={venue.preview} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full items-center justify-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#FF6B6F] to-[#D93036] text-[20px] font-bold text-white shadow-[0_3px_10px_rgba(217,48,54,0.35)]">
                    H
                  </span>
                </span>
              )}
              {venue.floors ? (
                <span className="absolute bottom-2 left-2 rounded-full bg-wf-ink/60 px-2 py-0.5 text-[11.5px] font-bold text-white backdrop-blur">
                  {venue.floors === 1 ? tr("1 floor") : tr("{n} floors", { n: venue.floors })}
                </span>
              ) : null}
              {venue.mapped && (
                <span className="absolute right-2 top-2 rounded-full bg-wf-teal-tint/95 px-2 py-0.5 text-[11.5px] font-bold text-wf-teal-text">{tr("Inside map")}</span>
              )}
            </span>
            <span className="block px-3 pb-3 pt-2.5">
              <span className="line-clamp-2 block text-[15px] font-bold leading-tight text-wf-ink">{venue.name}</span>
              <span className="mt-0.5 block truncate text-[13px] text-wf-muted">{[where, far].filter(Boolean).join(" · ") || tr("Hospital")}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function HospitalList({
  items,
  distanceOf,
  onPick,
  groupFor,
}: {
  items: NearVenue[]
  distanceOf: (d: number) => string
  onPick: (v: VenueSummary) => void
  groupFor?: (v: VenueSummary) => HospitalGroup | null
}) {
  const { tr } = useT()
  return (
    <ul className="wf-glass-row divide-y divide-wf-ink/10 overflow-hidden rounded-2xl">
      {items.map(({ venue, distanceM }) => (
        <li key={venue.id}>
          <button type="button" onClick={() => onPick(venue)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
            <HospitalBadge name={venue.name} group={groupFor?.(venue)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15.5px] font-semibold text-wf-ink">{venue.name}</span>
              <span className="block truncate text-[13px] text-wf-muted">
                {[placeLine(venue), venue.emergency ? tr("Emergency department") : null].filter(Boolean).join(" · ") || tr("Hospital")}
                {venue.mapped && <span className="ml-1.5 rounded bg-wf-teal-tint px-1.5 py-0.5 text-[11px] font-semibold text-wf-teal-text">{tr("Inside map")}</span>}
              </span>
            </span>
            <span className="flex-shrink-0 text-[13px] text-wf-muted">{distanceOf(distanceM)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function SearchResults({
  hospitals,
  cities,
  places,
  loading,
  distanceOf,
  miles,
  refPoint,
  onHospital,
  onGeo,
  sectionTitle,
  query,
  groups = [],
  groupFor,
}: {
  groups?: { group: HospitalGroup; members: ReturnType<typeof groupMembers> }[]
  groupFor?: (v: VenueSummary) => HospitalGroup | null
  hospitals: NearVenue[]
  cities: GeoHit[]
  places: GeoHit[]
  loading: boolean
  distanceOf: (d: number) => string
  miles: boolean
  refPoint: Coordinates | null
  onHospital: (v: VenueSummary) => void
  onGeo: (g: GeoHit) => void
  sectionTitle: string
  query: string
}) {
  const { tr, lang } = useT()
  const geoDistance = (g: GeoHit) => (refPoint ? formatDistance(distanceMeters(refPoint, { lat: g.lat, lng: g.lng }), miles) : "")
  const geoRow = (g: GeoHit, kind: "city" | "address") => (
    <li key={g.id}>
      <button type="button" onClick={() => onGeo(g)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <RoundIcon kind={kind} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold text-wf-ink">{g.name}</span>
          <span className="block truncate text-[13px] text-wf-muted">
            {kind === "city" ? [g.country ? countryName(g.country) : null, tr("Show hospitals here")].filter(Boolean).join(" · ") : g.description}
          </span>
        </span>
        <span className="flex-shrink-0 text-[13px] text-wf-muted">{geoDistance(g)}</span>
      </button>
    </li>
  )
  // The first group a search names opens by itself; "none" when closed.
  const [openFor, setOpenFor] = useState<{ q: string; id: string | null } | null>(null)
  const openId = openFor && openFor.q === query ? openFor.id : (groups[0]?.group.id ?? null)
  const inGroups = new Set(groups.flatMap((g) => g.members.map((m) => m.venue?.id).filter(Boolean)))
  const otherHospitals = hospitals.filter((h) => !inGroups.has(h.venue.id))
  const nothing = !loading && groups.length === 0 && hospitals.length === 0 && cities.length === 0 && places.length === 0
  return (
    <div aria-live="polite">
      {groups.length > 0 && (
        <>
          <h2 className={sectionTitle} lang={lang} dir="auto">
            {groups.length > 1 ? tr("Hospital groups") : tr("Hospital group")}
          </h2>
          <div className="space-y-2.5">
            {groups.map(({ group, members }) => (
              <GroupCard
                key={group.id}
                group={group}
                members={members}
                nearestM={Math.min(...members.map((m) => m.distanceM).filter(Number.isFinite))}
                open={openId === group.id}
                onToggle={() => setOpenFor({ q: query, id: openId === group.id ? null : group.id })}
                distanceOf={distanceOf}
                onPick={onHospital}
              />
            ))}
          </div>
        </>
      )}
      {cities.length > 0 && (
        <>
          <h2 className={sectionTitle} lang={lang} dir="auto">
            {tr("Cities")}
          </h2>
          <ul className="wf-glass-row divide-y divide-wf-ink/10 overflow-hidden rounded-2xl">{cities.map((c) => geoRow(c, "city"))}</ul>
        </>
      )}
      {otherHospitals.length > 0 && (
        <>
          <h2 className={sectionTitle} lang={lang} dir="auto">
            {tr("Hospitals")}
          </h2>
          <HospitalList items={otherHospitals} distanceOf={distanceOf} onPick={onHospital} groupFor={groupFor} />
        </>
      )}
      {places.length > 0 && (
        <>
          <h2 className={sectionTitle} lang={lang} dir="auto">
            {tr("Places")}
          </h2>
          <ul className="wf-glass-row divide-y divide-wf-ink/10 overflow-hidden rounded-2xl">{places.map((p) => geoRow(p, "address"))}</ul>
        </>
      )}
      {loading && hospitals.length === 0 && <p className="mt-5 px-1 text-[14px] text-wf-muted" lang={lang} dir="auto">
          {tr("Searching…")}
        </p>}
      {nothing && query.length >= 2 && (
        <p className="mt-5 px-1 text-[14px] text-wf-muted" lang={lang} dir="auto">
          {tr("Nothing found for “{query}”. Try a hospital's name or a city.", { query })}
        </p>
      )}
    </div>
  )
}
