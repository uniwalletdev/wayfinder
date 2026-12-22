"use client"
// Changing one place on a hospital's Official map, for the hospital's own
// managers: name, type, details, where it is, or taking it off the map. What
// they save is published for every visitor (src/lib/official-edits.ts).

import { useState } from "react"
import { MapPin, Trash2, Loader2 } from "lucide-react"
import Overlay from "@/components/Overlay"
import { PLACE_TYPES, NAME_MAX, DESCRIPTION_MAX } from "@/lib/official-edits"
import { WAYPOINT_TYPE_LABELS } from "@/lib/waypoint-meta"
import type { Waypoint, WaypointType } from "@/lib/types"
import { isStaffOnlyPlace } from "@/lib/audience"

export interface PlaceEdit {
  name: string
  type: WaypointType
  description: string | null
  // Staff only: not shown to visitors in search (src/lib/audience.ts).
  staffOnly: boolean
}

const input = "w-full rounded-xl border border-wf-border bg-white px-3.5 py-2.5 text-[15px] text-wf-ink outline-none focus:border-wf-primary focus:ring-2 focus:ring-wf-primary/20"

export default function EditPlaceDialog({
  place,
  orgName,
  onSave,
  onMove,
  onRemove,
  onClose,
}: {
  place: Waypoint
  orgName: string
  onSave: (edit: PlaceEdit) => Promise<boolean>
  // Close the dialog and wait for a tap on the map.
  onMove: () => void
  onRemove: () => Promise<boolean>
  onClose: () => void
}) {
  const [name, setName] = useState(place.name)
  const [type, setType] = useState<WaypointType>(place.type)
  const [description, setDescription] = useState(place.description ?? "")
  const wasStaffOnly = isStaffOnlyPlace(place)
  const [staffOnly, setStaffOnly] = useState(wasStaffOnly)
  const [busy, setBusy] = useState<"save" | "remove" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const changed =
    name.trim() !== place.name || type !== place.type || description.trim() !== (place.description ?? "") || staffOnly !== wasStaffOnly

  return (
    <Overlay title="Edit place" onClose={onClose} dismissLabel="Close without saving">
      <form
        className="flex-1 overflow-y-auto px-4 py-4 pb-safe-bar lg:px-6"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy("save")
          const ok = await onSave({ name: name.trim(), type, description: description.trim() || null, staffOnly })
          if (!ok) setBusy(null)
        }}
      >
        <p className="mb-4 rounded-xl bg-[#EEF5FD] px-3.5 py-2.5 text-[13.5px] leading-snug text-wf-body">
          You’re editing the Official map of {orgName}. What you save is shown to everyone straight away.
        </p>
        <label className="mb-1.5 block text-xs font-semibold text-wf-muted" htmlFor="edit-place-name">
          Name
        </label>
        <input id="edit-place-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} required className={`${input} mb-4`} />
        <label className="mb-1.5 block text-xs font-semibold text-wf-muted" htmlFor="edit-place-type">
          Type
        </label>
        <select id="edit-place-type" value={type} onChange={(e) => setType(e.target.value as WaypointType)} className={`${input} mb-4`}>
          {PLACE_TYPES.map((t) => (
            <option key={t} value={t}>
              {WAYPOINT_TYPE_LABELS[t] ?? t}
            </option>
          ))}
        </select>
        <label className="mb-1.5 block text-xs font-semibold text-wf-muted" htmlFor="edit-place-description">
          Details (optional)
        </label>
        <textarea
          id="edit-place-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          placeholder="Building, level, how to find it"
          className={`${input} mb-4`}
        />
        <label className="mb-5 flex cursor-pointer items-start gap-3 rounded-xl border border-wf-border px-3.5 py-3">
          <input type="checkbox" checked={staffOnly} onChange={(e) => setStaffOnly(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0A5DC2]" />
          <span className="text-[13.5px] leading-snug text-wf-body">
            <span className="block font-semibold text-wf-ink">Staff only</span>
            Hidden from patients and visitors in search; still found by people who choose “Working here”.
          </span>
        </label>
        <button
          type="submit"
          disabled={!changed || !name.trim() || busy !== null}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-wf-primary py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy === "save" && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Save for everyone
        </button>
        <button
          type="button"
          onClick={onMove}
          disabled={busy !== null}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-wf-border py-3 text-sm font-semibold text-wf-ink disabled:opacity-50"
        >
          <MapPin size={16} aria-hidden="true" /> Move it: tap the new spot on the map
        </button>
        {confirmRemove ? (
          <div className="mt-4 rounded-xl bg-red-50 px-3.5 py-3 text-[13.5px] text-red-800">
            <p>Take “{place.name}” off the map for everyone? Findway can undo this.</p>
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-lg px-3 py-1.5 font-semibold text-wf-body hover:bg-white">
                Keep it
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy("remove")
                  if (!(await onRemove())) setBusy(null)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                {busy === "remove" && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                Take it off
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            disabled={busy !== null}
            className="mt-4 flex w-full items-center justify-center gap-2 py-2 text-sm font-semibold text-red-600 disabled:opacity-50"
          >
            <Trash2 size={15} aria-hidden="true" /> Take it off the map
          </button>
        )}
      </form>
    </Overlay>
  )
}
