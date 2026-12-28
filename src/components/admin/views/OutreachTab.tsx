"use client"
// The Applications tab of the Funding page: who was contacted and what came of it,
// copied from a Google Sheet every 10 minutes. The sheet is where rows are
// changed; this only shows them. docs/funding.md.
import { useEffect, useMemo, useState } from "react"
import { ExternalLink, RefreshCw } from "lucide-react"
import { useAdmin, adminSend, Card, Stat, Table, Td, Badge, Button, Select, SearchBox, Pager, Loading, ErrorState, Empty, Notice, fmtAgo, fmtDate, fmtNumber, errorText } from "../ui"
import { toast } from "@/components/Toast"
import { GROUPS, GROUP_LABELS, SHEET_URL, SYNC_EVERY_MINUTES, linkIn, type Group, type OutreachRow } from "@/lib/funding/outreach"

interface OutreachData {
  rows: (OutreachRow & { updatedAt: string })[]
  sync: { ready: boolean; problem: string | null; lastSynced: string | null }
}

const PER_PAGE = 50

const TONES: Record<Group, "neutral" | "primary" | "green" | "teal" | "amber" | "red"> = {
  reply: "green",
  blocked: "amber",
  sent: "primary",
  todo: "teal",
  passed: "neutral",
  bounced: "red",
  skipped: "neutral",
  other: "neutral",
}

// A YYYY-MM-DD date as a day, read at local noon so no time zone moves it.
const fmtDay = (d: string | null) => (d ? fmtDate(`${d}T12:00:00`, false) : "—")

