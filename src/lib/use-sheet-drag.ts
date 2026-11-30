"use client"

import { useCallback, useEffect, useRef, useState } from "react"

// A bottom sheet's grab bar that follows the finger: drag it to any height
// and it stays there. A tap (no real movement) is left to the caller, which
// steps between its usual sizes. Dropped near the bottom, the sheet goes back
// to its smallest size (height null: the caller's own). Phones only; on a
// wide screen the sheet is a side column and the bar is hidden.

const TAP_PX = 6
// Room kept above the sheet for the top bar and status line.
const TOP_GAP_PX = 64

export function useSheetDrag({
  minPx,
  onTap,
  onDragStart,
  onCollapse,
}: {
  minPx: number
  // A tap; `dragged` when the sheet is at a dragged height, which the tap
  // leaves for the caller's usual size.
  onTap: (dragged: boolean) => void
  onDragStart?: () => void
  // Let go near the bottom: the caller goes to its smallest size (without
  // one, the sheet stays at minPx).
  onCollapse?: () => void
}) {
  const sheetRef = useRef<HTMLElement | null>(null)
  const [height, setHeight] = useState<number | null>(null)
  const heightRef = useRef<number | null>(null)
  useEffect(() => {
    heightRef.current = height
  }, [height])
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ y: number; h: number; moved: boolean; id: number } | null>(null)

  const maxPx = () => (typeof window === "undefined" ? 800 : window.innerHeight - TOP_GAP_PX)

  // A wide screen has no bar to drag: forget a height set on a phone.
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) setHeight(null)
      else setHeight((h) => (h == null ? h : Math.min(h, maxPx())))
    }
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    const h = sheetRef.current?.getBoundingClientRect().height ?? 0
    start.current = { y: e.clientY, h, moved: false, id: e.pointerId }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }, [])

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current
      if (!s || s.id !== e.pointerId) return
      const dy = e.clientY - s.y
      if (!s.moved && Math.abs(dy) < TAP_PX) return
      if (!s.moved) {
        s.moved = true
        setDragging(true)
        onDragStart?.()
      }
      setHeight(Math.round(Math.min(maxPx(), Math.max(minPx, s.h - dy))))
    },
    [minPx, onDragStart]
  )

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current
      if (!s || s.id !== e.pointerId) return
      start.current = null
      if (!s.moved) {
        const dragged = heightRef.current != null
        setHeight(null)
        onTap(dragged)
        return
      }
      setDragging(false)
      const h = sheetRef.current?.getBoundingClientRect().height ?? Infinity
      if (h < minPx + 40) {
        // Tucked down: the caller's own smallest size when it has one,
        // else just the bar and what sits under it.
        if (onCollapse) {
          setHeight(null)
          onCollapse()
        } else setHeight(minPx)
      }
    },
    [minPx, onTap, onCollapse]
  )

  const onPointerCancel = useCallback(() => {
    start.current = null
    setDragging(false)
  }, [])

  return {
    sheetRef,
    // The dragged height in px, or null for the caller's own size.
    height,
    setHeight,
    dragging,
    handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, style: { touchAction: "none" as const } },
  }
}
