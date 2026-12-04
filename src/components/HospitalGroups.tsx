"use client"

import { ChevronDown, ChevronRight } from "lucide-react"
import type { VenueSummary } from "@/lib/types"
import { badgeOf, type GroupMemberRow, type HospitalGroup, type NearbyEntry } from "@/lib/hospital-groups"
import { placeLine } from "@/lib/explore"
import { IS_APP_SHELL, publicOrigin } from "@/lib/app-shell"
import { mapsDirectionsUrl, preferredMapsProvider } from "@/lib/maps-handoff"
import { useT } from "@/lib/i18n/strings"

// Hospital groups on the map's home sheet: an NHS trust's hospitals as one
// card that opens to list them (nearest first), and the letters badge that
// stands beside a hospital's or group's name. The badge is Findway's own,
// not the trust's logo: NHS logos are not ours to use.

export function GroupBadge({ group, size = 44 }: { group: Pick<HospitalGroup, "badge" | "color">; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${group.color}, color-mix(in srgb, ${group.color} 72%, #000))` }}
      className="flex flex-shrink-0 items-center justify-center rounded-[14px] text-[15px] font-extrabold tracking-tight text-white shadow-[0_3px_10px_rgba(11,27,46,0.18)]"
    >
      {group.badge}
    </span>
  )
}

export function HospitalBadge({ name, group }: { name: string; group?: HospitalGroup | null }) {
  const b = group ? { letters: group.badge, color: group.color } : badgeOf(name)
  return (
    <span
      aria-hidden="true"
      style={{ background: `linear-gradient(135deg, ${b.color}, color-mix(in srgb, ${b.color} 72%, #000))` }}
      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-[12.5px] font-extrabold text-white"
    >
      {b.letters}
    </span>
  )
}

// Every row opens something. A hospital mapped inside another map opens that
// map at its building; any other opens its card (an inside map, or directions
// to the site); and while the hospital list is still loading, or offline, the
// row hands over to the phone's maps app with directions to where the group
// says it is. A row that did nothing read as a hospital Findway would not show.
function MemberRow({ row, distanceOf, onPick }: { row: GroupMemberRow; distanceOf: (d: number) => string; onPick: (v: VenueSummary, place?: string) => void }) {
  const { tr } = useT()
  const v = row.venue
  const facts = [Number.isFinite(row.distanceM) ? distanceOf(row.distanceM) : null, v?.emergency ? tr("A&E") : null].filter(Boolean).join(" · ")
  const open = () => {
    if (v) return onPick(v, row.place)
    if (typeof window !== "undefined") window.open(mapsDirectionsUrl(preferredMapsProvider(navigator.userAgent), row.at, "driving"), "_blank", "noopener")
  }
  return (
    <li>
      <button
        type="button"
        onClick={open}
        className="flex w-full items-center gap-3 py-2.5 pl-[70px] pr-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-wf-ink">{row.name}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-wf-muted">
            {facts && <span className="truncate">{facts}</span>}
            {v?.mapped ? (
              <span className="flex-shrink-0 rounded bg-wf-teal-tint px-1.5 py-0.5 text-[11px] font-semibold text-wf-teal-text">{tr("Inside map")}</span>
            ) : (
              <span className="flex-shrink-0 rounded bg-wf-ink/[0.06] px-1.5 py-0.5 text-[11px] font-semibold text-wf-muted">{tr("Directions")}</span>
            )}
          </span>
        </span>
        <ChevronRight size={17} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
      </button>
    </li>
  )
}

export function GroupCard({
  group,
  members,
  nearestM,
  open,
  onToggle,
  distanceOf,
  onPick,
}: {
  group: HospitalGroup
  members: GroupMemberRow[]
  nearestM: number
  open: boolean
  onToggle: () => void
  distanceOf: (d: number) => string
  onPick: (v: VenueSummary, place?: string) => void
}) {
  const { tr, lang } = useT()
  const mapped = members.filter((m) => m.venue?.mapped).length
  const listId = `group-${group.id}`
  return (
    <div
      className={`overflow-hidden rounded-[20px] bg-white ${
        open ? "shadow-[0_0_0_2px_rgba(10,93,194,0.18),0_8px_24px_rgba(11,27,46,0.12)]" : "shadow-[0_2px_10px_rgba(11,27,46,0.07)]"
      }`}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={listId} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
        <GroupBadge group={group} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-bold text-wf-ink">{group.short}</span>
          <span className="flex items-center gap-1.5 text-[13px] text-wf-muted" lang={lang} dir="auto">
            <span className="truncate">
              {Number.isFinite(nearestM)
                ? tr("{n} hospitals · nearest {distance}", { n: members.length, distance: distanceOf(nearestM) })
                : tr("{n} hospitals", { n: members.length })}
            </span>
            {mapped > 0 && (
              <span className="flex-shrink-0 rounded bg-wf-teal-tint px-1.5 py-0.5 text-[11px] font-semibold text-wf-teal-text">
                {mapped === members.length ? tr("All mapped") : tr("{n} mapped", { n: mapped })}
              </span>
            )}
          </span>
        </span>
        <ChevronDown size={20} className={`flex-shrink-0 text-wf-faint transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <ul id={listId} className="max-h-[320px] divide-y divide-wf-ink/10 overflow-y-auto overscroll-contain border-t border-wf-ink/10 bg-[#F7F9FC]">
          {members.map((row) => (
            <MemberRow key={row.key} row={row} distanceOf={distanceOf} onPick={onPick} />
          ))}
          <li>
            <a
              href={`${IS_APP_SHELL ? publicOrigin() : ""}/hospitals/groups/${group.id}`}
              target={IS_APP_SHELL ? "_blank" : undefined}
              rel={IS_APP_SHELL ? "noopener" : undefined}
              className="block px-3.5 py-2.5 text-center text-[13.5px] font-semibold text-wf-primary"
              lang={lang}
              dir="auto"
            >
              {tr("All about {name} ›", { name: group.short })}
            </a>
          </li>
        </ul>
      )}
    </div>
  )
}

// Hospitals near someone: groups as cards, other hospitals as rows.
export function GroupedNearby({
  entries,
  openId,
  onOpen,
  distanceOf,
  onPick,
}: {
  entries: NearbyEntry[]
  openId: string | null
  onOpen: (id: string | null) => void
  distanceOf: (d: number) => string
  onPick: (v: VenueSummary, place?: string) => void
}) {
  const { tr } = useT()
  return (
    <div className="space-y-2.5">
      {entries.map((e) =>
        e.kind === "group" ? (
          <GroupCard
            key={`g-${e.group.id}`}
            group={e.group}
            members={e.members}
            nearestM={e.nearestM}
            open={openId === e.group.id}
            onToggle={() => onOpen(openId === e.group.id ? null : e.group.id)}
            distanceOf={distanceOf}
            onPick={onPick}
          />
        ) : (
          <button
            key={e.near.venue.id}
            type="button"
            onClick={() => onPick(e.near.venue)}
            className="flex w-full items-center gap-3 rounded-[20px] bg-white px-3.5 py-3 text-left shadow-[0_2px_10px_rgba(11,27,46,0.07)]"
          >
            <HospitalBadge name={e.near.venue.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15.5px] font-semibold text-wf-ink">{e.near.venue.name}</span>
              <span className="flex items-center gap-1.5 text-[13px] text-wf-muted">
                <span className="truncate">{[placeLine(e.near.venue), e.near.venue.emergency ? tr("A&E") : null].filter(Boolean).join(" · ") || tr("Hospital")}</span>
                {e.near.venue.mapped && (
                  <span className="flex-shrink-0 rounded bg-wf-teal-tint px-1.5 py-0.5 text-[11px] font-semibold text-wf-teal-text">{tr("Inside map")}</span>
                )}
              </span>
            </span>
            <span className="flex-shrink-0 text-[13px] text-wf-muted">{distanceOf(e.near.distanceM)}</span>
          </button>
        )
      )}
    </div>
  )
}
