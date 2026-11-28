"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { VenueSummary, VenueCategory, VenueVisibility, Coordinates } from "@/lib/types"
import { NewVenueInput } from "@/lib/venues/core"
import { HOME_COUNTRY, countryName, matchCountries } from "@/lib/country"
import Overlay from "@/components/Overlay"
import { hospitalSignupUrl, showHospitalSignup, useOfficialListings } from "@/lib/official"
import { useT } from "@/lib/i18n/strings"
import {
  X, Plus, Check, MapPin, ChevronRight, Globe, Lock, Link2,
  ShieldCheck, Accessibility, Trash2, BadgeCheck, Navigation,
  Search, Footprints, Loader2, Flag, EyeOff,
} from "lucide-react"

// Cap how many directory venues render at once. The NHS hospital directory adds
// hundreds of location-only pins; showing them all would bloat the DOM, so that
// list is capped and the search box narrows it down. Fully-mapped venues are
// never capped — there are only a handful and they always show first.
const PUBLIC_LIST_LIMIT = 60

// A venue you can actually walk inside: it ships a real floor plan or mapped
// points, as opposed to a location-only directory pin.
const isMapped = (v: VenueSummary) => v.mapped

interface Props {
  // Summaries, not full venues: the list must not cost every hospital's
  // interior. The venue is loaded when it is chosen.
  venues: VenueSummary[]
  // True until the directory half of the list has arrived.
  directoryLoading?: boolean
  // The directory could not be loaded (no signal, a timeout, a server error).
  directoryFailed?: boolean
  onRetryDirectory?: () => void
  // The country whose public places are listed (ISO 3166-1 alpha-2). Public
  // venues elsewhere are not shown at all: a visitor sees their own country's
  // hospitals, and reaches another country only by searching for it, which
  // calls onCountryChange.
  country: string
  onCountryChange: (code: string) => void
  activeVenueId: string
  // Centre used for a newly-created venue — the live GPS fix when available,
  // otherwise the current map centre.
  currentCenter: Coordinates
  hasGps: boolean
  onSelect: (id: string) => void
  onCreate: (input: NewVenueInput) => void
  onDelete: (id: string) => void
  // Places this person made (theirs to delete), and places someone else
  // published (theirs to report or hide). See WayfinderApp.
  isOwnPlace: (id: string) => boolean
  canReportPlace: (id: string) => boolean
  onReportPlace: (place: { id: string; name: string }) => void
  // How many places this person has hidden, and bringing them back.
  hiddenCount: number
  onShowHidden: () => void
  onClose: () => void
}

const CATEGORY_META: { value: VenueCategory; label: string; icon: string }[] = [
  { value: "hospital", label: "Hospital", icon: "🏥" },
  { value: "mall", label: "Shopping centre", icon: "🛍️" },
  { value: "airport", label: "Airport", icon: "✈️" },
  { value: "station", label: "Station", icon: "🚉" },
  { value: "university", label: "Campus", icon: "🎓" },
  { value: "office", label: "Office", icon: "🏢" },
  { value: "home", label: "Home", icon: "🏠" },
  { value: "other", label: "Other", icon: "📍" },
]

function categoryIcon(c: VenueCategory): string {
  return CATEGORY_META.find((m) => m.value === c)?.icon ?? "📍"
}

const VISIBILITY_META: {
  value: VenueVisibility
  label: string
  Icon: typeof Globe
  blurb: string
}[] = [
  {
    value: "public",
    label: "Public",
    Icon: Globe,
    blurb: "Anyone can find and navigate it. Best for places people rely on — a hospital, mall or station. Needs you to confirm you're allowed to publish it; shows as Unverified until reviewed.",
  },
  {
    value: "unlisted",
    label: "Unlisted",
    Icon: Link2,
    blurb: "Not discoverable in search — only people you share it with can open it. Good for a venue still being mapped.",
  },
  {
    value: "private",
    label: "Private",
    Icon: Lock,
    blurb: "Only you. Best for an office, clinic or home. Only map places you're permitted to, and where filming is allowed.",
  },
]

