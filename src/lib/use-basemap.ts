"use client"

import { useEffect, useState } from "react"
import L from "leaflet"
import { apiUrl, IS_APP_SHELL } from "./app-shell"
import { BASEMAP_ATTRIBUTION, CARTO_TILES, MAX_TILE_ZOOM, type BasemapSource, type BasemapStyle } from "./basemap"

// Which street map to draw (src/lib/basemap.ts). Only the server's own answer
// decides: CARTO's map is drawn when the server says it has no Mapbox token,
// never because a question went unanswered. CARTO's keyless tiles now carry
// "API KEY REQUIRED" across them, so a slow phone signal must not land there.

const ATTEMPT_TIMEOUTS_MS = [5000, 8000, 12000]
const PAUSE_BEFORE_RETRY_MS = 1500

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// The server's answer, or null when it could not be reached.
async function fetchSource(fresh: boolean): Promise<BasemapSource | null> {
  for (let i = 0; i < ATTEMPT_TIMEOUTS_MS.length; i++) {
    if (i > 0) await wait(PAUSE_BEFORE_RETRY_MS * i)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUTS_MS[i])
    try {
      const res = await fetch(apiUrl("/api/basemap"), { signal: controller.signal, cache: fresh ? "no-store" : "default" })
      if (!res.ok) continue
      const data = (await res.json()) as { source?: unknown }
      return data.source === "mapbox" ? "mapbox" : "carto"
    } catch {
      // Timed out or offline: try again.
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

// Unanswered, the apps assume Mapbox: their server is findway.ai, which has a
// token, and the tile layer below asks again if the tiles don't come. A
// website that can't reach its own server can't draw Mapbox tiles either, so
// it keeps CARTO's, as before.
const UNANSWERED: BasemapSource = IS_APP_SHELL ? "mapbox" : "carto"

// Asked once per page load; an unanswered question is asked again by the next
// map that mounts.
let answer: Promise<BasemapSource> | null = null
function askSource(): Promise<BasemapSource> {
  answer ??= fetchSource(false).then((source) => {
    if (source) return source
    answer = null
    return UNANSWERED
  })
  return answer
}

// null until the source is known.
export function useBasemapSource(): BasemapSource | null {
  const [source, setSource] = useState<BasemapSource | null>(null)
  useEffect(() => {
    let live = true
    askSource().then((s) => {
      if (live) setSource(s)
    })
    return () => {
      live = false
    }
  }, [])
  return source
}

// Errors before the first Mapbox tile arrives that mean the tiles may not be
// coming. The server is then asked again: if it says it has no token, CARTO's
// map is drawn; otherwise (a weak signal, say) the tiles are fetched again
// after a pause, and again whenever the phone comes back online.
const RECHECK_AFTER_ERRORS = 6
const REDRAW_PAUSES_MS = [2000, 5000, 15000]

function cartoLayer(style: BasemapStyle): L.TileLayer {
  return L.tileLayer(CARTO_TILES[style], { maxZoom: MAX_TILE_ZOOM, attribution: BASEMAP_ATTRIBUTION.carto })
}

// The street map layer, with the attribution its source asks for. The map
// needs an attribution control for that to show.
export function basemapLayer(source: BasemapSource, style: BasemapStyle, onFallback?: (layer: L.TileLayer) => void): L.TileLayer {
  if (source === "carto") return cartoLayer(style)
  const layer = L.tileLayer(apiUrl(`/api/basemap/${style}/{z}/{x}/{y}{r}`), { maxZoom: MAX_TILE_ZOOM, attribution: BASEMAP_ATTRIBUTION.mapbox })
  let loaded = false
  let errors = 0
  let checking = false
  let redraws = 0
  const onMap = () => (layer as unknown as { _map?: L.Map })._map

  const redraw = () => {
    if (loaded || !onMap()) return
    errors = 0
    layer.redraw()
  }
  const onOnline = () => redraw()

  layer.on("add", () => window.addEventListener("online", onOnline))
  layer.on("remove", () => window.removeEventListener("online", onOnline))
  layer.on("tileload", () => {
    loaded = true
    window.removeEventListener("online", onOnline)
  })
  layer.on("tileerror", async () => {
    if (loaded || checking || ++errors < RECHECK_AFTER_ERRORS) return
    checking = true
    const said = await fetchSource(true)
    checking = false
    const map = onMap()
    if (loaded || !map) return
    if (said === "carto") {
      loaded = true
      window.removeEventListener("online", onOnline)
      const fallback = cartoLayer(style).addTo(map)
      fallback.bringToBack()
      map.removeLayer(layer)
      onFallback?.(fallback)
      return
    }
    if (redraws < REDRAW_PAUSES_MS.length) setTimeout(redraw, REDRAW_PAUSES_MS[redraws++])
  })
  return layer
}
