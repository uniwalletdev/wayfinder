"use client"
import { useState } from "react"
import { Download, CheckCheck, Undo2 } from "lucide-react"
import { useAdmin, adminSend, useDebounced, PageHeader, Table, Td, Badge, Button, Select, SearchBox, Loading, ErrorState, Empty, fmtAgo, errorText, downloadCsv } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"

interface MissGroup {
  venueKey: string
  venue: string
  query: string
  count: number
  suggested: number
  firstSeen: string
  lastSeen: string
  resolvedAt: string | null
  mapped: boolean
  alsoTyped: string[]
}

export default function SearchesView() {
  const staff = useStaff()
  const canEdit = staff.can("searches.edit")
  const [status, setStatus] = useState<"open" | "resolved">("open")
  const [days, setDays] = useState("30")
  const [q, setQ] = useState("")
  const query = useDebounced(q)
  const params = new URLSearchParams({ status, days })
  if (query) params.set("q", query)
  const { data, error, loading, reload } = useAdmin<{ groups: MissGroup[] }>(`/api/admin/searches?${params}`)
  const [busy, setBusy] = useState<string | null>(null)

  const setResolved = async (g: MissGroup, resolved: boolean) => {
    const key = `${g.venueKey}|${g.query}`
    setBusy(key)
    try {
      await adminSend("PATCH", "/api/admin/searches", { venueKey: g.venueKey, query: g.query, alsoTyped: g.alsoTyped, resolved })
      toast.success(resolved ? `“${g.query}” marked resolved` : `“${g.query}” reopened`)
      reload()
    } catch (err) {
      toast.error("Could not update the search", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Missed searches"
        description="What people searched for inside a hospital and did not find. A place searched for often is worth adding to the map; mark it resolved once it is. “Suggested” counts the people who pressed Suggest this place. Searches typed on the way (“diabet…”) are folded into the full one, and searches at hospitals with no inside map yet are listed apart, by hospital: those say which hospital to map next."
        actions={
          <Button
            disabled={!data?.groups.length}
            onClick={() =>
              downloadCsv(`findway-missed-searches-${status}-${days}d.csv`, [
                ["Search", "Venue", "Venue id", "Has inside map", "Times", "Suggested", "First seen", "Last seen", "Also typed"],
                ...(data?.groups ?? []).map((g) => [g.query, g.venue, g.venueKey, g.mapped ? "yes" : "no", g.count, g.suggested, g.firstSeen, g.lastSeen, g.alsoTyped.join(" | ")]),
              ])
            }
          >
            <Download size={14} aria-hidden="true" /> Export CSV
          </Button>
        }
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex rounded-xl border border-wf-border bg-white p-0.5" role="tablist">
          {(["open", "resolved"] as const).map((s) => (
            <button key={s} role="tab" aria-selected={status === s} onClick={() => setStatus(s)} className={`rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold ${status === s ? "bg-wf-primary text-white" : "text-wf-body"}`}>
              {s === "open" ? "To review" : "Resolved"}
            </button>
          ))}
        </div>
        <Select label="Period" value={days} onChange={setDays} options={[{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last year" }]} />
        <SearchBox value={q} onChange={setQ} placeholder="Filter searches" />
      </div>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
        <Table
          head={["Search", "Venue", "Times", "Suggested", "Last seen", ""]}
          empty={mapped(data.groups).length === 0 ? <Empty title={status === "open" ? "Nothing to review" : "Nothing resolved in this period"}>{status === "open" ? "Every missed search in this period has been dealt with." : undefined}</Empty> : null}
        >
          {mapped(data.groups).map((g) => {
            const key = `${g.venueKey}|${g.query}`
            return (
              <tr key={key} className={busy === key || loading ? "opacity-60" : ""}>
                <Td>
                  <span className="font-semibold text-wf-ink">“{g.query}”</span>
                  {g.alsoTyped.length > 0 && (
                    <span className="mt-0.5 block max-w-[320px] truncate text-[11.5px] text-wf-faint" title={g.alsoTyped.join(", ")}>
                      typed on the way: {g.alsoTyped.join(", ")}
                    </span>
                  )}
                </Td>
                <Td className="max-w-[260px]">
                  <span className="block truncate text-wf-body" title={g.venueKey}>
                    {g.venue}
                  </span>
                </Td>
                <Td>
                  <Badge tone={g.count >= 5 ? "amber" : "neutral"}>{g.count}×</Badge>
                </Td>
                <Td>{g.suggested ? <Badge tone="primary">{g.suggested}</Badge> : <span className="text-wf-faint">—</span>}</Td>
                <Td className="whitespace-nowrap text-wf-muted">{fmtAgo(g.lastSeen)}</Td>
                <Td>
                  {canEdit && (
                    <div className="flex justify-end">
                      {status === "open" ? (
                        <Button size="sm" disabled={busy === key} onClick={() => setResolved(g, true)}>
                          <CheckCheck size={14} aria-hidden="true" /> Resolved
                        </Button>
                      ) : (
                        <Button size="sm" tone="ghost" disabled={busy === key} onClick={() => setResolved(g, false)}>
                          <Undo2 size={14} aria-hidden="true" /> Reopen
                        </Button>
                      )}
                    </div>
                  )}
                </Td>
              </tr>
            )
          })}
        </Table>
        <UnmappedHospitals groups={data.groups.filter((g) => !g.mapped)} />
        </>
      )}
    </>
  )
}

const mapped = (groups: MissGroup[]) => groups.filter((g) => g.mapped)

// Searches at hospitals with no inside map yet, by hospital, most searched
// first: not places missing from a map, but which hospital to map next.
function UnmappedHospitals({ groups }: { groups: MissGroup[] }) {
  if (!groups.length) return null
  const byVenue = new Map<string, { venue: string; venueKey: string; count: number; queries: string[]; lastSeen: string }>()
  for (const g of groups) {
    const v = byVenue.get(g.venueKey) ?? { venue: g.venue, venueKey: g.venueKey, count: 0, queries: [], lastSeen: g.lastSeen }
    v.count += g.count
    v.queries.push(g.query)
    if (g.lastSeen > v.lastSeen) v.lastSeen = g.lastSeen
    byVenue.set(g.venueKey, v)
  }
  const rows = [...byVenue.values()].sort((a, b) => b.count - a.count)
  return (
    <div className="mt-8">
      <h2 className="mb-1 text-[15px] font-semibold text-wf-ink">Searched at hospitals with no inside map yet</h2>
      <p className="mb-3 text-[13px] text-wf-muted">
        Visitors looked for these at hospitals Findway has not mapped inside. Map the busiest first: upload the hospital&apos;s site map, or approve a visitor&apos;s photo in Map photos.
      </p>
      <Table head={["Hospital", "Searches", "What they looked for", "Last seen"]}>
        {rows.map((v) => (
          <tr key={v.venueKey}>
            <Td className="max-w-[240px]">
              <span className="block truncate font-semibold text-wf-ink" title={v.venueKey}>{v.venue}</span>
            </Td>
            <Td>
              <Badge tone={v.count >= 5 ? "amber" : "neutral"}>{v.count}×</Badge>
            </Td>
            <Td className="max-w-[360px]">
              <span className="block truncate text-wf-body" title={v.queries.join(", ")}>{v.queries.map((q) => `“${q}”`).join(", ")}</span>
            </Td>
            <Td className="whitespace-nowrap text-wf-muted">{fmtAgo(v.lastSeen)}</Td>
          </tr>
        ))}
      </Table>
    </div>
  )
}