const inputClass =
  "w-full rounded-xl border border-wf-border bg-white px-4 py-3 text-sm text-wf-ink outline-none placeholder:text-wf-muted focus:border-wf-primary"

export default function VenuePicker({
  venues, directoryLoading = false, directoryFailed = false, onRetryDirectory, country, onCountryChange, activeVenueId, currentCenter, hasGps,
  onSelect, onCreate, onDelete, isOwnPlace, canReportPlace, onReportPlace, hiddenCount, onShowHidden, onClose,
}: Props) {
  const { tr, lang } = useT()
  const [view, setView] = useState<"list" | "create">("list")
  // A published place is deleted for everyone, so the bin asks once more.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const official = useOfficialListings()
  const row = (v: VenueSummary, mapped = false) => (
    <VenueRow
      key={v.id}
      venue={v}
      officialBy={official[v.id]?.org}
      mapped={mapped}
      active={v.id === activeVenueId}
      own={isOwnPlace(v.id)}
      reportable={canReportPlace(v.id)}
      confirming={confirmDelete === v.id}
      onSelect={onSelect}
      onDelete={(id) => {
        // Only on this device: gone at once, as before.
        if (id.startsWith("venue-") || confirmDelete === id) {
          setConfirmDelete(null)
          onDelete(id)
        } else setConfirmDelete(id)
      }}
      onCancelDelete={() => setConfirmDelete(null)}
      onReport={() => onReportPlace({ id: v.id, name: v.name })}
    />
  )

  // Create-form state
  const [name, setName] = useState("")
  const [subtitle, setSubtitle] = useState("")
  const [category, setCategory] = useState<VenueCategory>("other")
  const [visibility, setVisibility] = useState<VenueVisibility>("private")
  const [authorised, setAuthorised] = useState(false)
  const [stepFree, setStepFree] = useState(false)
  const [accessibleToilets, setAccessibleToilets] = useState(false)
  const [hearingLoop, setHearingLoop] = useState(false)
  const [accessNotes, setAccessNotes] = useState("")

  const [query, setQuery] = useState("")

  // Public places in the visitor's country. A venue without a country is one
  // someone made on this device, which is theirs wherever they are.
  const publicVenues = venues.filter((v) => v.visibility === "public" && (!v.country || v.country === country))
  const otherVenues = venues.filter((v) => v.visibility !== "public")
  // Typing a country's name is how someone reaches hospitals elsewhere.
  const countryMatches = useMemo(() => matchCountries(query).filter((c) => c !== country), [query, country])

  // Split public venues into the fully-mapped places (real floor plans / points
  // — walk inside) and the location-only directory pins, each alphabetical. The
  // mapped places are shown first and in full; the huge directory is capped.
  const { mappedVenues, directoryVenues } = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = q
      ? publicVenues.filter(
          (v) => v.name.toLowerCase().includes(q) || (v.subtitle?.toLowerCase().includes(q) ?? false)
        )
      : publicVenues
    const byName = (a: VenueSummary, b: VenueSummary) => a.name.localeCompare(b.name)
    return {
      mappedVenues: matches.filter(isMapped).sort(byName),
      directoryVenues: matches.filter((v) => !isMapped(v)).sort(byName),
    }
  }, [publicVenues, query])

  const shownDirectory = directoryVenues.slice(0, PUBLIC_LIST_LIMIT)
  const hiddenDirectoryCount = directoryVenues.length - shownDirectory.length
  // The mapped list is mostly hospitals, but a demonstration venue (a
  // residential building mapped from its CAD files) sits among them; the
  // heading must not call it one.
  const allHospitals = mappedVenues.every((v) => v.category === "hospital")

  // A public venue can only be published once the user attests they're allowed to.
  const canCreate = name.trim().length > 0 && (visibility !== "public" || authorised)

  function submit() {
    if (!canCreate) return
    onCreate({
      name,
      subtitle: subtitle.trim() || undefined,
      category,
      center: currentCenter,
      visibility,
      accessibility: {
        stepFreeRoute: stepFree,
        accessibleToilets,
        hearingLoop,
        notes: accessNotes.trim() || undefined,
      },
    })
  }

  if (view === "create") {
    return (
      <Overlay title="Map a new place" dismiss="back" dismissLabel="Back to places" onClose={() => setView("list")}>
        <div className="flex-1 overflow-y-auto px-4 py-4 pb-safe-bar lg:px-6">
          {/* Where */}
          <div className={`mb-4 flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs ${hasGps ? "bg-[#E7F2FF] text-wf-primary" : "bg-amber-50 text-amber-800"}`}>
            {hasGps ? <Navigation size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> : <MapPin size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" />}
            <span>
              {hasGps
                ? "The place will be pinned to your current location. Stand at its entrance or centre, then survey it to add points."
                : "No GPS fix — the place will be pinned to the current map centre. You can survey it once you're there."}
            </span>
          </div>

          <Field label="Name" htmlFor="venue-name">
            <input
              id="venue-name"
              autoFocus
              data-autofocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Riverside Mall, 5th-floor office"
              className={inputClass}
            />
          </Field>

          <Field label="Full name / subtitle (optional)" htmlFor="venue-subtitle">
            <input
              id="venue-subtitle"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="e.g. Riverside Shopping Centre, Level 2"
              className={inputClass}
            />
          </Field>

          <Field label="Type of place">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type of place">
              {CATEGORY_META.map((c) => (
                <button
                  key={c.value}
                  role="radio"
                  aria-checked={category === c.value}
                  onClick={() => setCategory(c.value)}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    category === c.value ? "border-wf-primary bg-wf-primary text-white" : "border-wf-border bg-white text-wf-body hover:border-wf-primary"
                  }`}
                >
                  <span aria-hidden="true">{c.icon}</span> {c.label}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Who can see it">
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Who can see it">
              {VISIBILITY_META.map(({ value, label, Icon, blurb }) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={visibility === value}
                  onClick={() => setVisibility(value)}
                  className={`flex items-start gap-3 rounded-[14px] border-[1.5px] px-3 py-3 text-left transition-colors ${
                    visibility === value ? "border-wf-primary bg-[#F2F8FF]" : "border-wf-border bg-white"
                  }`}
                >
                  <Icon size={18} className={`mt-0.5 ${visibility === value ? "text-wf-primary" : "text-wf-faint"}`} aria-hidden="true" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-wf-ink">{label}</p>
                    <p className="text-xs leading-snug text-wf-muted">{blurb}</p>
                  </div>
                  {visibility === value && <Check size={16} className="mt-0.5 text-wf-primary" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </Field>

          {/* Measure: publishing a public place requires an authority attestation */}
          {visibility === "public" && (
            <label className="mb-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-wf-border bg-wf-surface px-3 py-3">
              <input
                type="checkbox"
                checked={authorised}
                onChange={(e) => setAuthorised(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-wf-primary"
              />
              <span className="text-xs leading-snug text-wf-body">
                <ShieldCheck size={13} className="mb-0.5 mr-1 inline text-wf-primary" aria-hidden="true" />
                I&apos;m authorised to map and publish this place, and it follows the{" "}
                <Link href="/support#place-rules" className="font-semibold text-wf-primary underline-offset-2 hover:underline">
                  rules for shared places
                </Link>
                . It will appear as <span className="font-semibold">Unverified</span> until an administrator confirms it.
              </span>
            </label>
          )}
          {visibility === "unlisted" && (
            <p className="mb-4 rounded-xl bg-wf-surface px-3 py-2.5 text-xs leading-snug text-wf-body">
              Anyone with the link can open an unlisted place, so it must follow the{" "}
              <Link href="/support#place-rules" className="font-semibold text-wf-primary underline-offset-2 hover:underline">
                rules for shared places
              </Link>
              .
            </p>
          )}

          {/* Measure: accessibility & safety info, encouraged for public venues */}
          <Field label="Accessibility (optional)">
            <div className="flex flex-col gap-2">
              <OptionRow label="Step-free route" Icon={Accessibility} on={stepFree} onChange={setStepFree} />
              <OptionRow label="Accessible toilets" Icon={Accessibility} on={accessibleToilets} onChange={setAccessibleToilets} />
              <OptionRow label="Hearing loop" Icon={Accessibility} on={hearingLoop} onChange={setHearingLoop} />
              <input
                value={accessNotes}
                onChange={(e) => setAccessNotes(e.target.value)}
                placeholder="Other access or safety notes…"
                aria-label="Other access or safety notes"
                className={`${inputClass} py-2.5`}
              />
            </div>
          </Field>

          <button
            onClick={submit}
            disabled={!canCreate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-wf-primary py-3.5 text-base font-semibold text-white shadow-[0_8px_20px_rgba(10,93,194,0.3)] disabled:opacity-50 disabled:shadow-none"
          >
            <Check size={18} aria-hidden="true" />
            Create place
          </button>
          {visibility === "public" && !authorised && (
            <p className="mt-2 text-center text-xs text-wf-muted">Confirm you&apos;re authorised to publish a public place.</p>
          )}
        </div>
      </Overlay>
    )
  }

  return (
    <Overlay title={tr("Places")} onClose={onClose} dismissLabel={tr("Close places")}>
      <div lang={lang} className="flex-1 overflow-y-auto pb-safe-bar">
        <button
          onClick={() => setView("create")}
          className="flex w-full items-center gap-3 border-b border-wf-border-faint px-4 py-4 text-left hover:bg-[#F7FAFD] lg:px-6"
        >
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-wf-primary to-wf-teal">
            <Plus size={20} className="text-white" aria-hidden="true" />
          </span>
          <span lang="en" className="flex-1">
            <span className="block text-[14.5px] font-semibold text-wf-ink">Map a new place</span>
            <span className="block text-xs text-wf-muted">Public or private — you choose who can see it</span>
          </span>
          <ChevronRight size={16} className="text-wf-faint" aria-hidden="true" />
        </button>

        <SectionLabel>{tr("Public places · {country}", { country: countryName(country) })}</SectionLabel>
        <div className="px-4 py-2.5 lg:px-6">
          <div className="flex items-center gap-2 rounded-xl border border-wf-border bg-wf-surface px-3 py-2.5 focus-within:border-wf-primary">
            <Search size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("Search hospitals & places")}
              aria-label={tr("Search hospitals and places")}
              dir="auto"
              className="flex-1 bg-transparent text-sm text-wf-ink placeholder:text-wf-muted focus:outline-none"
            />
            {query && (
              <button onClick={() => setQuery("")} aria-label={tr("Clear search")} className="text-wf-faint hover:text-wf-ink">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        {countryMatches.map((code) => (
          <button
            key={code}
            onClick={() => { onCountryChange(code); setQuery("") }}
            className="flex w-full items-center gap-3 border-b border-wf-border-faint px-4 py-3 text-left hover:bg-[#F7FAFD] lg:px-6"
          >
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-wf-surface" aria-hidden="true">
              <Globe size={18} className="text-wf-primary" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold text-wf-ink">{tr("Hospitals in {country}", { country: countryName(code) })}</span>
              <span className="block text-xs text-wf-muted">{tr("Show that country’s places instead")}</span>
            </span>
            <ChevronRight size={16} className="text-wf-faint" aria-hidden="true" />
          </button>
        ))}
        {/* Fully-mapped hospitals first — you can walk inside these. */}
        {mappedVenues.length > 0 && (
          <div className="flex items-center gap-1.5 px-4 pb-1.5 pt-3 lg:px-6">
            <Footprints size={13} className="text-wf-primary" aria-hidden="true" />
            <p className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-wf-primary">
              {allHospitals ? tr("Mapped hospitals · walk inside") : tr("Mapped places · walk inside")}
            </p>
          </div>
        )}
        {mappedVenues.map((v) => row(v, true))}

        {/* Then the location-only directory pins. */}
        {shownDirectory.length > 0 && (
          <p className="px-4 pb-1.5 pt-4 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-wf-muted lg:px-6">
            {tr("Hospital directory · location only")}
          </p>
        )}
        {shownDirectory.map((v) => row(v))}

        {directoryLoading && (
          <p className="flex items-center gap-2 px-4 py-3 text-xs text-wf-muted lg:px-6" role="status">
            <Loader2 size={13} className="animate-spin" aria-hidden="true" />{" "}
            {country === HOME_COUNTRY ? tr("Loading the NHS hospital directory…") : tr("Loading hospitals in {country}…", { country: countryName(country) })}
          </p>
        )}

        {directoryFailed && (
          <div className="flex items-center gap-3 px-4 py-3 lg:px-6" role="status">
            <p className="min-w-0 flex-1 text-xs text-wf-muted">
              {country === HOME_COUNTRY
                ? tr("Couldn’t load the NHS hospital directory. Check your connection.")
                : tr("Couldn’t load hospitals in {country}. Check your connection.", { country: countryName(country) })}
            </p>
            {onRetryDirectory && (
              <button
                type="button"
                onClick={onRetryDirectory}
                className="flex-shrink-0 rounded-full bg-wf-primary px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                {tr("Try again")}
              </button>
            )}
          </div>
        )}

        {!directoryLoading && !directoryFailed && mappedVenues.length === 0 && shownDirectory.length === 0 && countryMatches.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-wf-muted">
            {query.trim()
              ? tr("No places match “{query}”.", { query })
              : tr("No hospitals are listed for {country} yet. You can map a place yourself.", { country: countryName(country) })}
          </p>
        )}
        {hiddenDirectoryCount > 0 && (
          <p className="px-4 py-3 text-center text-xs text-wf-muted">
            {tr("Showing {shown} of {total} directory hospitals. Keep typing to narrow it down.", { shown: shownDirectory.length, total: directoryVenues.length })}
          </p>
        )}

        {otherVenues.length > 0 && (
          <>
            <SectionLabel>{tr("Your places")}</SectionLabel>
            {otherVenues.map((v) => row(v))}
          </>
        )}

        {hiddenCount > 0 && (
          <p className="flex flex-wrap items-center justify-center gap-x-2 px-4 py-4 text-center text-xs text-wf-muted">
            <span>
              <EyeOff size={12} className="mb-0.5 mr-1 inline" aria-hidden="true" />
              {hiddenCount === 1 ? tr("You’ve hidden 1 place someone else published.") : tr("You’ve hidden {n} places someone else published.", { n: hiddenCount })}
            </span>
            <button onClick={onShowHidden} className="font-semibold text-wf-primary">
              {tr("Show them again")}
            </button>
          </p>
        )}

        {showHospitalSignup() && (
          <p lang="en" className="px-4 py-4 text-center text-xs text-wf-muted">
            Run a hospital?{" "}
            <a
              href={hospitalSignupUrl()}
              {...(hospitalSignupUrl().startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
              className="font-semibold text-wf-primary"
            >
              List it as Official
            </a>
          </p>
        )}
      </div>
    </Overlay>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p dir="auto" className="px-4 pb-2 pt-4 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-wf-muted lg:px-6">{children}</p>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold text-wf-muted">{label}</label>
      ) : (
        <p className="mb-1.5 text-xs font-semibold text-wf-muted">{label}</p>
      )}
      {children}
    </div>
  )
}

// A tickable option row (checkbox semantics), distinct from the app's pill
// Toggle switch: these are facts about the place, not settings.
function OptionRow({ label, Icon, on, onChange }: { label: string; Icon: typeof Globe; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
        on ? "border-wf-primary bg-[#F2F8FF]" : "border-wf-border bg-white"
      }`}
    >
      <Icon size={16} className={on ? "text-wf-primary" : "text-wf-faint"} aria-hidden="true" />
      <span className="flex-1 text-sm text-wf-ink">{label}</span>
      {on && <Check size={16} className="text-wf-primary" aria-hidden="true" />}
    </button>
  )
}

function VenueRow({
  venue,
  officialBy,
  active,
  mapped = false,
  own,
  reportable,
  confirming,
  onSelect,
  onDelete,
  onCancelDelete,
  onReport,
}: {
  venue: VenueSummary
  // The hospital that lists it as Official, if one does.
  officialBy?: string
  active: boolean
  mapped?: boolean
  own: boolean
  reportable: boolean
  confirming: boolean
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onCancelDelete: () => void
  onReport: () => void
}) {
  const { tr, lang } = useT()
  // Published by a person rather than mapped by Findway: said so, with whether
  // the team has checked it yet.
  const shared = own
    ? venue.id.startsWith("venue-")
      ? ""
      : ` · ${tr("Yours")}`
    : reportable
      ? ` · ${venue.verified ? tr("Shared by a user") : tr("Shared by a user, unverified")}`
      : ""
  const visibilityText: Record<VenueVisibility, string> = { public: tr("Public"), unlisted: tr("Unlisted"), private: tr("Private") }
  if (confirming) {
    return (
      <div className="flex w-full items-center gap-3 border-b border-wf-border-faint bg-red-50 px-4 py-3 lg:px-6" role="group" aria-label={`Delete ${venue.name}?`}>
        <p className="min-w-0 flex-1 text-[13px] leading-snug text-red-800">
          Delete <span className="font-semibold">{venue.name}</span> for good? This can’t be undone.
        </p>
        <button autoFocus onClick={onCancelDelete} className="flex-shrink-0 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-wf-body hover:bg-white">
          Cancel
        </button>
        <button onClick={() => onDelete(venue.id)} className="flex-shrink-0 rounded-lg bg-red-600 px-2.5 py-1.5 text-[13px] font-semibold text-white">
          Delete
        </button>
      </div>
    )
  }
  return (
    <div className={`flex w-full items-center gap-3 border-b border-wf-border-faint px-4 py-3 lg:px-6 ${active ? "bg-[#EEF5FD]" : mapped ? "bg-[#F7FAFD]" : ""}`}>
      <button onClick={() => onSelect(venue.id)} aria-current={active ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xl ${mapped ? "bg-[#E7F2FF] ring-1 ring-wf-primary/30" : "bg-wf-surface"}`} aria-hidden="true">
          {categoryIcon(venue.category)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 truncate text-[14.5px] font-semibold text-wf-ink">
            {venue.name}
            {officialBy ? (
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-[#E7F2FF] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-wf-primary" title={tr("Official: kept up to date by {org}", { org: officialBy })}>
                <BadgeCheck size={11} aria-hidden="true" /> {tr("Official")}
              </span>
            ) : (
              venue.verified && <BadgeCheck size={14} className="flex-shrink-0 text-wf-primary" aria-label={tr("Verified")} />
            )}
          </span>
          <span className="flex items-center gap-1.5 truncate text-xs text-wf-muted">
            {mapped && (venue.illustrative ? (
              <span className="inline-flex flex-shrink-0 items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-800">
                {tr("Illustrative")}
              </span>
            ) : (
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-wf-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                <Footprints size={9} aria-hidden="true" /> {tr("Mapped")}
              </span>
            ))}
            <span lang={lang} dir="auto" className="truncate">
              {venue.subtitle ? `${venue.subtitle} · ` : ""}
              {visibilityText[venue.visibility] ?? venue.visibility[0].toUpperCase() + venue.visibility.slice(1)}
              {shared}
            </span>
          </span>
        </span>
      </button>
      {reportable && (
        <button
          onClick={onReport}
          aria-label={tr("Report or hide {name}", { name: venue.name })}
          title={tr("Report or hide")}
          className="flex-shrink-0 rounded-full p-1.5 text-wf-faint hover:bg-red-50 hover:text-red-600"
        >
          <Flag size={16} />
        </button>
      )}
      {active ? (
        <Check size={18} className="flex-shrink-0 text-wf-primary" aria-label={tr("Currently open")} />
      ) : own ? (
        <button onClick={() => onDelete(venue.id)} aria-label={`Delete ${venue.name}`} className="flex-shrink-0 rounded-full p-1.5 text-wf-faint hover:bg-red-50 hover:text-red-600">
          <Trash2 size={16} />
        </button>
      ) : reportable ? null : (
        <ChevronRight size={16} className="flex-shrink-0 text-wf-faint" aria-hidden="true" />
      )}
    </div>
  )
}
