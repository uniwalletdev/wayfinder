"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useT, type Vars } from "@/lib/i18n/strings"
import { stepText } from "./StepText"
import jsQR from "jsqr"
import { X, QrCode, Search, Compass, ArrowUp, RotateCw, CheckCircle2, MapPin, Sparkles } from "lucide-react"
import type { Coordinates, FloorNaming, Route, RouteStep, Waypoint } from "@/lib/types"
import { distanceMeters, bearingBetween } from "@/lib/routing"
import { WAYPOINT_TYPE_ICONS, floorLabel } from "@/lib/waypoint-meta"
import { useDialog } from "@/lib/use-dialog"

// Live-mode AR navigation context. The camera view reads the same fused
// position, compass heading and route the map uses, and paints turn guidance on
// top of the video feed — the whole point of "Live camera", which previously
// showed only the raw camera.
interface LiveNav {
  position: Coordinates | null
  heading: number | null
  route: Route | null
  currentStep: RouteStep | null
  stepIndex: number
  destination: Waypoint | null
  // The venue's own storey numbering, so a floor change says "Level 5".
  floorNaming?: FloorNaming
  // Open search to choose a destination (when live camera is opened before one
  // is picked), and hop to the QR scanner to re-fix an exact position.
  onPickDestination: () => void
  onScanQR: () => void
  // Present only when the device supports immersive AR and a route exists: lets
  // the user upgrade from the flat compass overlay to the floor-anchored view.
  onStartAr?: () => void
}

interface Props {
  mode: "qr" | "live"
  onQRDetected: (data: string) => void
  onClose: () => void
  // Present only in live mode; drives the AR guidance overlay.
  nav?: LiveNav
}

const WALK_SPEED_M_PER_MIN = 80

// How far ahead along the route the direction arrow aims. It chases a point this
// many metres further down the drawn path than where the walker currently sits
// on it, so the arrow follows the route's next bend rather than pointing as the
// crow flies at a far destination (which can aim straight through walls/fences).
const ARROW_LOOK_AHEAD_M = 20

export default function CameraOverlay({ mode, onQRDetected, onClose, nav }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const scanInterval = useRef<NodeJS.Timeout | null>(null)
  const [detected, setDetected] = useState(false)
  const [permissionDenied, setPermissionDenied] = useState(false)

  const { tr, lang } = useT()
  const dialogRef = useDialog<HTMLDivElement>(onClose)
  const label = mode === "qr" ? tr("Scan a QR code") : tr("Live camera navigation")

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play()
      }
      // Only QR mode needs to poll frames; live AR guidance is driven entirely
      // by position + heading props, so there's no per-frame work (or battery
      // drain) here.
      if (mode === "qr") {
        scanInterval.current = setInterval(scanForQR, 300)
      }
    } catch {
      setPermissionDenied(true)
    }
  }

  function stopCamera() {
    if (scanInterval.current) clearInterval(scanInterval.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
  }

  function scanForQR() {
    if (!videoRef.current || !canvasRef.current) return
    const video = videoRef.current
    const canvas = canvasRef.current
    const ctx = canvas.getContext("2d")
    if (!ctx || video.readyState < 2) return

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    ctx.drawImage(video, 0, 0)

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const qr = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: "dontInvert",
    })

    if (qr) {
      setDetected(true)
      if (scanInterval.current) clearInterval(scanInterval.current)
      setTimeout(() => {
        onQRDetected(qr.data)
        onClose()
      }, 600)
    }
  }

  useEffect(() => {
    // startCamera only flips state asynchronously (on a permission failure), so
    // this isn't a synchronous cascading render despite the lint heuristic.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    startCamera()
    return () => stopCamera()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (permissionDenied) {
    return (
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[300] flex flex-col items-center justify-center bg-black p-6 text-center text-white">
        <span className="mb-4 text-5xl" aria-hidden="true">📷</span>
        <h2 className="mb-2 font-display text-xl font-semibold" lang={lang} dir="auto">{tr("Camera access needed")}</h2>
        <p className="mb-6 text-sm text-white/70" lang={lang} dir="auto">
          {tr("Allow camera access in your browser settings to use QR scanning and live camera navigation.")}
        </p>
        <button onClick={onClose} className="rounded-xl bg-wf-primary px-6 py-3 font-semibold text-white">
          {tr("Go back")}
        </button>
      </div>
    )
  }

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[300] bg-black">
      <video ref={videoRef} playsInline muted className="w-full h-full object-cover" aria-hidden="true" />
      <canvas ref={canvasRef} className="hidden" />

      {/* Top bar */}
      <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/70 to-transparent px-4 pt-safe-snug pb-4 flex items-center justify-between">
        <button onClick={onClose} aria-label={tr("Close camera")} className="rounded-full bg-black/40 p-2 text-white">
          <X size={22} />
        </button>
        <p className="font-display text-sm font-semibold text-white" lang={lang} dir="auto">
          {mode === "qr" ? tr("Scan QR code") : tr("Live camera")}
        </p>
        <div className="w-10" />
      </div>

      {mode === "qr" && <QRFinder detected={detected} />}

      {mode === "live" && nav && <LiveArOverlay nav={nav} onClose={onClose} />}
    </div>
  )
}

