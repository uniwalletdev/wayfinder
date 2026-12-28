"use client"
import { useState } from "react"
import { Check, X, Undo2, RefreshCw } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Table, Td, Badge, Button, Loading, ErrorState, Empty, Stat, fmtAgo, fmtNumber, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"

// The map-learning review queue (src/lib/learning): what each hospital's map
// suggests from how people use it, most confident first. Approving a
// staff-only or closed area, or a missing corridor, puts it on the map for
// everyone at once; the rest are recorded for whoever keeps the map's data.

interface Item {
  id: string
  kind: "staff-area" | "closed-area" | "open-again" | "new-corridor" | "move-pin" | "missing-place" | "ai-note" | "open-place" | "staff-place"
  venueId: string
  venueName: string
  floor?: number
  center?: { lat: number; lng: number }
  devices: number
  reports: number
  confidence: number
  lastSeen: string
  why: string
}

interface Confirmed {
  id: string
  venueId: string
  suggestionId: string
  area: { kind: "staff" | "closed"; label?: string; floor: number } | null
  trail: { floor: number } | null
  by: string
  at: string
}

// Whether the maps are learning (learningStatus in src/lib/learning/store.ts).
interface Status {
  lastLearned: string | null
  venuesLearned: number
  zones: number
  closures: number
  signals30: number
  phones30: number
  lastSignal: string | null
  searches30: number
  waiting: number
  nightly: boolean
  // Which model reads visitors' written notes about the map; null: none.
  notes?: "claude" | "openai" | null
}

// A day and a half: the nightly job has missed a night.
const STALE_MS = 36 * 3_600_000

const KIND: Record<Item["kind"], { label: string; tone: "amber" | "red" | "green" | "teal" | "primary" | "neutral"; effect: string }> = {
  "staff-area": { label: "Staff only", tone: "amber", effect: "Approving keeps visitors out of it" },
  "closed-area": { label: "Closed", tone: "red", effect: "Approving keeps everyone out of it" },
  "open-again": { label: "Open again?", tone: "green", effect: "Approving takes the area off" },
  "new-corridor": { label: "New corridor", tone: "teal", effect: "Approving adds it to the corridors routes follow" },
  "move-pin": { label: "Pin off", tone: "primary", effect: "Approving records it; move the pin in the map’s data" },
  "missing-place": { label: "Not on the map", tone: "neutral", effect: "Approving records it; add the place in the map’s data" },
  "ai-note": { label: "From reports", tone: "neutral", effect: "Read by AI from what people wrote; check before acting" },
  "open-place": { label: "Visitors look for it", tone: "green", effect: "Approving shows it to visitors in search" },
  "staff-place": { label: "Staff only?", tone: "amber", effect: "Approving hides it from visitors" },
}

