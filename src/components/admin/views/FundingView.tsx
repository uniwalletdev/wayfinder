"use client"
// Funding: grants, accelerators and investors the weekly finder found for
// Findway, with a draft for the best ones, and the facts those drafts may use.
// The finder never applies: an owner opens a draft, checks it and submits it
// on the funder's own site. docs/funding.md.
import { useState } from "react"
import { ExternalLink, Copy, Save, ChevronDown, ChevronUp, Play, PenLine } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Table, Td, Badge, Button, Loading, ErrorState, Empty, Notice, fmtAgo, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import { PROFILE_FIELDS, PROFILE_SECTIONS, MAX_ANSWER_LENGTH, emptyCount } from "@/lib/funding/profile"
import { KIND_LABELS, STATUS_LABELS, STATUSES, OPEN_STATUSES, type Kind, type Status } from "@/lib/funding/opportunities"

interface Opportunity {
  id: string
  name: string
  url: string
  kind: Kind
  amount: string | null
  nextDate: string | null
  dateNote: string | null
  fit: number | null
  why: string | null
  draft: string | null
  status: Status
  foundAt: string
}

interface FundingData {
  profile: { answers: Record<string, string>; saved: string[]; updatedAt: string | null }
  opportunities: Opportunity[]
  finder: {
    lastRun: string | null
    runsUrl: string
    runNow: { ready: boolean; problem: string | null; lastStarted: { at: string; sessionUrl: string | null } | null; running: boolean }
  }
  answers: { ready: boolean; problem: string | null }
}

// A YYYY-MM-DD date as a day, read at local noon so no time zone moves it.
function fmtDay(d: string): string {
  const t = new Date(`${d}T12:00:00`)
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
}

const today = () => new Date().toISOString().slice(0, 10)

