"use client"

import { Moon, Sun, Navigation, Plus, Minus, Layers, Plug } from "lucide-react"
import FloorSelector from "@/components/FloorSelector"
import type { FloorNaming } from "@/lib/types"
import type { Building } from "@/lib/buildings"
import { useT } from "@/lib/i18n/strings"

interface Props {
  mapView: "2d" | "3d"
  onToggleMapView: (view: "2d" | "3d") => void
  // Whether the 2D/3D switch is offered.
  showViewSwitch?: boolean
  mapStyle: "light" | "dark"
  onToggleMapStyle: () => void
  // The facility-asset overlay toggle only appears when the current floor
  // actually has assets to show, so it doesn't clutter venues without any.
  assetsPresent?: boolean
  showAssets?: boolean
  onToggleAssets?: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onRecenter: () => void
  showRecenter: boolean
  gpsLabel: string
  gpsDotClass: string
  floorLabel: string
  floors: number[]
  currentFloor: number
  floorNaming?: FloorNaming
  onChangeFloor: (floor: number) => void
  // Keys the floor rail so a building picked at one hospital is not carried
  // to the next.
  venueId: string
  buildings: Building[]
  currentBuilding: string | null
  destinationFloor: number | null
  // Anything else that belongs in the rail, after the re-centre button: the
  // "Feedback" button.
  extra?: React.ReactNode
}