export default function LearningView() {
  const staff = useStaff()
  const canEdit = staff.can("learning.edit")
  const { data, error, loading, reload } = useAdmin<{ items: Item[]; confirmed: Confirmed[]; status?: Status }>("/api/admin/learning")
  const [busy, setBusy] = useState<string | null>(null)

  const learnNow = async () => {
    setBusy("rebuild")
    try {
      const r = await adminSend<{ done: string }>("POST", "/api/admin/learning", { rebuild: true })
      toast.success("Learned", r.done)
      reload()
    } catch (err) {
      toast.error("Could not learn just now", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const decideOn = async (item: Item, decision: "approved" | "rejected") => {
    setBusy(`${item.venueId}|${item.id}`)
    try {
      const r = await adminSend<{ done: string }>("POST", "/api/admin/learning", { venueId: item.venueId, suggestionId: item.id, decision })
      toast.success(decision === "approved" ? "Approved" : "Dismissed", r.done)
      reload()
    } catch (err) {
      toast.error("Could not record that", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const undo = async (c: Confirmed) => {
    setBusy(c.id)
    try {
      const r = await adminSend<{ done: string }>("POST", "/api/admin/learning", { undo: c.id })
      toast.success("Undone", r.done)
      reload()
    } catch (err) {
      toast.error("Could not undo that", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Map learning"
        description="What each hospital’s map suggests from how people use it: where visitors keep turning back, ways reported staff only or closed, corridors walked that the map is missing, pins people stop away from, and places searched for and not found. Each needs three or more phones to agree. Small preferences and short closures apply by themselves and wear off; these need a person."
      />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <>
          {data?.status && <LearningStatusCard status={data.status} canEdit={canEdit} busy={busy === "rebuild"} onLearn={learnNow} />}

          <Card title="Suggestions" className={data?.status ? "mt-6" : ""}>
            {!data?.items.length ? (
              <Empty title="Nothing to review">
                Suggestions appear here after the nightly rebuild, once enough people have used a hospital’s map. One person never changes it: a spot counts when 3
                different phones agree (2 for a door found shut, within 6 hours), and a missing place when 5 searches for it find nothing. Visitors’ written notes
                about a route or the map are read each night as they come in.
              </Empty>
            ) : (
              <Table head={["What", "Hospital", "Why", "Phones", "Seen", ""]}>
                {data.items.map((item) => {
                  const k = KIND[item.kind]
                  const key = `${item.venueId}|${item.id}`
                  return (
                    <tr key={key} className="border-t border-wf-border-faint">
                      <Td>
                        <Badge tone={k.tone} title={k.effect}>{k.label}</Badge>
                        {item.floor != null && <span className="ml-2 text-xs text-wf-muted">floor {item.floor}</span>}
                      </Td>
                      <Td>
                        <span className="text-sm text-wf-ink">{item.venueName}</span>
                        {item.center && (
                          <a
                            className="ml-2 text-xs text-wf-primary hover:underline"
                            href={`https://www.openstreetmap.org/?mlat=${item.center.lat}&mlon=${item.center.lng}#map=20/${item.center.lat}/${item.center.lng}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            where
                          </a>
                        )}
                      </Td>
                      <Td className="max-w-[420px] text-sm text-wf-body">
                        {item.why}
                        <span className="mt-0.5 block text-xs text-wf-muted">{k.effect}.</span>
                      </Td>
                      <Td className="text-sm">{item.devices || item.reports}</Td>
                      <Td className="whitespace-nowrap text-xs text-wf-muted">{fmtAgo(item.lastSeen)}</Td>
                      <Td>
                        {canEdit && (
                          <span className="flex gap-1.5">
                            <Button size="sm" tone="primary" busy={busy === key} onClick={() => decideOn(item, "approved")}>
                              <Check size={13} aria-hidden="true" /> Approve
                            </Button>
                            <Button size="sm" disabled={busy === key} onClick={() => decideOn(item, "rejected")}>
                              <X size={13} aria-hidden="true" /> Dismiss
                            </Button>
                          </span>
                        )}
                      </Td>
                    </tr>
                  )
                })}
              </Table>
            )}
          </Card>

          <Card title="On the map from approvals" className="mt-6">
            {!data?.confirmed.length ? (
              <Empty title="Nothing approved yet" />
            ) : (
              <Table head={["What", "Hospital", "Approved", ""]}>
                {data.confirmed.map((c) => (
                  <tr key={c.id} className="border-t border-wf-border-faint">
                    <Td>
                      {c.area ? (
                        <Badge tone={c.area.kind === "closed" ? "red" : "amber"}>{c.area.kind === "closed" ? "Closed" : "Staff only"}</Badge>
                      ) : (
                        <Badge tone="teal">Corridor</Badge>
                      )}
                      <span className="ml-2 text-xs text-wf-muted">floor {c.area?.floor ?? c.trail?.floor}</span>
                    </Td>
                    <Td className="text-sm">{c.venueId}</Td>
                    <Td className="text-xs text-wf-muted">
                      {fmtAgo(c.at)} by {c.by}
                    </Td>
                    <Td>
                      {canEdit && (
                        <Button size="sm" busy={busy === c.id} onClick={() => undo(c)}>
                          <Undo2 size={13} aria-hidden="true" /> Take off
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  )
}

// Is it learning? When the maps last learned, what has come in from phones,
// what routes go round because of it, and, when something is wrong, what to
// do about it.
function LearningStatusCard({ status: s, canEdit, busy, onLearn }: { status: Status; canEdit: boolean; busy: boolean; onLearn: () => void }) {
  // Rendered from data loaded once, so the age is read when it arrives.
  const [now] = useState(() => Date.now())
  const stale = !s.lastLearned || now - new Date(s.lastLearned).getTime() > STALE_MS
  const problems: string[] = []
  if (!s.nightly) {
    problems.push(
      "Nightly learning is off: LEARNING_SECRET is not set on this website. Make up a random value of 32 characters or more, add it as LEARNING_SECRET in Vercel (Settings → Environment Variables, then redeploy) and as a GitHub repository secret with the same name. Until then, press Learn now."
    )
  } else if (stale) {
    problems.push(
      `The nightly job has not run ${s.lastLearned ? `since ${fmtAgo(s.lastLearned)}` : "yet"}. It runs from GitHub Actions (Map learning in System), which stops when GitHub cannot take payment. Press Learn now meanwhile.`
    )
  }
  if (s.notes === null) {
    problems.push(
      "Visitors’ written notes about the map are not being read: add OPENAI_API_KEY or ANTHROPIC_API_KEY in Vercel (Settings → Environment Variables, then redeploy). Suggestions from phones still work without it."
    )
  }
  if (!s.signals30) {
    problems.push(
      "No signals from phones in 30 days. Phones send them while someone is guided. If people are using the apps, check System: the apps' address must answer them itself, not redirect."
    )
  }
  return (
    <Card
      title="Is it learning?"
      action={
        canEdit && (
          <Button size="sm" tone="primary" busy={busy} onClick={onLearn}>
            <RefreshCw size={13} aria-hidden="true" /> Learn now
          </Button>
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Last learned"
          value={s.lastLearned ? fmtAgo(s.lastLearned) : "Never"}
          tone={stale ? "attention" : "default"}
          hint={s.lastLearned ? `${fmtNumber(s.venuesLearned)} hospitals · ${fmtNumber(s.waiting)} signals since` : `${fmtNumber(s.waiting)} signals waiting`}
        />
        <Stat
          label="Signals from phones"
          value={fmtNumber(s.signals30)}
          tone={s.signals30 ? "default" : "attention"}
          hint={`${fmtNumber(s.phones30)} phones in 30 days${s.lastSignal ? ` · last ${fmtAgo(s.lastSignal)}` : ""}`}
        />
        <Stat label="Missed searches" value={fmtNumber(s.searches30)} hint="in 30 days" />
        <Stat label="Routes go round" value={fmtNumber(s.zones + s.closures)} hint={`${fmtNumber(s.zones)} spots people turn back from · ${fmtNumber(s.closures)} closures`} />
      </div>
      {problems.length > 0 && (
        <ul className="mt-4 space-y-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </Card>
  )
}
