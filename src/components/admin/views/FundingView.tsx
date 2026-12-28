"use client"
// Funding: every investor, accelerator and grant Findway has applied to,
// emailed, skipped or is waiting on, copied from the founder's tracker sheet
// (OutreachTab.tsx), and the facts used to answer funders. docs/funding.md.
import { useState } from "react"
import { Save } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Loading, ErrorState, Notice, errorText } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import { PROFILE_FIELDS, PROFILE_SECTIONS, MAX_ANSWER_LENGTH, emptyCount } from "@/lib/funding/profile"
import OutreachTab from "./OutreachTab"

interface FundingData {
  profile: { answers: Record<string, string>; saved: string[]; updatedAt: string | null }
}

export default function FundingView() {
  const staff = useStaff()
  const canEdit = staff.can("funding.edit")
  const [tab, setTab] = useState<"applications" | "facts">("applications")
  const { data, error, reload } = useAdmin<FundingData>("/api/admin/funding")
  const empty = data ? emptyCount(data.profile.answers) : 0

  return (
    <>
      <PageHeader title="Funding" description="Every investor, accelerator and grant Findway has applied to, and what is waiting for you." />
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
      {tab === "applications" ? (
        <OutreachTab canEdit={canEdit} />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <Facts key={data.profile.updatedAt ?? "none"} answers={data.profile.answers} canEdit={canEdit} reload={reload} />
      )}
    </>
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