export default function OutreachTab({ canEdit }: { canEdit: boolean }) {
  const { data, error, reload } = useAdmin<OutreachData>("/api/admin/funding/outreach")
  const [syncing, setSyncing] = useState(false)
  const [group, setGroup] = useState<Group | "">("")

  // Left open, the page keeps up with the sheet.
  useEffect(() => {
    const t = setInterval(reload, SYNC_EVERY_MINUTES * 60_000)
    return () => clearInterval(t)
  }, [reload])

  const syncNow = async () => {
    setSyncing(true)
    try {
      const r = await adminSend<{ rows: number; changed: number }>("POST", "/api/admin/funding/sync")
      toast.success("Synced with the sheet", `${fmtNumber(r.rows)} rows read, ${fmtNumber(r.changed)} changed.`)
    } catch (err) {
      toast.error("Could not sync", errorText(err))
    } finally {
      setSyncing(false)
      reload()
    }
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />
  if (!data) return <Loading />

  const { rows, sync } = data
  const count = (g: Group) => rows.filter((r) => r.statusGroup === g).length
  const shown = GROUPS.filter((g) => g !== "other" || count(g) > 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-wf-muted">
          Last synced: <span title={sync.lastSynced ? fmtDate(sync.lastSynced) : undefined}>{fmtAgo(sync.lastSynced)}</span>.{" "}
          <a href={SHEET_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-wf-primary underline">
            Open the sheet <ExternalLink size={12} aria-hidden="true" />
          </a>
        </p>
        {canEdit && (
          <Button size="sm" busy={syncing} disabled={!sync.ready} onClick={syncNow}>
            {!syncing && <RefreshCw size={14} aria-hidden="true" />} Sync now
          </Button>
        )}
      </div>
      {error && <Notice tone="warning">{errorText(error)}</Notice>}
      {sync.problem && (
        <Notice tone="warning" title={sync.ready ? "The last sync failed" : "The sheet is not connected yet"}>
          {sync.problem}
        </Notice>
      )}
      <NeedsMe title="Replies needing me" rows={rows.filter((r) => r.statusGroup === "reply")} empty="No replies waiting for you." />
      <NeedsMe title="Blocked - needs me" rows={rows.filter((r) => r.statusGroup === "blocked")} empty="Nothing is blocked." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {shown.map((g) => (
          <button key={g} onClick={() => setGroup(group === g ? "" : g)} aria-pressed={group === g} className={`rounded-2xl text-left ${group === g ? "ring-2 ring-wf-primary" : ""}`}>
            <Stat label={GROUP_LABELS[g]} value={fmtNumber(count(g))} tone={(g === "reply" || g === "blocked") && count(g) > 0 ? "attention" : "default"} />
          </button>
        ))}
      </div>
      <AllRows rows={rows} group={group} setGroup={setGroup} />
    </div>
  )
}

// Rows arrive newest first.
function NeedsMe({ title, rows, empty }: { title: string; rows: OutreachData["rows"]; empty: string }) {
  return (
    <Card title={`${title} (${fmtNumber(rows.length)})`}>
      {rows.length === 0 ? (
        <p className="text-[13.5px] text-wf-muted">{empty}</p>
      ) : (
        <ul className="max-h-[420px] divide-y divide-wf-border-faint overflow-y-auto" tabIndex={0} aria-label={title}>
          {rows.map((r) => (
            <li key={`${r.fund}|${r.channel}`} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Fund row={r} />
                <Badge tone={TONES[r.statusGroup]}>{r.status}</Badge>
                <span className="text-[12.5px] text-wf-muted">{[r.channel, fmtDay(r.date)].filter(Boolean).join(" · ")}</span>
              </div>
              <Person row={r} />
              <Notes text={r.notes} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// The fund's name, opening the page its notes link to if there is one.
function Fund({ row }: { row: OutreachRow }) {
  const link = linkIn(row.notes)
  if (!link) return <span className="text-[14px] font-semibold text-wf-ink">{row.fund}</span>
  return (
    <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[14px] font-semibold text-wf-ink hover:text-wf-primary">
      {row.fund} <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
    </a>
  )
}

function Person({ row }: { row: OutreachRow }) {
  if (!row.contact && !row.email) return null
  return (
    <p className="text-[12.5px] text-wf-muted">
      {row.contact}
      {row.contact && row.email && " · "}
      {row.email.includes("@") ? (
        <a href={`mailto:${row.email}`} className="break-all text-wf-primary hover:underline">
          {row.email}
        </a>
      ) : (
        row.email
      )}
    </p>
  )
}

const Notes = ({ text }: { text: string }) => (text ? <p className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-wf-body [overflow-wrap:anywhere]">{text}</p> : null)

function AllRows({ rows, group, setGroup }: { rows: OutreachData["rows"]; group: Group | ""; setGroup: (g: Group | "") => void }) {
  const [search, setSearch] = useState("")
  const [channel, setChannel] = useState("")
  // A page belongs to the group it was opened in, so another group starts at 1.
  const [at, setAt] = useState({ group, page: 1 })
  const page = at.group === group ? at.page : 1
  const setPage = (p: number) => setAt({ group, page: p })
  const channels = useMemo(() => [...new Set(rows.map((r) => r.channel).filter(Boolean))].sort(), [rows])
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return rows.filter((r) => {
      if ((channel && r.channel !== channel) || (group && r.statusGroup !== group)) return false
      const all = `${r.fund} ${r.contact} ${r.email} ${r.status} ${r.notes}`.toLowerCase()
      return words.every((w) => all.includes(w))
    })
  }, [rows, search, channel, group])
  // A sync or a filter can leave fewer pages than the one being looked at.
  const current = Math.min(page, Math.max(1, Math.ceil(found.length / PER_PAGE)))
  const from = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setPage(1)
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={search} onChange={from(setSearch)} placeholder="Search funds, people and notes" />
        <Select label="Channel" value={channel} onChange={from(setChannel)} options={[{ value: "", label: "All channels" }, ...channels.map((c) => ({ value: c, label: c }))]} />
        <Select label="Status" value={group} onChange={from((v: string) => setGroup(v as Group | ""))} options={[{ value: "", label: "All statuses" }, ...GROUPS.map((g) => ({ value: g, label: GROUP_LABELS[g] }))]} />
        <span className="text-[13px] text-wf-muted" role="status">
          {fmtNumber(found.length)} of {fmtNumber(rows.length)}
        </span>
      </div>
      <Table
        head={["Fund", "Channel", "Status", "Date", "Notes"]}
        empty={found.length === 0 ? <Empty title={rows.length ? "Nothing matches" : "No outreach yet"}>{rows.length ? "Try another search or filter." : "Rows appear here after the first sync."}</Empty> : null}
      >
        {found.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((r) => (
          <tr key={`${r.fund}|${r.channel}`}>
            <Td className="min-w-[180px] max-w-[260px]">
              <Fund row={r} />
              <Person row={r} />
            </Td>
            <Td className="whitespace-nowrap">{r.channel || "—"}</Td>
            <Td className="max-w-[220px]">
              <Badge tone={TONES[r.statusGroup]}>{GROUP_LABELS[r.statusGroup]}</Badge>
              <div className="mt-1 text-[12.5px] text-wf-muted [overflow-wrap:anywhere]">{r.status}</div>
            </Td>
            <Td className="whitespace-nowrap">{fmtDay(r.date)}</Td>
            <Td className="min-w-[260px] max-w-[420px]">
              <Notes text={r.notes} />
            </Td>
          </tr>
        ))}
      </Table>
      <Pager page={current} perPage={PER_PAGE} total={found.length} onPage={setPage} />
    </div>
  )
}
