"use client"
// Funding: every investor, accelerator and grant Findway has applied to,
// emailed, skipped or is waiting on, kept in step with the founder's tracker, and
// the facts used to answer funders. docs/funding.md.
import { useEffect, useRef, useState } from "react"
import { ExternalLink, RefreshCw, Save, Upload } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Table, Td, Badge, Button, Select, SearchBox, Stat, Pager, Loading, ErrorState, Empty, Notice, fmtAgo, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import { PROFILE_FIELDS, PROFILE_SECTIONS, MAX_ANSWER_LENGTH, emptyCount } from "@/lib/funding/profile"
import { GROUPS, GROUP_LABELS, groupOf, linkIn, type Application, type Group } from "@/lib/funding/applications"

interface FundingData {
  profile: { answers: Record<string, string>; saved: string[]; updatedAt: string | null }
  applications: (Application & { id: string })[]
  loadedAt: string | null
  // connected: the list comes from the Google Sheet, read as the page opens.
  sync: { connected: boolean; checkedAt: string | null; problem: string | null }
}

const TONES: Record<Group, "neutral" | "primary" | "green" | "teal" | "amber" | "red"> = {
  needs_you: "amber",
  submitted: "green",
  emailed: "teal",
  replied: "primary",
  later: "neutral",
  not_reached: "red",
  passed: "red",
  skipped: "neutral",
  other: "neutral",
}

const PER_PAGE = 50

// A YYYY-MM-DD date as a day, read at local noon so no time zone moves it.
function fmtDay(d: string): string {
  const t = new Date(`${d}T12:00:00`)
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
}

export default function FundingView() {
  const staff = useStaff()
  const canEdit = staff.can("funding.edit")
  const [tab, setTab] = useState<"applications" | "facts">("applications")
  const { data, error, reload } = useAdmin<FundingData>("/api/admin/funding")
  const empty = data ? emptyCount(data.profile.answers) : 0
  const file = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)

  // Keeps an open page current. The server reads the sheet only when it is due.
  const connected = data?.sync.connected ?? false
  useEffect(() => {
    if (!connected) return
    const t = setInterval(() => {
      if (document.visibilityState === "visible") reload()
    }, 5 * 60_000)
    return () => clearInterval(t)
  }, [connected, reload])

  const checkNow = async () => {
    setLoading(true)
    try {
      const { rows, changed } = await adminSend<{ rows: number; changed: boolean }>("POST", "/api/admin/funding", { sync: true })
      toast.success(changed ? "Applications updated" : "Already up to date", `${rows} in your tracker.`)
    } catch (err) {
      toast.error("Could not read the tracker", errorText(err))
    } finally {
      reload()
      setLoading(false)
    }
  }

  const load = async (f: File | undefined) => {
    if (!f) return
    setLoading(true)
    try {
      const { rows } = await adminSend<{ rows: number }>("POST", "/api/admin/funding", { csv: await f.text() })
      toast.success("Applications updated", `${rows} loaded from ${f.name}.`)
      reload()
    } catch (err) {
      toast.error("Could not load the file", errorText(err))
    } finally {
      setLoading(false)
      // So choosing the same file again still counts as a change.
      if (file.current) file.current.value = ""
    }
  }

  return (
    <>
      <PageHeader
        title="Funding"
        description="Every investor, accelerator and grant Findway has applied to, and what is waiting for you."
        actions={
          !canEdit || !data ? undefined : connected ? (
            <Button busy={loading} onClick={checkNow}>
              <RefreshCw size={14} aria-hidden="true" /> Check tracker now
            </Button>
          ) : (
            <>
              <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-label="Tracker file (CSV)" onChange={(e) => load(e.target.files?.[0])} />
              <Button busy={loading} onClick={() => file.current?.click()}>
                <Upload size={14} aria-hidden="true" /> Update from tracker
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 flex rounded-xl border border-wf-border bg-white p-0.5 sm:w-fit" role="tablist">
        {(
          [
            ["applications", "Applications"],
            ["facts", empty ? `Your facts (${empty} to answer)` : "Your facts"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`flex-1 rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold sm:flex-none ${tab === key ? "bg-wf-primary text-white" : "text-wf-body"}`}>
            {label}
          </button>
        ))}
      </div>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : tab === "applications" ? (
        <Applications data={data} canEdit={canEdit} />
      ) : (
        <Facts key={data.profile.updatedAt ?? "none"} answers={data.profile.answers} canEdit={canEdit} reload={reload} />
      )}
    </>
  )
}