// All floating map furniture lives in ONE flex column pinned to the right edge
// (the "right rail"): view/style toggles at the top, the floor selector in the
// middle, zoom + re-centre at the bottom. Flex children are laid out
// sequentially, so — unlike the old independently absolute-positioned
// elements — nothing here can ever overlap, however many floors the venue has
// or however short the viewport is. On phones the bottom sheet owns the lower
// half of the screen, so the rail top-anchors, the zoom stack hides (pinch to
// zoom) and the re-centre FAB joins the rail below the floor list.
export default function MapControls({
  mapView,
  showViewSwitch = false,
  onToggleMapView,
  mapStyle,
  onToggleMapStyle,
  assetsPresent,
  showAssets,
  onToggleAssets,
  onZoomIn,
  onZoomOut,
  onRecenter,
  showRecenter,
  gpsLabel,
  gpsDotClass,
  floorLabel,
  floors,
  currentFloor,
  floorNaming,
  onChangeFloor,
  venueId,
  buildings,
  currentBuilding,
  destinationFloor,
  extra,
}: Props) {
  const { tr, lang } = useT()
  return (
    <>
      <div className="pointer-events-none absolute right-4 top-4 z-30 flex max-h-[calc(100%-32px)] flex-col items-end lg:inset-y-0 lg:right-5 lg:top-0 lg:max-h-none lg:py-5">
        {/* Top: 2D/3D segmented pill + map-style toggle */}
        <div className="pointer-events-auto flex items-center gap-2 lg:gap-3">
          {/* The 2D/3D switch is hidden while the 3D view is improved
              (SHOW_3D_SWITCH in WayfinderApp); the map is 2D. */}
          {mapView === "3d" || showViewSwitch ? (
            <div className="flex items-center gap-1 rounded-full bg-white/96 p-1 shadow-[0_8px_24px_rgba(11,27,46,0.16)]">
              {(["2d", "3d"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => onToggleMapView(v)}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors lg:px-[18px] lg:py-2 lg:text-[13.5px] ${
                    mapView === v ? "bg-wf-primary text-white shadow-[0_4px_12px_rgba(10,93,194,0.35)]" : "text-wf-muted"
                  }`}
                >
                  {v.toUpperCase()}
                </button>
              ))}
            </div>
          ) : null}
          {/* Toggles the basemap between light and dark. The icon shows the
              style you'll get on tap. */}
          <button
            onClick={onToggleMapStyle}
            title={mapStyle === "light" ? tr("Switch to dark map") : tr("Switch to light map")}
            aria-label={mapStyle === "light" ? tr("Switch to dark map") : tr("Switch to light map")}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-white/96 text-wf-ink shadow-[0_8px_24px_rgba(11,27,46,0.16)] transition-transform active:scale-95 lg:h-[42px] lg:w-[42px]"
          >
            {mapStyle === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          {assetsPresent && onToggleAssets && (
            <button
              onClick={onToggleAssets}
              title={showAssets ? tr("Hide fixtures & assets") : tr("Show fixtures & assets")}
              aria-label={showAssets ? tr("Hide fixtures and assets") : tr("Show fixtures and assets")}
              aria-pressed={showAssets}
              className={`flex h-[38px] w-[38px] items-center justify-center rounded-full shadow-[0_8px_24px_rgba(11,27,46,0.16)] transition-transform active:scale-95 lg:h-[42px] lg:w-[42px] ${
                showAssets ? "bg-wf-primary text-white" : "bg-white/96 text-wf-ink"
              }`}
            >
              <Plug size={18} />
            </button>
          )}
        </div>

        {/* Middle: floor selector, centred on desktop by the flexible spacers.
            min-h-0 lets it shrink and scroll instead of colliding. */}
        <div className="hidden min-h-0 lg:block lg:flex-1" />
        <div className="mt-3 flex min-h-0 flex-col lg:mt-0">
          <FloorSelector
            key={venueId}
            floors={floors}
            currentFloor={currentFloor}
            naming={floorNaming}
            onChange={onChangeFloor}
            buildings={buildings}
            autoBuilding={currentBuilding}
            destinationFloor={destinationFloor}
          />
        </div>
        <div className="hidden min-h-0 lg:block lg:flex-1" />

        {/* Bottom: zoom stack (desktop only — phones pinch) + re-centre FAB */}
        <div className="pointer-events-auto mt-3 hidden flex-col overflow-hidden rounded-2xl bg-white/96 shadow-[0_8px_24px_rgba(11,27,46,0.16)] lg:flex">
          <button
            onClick={onZoomIn}
            aria-label={tr("Zoom in")}
            className="flex h-10 w-[42px] items-center justify-center border-b border-wf-border text-wf-ink active:bg-wf-surface"
          >
            <Plus size={18} />
          </button>
          <button
            onClick={onZoomOut}
            aria-label={tr("Zoom out")}
            className="flex h-10 w-[42px] items-center justify-center text-wf-ink active:bg-wf-surface"
          >
            <Minus size={18} />
          </button>
        </div>
        {showRecenter && (
          <button
            onClick={onRecenter}
            aria-label={tr("Re-centre on my location")}
            title={tr("Re-centre")}
            className="pointer-events-auto mt-3 flex h-[42px] w-[42px] flex-shrink-0 items-center justify-center rounded-full bg-wf-primary text-white shadow-[0_10px_24px_rgba(10,93,194,0.4)] transition-transform active:scale-95 lg:mt-2.5"
          >
            <Navigation size={18} />
          </button>
        )}
        {extra}
      </div>

      {/* Status pill: top-left on phones (the bottom sheet owns the bottom of
          the screen), bottom-left on desktop where the panel is a side column. */}
      <div className="absolute left-4 top-4 z-30 flex items-center gap-2.5 rounded-full bg-white/96 px-3.5 py-2 shadow-[0_8px_24px_rgba(11,27,46,0.16)] lg:bottom-6 lg:left-5 lg:top-auto lg:gap-3 lg:px-[18px] lg:py-2.5">
        <div className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${gpsDotClass}`} />
          <span className="text-[12px] font-medium text-wf-body lg:text-[13px]">{gpsLabel}</span>
        </div>
        <span className="hidden h-3.5 w-px bg-wf-border sm:block" />
        <div className="hidden items-center gap-1.5 sm:flex">
          <Layers size={13} className="text-wf-primary" />
          <span className="text-[12px] font-medium text-wf-body lg:text-[13px]">{floorLabel}</span>
        </div>
        {showViewSwitch && (
          <>
            <span className="hidden h-3.5 w-px bg-wf-border lg:block" />
            <span className="hidden text-[13px] font-medium text-wf-body lg:block" lang={lang} dir="auto">
              {tr("{view} view", { view: mapView.toUpperCase() })}
            </span>
          </>
        )}
      </div>
    </>
  )
}
