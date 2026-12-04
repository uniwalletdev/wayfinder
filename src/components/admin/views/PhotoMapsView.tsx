"use client"

import { useState } from "react"
import { Check, X, ExternalLink } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Loading, ErrorState, Empty, fmtAgo, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import type { PhotoMapSummary } from "@/lib/photo-map-input"

// Map photos: maps visitors made by photographing a hospital's wall map in
// Findway. Each waits here; approving adds its plan, places and routes to
// that hospital's map for everyone, marked as made from a photo.

const SOURCE: Record<string, string> = { web: "Website", ios: "iPhone app", android: "Android app" }

export default function PhotoMapsView() {
  const staff = useStaff()
  const canEdit = staff.can("photomaps.edit")
  const { data, error, reload } = useAdmin<{ pending: PhotoMapSummary[]; decided: PhotoMapSummary[] }>("/api/admin/photo-maps")
  const [busy, setBusy] = useState<string | null>(null)

  const decide = async (m: PhotoMapSummary, decision: "approved" | "rejected") => {
    setBusy(m.id)
    try {
      const r = (await adminSend("POST", "/api/admin/photo-maps", { id: m.id, decision })) as { places?: number; plans?: number }
      if (decision === "approved" && photoOnly(m)) toast.success(`Accepted for ${m.venueName}`, "Nothing was put on the map: build it from the photo, then publish it.")
      else if (decision === "approved") toast.success(`Added to ${m.venueName}`, `${r.plans ?? 0} plan${r.plans === 1 ? "" : "s"} and ${r.places ?? 0} places, for everyone.`)
      else toast.success("Rejected", "Nothing was added to the map.")
      reload()
    } catch (err) {
      toast.error("Could not record the decision", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const takeOff = async (m: PhotoMapSummary) => {
    setBusy(m.id)
    try {
      await adminSend("POST", "/api/admin/photo-maps", { id: m.id, takeOff: true })
      toast.success(`Taken off ${m.venueName}`, "What it added is no longer on the map.")
      reload()
    } catch (err) {
      toast.error("Could not take it off", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Map photos"
        description="Photos visitors sent of a hospital's wall map. Most are photos only (Send us a photo): nothing was read or placed on the phone, so accept one to build that hospital's map from it, or reject it. Older submissions were read and lined up on the phone: approve one to add its plan, places and routes to that hospital's map for everyone. One photo is enough once approved."
      />
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {data.pending.length === 0 ? (
            <Empty title="Nothing waiting">New map photos appear here as visitors send them.</Empty>
          ) : (
            <div className="grid gap-4">
              {data.pending.map((m) => (
                <Card
                  key={m.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {m.venueName}
                      <Badge tone="amber">Waiting</Badge>
                      {photoOnly(m) && <Badge tone="primary">Photo only: build the map from it</Badge>}
                      <span className="text-[12.5px] font-normal text-wf-muted">
                        {fmtAgo(m.createdAt)} · {SOURCE[m.source] ?? m.source}
                      </span>
                    </span>
                  }
                  action={
                    <a href={`/navigate?venue=${encodeURIComponent(m.venueId)}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-[13px] text-wf-primary">
                      Open hospital <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  }
                >
                  <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="space-y-2">
                      {m.plans.length ? (
                        m.plans.map((p) => (
                          <figure key={p.index}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/admin/photo-maps/${m.id}/image?i=${p.index}`}
                              alt={`Photo of the map: ${p.label}`}
                              className="max-h-[360px] w-full rounded-xl border border-wf-border object-contain bg-wf-surface"
                            />
                            <figcaption className="mt-1 text-[12.5px] text-wf-muted">
                              {p.label} (floor {p.floor})
                            </figcaption>
                          </figure>
                        ))
                      ) : (
                        <p className="text-[13px] text-wf-muted">No plan image: places only.</p>
                      )}
                    </div>
                    <div>
                      <p className="mb-2 text-[13px] text-wf-body">
                        <b>{m.places.length}</b> place{m.places.length === 1 ? "" : "s"} read
                        {m.trails ? (
                          <>
                            , <b>{m.trails}</b> route{m.trails === 1 ? "" : "s"}
                          </>
                        ) : null}
                      </p>
                      <ul className="max-h-[300px] space-y-1 overflow-y-auto rounded-xl border border-wf-border p-2.5 text-[13px]">
                        {m.places.map((p, i) => (
                          <li key={i} className="flex justify-between gap-3">
                            <span className="truncate text-wf-ink">{p.name}</span>
                            <span className="flex-shrink-0 text-wf-muted">
                              {p.type} · floor {p.floor}
                            </span>
                          </li>
                        ))}
                        {m.places.length === 0 && <li className="text-wf-muted">None</li>}
                      </ul>
                      {canEdit && (
                        <div className="mt-3 flex gap-2">
                          <Button tone="primary" busy={busy === m.id} onClick={() => decide(m, "approved")}>
                            <Check size={15} aria-hidden="true" /> {photoOnly(m) ? "Accept: we'll build it" : "Approve and add to map"}
                          </Button>
                          <Button tone="secondary" disabled={busy === m.id} onClick={() => decide(m, "rejected")}>
                            <X size={15} aria-hidden="true" /> Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
          {data.decided.length > 0 && (
            <Card title="Decided in the last 30 days" className="mt-6">
              <ul className="divide-y divide-wf-border text-[13.5px]">
                {data.decided.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {m.venueName} · {m.places.length} places
                    </span>
                    <span className="flex items-center gap-2 text-wf-muted">
                      <Badge tone={m.status === "approved" ? "green" : "red"}>{m.status === "approved" ? "Approved" : m.note ?? "Rejected"}</Badge>
                      {fmtAgo(m.decidedAt)} · {m.decidedBy}
                      {canEdit && m.status === "approved" && (
                        <Button size="sm" tone="ghost" busy={busy === m.id} onClick={() => takeOff(m)}>
                          Take off map
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </>
  )
}

// A photo sent as it is: no plan placed on the map, nothing read from it.
function photoOnly(m: PhotoMapSummary): boolean {
  return m.places.length === 0 && m.plans.length > 0 && m.plans.every((p) => !p.placed)
}
