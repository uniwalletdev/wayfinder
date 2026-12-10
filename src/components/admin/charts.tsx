"use client"
import { useState, type ReactNode } from "react"

// Small charts for the back office, drawn as SVG. Series colours come from the
// validated categorical palette (slot order fixed: iPhone, Android, website),
// and every chart has a legend, a hover read-out and, on its page, a table.

export const SERIES = { ios: "#2a78d6", android: "#eb6834", web: "#1baf7a" } as const
export const SERIES_LABEL = { ios: "iPhone", android: "Android", web: "Website" } as const
type Key = keyof typeof SERIES

const fmt = (n: number) => n.toLocaleString("en-GB")
const GRID = "#E6EBF2"
const AXIS = "#5B6B80"

export function Legend({ keys }: { keys: readonly Key[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-wf-body">
      {keys.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SERIES[k] }} aria-hidden="true" />
          {SERIES_LABEL[k]}
        </span>
      ))}
    </div>
  )
}

// A readable top for the y axis: 1, 2 or 5 times a power of ten.
function niceMax(v: number): number {
  if (v <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

// A read-out above the chart, at a share of its width (kept off the edges).
function Tip({ at, children }: { at: number; children: ReactNode }) {
  const left = `${Math.min(Math.max(at, 0.14), 0.86) * 100}%`
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-wf-border bg-white px-2.5 py-1.5 text-[12px] text-wf-ink shadow-[0_6px_18px_rgba(11,27,46,0.14)]"
      style={{ left }}
    >
      {children}
    </div>
  )
}

// Stacked columns, one per period (a month): iPhone below, Android above.
export function StackedColumns({
  data,
  keys,
  label,
  height = 220,
}: {
  data: { label: string; values: Partial<Record<Key, number>> }[]
  keys: readonly Key[]
  label: (i: number) => string
  height?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const width = 640
  const pad = { l: 36, r: 8, t: 12, b: 26 }
  const totals = data.map((d) => keys.reduce((s, k) => s + (d.values[k] ?? 0), 0))
  const max = niceMax(Math.max(1, ...totals))
  const plotH = height - pad.t - pad.b
  const step = (width - pad.l - pad.r) / data.length
  const barW = Math.min(28, step * 0.6)
  const y = (v: number) => pad.t + plotH - (v / max) * plotH
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Column chart; the table below has the same numbers">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={y(max * f)} y2={y(max * f)} stroke={GRID} />
            <text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill={AXIS}>
              {fmt(max * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + step * i + step / 2
          let acc = 0
          const segs = keys.map((k) => {
            const v = d.values[k] ?? 0
            const y0 = y(acc)
            acc += v
            return { k, v, y0, y1: y(acc) }
          })
          const top = segs.filter((s) => s.v > 0).at(-1)?.k
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={cx - step / 2} y={pad.t} width={step} height={plotH} fill="transparent" />
              {segs.map((s) =>
                s.v > 0 ? (
                  <path
                    key={s.k}
                    d={roundedTop(cx - barW / 2, s.y1, barW, Math.max(1, s.y0 - s.y1 - (s.k === top ? 0 : 2)), s.k === top ? 4 : 0)}
                    fill={SERIES[s.k]}
                    opacity={hover === null || hover === i ? 1 : 0.55}
                  />
                ) : null,
              )}
              <text x={cx} y={height - 8} textAnchor="middle" fontSize="11" fill={AXIS}>
                {label(i)}
              </text>
            </g>
          )
        })}
      </svg>
      {hover !== null && (
        <Tip at={(pad.l + step * hover + step / 2) / width}>
          <b>{data[hover].label}</b>
          {keys.map((k) => (
            <div key={k} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: SERIES[k] }} />
              {SERIES_LABEL[k]}: {fmt(data[hover].values[k] ?? 0)}
            </div>
          ))}
          <div className="text-wf-muted">Total: {fmt(totals[hover])}</div>
        </Tip>
      )}
    </div>
  )
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h)
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

