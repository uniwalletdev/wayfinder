"use client"

import { useEffect, useRef } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { Check } from "lucide-react"
import { type PlanCorners, cornersToBounds } from "@/lib/plan-georeference"
import { basemapLayer, useBasemapSource } from "@/lib/use-basemap"
import type { Coordinates } from "@/lib/types"

// Lets the mapper drag an uploaded plan's two opposite corners onto the live
// map until it lines up with the real building. Runs entirely on Leaflet refs
// (like FloorPlanMap) so dragging stays smooth — React state only gets the
// result once, on confirm. Used when a visitor maps a hospital from a photo
// (UploadPlanMode) and when the back office places a visitor's photo of a
// wall map by hand (Map photos); `dots` are places already on the hospital's
// map, to line the photo up with; `mark` is where the photo was taken.
export default function GeoreferenceMap({
  imageUrl,
  initialCorners,
  onConfirm,
  confirmLabel = "Confirm placement",
  dots = [],
  mark = null,
  busy = false,
}: {
  imageUrl: string
  initialCorners: PlanCorners
  onConfirm: (corners: PlanCorners) => void
  confirmLabel?: string
  dots?: Coordinates[]
  mark?: { at: Coordinates; label: string } | null
  busy?: boolean
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const cornersRef = useRef<PlanCorners>(initialCorners)
  const basemapSource = useBasemapSource()

  // The street map under the plan (src/lib/basemap.ts), once the server has
  // said whose.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !basemapSource) return
    let layer = basemapLayer(basemapSource, "light", (fallback) => {
      layer = fallback
    }).addTo(map)
    layer.bringToBack()
    return () => {
      map.removeLayer(layer)
    }
  }, [basemapSource])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, { zoomControl: true, attributionControl: false })
    L.control.attribution({ prefix: false }).addTo(map)

    const overlay = L.imageOverlay(imageUrl, cornersToBounds(cornersRef.current), { opacity: 0.75 }).addTo(map)
    map.fitBounds(overlay.getBounds(), { padding: [40, 40] })

    const updateOverlay = () => overlay.setBounds(L.latLngBounds(cornersToBounds(cornersRef.current)))

    const makeHandle = (label: string, corner: keyof PlanCorners) => {
      const icon = L.divIcon({ html: `<div class="wf-plan-handle">${label}</div>`, iconSize: [28, 28], iconAnchor: [14, 14], className: "" })
      const start = cornersRef.current[corner]
      const marker = L.marker([start.lat, start.lng], { draggable: true, icon, zIndexOffset: 1000 }).addTo(map)
      marker.on("drag", () => {
        const ll = marker.getLatLng()
        cornersRef.current = { ...cornersRef.current, [corner]: { lat: ll.lat, lng: ll.lng } }
        updateOverlay()
      })
    }
    makeHandle("TL", "topLeft")
    makeHandle("BR", "bottomRight")

    for (const d of dots) L.circleMarker([d.lat, d.lng], { radius: 4, color: "#1565D8", weight: 1.5, fillColor: "#fff", fillOpacity: 1 }).addTo(map)
    if (mark)
      L.circleMarker([mark.at.lat, mark.at.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#D93025", fillOpacity: 1 })
        // On hover: always shown, it would cover a corner handle.
        .bindTooltip(mark.label, { direction: "top", offset: [0, -8] })
        .addTo(map)

    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
    }
    // Only (re)builds when a new image is loaded — corner drags are handled
    // imperatively above rather than by re-running this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl])

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />
      <button
        onClick={() => onConfirm(cornersRef.current)}
        disabled={busy}
        className="absolute left-4 right-4 bottom-4 z-[1000] flex items-center justify-center gap-2 bg-wf-primary text-white rounded-xl py-3.5 font-semibold text-base shadow-lg disabled:opacity-60"
      >
        <Check size={18} />
        {confirmLabel}
      </button>
    </div>
  )
}
