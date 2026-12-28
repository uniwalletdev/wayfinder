"use client"

import React, { useEffect, useMemo, useRef, useState, MutableRefObject } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { LocateFixed } from "lucide-react"
import { Waypoint, Route, Coordinates, SurveyTrail, FloorPlan, Asset, RestrictedArea } from "@/lib/types"
import { areaApplies } from "@/lib/routing"
import { WAYPOINT_TYPE_ICONS } from "@/lib/waypoint-meta"
import { ASSET_CATEGORY_ICONS, ASSET_CATEGORY_LABELS } from "@/lib/asset-meta"
import { buildFloorSchematic } from "@/lib/schematic"
import { apiUrl } from "@/lib/app-shell"
import { basemapLayer, useBasemapSource } from "@/lib/use-basemap"

// Escape strings before they go into Leaflet popup/label HTML. Waypoint names and
// descriptions come from other users (shared server venues), AI sign-reading, and
// imported files, so a name like `<img src=x onerror=…>` would otherwise run
// script in every visitor's browser. Always wrap interpolated user text with this.
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}


// Screens narrower than this are phones, where the bottom panel covers about
// SHEET_SHARE of the map's height.
const PHONE_MAX_PX = 1024
const SHEET_SHARE = 0.45
// Routes are framed no closer than this zoom (a short walk otherwise fills
// the screen with one label).
const MAX_FRAME_ZOOM = 19
// Places that keep a full pin at every zoom: what people steer by.
const KEY_PLACE_TYPES: Waypoint["type"][] = ["exit", "reception", "lift", "pharmacy", "canteen", "toilet"]

interface Props {
  currentFloor: number
  currentPosition: Coordinates | null
  // Compass heading in degrees clockwise from north, or null when unknown. Drives
  // the facing beam on the you-are-here dot so the user can orient themselves.
  heading: number | null
  // A user-chosen starting point. Null means the route starts from the live
  // position (which the blue you-are-here dot already marks), so a separate
  // start pin is only drawn when this is set.
  origin: Waypoint | null
  destination: Waypoint | null
  route: Route | null
  isNavigating: boolean
  // Where the map opens when there is no live GPS fix — the active venue's centre.
  center: Coordinates
  defaultZoom?: number
  floorPlans: FloorPlan[]
  waypoints: Waypoint[]
  trails?: SurveyTrail[]
  // Located facility fixtures (plug sockets, data points…) drawn as a separate,
  // non-interactive overlay layer. Toggled by showAssets.
  assets?: Asset[]
  showAssets?: boolean
  onMapReady: () => void
  leafletMapRef?: MutableRefObject<{ flyTo: (latlng: [number, number], zoom: number) => void; zoomIn: () => void; zoomOut: () => void } | null>
  // Basemap tiles: light or dark street map — set by the map-style floating
  // control.
  mapStyle?: "light" | "dark"
  // ODS code of the active venue, when it came from the NHS site directory.
  // Fetches that site's OpenStreetMap building outlines so a hospital with no
  // surveyed interior still shows which buildings on the street are the hospital
  // — a single pin never conveys that.
  siteOdsCode?: string
  // Set while someone is choosing a spot by tapping the map (moving a place
  // on a hospital's Official map). Called with where they tapped.
  onMapClick?: (at: Coordinates) => void
  // Staff-only and closed parts of the floors, shaded so everyone can see
  // why a route goes round. Tapping one calls onAreaClick when set (a
  // hospital's map manager taking one off).
  restrictedAreas?: RestrictedArea[]
  onAreaClick?: (area: RestrictedArea) => void
  // Other hospitals to mark on the map, from the home sheet. Tapping one calls
  // onHospitalPin with its id.
  hospitalPins?: HospitalPin[]
  onHospitalPin?: (id: string) => void
}

export interface HospitalPin {
  id: string
  name: string
  center: Coordinates
  mapped: boolean
}

// Dedicated pane for a floor plan that is not drawn north-up. See the floor
// plan effect below for why the rotation cannot live on the image itself.
const ROTATED_PLAN_PANE = "rotated-floor-plan"