// Lines over days, one per series, with a crosshair read-out.
export function Lines({
  data,
  keys,
  height = 200,
  tipLabel,
}: {
  data: { day: string; values: Partial<Record<Key, number>> }[]
  keys: readonly Key[]
  height?: number
  // What the tooltip calls a point; the day by default.
  tipLabel?: (day: string) => string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const width = 640
  const pad = { l: 36, r: 8, t: 12, b: 26 }
  const max = niceMax(Math.max(1, ...data.flatMap((d) => keys.map((k) => d.values[k] ?? 0))))
  const plotH = height - pad.t - pad.b
  const x = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (width - pad.l - pad.r)
  const y = (v: number) => pad.t + plotH - (v / max) * plotH
  const ticks = data.length > 1 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : [0]
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Line chart; the numbers are in the table"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - box.left) / box.width) * width
          const i = Math.round(((px - pad.l) / (width - pad.l - pad.r)) * (data.length - 1))
          setHover(Math.min(data.length - 1, Math.max(0, i)))
        }}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={y(max * f)} y2={y(max * f)} stroke={GRID} />
            <text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill={AXIS}>
              {fmt(max * f)}
            </text>
          </g>
        ))}
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"} fontSize="11" fill={AXIS}>
            {shortDay(data[i]?.day)}
          </text>
        ))}
        {keys.map((k) => (
          <polyline
            key={k}
            fill="none"
            stroke={SERIES[k]}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={data.map((d, i) => `${x(i)},${y(d.values[k] ?? 0)}`).join(" ")}
          />
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + plotH} stroke={AXIS} strokeDasharray="3 3" />
            {keys.map((k) => (
              <circle key={k} cx={x(hover)} cy={y(data[hover].values[k] ?? 0)} r="4" fill={SERIES[k]} stroke="#fff" strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tip at={x(hover) / width}>
          <b>{tipLabel ? tipLabel(data[hover].day) : shortDay(data[hover].day, true)}</b>
          {keys.map((k) => (
            <div key={k} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: SERIES[k] }} />
              {SERIES_LABEL[k]}: {fmt(data[hover].values[k] ?? 0)}
            </div>
          ))}
        </Tip>
      )}
    </div>
  )
}

function shortDay(day: string | undefined, year = false): string {
  if (!day) return ""
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" })
}

// The journey funnel: one bar per step, each with its share of the first.
export function Funnel({ steps }: { steps: { label: string; count: number }[] }) {
  const first = steps[0]?.count || 0
  const max = Math.max(1, ...steps.map((s) => s.count))
  return (
    <div className="space-y-2.5">
      {steps.map((s, i) => (
        <div key={s.label} title={`${s.label}: ${fmt(s.count)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="text-wf-body">{s.label}</span>
            <span className="text-wf-ink">
              <b>{fmt(s.count)}</b>
              {i > 0 && first > 0 && <span className="text-wf-muted"> · {Math.round((s.count / first) * 100)}%</span>}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-wf-surface">
            <div className="h-2.5 rounded-full" style={{ width: `${(s.count / max) * 100}%`, background: SERIES.ios, minWidth: s.count ? 4 : 0 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

// Weekly cohorts: one row per week of first use, the share back in each week
// after. One hue, light to dark, with the percentage written in every cell.
export function CohortTable({ rows }: { rows: { cohort: string; size: number; weeks: number[] }[] }) {
  const cols = Math.max(0, ...rows.map((r) => r.weeks.length))
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-left text-wf-muted">
            <th className="py-1.5 pr-3 font-semibold">First used</th>
            <th className="py-1.5 pr-3 text-right font-semibold">Phones</th>
            {Array.from({ length: cols }, (_, i) => (
              <th key={i} className="whitespace-nowrap px-1 py-1.5 text-center font-semibold">
                Wk {i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cohort}>
              <td className="py-1 pr-3 text-wf-body">{shortDay(r.cohort)}</td>
              <td className="py-1 pr-3 text-right font-semibold text-wf-ink">{fmt(r.size)}</td>
              {Array.from({ length: cols }, (_, i) => {
                const n = r.weeks[i]
                if (n === undefined) return <td key={i} />
                const pct = r.size ? Math.round((n / r.size) * 100) : 0
                return (
                  <td key={i} className="px-1 py-1">
                    <div
                      className="rounded-md px-1 py-1 text-center font-semibold"
                      style={{ background: `rgba(42,120,214,${0.08 + (pct / 100) * 0.85})`, color: pct >= 45 ? "#fff" : "#0B1B2E" }}
                      title={`${fmt(n)} of ${fmt(r.size)} back in week ${i + 1}`}
                    >
                      {pct}%
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
