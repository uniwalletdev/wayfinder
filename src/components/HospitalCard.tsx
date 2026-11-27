"use client"

import { useEffect, useMemo, useState } from "react"
import { X, Navigation2, Car, Star, Share2, MapPin, Building2, Layers } from "lucide-react"
import type { Venue, VenueSummary, Waypoint } from "@/lib/types"
import { loadVenue } from "@/lib/venues/catalog"
import { formatDistance, placeLine } from "@/lib/explore"
import { isSaved, placeKey, toggleSaved, PLACES_EVENT } from "@/lib/places-memory"
import { mapsDirectionsUrl, preferredMapsProvider } from "@/lib/maps-handoff"
import { buildNavigateUrl } from "@/lib/share-link"
import { publicOrigin } from "@/lib/app-shell"
import { WAYPOINT_TYPE_ICONS } from "@/lib/waypoint-meta"
import { toast } from "./Toast"
import { useT } from "@/lib/i18n/strings"

// A hospital's card in the map's home sheet, like a place card in Apple or
// Google Maps: what it is and how far, the things to do (go inside, get
// directions, save, share), its floors, the places people go most, and its
// address. The full venue loads when the card opens, for the floors and places.
export default function HospitalCard({
  venue,
  distanceM,
  miles,
  onClose,
  onGoInside,
  onPickPlace,
}: {
  venue: VenueSummary
  distanceM: number | null
  miles: boolean
  onClose: () => void
  onGoInside: (floor?: number) => void
  onPickPlace: (waypointId: string) => void
}) {
  const [full, setFull] = useState<Venue | null>(null)
  const { tr, lang } = useT()
  const key = placeKey({ venueId: venue.id })
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let live = true
    loadVenue(venue.id)
      .then((v) => {
        if (live) setFull(v)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [venue.id])

  useEffect(() => {
    const sync = () => setSaved(isSaved(key))
    sync()
    window.addEventListener(PLACES_EVENT, sync)
    return () => window.removeEventListener(PLACES_EVENT, sync)
  }, [key])

  const where = placeLine(venue)
  const floors = useMemo(() => {
    if (!full) return []
    const seen = new Map<number, string>()
    for (const p of full.floorPlans) if (p.imageUrl && !seen.has(p.floor)) seen.set(p.floor, p.label || tr("Floor {n}", { n: p.floor }))
    return [...seen.entries()].sort((a, b) => a[0] - b[0])
  }, [full, tr])
  const popular = useMemo<Waypoint[]>(() => {
    if (!full) return []
    const names = full.quickAccess ?? []
    const out: Waypoint[] = []
    for (const name of names) {
      const w = full.waypoints.find((x) => x.name === name)
      if (w && !out.some((o) => o.id === w.id)) out.push(w)
    }
    return out.slice(0, 8)
  }, [full])
  const address = full?.address?.length ? full.address.join(", ") : full?.postcode ? `${full.postcode}` : ""

  const directionsHref =
    typeof navigator !== "undefined" ? mapsDirectionsUrl(preferredMapsProvider(navigator.userAgent), venue.center, "driving") : undefined

  async function share() {
    const url = buildNavigateUrl(publicOrigin(), { venueId: venue.id })
    try {
      if (navigator.share) {
        await navigator.share({ title: venue.name, text: tr("{name} on Findway", { name: venue.name }), url })
        return
      }
      await navigator.clipboard.writeText(url)
      toast.success(tr("Link copied"), venue.name)
    } catch {
      // Cancelled.
    }
  }

  function save() {
    const now = toggleSaved({ venueId: venue.id, venueName: venue.name, name: venue.name, ...(where ? { subtitle: where } : {}) })
    setSaved(now)
    toast.success(now ? tr("Saved") : tr("Removed from saved"), venue.name)
  }

  const action = "flex flex-1 flex-col items-center gap-1 rounded-2xl py-2.5 text-[12.5px] font-semibold transition-transform active:scale-95"

  return (
    <section aria-labelledby="hospital-card-title" className="wf-rise">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="hospital-card-title" className="font-display text-[25px] font-bold leading-[1.1] text-wf-ink">
            {venue.name}
          </h2>
          <p className="mt-1 text-[14px] text-wf-muted" lang={lang} dir="auto">
            {[venue.category === "hospital" ? tr("Hospital") : null, where, distanceM != null ? formatDistance(distanceM, miles) : null]
              .filter(Boolean)
              .join(" · ")}
            {venue.mapped && (
              <span className="ml-1.5 inline-block rounded-md bg-wf-teal-tint px-1.5 py-0.5 align-[1px] text-[11.5px] font-semibold text-wf-teal-text">
                {tr("Inside map")}
              </span>
            )}
            {venue.emergency && (
              <span className="ml-1.5 inline-block rounded-md bg-red-50 px-1.5 py-0.5 align-[1px] text-[11.5px] font-semibold text-red-700">
                {tr("Emergency")}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr("Close")}
          className="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-wf-ink/[0.07] text-wf-muted"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={() => onGoInside()}
          className={`${action} bg-gradient-to-br from-[#1A73E0] to-wf-primary text-white shadow-[0_6px_16px_rgba(10,93,194,0.35)]`}
        >
          <Navigation2 size={19} aria-hidden="true" />
          {venue.mapped ? tr("Go inside") : tr("Open")}
        </button>
        {directionsHref && (
          <a href={directionsHref} target="_blank" rel="noopener noreferrer" className={`${action} wf-glass-row text-wf-primary`}>
            <Car size={19} aria-hidden="true" />
            {tr("Directions")}
          </a>
        )}
        <button type="button" onClick={save} aria-pressed={saved} className={`${action} wf-glass-row text-wf-primary`}>
          <Star size={19} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
          {saved ? tr("Saved") : tr("Save")}
        </button>
        <button type="button" onClick={share} className={`${action} wf-glass-row text-wf-primary`}>
          <Share2 size={19} aria-hidden="true" />
          {tr("Share")}
        </button>
      </div>

      {venue.preview && (
        <button
          type="button"
          onClick={() => onGoInside()}
          className="mt-3 block w-full overflow-hidden rounded-2xl bg-white"
          aria-label={tr("Open the map of {name}", { name: venue.name })}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={venue.preview} alt="" className="h-[120px] w-full object-cover" loading="lazy" />
        </button>
      )}

      {floors.length > 1 && (
        <>
          <h3 className="mb-2 mt-4 flex items-center gap-1.5 font-display text-[17px] font-bold text-wf-ink" lang={lang} dir="auto">
            <Layers size={16} aria-hidden="true" className="text-wf-faint" />
            {tr("Floors")}
          </h3>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {floors.map(([floor, label]) => (
              <button
                key={floor}
                type="button"
                onClick={() => onGoInside(floor)}
                className="wf-glass-row flex-shrink-0 rounded-full px-3.5 py-2 text-[13.5px] font-semibold text-wf-ink"
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      {popular.length > 0 && (
        <>
          <h3 className="mb-2 mt-4 font-display text-[17px] font-bold text-wf-ink" lang={lang} dir="auto">
            {tr("Popular inside")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {popular.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => onPickPlace(w.id)}
                className="wf-glass-row rounded-full px-3 py-1.5 text-[13.5px] font-semibold text-wf-ink"
              >
                <span aria-hidden="true">{WAYPOINT_TYPE_ICONS[w.type]}</span> {w.name}
              </button>
            ))}
          </div>
        </>
      )}

      {(address || venue.subtitle) && (
        <div className="wf-glass-row mt-4 overflow-hidden rounded-2xl">
          <div className="flex items-center gap-3 px-3 py-2.5">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3B8BEB] to-wf-primary text-white">
              <MapPin size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-semibold text-wf-ink">{address || venue.subtitle}</p>
              <p className="text-[12.5px] text-wf-muted" lang={lang} dir="auto">
                {tr("Address")}
              </p>
            </div>
          </div>
          {!venue.mapped && (
            <div className="flex items-center gap-3 border-t border-wf-ink/10 px-3 py-2.5">
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-wf-ink/[0.07] text-wf-muted">
                <Building2 size={16} aria-hidden="true" />
              </span>
              <p className="text-[13px] leading-snug text-wf-muted" lang={lang} dir="auto">
                {tr("Findway doesn't map the inside of this hospital yet. It can take you to the site; follow the signs inside.")}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