export default function FloorPlanMap({
  currentFloor,
  currentPosition,
  heading,
  origin,
  destination,
  route,
  isNavigating,
  center,
  defaultZoom = 18,
  floorPlans,
  waypoints,
  trails = [],
  assets = [],
  showAssets = true,
  onMapReady,
  leafletMapRef,
  mapStyle = "light",
  siteOdsCode,
  onMapClick,
  restrictedAreas,
  onAreaClick,
  hospitalPins,
  onHospitalPin,
}: Props) {
  const mapRef = useRef<L.Map | null>(null)
  // The latest tap handler, read by the listener added once at map creation.
  const onMapClickRef = useRef(onMapClick)
  useEffect(() => {
    onMapClickRef.current = onMapClick
    // Leaflet owns the container's classes, so this is toggled on it directly
    // rather than through React.
    mapRef.current?.getContainer().classList.toggle("wf-picking", !!onMapClick)
  }, [onMapClick])
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const footprintLayerRef = useRef<L.GeoJSON | null>(null)
  const positionMarkerRef = useRef<L.Marker | null>(null)
  const originMarkerRef = useRef<L.Marker | null>(null)
  const destMarkerRef = useRef<L.Marker | null>(null)
  const routeLayerRef = useRef<L.FeatureGroup | null>(null)
  const floorPlanLayerRef = useRef<L.ImageOverlay | null>(null)
  // Removes the zoom listener that keeps a rotated plan's pivot in step.
  const rotationCleanupRef = useRef<(() => void) | null>(null)
  const waypointLayersRef = useRef<L.Marker[]>([])
  const assetLayersRef = useRef<L.Marker[]>([])
  const trailLayersRef = useRef<L.Polyline[]>([])
  const schematicLayerRef = useRef<L.LayerGroup | null>(null)
  const areaLayerRef = useRef<L.LayerGroup | null>(null)
  const framedDestRef = useRef<string | null>(null)

  // Whether the current floor already has a pre-drawn plan image. When it does
  // (e.g. seed venues with real SVG plans) we leave it alone; the generated
  // schematic is for floors that were only walked, so they don't look blank.
  const hasPlanImage = floorPlans.some((fp) => fp.floor === currentFloor)

  // Derive a simple corridor/room schematic from the walked trails + points on
  // this floor. Memoised so it only rebuilds when the underlying data changes.
  const schematic = useMemo(
    () => (hasPlanImage ? null : buildFloorSchematic(currentFloor, trails, waypoints)),
    [currentFloor, trails, waypoints, hasPlanImage]
  )

  // Auto-follow keeps the walker centred (Google/Waze style). When the user
  // drags or zooms to explore — e.g. to see the whole route — we pause follow
  // and surface a re-centre button. followingRef mirrors the state so map event
  // handlers and effects can read it without re-subscribing.
  const [following, setFollowing] = useState(true)
  const [mapZoom, setMapZoom] = useState(defaultZoom)
  const followingRef = useRef(true)
  const programmaticRef = useRef(false)
  const positionRef = useRef<Coordinates | null>(currentPosition)
  useEffect(() => {
    positionRef.current = currentPosition
  }, [currentPosition])

  const setFollow = (v: boolean) => {
    followingRef.current = v
    setFollowing(v)
  }

  // Init map once
  useEffect(() => {
    if (mapRef.current) return

    const map = L.map("map-container", {
      center: [center.lat, center.lng],
      zoom: defaultZoom,
      zoomControl: false,
      attributionControl: false,
    })
    // The street map's terms ask for its credit on screen. The default
    // control's "Leaflet" prefix is left off. On phones the bottom sheet covers
    // the map's bottom edge, so the credit sits under the status pill instead
    // (globals.css).
    const wide = window.matchMedia("(min-width: 1024px)").matches
    L.control.attribution({ prefix: false, position: wide ? "bottomleft" : "topleft" }).addTo(map)

    // A user-initiated drag or zoom means they want to explore — pause follow.
    // Programmatic moves (fitBounds/panTo) set programmaticRef to opt out.
    const onUserInteract = () => setFollow(false)
    map.on("dragstart", onUserInteract)
    map.on("zoomstart", () => {
      if (!programmaticRef.current) onUserInteract()
    })
    map.on("click", (e: L.LeafletMouseEvent) => onMapClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    // The zoom decides how much detail the pins show (the waypoint layer below).
    map.on("zoomend", () => setMapZoom(map.getZoom()))

    mapRef.current = map
    if (leafletMapRef) leafletMapRef.current = map
    onMapReady()

    return () => {
      map.remove()
      mapRef.current = null
      if (leafletMapRef) leafletMapRef.current = null
    }
    // Created once: later centre/zoom/style changes are applied by their own
    // effects, and re-running this one would destroy and rebuild the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The street map (src/lib/basemap.ts): drawn once the server has said
  // whose, and swapped when the map-style control toggles light/dark.
  const basemapSource = useBasemapSource()
  useEffect(() => {
    if (!mapRef.current || !basemapSource) return
    const map = mapRef.current
    if (tileLayerRef.current) map.removeLayer(tileLayerRef.current)
    tileLayerRef.current = basemapLayer(basemapSource, mapStyle === "dark" ? "dark" : "light", (fallback) => {
      tileLayerRef.current = fallback
    }).addTo(map)
    tileLayerRef.current.bringToBack()
  }, [mapStyle, basemapSource])

  // Recentre when the active venue changes. The map is only positioned at mount
  // and by route/floor-plan framing, so switching to a venue elsewhere in the
  // country used to leave the view where it was — invisible while every venue
  // sat in the same city, but obvious once the NHS hospital directory spans the
  // whole map. We key off the centre coordinates (which change per venue) and
  // skip the initial mount and active navigation so we don't fight follow mode.
  const lastCenterRef = useRef<string>("")
  useEffect(() => {
    if (!mapRef.current) return
    const key = `${center.lat},${center.lng}`
    if (lastCenterRef.current === key) return
    const isFirst = lastCenterRef.current === ""
    lastCenterRef.current = key
    if (isFirst || isNavigating) return
    programmaticRef.current = true
    mapRef.current.setView([center.lat, center.lng], defaultZoom, { animate: false })
    mapRef.current.once("moveend", () => {
      programmaticRef.current = false
    })
    setFollow(true)
  }, [center.lat, center.lng, defaultZoom, isNavigating])

  // Update floor plan overlay
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    // Drop any rotation listener the previous floor installed before its layer
    // goes, or a floor change leaves a handler updating a pane that no longer
    // holds anything.
    rotationCleanupRef.current?.()
    rotationCleanupRef.current = null

    if (floorPlanLayerRef.current) {
      map.removeLayer(floorPlanLayerRef.current)
      floorPlanLayerRef.current = null
    }

    const plan = floorPlans.find((fp) => fp.floor === currentFloor)
    if (plan) {
      const rotation = plan.rotation ?? 0

      // A rotated plan goes in its own pane so the rotation can live on the
      // pane rather than the image. L.imageOverlay owns the image's own
      // `transform` — it rewrites it on every reset to position and size the
      // element — so anything set there is lost on the next zoom. Leaflet does
      // not touch the transform of a pane it did not create a layer in, which
      // makes the pane the one stable place to hang it.
      //
      // Only the picture turns. Waypoints, routes and trails stay on the
      // default panes because they are already in world coordinates.
      if (rotation) {
        if (!map.getPane(ROTATED_PLAN_PANE)) {
          const pane = map.createPane(ROTATED_PLAN_PANE)
          // Under the overlay pane (400), so markers and the drawn route stay
          // on top of the plan exactly as they do for an unrotated one.
          pane.style.zIndex = "350"
          pane.style.pointerEvents = "none"
        }
      }

      const overlay = L.imageOverlay(plan.imageUrl, plan.bounds as L.LatLngBoundsExpression, {
        // Keep the floor plan solid over the flat street maps.
        opacity: 0.85,
        interactive: false,
        ...(rotation ? { pane: ROTATED_PLAN_PANE } : {}),
      })
      overlay.addTo(map)
      floorPlanLayerRef.current = overlay

      const pane = map.getPane(ROTATED_PLAN_PANE)
      if (pane) {
        if (rotation) {
          // The origin has to be the plan's centre in LAYER coordinates, and
          // those are re-based whenever the map zooms — a fixed origin would
          // leave the plan drifting away from its pins as you zoom.
          const applyRotation = () => {
            const [[south, west], [north, east]] = plan.bounds
            const centre = L.latLngBounds([south, west], [north, east]).getCenter()
            const point = map.latLngToLayerPoint(centre)
            pane.style.transformOrigin = `${point.x}px ${point.y}px`
            pane.style.transform = `rotate(${rotation}deg)`
          }
          applyRotation()
          map.on("zoomend viewreset", applyRotation)
          rotationCleanupRef.current = () => {
            map.off("zoomend viewreset", applyRotation)
            pane.style.transform = ""
          }
        } else {
          // Switching from a rotated floor to a north-up one must not leave the
          // previous floor's angle on the pane.
          pane.style.transform = ""
        }
      }
    }
  }, [currentFloor, floorPlans])

  // Building outlines for NHS directory sites (OpenStreetMap, via /api/footprints).
  //
  // Drawn under everything else — bringToBack keeps them beneath a floor-plan
  // image on sites that have one, so this adds context without ever obscuring a
  // surveyed interior. Sites without an ODS code (hand-built and user-created
  // venues) skip the fetch entirely.
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    const clear = () => {
      if (footprintLayerRef.current) {
        map.removeLayer(footprintLayerRef.current)
        footprintLayerRef.current = null
      }
    }
    clear()
    if (!siteOdsCode) return

    // Guards against a slow response for a venue the user has already navigated
    // away from painting outlines over the wrong hospital.
    let cancelled = false
    const controller = new AbortController()

    ;(async () => {
      try {
        const res = await fetch(apiUrl(`/api/footprints?ods=${encodeURIComponent(siteOdsCode)}`), {
          signal: controller.signal,
        })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          features?: GeoJSON.Feature[]
          attribution?: string
        }
        if (cancelled || !data.features?.length || !mapRef.current) return

        const layer = L.geoJSON(data.features, {
          style: {
            color: mapStyle === "dark" ? "#7dd3fc" : "#0369a1",
            weight: 1.5,
            opacity: 0.9,
            fillColor: mapStyle === "dark" ? "#0ea5e9" : "#38bdf8",
            fillOpacity: 0.15,
          },
          onEachFeature: (feature, featureLayer) => {
            // OSM names are user-contributed text, so they go through the same
            // escaping as every other interpolated string here.
            const name = feature.properties?.name
            if (typeof name === "string" && name) {
              featureLayer.bindPopup(`<b>${escapeHtml(name)}</b><br><small>Building outline · OpenStreetMap</small>`)
            }
          },
        })
        layer.addTo(map)
        layer.bringToBack()
        // Keep the basemap below the outlines.
        tileLayerRef.current?.bringToBack()
        footprintLayerRef.current = layer

        // ODbL requires attribution wherever the data is shown.
        map.attributionControl?.addAttribution(
          data.attribution ?? '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        )
      } catch {
        // No outlines is the pre-existing behaviour, not a failure worth
        // surfacing — the pin and the basemap are still there.
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
      clear()
    }
  }, [siteOdsCode, mapStyle])

  // Other hospitals, as red H pins with their names. Read through a ref so a
  // new handler doesn't redraw every pin.
  const onHospitalPinRef = useRef(onHospitalPin)
  useEffect(() => {
    onHospitalPinRef.current = onHospitalPin
  }, [onHospitalPin])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !hospitalPins?.length) return
    const group = L.layerGroup().addTo(map)
    for (const pin of hospitalPins) {
      const icon = L.divIcon({
        html: `<div class="wf-hpin${pin.mapped ? " wf-hpin-mapped" : ""}"><span>H</span><b>${escapeHtml(pin.name)}</b></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        className: "",
      })
      L.marker([pin.center.lat, pin.center.lng], { icon, title: pin.name, alt: pin.name, zIndexOffset: 500, riseOnHover: true })
        .on("click", () => onHospitalPinRef.current?.(pin.id))
        .addTo(group)
    }
    return () => {
      group.remove()
    }
  }, [hospitalPins])

  // Update waypoint markers
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    waypointLayersRef.current.forEach((m) => map.removeLayer(m))
    waypointLayersRef.current = []

    const floorWaypoints = waypoints.filter((w) => w.floor === currentFloor)
    // A calm map: full pins for the places people steer by (entrances,
    // reception, lifts, pharmacy, café, toilets) and for the route's two ends;
    // the rest are small dots until the map is zoomed in close enough to read
    // them. Every one can still be tapped for its name.
    const detailed = mapZoom >= defaultZoom + 1

    floorWaypoints.forEach((w) => {
      const end = destination?.id === w.id || origin?.id === w.id
      const full = end || detailed || KEY_PLACE_TYPES.includes(w.type)
      const icon = full
        ? L.divIcon({
            html: `<div style="
          background:white;
          border:2px solid #0A5DC2;
          border-radius:50%;
          width:${end ? 32 : 28}px;height:${end ? 32 : 28}px;
          display:flex;align-items:center;justify-content:center;
          font-size:${end ? 16 : 14}px;
          box-shadow:0 2px 6px rgba(11,27,46,0.25);
          ${destination?.id === w.id ? "border-color:#0FB5AE;background:#0FB5AE;" : ""}
        ">${WAYPOINT_TYPE_ICONS[w.type]}</div>`,
            iconSize: end ? [32, 32] : [28, 28],
            iconAnchor: end ? [16, 16] : [14, 14],
            className: "",
          })
        : L.divIcon({
            // Drawn small, tapped big: the visible dot sits in a 24px target.
            html: `<div style="width:24px;height:24px;display:flex;align-items:center;justify-content:center"><div style="
          width:9px;height:9px;border-radius:50%;
          background:#0A5DC2;border:2px solid white;
          box-shadow:0 1px 3px rgba(11,27,46,0.3);
        "></div></div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            className: "",
          })

      const marker = L.marker([w.coordinates.lat, w.coordinates.lng], { icon, title: w.name, alt: w.name })
        .bindPopup(`<b>${escapeHtml(w.name)}</b>${w.description ? `<br><small>${escapeHtml(w.description)}</small>` : ""}`)
        .addTo(map)

      waypointLayersRef.current.push(marker)
    })
  }, [currentFloor, destination, origin, waypoints, mapZoom, defaultZoom])

  // Draw the facility-asset overlay (plug sockets, data points, fire equipment…)
  // for the current floor as small square chips, clearly distinct from the round
  // waypoint pins so they don't read as navigation destinations. Non-routable —
  // purely a facilities view — and hidden when the layer is toggled off.
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    assetLayersRef.current.forEach((m) => map.removeLayer(m))
    assetLayersRef.current = []

    if (!showAssets) return

    assets
      .filter((a) => a.floor === currentFloor)
      .forEach((a) => {
        const icon = L.divIcon({
          html: `<div style="
            background:#0B1B2E;
            border:1.5px solid #F59E0B;
            border-radius:5px;
            width:20px;height:20px;
            display:flex;align-items:center;justify-content:center;
            font-size:11px;
            box-shadow:0 1px 4px rgba(0,0,0,0.35);
          ">${ASSET_CATEGORY_ICONS[a.category]}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
          className: "",
        })
        const marker = L.marker([a.coordinates.lat, a.coordinates.lng], { icon, zIndexOffset: 200 })
          .bindPopup(`<b>${escapeHtml(a.name)}</b><br><small>${ASSET_CATEGORY_LABELS[a.category]}</small>`)
          .addTo(map)
        assetLayersRef.current.push(marker)
      })
  }, [currentFloor, assets, showAssets])

  // Draw the generated floor schematic: filled corridors (the walked path given
  // real width) with room blocks beside them, so a surveyed floor reads like a
  // building interior. Sits beneath the trail line, markers and route.
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    if (schematicLayerRef.current) {
      map.removeLayer(schematicLayerRef.current)
      schematicLayerRef.current = null
    }
    if (!schematic) return

    const group = L.layerGroup()

    schematic.corridors.forEach((ring) => {
      L.polygon(
        ring.map((p) => [p.lat, p.lng] as L.LatLngExpression),
        { color: "#94A3B8", weight: 1.5, opacity: 0.7, fillColor: "#E2E8F0", fillOpacity: 0.7, interactive: false }
      ).addTo(group)
    })

    schematic.rooms.forEach((room) => {
      L.polygon(
        room.polygon.map((p) => [p.lat, p.lng] as L.LatLngExpression),
        { color: "#64748B", weight: 1.5, opacity: 0.8, fillColor: "#F8FAFC", fillOpacity: 0.85, interactive: false }
      ).addTo(group)

      const label = L.divIcon({
        html: `<div style="
          display:flex;align-items:center;gap:3px;
          font-size:10px;font-weight:600;color:#334155;white-space:nowrap;
          transform:translate(-50%,-50%);
          text-shadow:0 1px 2px rgba(255,255,255,0.9);
        ">${WAYPOINT_TYPE_ICONS[room.type]}<span>${escapeHtml(room.name)}</span></div>`,
        iconSize: [0, 0],
        className: "",
      })
      L.marker([room.center.lat, room.center.lng], { icon: label, interactive: false, keyboard: false }).addTo(group)
    })

    group.addTo(map)
    schematicLayerRef.current = group
  }, [schematic])

  // Shade the staff-only (amber) and closed (red) parts of this floor, under
  // the route and markers. Expired closures are not drawn.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (areaLayerRef.current) {
      map.removeLayer(areaLayerRef.current)
      areaLayerRef.current = null
    }
    const here = (restrictedAreas ?? []).filter((a) => a.floor === currentFloor && areaApplies(a))
    if (!here.length) return
    const group = L.layerGroup()
    for (const a of here) {
      const closed = a.kind === "closed"
      const colour = closed ? "#DC2626" : "#B45309"
      const poly = L.polygon(a.polygon.map((p) => [p.lat, p.lng] as L.LatLngExpression), {
        color: colour,
        weight: 1.5,
        dashArray: "5 4",
        fillColor: colour,
        fillOpacity: closed ? 0.16 : 0.1,
        interactive: true,
      })
      const what = closed ? "Closed" : "Staff only"
      poly.bindTooltip(escapeHtml(a.label ? `${what}: ${a.label}` : what), { direction: "center", className: "wf-area-label" })
      if (onAreaClick) {
        poly.on("click", (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e)
          onAreaClick(a)
        })
      }
      poly.addTo(group)
    }
    group.addTo(map)
    areaLayerRef.current = group
  }, [restrictedAreas, currentFloor, onAreaClick])

  // Draw walked survey trails (breadcrumbs) for the current floor
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    trailLayersRef.current.forEach((l) => map.removeLayer(l))
    trailLayersRef.current = []

    trails
      .filter((t) => t.floor === currentFloor && t.points.length >= 2)
      .forEach((t) => {
        const line = L.polyline(
          t.points.map((p) => [p.lat, p.lng] as L.LatLngExpression),
          { color: "#7C3AED", weight: 4, opacity: 0.55, lineCap: "round", lineJoin: "round", dashArray: "6, 8" }
        )
        line.addTo(map)
        trailLayersRef.current.push(line)
      })
  }, [currentFloor, trails])

  // Update position marker. We keep a single marker alive across position
  // fixes and slide it (via the .wf-live-marker transform transition) rather
  // than destroying it each tick — that keeps the pulse animation continuous
  // and makes movement read as fluid rather than teleporting.
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    if (!currentPosition) {
      if (positionMarkerRef.current) {
        map.removeLayer(positionMarkerRef.current)
        positionMarkerRef.current = null
      }
      return
    }

    const latlng: L.LatLngExpression = [currentPosition.lat, currentPosition.lng]

    if (positionMarkerRef.current) {
      positionMarkerRef.current.setLatLng(latlng)
      return
    }

    const icon = L.divIcon({
      html: `<div style="position:relative;width:72px;height:72px;">
        <div class="wf-heading-cone" style="
          position:absolute;top:50%;left:50%;margin:-36px 0 0 -36px;
          width:72px;height:72px;border-radius:50%;
        "></div>
        <div class="wf-locate-ring" style="
          position:absolute;top:50%;left:50%;margin:-11px 0 0 -11px;
          width:22px;height:22px;border-radius:50%;
          background:rgba(10,140,255,0.30);
        "></div>
        <div class="wf-locate-core" style="
          position:absolute;top:50%;left:50%;margin:-9px 0 0 -9px;
          width:18px;height:18px;
          background:#0A8CFF;border:3px solid white;border-radius:50%;
          box-shadow:0 2px 8px rgba(10,140,255,0.6);
        "></div>
      </div>`,
      iconSize: [72, 72],
      iconAnchor: [36, 36],
      className: "",
    })

    const marker = L.marker(latlng, { icon, zIndexOffset: 1000, keyboard: false })
    marker.addTo(map)
    positionMarkerRef.current = marker

    // Enable the glide only after first paint, so the marker doesn't visibly
    // fly in from the map origin when Leaflet sets its initial transform.
    requestAnimationFrame(() => {
      positionMarkerRef.current?.getElement()?.classList.add("wf-live-marker")
    })
  }, [currentPosition])

  // Aim the facing beam at the live compass heading. Updated independently of the
  // marker so the cone rotates smoothly without recreating the dot. Depends on
  // currentPosition too, so it re-applies once the marker first exists.
  useEffect(() => {
    const el = positionMarkerRef.current?.getElement()
    const cone = el?.querySelector(".wf-heading-cone") as HTMLElement | null
    if (!cone) return
    if (heading == null) {
      cone.style.opacity = "0"
      return
    }
    cone.style.opacity = "1"
    cone.style.transform = `rotate(${heading}deg)`
  }, [heading, currentPosition])

  // Draw the route path + destination pin. The line follows the route's actual
  // geometry (real street/footpath geometry outdoors, a connected multi-point
  // path indoors) rather than a single straight line. Drawn in both preview and
  // navigation; only the framing/follow behaviour differs between them.
  useEffect(() => {
    if (!mapRef.current) return
    const map = mapRef.current

    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current)
      routeLayerRef.current = null
    }
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current)
      destMarkerRef.current = null
    }
    if (originMarkerRef.current) {
      map.removeLayer(originMarkerRef.current)
      originMarkerRef.current = null
    }

    if (!route || !destination || route.geometry.length < 2) {
      framedDestRef.current = null
      // Leaflet owns the layers this effect just removed; resuming follow is
      // part of tearing the route down, not state derivable during render.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFollow(true)
      return
    }

    const pts = route.geometry.map((p) => [p.lat, p.lng] as L.LatLngExpression)
    // A real-navigation style line: a white halo (casing) under a bold solid
    // blue core, with a thin animated dashed overlay marching toward the
    // destination. The previous "1, 12" dotted line read as faint specks on the
    // map; this stays legible at every zoom and clearly shows direction of travel.
    //
    // When the route is `approximate` — an indoor leg with no mapped corridor to
    // follow — the core is drawn as a bold dash instead of a solid line, so it
    // reads as a "head this way, follow the signs" guide rather than a precise
    // walkable path it isn't.
    const casing = L.polyline(pts, {
      color: "#FFFFFF",
      weight: 11,
      opacity: 0.95,
      lineCap: "round",
      lineJoin: "round",
    })
    const core = L.polyline(pts, {
      color: "#0A8CFF",
      weight: 7,
      opacity: 1,
      lineCap: "round",
      lineJoin: "round",
      ...(route.approximate ? { dashArray: "10, 12" } : {}),
    })
    const layers = [casing, core]
    // The marching-ants overlay only makes sense on a precise path; an
    // approximate guide keeps just the dashed core.
    if (!route.approximate) {
      layers.push(
        L.polyline(pts, {
          color: "#FFFFFF",
          weight: 3,
          opacity: 0.85,
          lineCap: "round",
          lineJoin: "round",
          dashArray: "2, 14",
          className: "wf-route-flow",
        })
      )
    }
    const group = L.featureGroup(layers)
    group.addTo(map)
    routeLayerRef.current = group

    const destIcon = L.divIcon({
      // Outer wrapper carries the bob animation; inner teardrop keeps the
      // rotate so the two transforms don't fight.
      html: `<div class="wf-dest-pin"><div style="
        background:#0FB5AE;
        border:3px solid white;
        border-radius:50% 50% 50% 0;
        transform:rotate(-45deg);
        width:28px;height:28px;
        box-shadow:0 2px 8px rgba(15,181,174,0.55);
      "></div></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 28],
      className: "",
    })
    destMarkerRef.current = L.marker(
      [destination.coordinates.lat, destination.coordinates.lng],
      { icon: destIcon, zIndexOffset: 900, title: `Destination: ${destination.name}`, alt: `Destination: ${destination.name}` }
    ).addTo(map)

    // Green "start" pin — only when the user chose a custom starting point.
    // Without one the route starts at the live position, already marked by the
    // pulsing blue dot, so a second start pin there would just be noise.
    if (origin) {
      const originIcon = L.divIcon({
        html: `<div style="
          background:#16A34A;
          border:3px solid white;
          border-radius:50%;
          width:22px;height:22px;
          box-shadow:0 2px 8px rgba(22,163,74,0.5);
        "></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        className: "",
      })
      originMarkerRef.current = L.marker(
        [origin.coordinates.lat, origin.coordinates.lng],
        { icon: originIcon, zIndexOffset: 850 }
      )
        .bindPopup(`<b>Start:</b> ${escapeHtml(origin.name)}`)
        .addTo(map)
    }

    const frame = () => {
      programmaticRef.current = true
      // The start, the line and the destination in view together, above the
      // panel that covers the bottom of a phone's screen, and never zoomed in
      // so far that a short walk fills the screen with one label.
      const size = map.getSize()
      const bounds = group.getBounds().extend([destination.coordinates.lat, destination.coordinates.lng])
      if (origin) bounds.extend([origin.coordinates.lat, origin.coordinates.lng])
      map.fitBounds(bounds, {
        paddingTopLeft: [50, 90],
        paddingBottomRight: [50, size.x < PHONE_MAX_PX ? Math.round(size.y * SHEET_SHARE) : 70],
        maxZoom: Math.min(MAX_FRAME_ZOOM, defaultZoom + 1),
      })
      map.once("moveend", () => {
        programmaticRef.current = false
      })
    }

    if (!isNavigating) {
      // Preview: keep the whole route in view so the user can size it up.
      frame()
      framedDestRef.current = null
    } else if (framedDestRef.current !== destination.id) {
      // Navigation just started: frame once, then follow takes over.
      frame()
      framedDestRef.current = destination.id
      setFollow(true)
    }
  }, [isNavigating, route, destination, origin, defaultZoom])

  // Follow the walker while navigating: gently keep their dot centred as new
  // position fixes arrive (unless they've panned away to explore). We use
  // setView at a close zoom so that, after the initial whole-route overview, the
  // map zooms back in to a level where the floor plan and the next turn are
  // actually readable — rather than leaving the building as a tiny box.
  useEffect(() => {
    if (!mapRef.current || !isNavigating || !currentPosition) return
    if (!followingRef.current) return
    const map = mapRef.current
    programmaticRef.current = true
    // Close enough to read the floor and the next turn, never closer; and on a
    // phone, the walker's dot sits in the open part of the map above the
    // panel, not hidden under it.
    const zoom = Math.min(Math.max(map.getZoom(), defaultZoom), defaultZoom + 1, MAX_FRAME_ZOOM)
    const size = map.getSize()
    const lift = size.x < PHONE_MAX_PX ? size.y * (SHEET_SHARE / 2) : 0
    const target = map.unproject(map.project([currentPosition.lat, currentPosition.lng], zoom).add([0, lift]), zoom)
    map.setView(target, zoom, {
      animate: true,
      duration: 0.8,
    })
    map.once("moveend", () => {
      programmaticRef.current = false
    })
  }, [currentPosition, isNavigating, defaultZoom])

  const recenter = () => {
    const pos = positionRef.current
    if (pos && mapRef.current) {
      programmaticRef.current = true
      mapRef.current.panTo([pos.lat, pos.lng], { animate: true, duration: 0.6 })
      mapRef.current.once("moveend", () => {
        programmaticRef.current = false
      })
    }
    setFollow(true)
  }

  const showRecenter = isNavigating && !following && currentPosition

  return (
    <div className="relative w-full h-full" style={{ isolation: "isolate" }}>
      <div id="map-container" className="w-full h-full" />
      {showRecenter && (
        <button
          onClick={recenter}
          aria-label="Re-centre on my location"
          className="absolute bottom-28 right-4 z-[1000] flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-wf-primary shadow-[0_8px_24px_rgba(11,27,46,0.16)] transition-transform active:scale-95"
        >
          <LocateFixed size={18} />
          Re-centre
        </button>
      )}
    </div>
  )
}