export default function FundingView() {
  const staff = useStaff()
  const canEdit = staff.can("funding.edit")
  const [tab, setTab] = useState<"opportunities" | "facts">("opportunities")
  const { data, error, reload } = useAdmin<FundingData>("/api/admin/funding")
  const empty = data ? emptyCount(data.profile.answers) : 0
  const [starting, setStarting] = useState(false)

  const runNow = async () => {
    setStarting(true)
    try {
      await adminSend("POST", "/api/admin/funding/run")
      toast.success("The finder has started", "New opportunities appear here when it finishes, usually within 20 minutes.")
      reload()
    } catch (err) {
      toast.error("Could not start the finder", errorText(err))
    } finally {
      setStarting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Funding"
        description="Every Monday morning, or whenever you press Run now, ChatGPT searches the web worldwide for grants, accelerators and investors Findway could apply to, checks them, and drafts answers for the best ones. It never applies for you: open a draft, check it, submit it on the funder's own site, then mark it Submitted here."
        actions={
          canEdit && data ? (
            <Button tone="primary" busy={starting} disabled={!data.finder.runNow.ready} title={data.finder.runNow.problem ?? undefined} onClick={runNow}>
              <Play size={14} aria-hidden="true" /> Run now
            </Button>
          ) : undefined
        }
      />
      <div className="mb-4 flex rounded-xl border border-wf-border bg-white p-0.5 sm:w-fit" role="tablist">
        {(
          [
            ["opportunities", "Opportunities"],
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
      ) : tab === "opportunities" ? (
        <Opportunities data={data} canEdit={canEdit} empty={empty} onFacts={() => setTab("facts")} reload={reload} />
      ) : (
        <Facts key={data.profile.updatedAt ?? "none"} answers={data.profile.answers} canEdit={canEdit} reload={reload} />
      )}
    </>
  )
}

function Opportunities({ data, canEdit, empty, onFacts, reload }: { data: FundingData; canEdit: boolean; empty: number; onFacts: () => void; reload: () => void }) {
  const [show, setShow] = useState<"todo" | "done">("todo")
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const rows = data.opportunities.filter((o) => (OPEN_STATUSES as readonly string[]).includes(o.status) === (show === "todo"))
  const now = today()

  const setStatus = async (o: Opportunity, status: Status) => {
    setBusy(o.id)
    try {
      await adminSend("PATCH", "/api/admin/funding", { id: o.id, status })
      toast.success(`${o.name}: ${STATUS_LABELS[status]}`)
      reload()
    } catch (err) {
      toast.error("Could not change the status", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const copy = async (o: Opportunity) => {
    try {
      await navigator.clipboard.writeText(o.draft ?? "")
      toast.success("Draft copied", "Paste it into the funder's form, then fill every [blank].")
    } catch {
      toast.error("Could not copy", "Select the text and copy it instead.")
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-wf-muted">
        {data.finder.lastRun ? `The finder last ran ${fmtAgo(data.finder.lastRun)}.` : "The finder has not run yet. It runs every Monday morning."}{" "}
        <a href={data.finder.runsUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-wf-primary underline">
          Every run
        </a>
      </p>
      <RunStatus runNow={data.finder.runNow} canEdit={canEdit} />
      {empty > 0 && (
        <Notice title={`${empty} questions about Findway are still empty`}>
          Drafts use only your facts, so each empty one shows as [blank].{" "}
          <button onClick={onFacts} className="font-semibold text-wf-primary underline">
            Answer them
          </button>
        </Notice>
      )}
      <div className="flex rounded-xl border border-wf-border bg-white p-0.5 sm:w-fit" role="tablist">
        {(
          [
            ["todo", "To do"],
            ["done", "Done"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={show === key} onClick={() => setShow(key)} className={`flex-1 rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold sm:flex-none ${show === key ? "bg-wf-primary text-white" : "text-wf-body"}`}>
            {label}
          </button>
        ))}
      </div>
      <Table
        head={["Opportunity", "Next date", "Fit", "Status", ""]}
        empty={
          rows.length === 0 ? (
            <Empty title={show === "todo" ? "Nothing to do yet" : "Nothing done yet"}>
              {show === "todo" ? "What the finder finds each Monday appears here." : "Opportunities you submit, win, lose or rule out appear here."}
            </Empty>
          ) : null
        }
      >
        {rows.map((o) => {
          const passed = !!o.nextDate && o.nextDate < now && (OPEN_STATUSES as readonly string[]).includes(o.status)
          return [
            <tr key={o.id} className={busy === o.id ? "opacity-60" : ""}>
              <Td className="max-w-[340px]">
                <a href={o.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-wf-ink hover:text-wf-primary">
                  {o.name} <ExternalLink size={12} aria-hidden="true" />
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-wf-muted">
                  <Badge tone={o.kind === "grant" ? "green" : o.kind === "accelerator" ? "teal" : "primary"}>{KIND_LABELS[o.kind]}</Badge>
                  {o.amount && <span>{o.amount}</span>}
                </div>
                {o.why && <p className="mt-1 text-[12.5px] leading-snug text-wf-body">{o.why}</p>}
              </Td>
              <Td className="whitespace-nowrap">
                {o.nextDate ? (
                  <>
                    <span className="text-wf-ink">{fmtDay(o.nextDate)}</span>
                    {passed && (
                      <span className="ml-1.5">
                        <Badge tone="red">passed</Badge>
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-wf-faint">Rolling</span>
                )}
                {o.dateNote && <div className="text-[12px] text-wf-muted">{o.dateNote}</div>}
              </Td>
              <Td>{o.fit ? <Badge tone={o.fit >= 4 ? "green" : o.fit === 3 ? "amber" : "neutral"}>{o.fit} / 5</Badge> : <span className="text-wf-faint">—</span>}</Td>
              <Td>
                <select
                  value={o.status}
                  disabled={!canEdit || busy === o.id}
                  onChange={(e) => setStatus(o, e.target.value as Status)}
                  aria-label={`Status of ${o.name}`}
                  className="rounded-xl border border-wf-border bg-white px-2 py-1.5 text-[13px] text-wf-ink outline-none focus:border-wf-primary disabled:opacity-60"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </Td>
              <Td>
                {(o.draft || canEdit) && (
                  <div className="flex justify-end">
                    <Button size="sm" tone={o.status === "ready" ? "primary" : "secondary"} onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                      {open === o.id ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />} {o.draft ? "Draft" : "Answer"}
                    </Button>
                  </div>
                )}
              </Td>
            </tr>,
            open === o.id ? (
              <tr key={`${o.id}-draft`}>
                <td colSpan={5} className="bg-wf-surface-2 px-4 py-4">
                  {canEdit && <AnswerHelper o={o} answers={data.answers} reload={reload} />}
                  {o.draft && (
                    <>
                      <div className="mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[12.5px] text-wf-muted">Check every line, fill each [blank], then submit it yourself on the funder&apos;s site.</p>
                        <Button size="sm" onClick={() => copy(o)}>
                          <Copy size={14} aria-hidden="true" /> Copy draft
                        </Button>
                      </div>
                      <div className="max-h-[480px] overflow-y-auto whitespace-pre-wrap rounded-xl border border-wf-border bg-white p-4 text-[13.5px] leading-relaxed text-wf-ink">{o.draft}</div>
                    </>
                  )}
                </td>
              </tr>
            ) : null,
          ]
        })}
      </Table>
    </div>
  )
}

// The answer helper: paste the questions of the funder's real form, and
// ChatGPT answers exactly those from your facts. The answers replace the
// row's draft, and nothing is submitted anywhere.
function AnswerHelper({ o, answers, reload }: { o: Opportunity; answers: FundingData["answers"]; reload: () => void }) {
  const [questions, setQuestions] = useState("")
  const [writing, setWriting] = useState(false)

  const write = async () => {
    setWriting(true)
    try {
      await adminSend("POST", "/api/admin/funding/answers", { id: o.id, questions })
      toast.success("Answers written", "They are now this row's draft, below. Check them before you paste them in.")
      setQuestions("")
      reload()
    } catch (err) {
      toast.error("Could not write the answers", errorText(err))
    } finally {
      setWriting(false)
    }
  }

  return (
    <div className="rounded-xl border border-wf-border bg-white p-4">
      <p className="text-[13.5px] font-semibold text-wf-ink">Answer the real form</p>
      <p className="mt-0.5 text-[12.5px] leading-snug text-wf-muted">
        Open the funder&apos;s application form, copy its questions (with any word limits) and paste them here. ChatGPT answers exactly those, from your facts only, and the answers become this row&apos;s draft. Nothing is sent to the funder.
      </p>
      {answers.ready ? (
        <>
          <textarea
            value={questions}
            onChange={(e) => setQuestions(e.target.value)}
            rows={6}
            maxLength={12_000}
            placeholder={"1. Describe your innovation (max 200 words)\n2. Who are your customers?\n3. …"}
            aria-label={`The questions on ${o.name}'s application form`}
            className="mt-3 w-full resize-y rounded-xl border border-wf-border bg-white px-3 py-2 text-[13.5px] leading-relaxed text-wf-ink outline-none focus:border-wf-primary"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-wf-muted">{o.draft ? "This replaces the draft below." : "Takes about a minute."}</span>
            <Button tone="primary" size="sm" busy={writing} disabled={questions.trim().length < 10} onClick={write}>
              <PenLine size={14} aria-hidden="true" /> {writing ? "Writing…" : "Write answers"}
            </Button>
          </div>
        </>
      ) : (
        <p className="mt-2 text-[12.5px] text-wf-muted">{answers.problem}</p>
      )}
    </div>
  )
}

// What Run now is doing: running (started recently and not yet reported
// back), or why it cannot be pressed.
function RunStatus({ runNow, canEdit }: { runNow: FundingData["finder"]["runNow"]; canEdit: boolean }) {
  const started = runNow.lastStarted
  if (runNow.running && started) {
    return (
      <Notice title={`The finder started ${fmtAgo(started.at)}`}>
        New opportunities appear here when it finishes, usually within 20 minutes. Reload the page to check.{" "}
        {started.sessionUrl && (
          <a href={started.sessionUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-wf-primary underline">
            Watch it run
          </a>
        )}
      </Notice>
    )
  }
  if (canEdit && !runNow.ready && runNow.problem) return <p className="text-[13px] text-wf-muted">Run now: {runNow.problem}</p>
  return null
}

function Facts({ answers, canEdit, reload }: { answers: Record<string, string>; canEdit: boolean; reload: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(answers)
  const [saving, setSaving] = useState(false)
  const changed = Object.keys(values).filter((k) => values[k] !== answers[k])

  const save = async () => {
    setSaving(true)
    try {
      await adminSend("PATCH", "/api/admin/funding", { profile: Object.fromEntries(changed.map((k) => [k, values[k]])) })
      toast.success("Facts saved", "The next drafts will use them.")
      reload()
    } catch (err) {
      toast.error("Could not save", errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Notice>Drafts use only what is written here, so keep it true and up to date. Anything left empty shows as [blank] in a draft, never as a guess.</Notice>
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
