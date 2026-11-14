"use client"
import { useState } from "react"
import { Check, X, Undo2 } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Table, Td, Badge, Button, Loading, ErrorState, Empty, fmtAgo, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"

// The map-learning review queue (src/lib/learning): what each hospital's map
// suggests from how people use it, most confident first. Approving a
// staff-only or closed area, or a missing corridor, puts it on the map for
// everyone at once; the rest are recorded for whoever keeps the map's data.

interface Item {
  id: string
  kind: "staff-area" | "closed-area" | "open-again" | "new-corridor" | "move-pin" | "missing-place" | "ai-note"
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

const KIND: Record<Item["kind"], { label: string; tone: "amber" | "red" | "green" | "teal" | "primary" | "neutral"; effect: string }> = {
  "staff-area": { label: "Staff only", tone: "amber", effect: "Approving keeps visitors out of it" },
  "closed-area": { label: "Closed", tone: "red", effect: "Approving keeps everyone out of it" },
  "open-again": { label: "Open again?", tone: "green", effect: "Approving takes the area off" },
  "new-corridor": { label: "New corridor", tone: "teal", effect: "Approving adds it to the corridors routes follow" },
  "move-pin": { label: "Pin off", tone: "primary", effect: "Approving records it; move the pin in the map’s data" },
  "missing-place": { label: "Not on the map", tone: "neutral", effect: "Approving records it; add the place in the map’s data" },
  "ai-note": { label: "From reports", tone: "neutral", effect: "Read by AI from what people wrote; check before acting" },
}

export default function LearningView() {
  const staff = useStaff()
  const canEdit = staff.can("learning.edit")
  const { data, error, loading, reload } = useAdmin<{ items: Item[]; confirmed: Confirmed[] }>("/api/admin/learning")
  const [busy, setBusy] = useState<string | null>(null)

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
          <Card title="Suggestions">
            {!data?.items.length ? (
              <Empty title="Nothing to review">Suggestions appear here after the nightly rebuild, once enough people have used a hospital’s map.</Empty>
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