function Applications({ data, canEdit }: { data: FundingData; canEdit: boolean }) {
  const [show, setShow] = useState<Group | "all">("all")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)

  // Newest first: the tracker adds to the bottom.
  const all = data.applications.map((a) => ({ ...a, group: groupOf(a.status) })).reverse()
  const count = (g: Group) => all.filter((a) => a.group === g).length
  const words = search.trim().toLowerCase()
  const rows = all.filter((a) => (show === "all" || a.group === show) && (!words || [a.name, a.contact, a.email, a.status, a.notes].some((t) => t?.toLowerCase().includes(words))))
  const pick = (g: Group | "all") => {
    setShow(g)
    setPage(1)
  }

  const { connected, checkedAt, problem } = data.sync
  const trouble = connected && problem && (
    <Notice tone="warning" title="The tracker could not be read">
      {problem} {all.length > 0 && "The list below is from the last time it was read."}
    </Notice>
  )

  if (!all.length && trouble) return trouble
  if (!all.length)
    return (
      <Empty title="No applications here yet">
        {connected ? "They appear here once your tracker has some." : canEdit ? "In the tracker sheet choose File, Download, Comma-separated values. Then press Update from tracker and pick that file." : "They appear here once an owner loads the tracker."}
      </Empty>
    )

  return (
    <div className="flex flex-col gap-4">
      {trouble}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(["needs_you", "submitted", "emailed", "replied", "passed"] as const).map((g) => (
          <button key={g} onClick={() => pick(show === g ? "all" : g)} aria-pressed={show === g} className={`rounded-2xl text-left ${show === g ? "ring-2 ring-wf-primary" : ""}`}>
            <Stat label={GROUP_LABELS[g]} value={count(g)} tone={g === "needs_you" && count(g) > 0 ? "attention" : "default"} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v)
            setPage(1)
          }}
          placeholder="Search name, email or notes"
        />
        <Select label="Show" value={show} onChange={(v) => pick(v as Group | "all")} options={[{ value: "all", label: `Everything (${all.length})` }, ...GROUPS.filter((g) => count(g) > 0).map((g) => ({ value: g, label: `${GROUP_LABELS[g]} (${count(g)})` }))]} />
        {connected ? (
          <p className="text-[12.5px] text-wf-muted">Follows your Google Sheet. Last read {fmtAgo(checkedAt)}</p>
        ) : (
          data.loadedAt && <p className="text-[12.5px] text-wf-muted">Updated {fmtAgo(data.loadedAt)}</p>
        )}
      </div>
      <Table head={["Who", "Status", "Date", "Notes"]} empty={rows.length === 0 ? <Empty title="Nothing matches">Try another word, or show everything.</Empty> : null}>
        {rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((a) => {
          const link = linkIn(a.notes)
          return (
            <tr key={a.id}>
              <Td className="max-w-[220px] align-top">
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-wf-ink hover:text-wf-primary">
                    {a.name} <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="font-semibold text-wf-ink">{a.name}</span>
                )}
                {(a.contact || a.email) && <div className="mt-0.5 break-words text-[12.5px] text-wf-muted">{[a.contact, a.email].filter(Boolean).join(" · ")}</div>}
              </Td>
              <Td className="min-w-[170px] align-top">
                <Badge tone={TONES[a.group]}>{a.status}</Badge>
                {a.channel && <div className="mt-1 text-[12px] text-wf-faint">{a.channel === "Form/portal" ? "Form" : a.channel}</div>}
              </Td>
              <Td className="whitespace-nowrap align-top">{a.appliedOn ? fmtDay(a.appliedOn) : <span className="text-wf-faint">—</span>}</Td>
              <Td className="min-w-[220px] align-top">
                <p className="text-[12.5px] leading-snug [overflow-wrap:anywhere] text-wf-body">{a.notes}</p>
              </Td>
            </tr>
          )
        })}
      </Table>
      <Pager page={page} perPage={PER_PAGE} total={rows.length} onPage={setPage} />
    </div>
  )
}

function Facts({ answers, canEdit, reload }: { answers: Record<string, string>; canEdit: boolean; reload: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(answers)
  const [saving, setSaving] = useState(false)
  const changed = Object.keys(values).filter((k) => values[k] !== answers[k])

  const save = async () => {
    setSaving(true)
    try {
      await adminSend("PATCH", "/api/admin/funding", { profile: Object.fromEntries(changed.map((k) => [k, values[k]])) })
      toast.success("Facts saved")
      reload()
    } catch (err) {
      toast.error("Could not save", errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Notice>These are the facts used to answer funders, so keep them true and up to date.</Notice>
      {PROFILE_SECTIONS.map((section) => (
        <Card key={section} title={section}>
          <div className="flex flex-col gap-4">
            {PROFILE_FIELDS.filter((f) => f.section === section).map((f) => {
              const value = values[f.key] ?? ""
              return (
                <label key={f.key} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-wf-ink">
                    {f.label}
                    {!value.trim() && <Badge tone="amber">Not answered yet</Badge>}
                  </span>
                  {f.help && <span className="text-[12.5px] text-wf-muted">{f.help}</span>}
                  <textarea
                    value={value}
                    disabled={!canEdit}
                    maxLength={MAX_ANSWER_LENGTH}
                    rows={f.long ? 4 : 1}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    className="w-full resize-y rounded-xl border border-wf-border bg-white px-3 py-2 text-[14px] leading-relaxed text-wf-ink outline-none focus:border-wf-primary disabled:opacity-60"
                  />
                </label>
              )
            })}
          </div>
        </Card>
      ))}
      {canEdit && (
        <div className="sticky bottom-4 flex justify-end">
          <Button tone="primary" busy={saving} disabled={!changed.length} onClick={save}>
            <Save size={14} aria-hidden="true" /> {changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Saved"}
          </Button>
        </div>
      )}
    </div>
  )
}
