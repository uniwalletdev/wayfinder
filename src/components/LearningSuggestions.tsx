"use client"

import { useEffect, useState } from "react"
import { Check, X, Loader2 } from "lucide-react"
import Overlay from "@/components/Overlay"
import { decideSuggestion, loadSuggestions, publishErrorText, type LearningSuggestion } from "@/lib/official-edits-client"
import { toast } from "@/components/Toast"

// For a hospital's own map managers: what their map suggests from how people
// use it (src/lib/learning). For example, visitors saying a way is staff only,
// a corridor reported closed for days, or people walking where the map has no
// corridor. Approving a staff-only or closed area puts it on their Official
// map; the rest are recorded for Findway.

const LABELS: Record<string, string> = {
  "staff-area": "Staff only?",
  "closed-area": "Closed?",
  "open-again": "Open again?",
  "new-corridor": "Missing corridor",
  "move-pin": "Pin in the wrong spot",
  "missing-place": "Not on the map",
  "ai-note": "From what people wrote",
}

export default function LearningSuggestions({ venueId, onClose, onChanged }: { venueId: string; onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<LearningSuggestion[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadSuggestions(venueId).then((list) => {
      if (!live) return
      if (list) setItems(list)
      else setFailed(true)
    })
    return () => {
      live = false
    }
  }, [venueId])

  const decide = async (s: LearningSuggestion, decision: "approved" | "rejected") => {
    setBusy(s.id)
    const r = await decideSuggestion(venueId, s.id, decision)
    setBusy(null)
    if (!r.ok) {
      toast.error("Not recorded", publishErrorText(r.error))
      return
    }
    toast.success(decision === "approved" ? "Approved" : "Dismissed", r.done)
    setItems((list) => (list ?? []).filter((x) => x.id !== s.id))
    if (decision === "approved") onChanged()
  }

  return (
    <Overlay title="Suggestions from visitors" onClose={onClose}>
      <p className="mb-4 text-[13.5px] text-wf-body">
        What your map suggests from how people use it. Each one needs three or more phones to agree. Nothing changes until you approve it.
      </p>
      {failed ? (
        <p className="text-sm text-wf-muted">Suggestions could not be loaded. Try again later.</p>
      ) : !items ? (
        <p className="flex items-center gap-2 text-sm text-wf-muted">
          <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : !items.length ? (
        <p className="text-sm text-wf-muted">Nothing to look at just now.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((s) => (
            <li key={s.id} className="rounded-[14px] border border-wf-border px-4 py-3">
              <p className="text-[13.5px] font-semibold text-wf-ink">
                {LABELS[s.kind] ?? s.kind}
                {s.floor != null && <span className="ml-2 text-xs font-normal text-wf-muted">floor {s.floor}</span>}
              </p>
              <p className="mt-1 text-[13px] text-wf-body">{s.why}</p>
              <div className="mt-2.5 flex gap-2">
                <button
                  disabled={busy === s.id}
                  onClick={() => decide(s, "approved")}
                  className="flex items-center gap-1 rounded-lg bg-wf-primary px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
                >
                  <Check size={13} aria-hidden="true" /> Approve
                </button>
                <button
                  disabled={busy === s.id}
                  onClick={() => decide(s, "rejected")}
                  className="flex items-center gap-1 rounded-lg border border-wf-border px-3 py-1.5 text-[12.5px] font-semibold text-wf-body disabled:opacity-50"
                >
                  <X size={13} aria-hidden="true" /> Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Overlay>
  )
}