function QRFinder({ detected }: { detected: boolean }) {
  const { tr, lang } = useT()
  return (
    <>
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative w-64 h-64">
          <div className="absolute inset-0 border-2 border-white/30 rounded-2xl" />
          <div className="absolute top-0 left-0 w-12 h-12 border-t-4 border-l-4 border-wf-route-cyan rounded-tl-xl" />
          <div className="absolute top-0 right-0 w-12 h-12 border-t-4 border-r-4 border-wf-route-cyan rounded-tr-xl" />
          <div className="absolute bottom-0 left-0 w-12 h-12 border-b-4 border-l-4 border-wf-route-cyan rounded-bl-xl" />
          <div className="absolute bottom-0 right-0 w-12 h-12 border-b-4 border-r-4 border-wf-route-cyan rounded-br-xl" />
          {detected && (
            <div className="absolute inset-0 bg-green-500/30 rounded-2xl flex items-center justify-center">
              <span className="text-4xl">✓</span>
            </div>
          )}
        </div>
      </div>
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-8 pt-8 pb-safe-bar text-center">
        <p className="text-sm text-white" role="status" aria-live="polite" lang={lang} dir="auto">
          {detected ? tr("Code found — placing you on the map…") : tr("Point the camera at a Findway poster or QR code")}
        </p>
      </div>
    </>
  )
}

function fmtDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)}m`
  return `${(m / 1000).toFixed(1)}km`
}

function lerpCoord(a: Coordinates, b: Coordinates, t: number): Coordinates {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
}

// Fraction along segment a→b (clamped to [0,1]) of the point nearest p, using a
// local equirectangular projection — accurate at the short ranges a walking
// route spans.
function nearestFractionOnSegment(p: Coordinates, a: Coordinates, b: Coordinates): number {
  const mPerDegLat = 111320
  const mPerDegLng = 111320 * Math.cos((a.lat * Math.PI) / 180)
  const bx = (b.lng - a.lng) * mPerDegLng
  const by = (b.lat - a.lat) * mPerDegLat
  const px = (p.lng - a.lng) * mPerDegLng
  const py = (p.lat - a.lat) * mPerDegLat
  const len2 = bx * bx + by * by
  if (len2 === 0) return 0
  return Math.max(0, Math.min(1, (px * bx + py * by) / len2))
}

// The point ~lookAheadM metres further along `path` than where `pos` projects
// onto it. The arrow chases this so it tracks the actual route ahead — following
// corridors and footpaths round their bends — instead of beelining at the far
// destination. Returns null when there's no usable path.
function lookAheadOnPath(pos: Coordinates, path: Coordinates[], lookAheadM: number): Coordinates | null {
  if (path.length < 2) return null

  // Project the walker onto the polyline: nearest point across all segments.
  let bestSeg = 0
  let bestPoint = path[0]
  let bestDist = Infinity
  for (let i = 0; i < path.length - 1; i++) {
    const t = nearestFractionOnSegment(pos, path[i], path[i + 1])
    const pt = lerpCoord(path[i], path[i + 1], t)
    const d = distanceMeters(pos, pt)
    if (d < bestDist) {
      bestDist = d
      bestSeg = i
      bestPoint = pt
    }
  }

  // Walk forward from that projected point by lookAheadM along the remaining path.
  let remaining = lookAheadM
  let from = bestPoint
  for (let i = bestSeg; i < path.length - 1; i++) {
    const to = path[i + 1]
    const segLen = distanceMeters(from, to)
    if (segLen >= remaining) {
      return lerpCoord(from, to, segLen === 0 ? 1 : remaining / segLen)
    }
    remaining -= segLen
    from = to
  }
  // Ran off the end of the path — the destination itself is the target.
  return path[path.length - 1]
}

// Shortest signed turn a→b in (-180, 180]. Positive = target is to the right of
// where the phone is pointing, negative = to the left.
function relativeAngle(target: number, heading: number): number {
  return ((((target - heading) % 360) + 540) % 360) - 180
}

function turnLabel(rel: number, tr: (en: string, vars?: Vars) => string): string {
  const a = Math.abs(rel)
  if (a <= 20) return tr("Straight ahead")
  if (a >= 150) return tr("Turn around")
  const right = rel > 0
  if (a <= 75) return right ? tr("Bear right") : tr("Bear left")
  return right ? tr("Turn right") : tr("Turn left")
}

// The live camera turned into an AR walking guide. A big arrow rotates to point
// at the next waypoint relative to where the phone is aimed, with the live
// instruction, distance to the next turn and remaining ETA over the video.
function LiveArOverlay({ nav, onClose }: { nav: LiveNav; onClose: () => void }) {
  const { position, heading, route, currentStep, stepIndex, destination } = nav
  const { tr, lang } = useT()

  const guide = useMemo(() => {
    if (!route || !destination || !currentStep) return null

    const arrived = /arrived/i.test(currentStep.instruction) && stepIndex >= route.steps.length - 1

    // The "next turn" target names the distance in the banner: the current
    // step's waypoint if it has one, otherwise the final destination.
    const target = currentStep.waypoint?.coordinates ?? destination.coordinates
    const distToNext = position ? distanceMeters(position, target) : currentStep.distance

    // Remaining distance = to the next turn plus every step still ahead.
    let remaining = distToNext
    for (let i = stepIndex + 1; i < route.steps.length; i++) remaining += route.steps[i].distance
    const eta = Math.max(1, Math.round(remaining / WALK_SPEED_M_PER_MIN))

    // Aim the arrow along the drawn route, not straight at the far destination:
    // chase a point a short way ahead on the actual path so the cue follows the
    // route's next bend (round buildings, down corridors) instead of pointing
    // through them. Falls back to the beeline target when there's no usable path
    // (e.g. an approximate indoor hop, which is already a straight line anyway).
    const arrowTarget =
      (position ? lookAheadOnPath(position, route.geometry, ARROW_LOOK_AHEAD_M) : null) ?? target
    const bearingToTarget = position ? bearingBetween(position, arrowTarget) : null
    const rel =
      bearingToTarget != null && heading != null ? relativeAngle(bearingToTarget, heading) : null

    return {
      arrived,
      isFloorChange: !!currentStep.floorChange,
      floorChange: currentStep.floorChange,
      instruction: stepText(currentStep, lang),
      distToNext,
      remaining,
      eta,
      rel,
    }
  }, [route, destination, currentStep, stepIndex, position, heading, lang])

  // No destination chosen yet — live camera can still be opened from the idle
  // sheet, so guide the user to pick somewhere rather than showing a bare feed.
  if (!guide) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
        <div className="bg-black/55 backdrop-blur-sm rounded-3xl px-6 py-7 max-w-xs" lang={lang} dir="auto">
          <Compass size={40} className="text-wf-route-cyan mx-auto mb-3" />
          <h2 className="text-white text-lg font-bold mb-1.5">{tr("Point the way with live camera")}</h2>
          <p className="text-white/80 text-sm mb-5">
            {tr("Choose where you’re going and an arrow will appear over the camera, guiding you turn by turn.")}
          </p>
          <button
            onClick={nav.onPickDestination}
            className="w-full flex items-center justify-center gap-2 bg-wf-green text-white rounded-xl py-3 font-bold"
          >
            <Search size={18} />
            {tr("Choose destination")}
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      {/* Instruction banner */}
      <div className="absolute top-16 left-0 right-0 px-4 flex justify-center">
        <div className="bg-wf-primary text-white rounded-2xl px-4 py-2.5 shadow-lg flex items-center gap-2.5 max-w-sm w-full">
          <span className="text-2xl flex-shrink-0">
            {destination ? WAYPOINT_TYPE_ICONS[destination.type] : "📍"}
          </span>
          <div className="min-w-0">
            <p className="font-bold text-sm leading-tight truncate" dir="auto">{guide.instruction}</p>
            {!guide.arrived && (
              <p className="text-white/80 text-xs" dir="auto">{tr("{distance} away", { distance: fmtDistance(guide.distToNext) })}</p>
            )}
          </div>
        </div>
      </div>

      {/* Upgrade to floor-anchored immersive AR, when the device supports it. */}
      {nav.onStartAr && (
        <div className="absolute top-32 left-0 right-0 px-4 flex justify-center">
          <button
            onClick={nav.onStartAr}
            className="flex items-center gap-2 bg-white/90 text-wf-primary rounded-full pl-3 pr-4 py-1.5 text-xs font-bold shadow-lg"
          >
            <Sparkles size={14} />
            {tr("Try immersive AR")}
          </button>
        </div>
      )}

      {/* Centre: the AR cue */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {guide.arrived ? (
          <div className="flex flex-col items-center">
            <CheckCircle2 size={96} className="text-wf-green drop-shadow-lg" strokeWidth={2.5} />
            <p className="text-white font-bold text-lg mt-3 drop-shadow" lang={lang} dir="auto">{tr("You’ve arrived")}</p>
          </div>
        ) : guide.isFloorChange ? (
          <div className="flex flex-col items-center">
            <div className="w-32 h-32 rounded-full bg-wf-primary/85 flex items-center justify-center shadow-2xl border-4 border-white/70">
              <span className="text-6xl">{guide.floorChange?.via === "stairs" ? "🪜" : "🛗"}</span>
            </div>
            <p className="text-white font-bold text-base mt-3 drop-shadow text-center px-6" lang={lang} dir="auto">
              {guide.floorChange?.via === "stairs"
                ? tr("Take the stairs to {floor}", { floor: floorLabel(guide.floorChange.to, nav.floorNaming) })
                : tr("Take the lift to {floor}", { floor: guide.floorChange ? floorLabel(guide.floorChange.to, nav.floorNaming) : "" })}
            </p>
          </div>
        ) : guide.rel == null ? (
          // No compass fix yet — can't orient the arrow, so ask for a calibration wave.
          <div className="flex flex-col items-center px-8 text-center">
            <RotateCw size={72} className="text-wf-route-cyan animate-spin drop-shadow" style={{ animationDuration: "3s" }} />
            <p className="text-white font-semibold text-sm mt-4 drop-shadow max-w-[15rem]" lang={lang} dir="auto">
              {tr("Hold your phone upright and move it in a figure-8 to find the compass")}
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div
              className="transition-transform duration-300 ease-out will-change-transform"
              style={{ transform: `rotate(${guide.rel}deg)` }}
            >
              <div className="w-40 h-40 rounded-full bg-wf-primary/80 flex items-center justify-center shadow-2xl border-4 border-white/70">
                <ArrowUp size={92} className="text-white" strokeWidth={3} />
              </div>
            </div>
            <p className="text-white font-extrabold text-xl mt-4 drop-shadow-lg" lang={lang} dir="auto">{turnLabel(guide.rel, tr)}</p>
          </div>
        )}
      </div>

      {/* Bottom HUD: remaining distance + ETA + quick actions */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent px-4 pt-10 pb-safe-bar">
        <div className="flex items-center justify-center gap-6 mb-3">
          <div className="text-center">
            <p className="text-white text-lg font-bold leading-none" dir="auto">{tr("{n} min", { n: guide.eta })}</p>
            <p className="text-white/70 text-[11px] mt-0.5" lang={lang} dir="auto">{tr("arrival")}</p>
          </div>
          <div className="w-px h-8 bg-white/25" />
          <div className="text-center">
            <p className="text-white text-lg font-bold leading-none">{fmtDistance(guide.remaining)}</p>
            <p className="text-white/70 text-[11px] mt-0.5" lang={lang} dir="auto">{tr("to destination")}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={nav.onScanQR}
            className="flex-1 flex items-center justify-center gap-2 bg-white/15 backdrop-blur text-white rounded-xl py-2.5 text-sm font-semibold"
          >
            <QrCode size={16} />
            {tr("Scan to locate me")}
          </button>
          <button
            onClick={onClose}
            className="flex-1 flex items-center justify-center gap-2 bg-white text-wf-primary rounded-xl py-2.5 text-sm font-semibold"
          >
            <MapPin size={16} />
            {tr("Back to map")}
          </button>
        </div>
      </div>
    </>
  )
}
