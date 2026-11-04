"use client"
import type { ReactNode } from "react"
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react"
import { weekRange, type WeekSummary } from "./shared"

// Earlier and later weeks with posts, and the one shown. `weeks` is newest first.
export default function WeekBar({ weeks, week, onWeek, children }: { weeks: WeekSummary[]; week: string; onWeek: (w: string) => void; children?: ReactNode }) {
  const i = weeks.findIndex((w) => w.week === week)
  const older = i >= 0 ? weeks[i + 1] : undefined
  const newer = i > 0 ? weeks[i - 1] : undefined
  const arrow = "flex h-9 w-9 items-center justify-center rounded-xl border border-wf-border bg-white text-wf-body hover:border-wf-primary hover:text-wf-primary disabled:opacity-35 disabled:hover:border-wf-border disabled:hover:text-wf-body"
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        <button className={arrow} disabled={!older} onClick={() => older && onWeek(older.week)} aria-label="Earlier week">
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <label className="relative flex items-center gap-2 rounded-xl border border-wf-border bg-white py-1.5 pl-3 pr-2">
          <CalendarDays size={15} className="text-wf-muted" aria-hidden="true" />
          <span className="sr-only">Week</span>
          <select value={week} onChange={(e) => onWeek(e.target.value)} className="cursor-pointer appearance-none bg-transparent pr-1 text-[14px] font-semibold text-wf-ink outline-none">
            {weeks.map((w) => (
              <option key={w.week} value={w.week}>
                {weekRange(w.week)}
                {w.toReview ? ` · ${w.toReview} to review` : ""}
              </option>
            ))}
          </select>
        </label>
        <button className={arrow} disabled={!newer} onClick={() => newer && onWeek(newer.week)} aria-label="Later week">
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
