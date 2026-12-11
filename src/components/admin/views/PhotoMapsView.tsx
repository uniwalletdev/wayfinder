"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { Check, X, ExternalLink, ScanSearch, Move, Undo2 } from "lucide-react"
import { useAdmin, adminSend, PageHeader, Card, Badge, Button, Loading, ErrorState, Empty, Notice, fmtAgo, errorText, AdminError } from "../ui"
import { useStaff } from "../AdminShell"
import { toast } from "@/components/Toast"
import type { PlanCorners } from "@/lib/plan-georeference"
import { handStartCorners, TAKEN_NEAR_M } from "@/lib/photo-placement"
import { canLineUpAgain, type PhotoMapSummary, type PhotoReading, type PhotoTakenAt } from "@/lib/photo-map-input"
import { FullMap, type FullMapInfo } from "./FullMap"

// Leaflet needs a browser.
const GeoreferenceMap = dynamic(() => import("@/components/GeoreferenceMap"), { ssr: false })

// How wide a hand-placed photo starts on the map: about a hospital site.
const START_SPAN_M = 300

// Map photos: photos visitors send of a hospital's wall map. Read and place
// reads each photo and lines it up with the places already on that
// hospital's map (src/lib/photo-map-reading.ts). Where the photo shows more
// than the map has there it is used as the better map: places it draws
// somewhere else are moved and ones it names differently renamed; otherwise
// the map is kept and only what it is missing is added. The reviewer can say
// otherwise. Approving makes it so for everyone, and the visitor's phone then
// thanks them (photo-map-client.ts).

const SOURCE: Record<string, string> = { web: "Website", ios: "iPhone app", android: "Android app" }

export default function PhotoMapsView() {
  const staff = useStaff()
  const canEdit = staff.can("photomaps.edit")
  const { data, error, reload } = useAdmin<{ pending: PhotoMapSummary[]; decided: PhotoMapSummary[] }>("/api/admin/photo-maps")
  const [busy, setBusy] = useState<string | null>(null)
  // "<id>:<photo index>" of each photo being read, or waiting its turn.
  const [readingNow, setReadingNow] = useState<Map<string, "waiting" | "reading">>(new Map())
  // Photos ticked to read together.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Readings done in this session, before the list is reloaded.
  const [fresh, setFresh] = useState<Record<string, PhotoReading[]>>({})

  const readingsOf = (m: PhotoMapSummary): PhotoReading[] => {
    const byIndex = new Map<number, PhotoReading>()
    for (const r of m.reading) byIndex.set(r.index, r)
    for (const r of fresh[m.id] ?? []) byIndex.set(r.index, r)
    return [...byIndex.values()].sort((a, b) => a.index - b.index)
  }
  const keep = (id: string, r: PhotoReading) => setFresh((f) => ({ ...f, [id]: [...(f[id] ?? []).filter((x) => x.index !== r.index), r] }))

  // "<id>:<photo index>" while that photo is being placed by hand.
  const [placing, setPlacing] = useState<string | null>(null)

  // Map it fully: where Claude's mapping of each photo has got to, asked
  // again every minute while one is going.
  const withPhotos = data ? [...data.pending, ...data.decided].filter((m) => m.plans.length > 0).map((m) => m.id) : []
  const full = useAdmin<FullMapInfo>(withPhotos.length ? `/api/admin/photo-maps/map-fully?ids=${withPhotos.join(",")}` : null)
  const going = Object.values(full.data?.jobs ?? {}).some((j) => j.state === "mapping" || j.state === "going_live" || j.state === "throwing_away")
  const reloadFull = full.reload
  useEffect(() => {
    if (!going) return
    const t = setInterval(reloadFull, 60_000)
    return () => clearInterval(t)
  }, [going, reloadFull])
  const fullMap = (m: PhotoMapSummary, compact = false) =>
    m.plans.length > 0 ? <FullMap id={m.id} venueName={m.venueName} job={full.data?.jobs[m.id]} info={full.data} compact={compact} onChange={reloadFull} /> : null

  // Read photos, READ_AT_ONCE at a time (each can take a minute). Stops if
  // reading is not set up; a photo that fails is reported and the rest go on.
  // A photo read before is lined up again from what was read, without the
  // AI, unless fresh asks for it to be read again.
  const readPhotos = async (jobs: { m: PhotoMapSummary; index: number }[], fresh = false) => {
    const keyOf = (j: { m: PhotoMapSummary; index: number }) => `${j.m.id}:${j.index}`
    setReadingNow((s) => new Map([...s, ...jobs.map((j) => [keyOf(j), "waiting"] as const)]))
    const done: { m: PhotoMapSummary; r: PhotoReading }[] = []
    const errors: string[] = []
    let notSetUp = false
    let next = 0
    const worker = async () => {
      while (next < jobs.length && !notSetUp) {
        const j = jobs[next++]
        setReadingNow((s) => new Map(s).set(keyOf(j), "reading"))
        try {
          const r = (await adminSend("POST", "/api/admin/photo-maps/read", { id: j.m.id, index: j.index, ...(fresh ? { fresh: true } : {}) })) as { reading: PhotoReading }
          keep(j.m.id, r.reading)
          done.push({ m: j.m, r: r.reading })
        } catch (err) {
          if (err instanceof AdminError && err.code === "not_configured") notSetUp = true
          else errors.push(`${j.m.venueName}: ${errorText(err)}`)
        } finally {
          setReadingNow((s) => {
            const n = new Map(s)
            n.delete(keyOf(j))
            return n
          })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, jobs.length) }, worker))
    setReadingNow((s) => {
      const n = new Map(s)
      for (const j of jobs) n.delete(keyOf(j))
      return n
    })
    if (notSetUp) toast.error("Photo reading is not set up", "Add OPENAI_API_KEY or ANTHROPIC_API_KEY to the deployment's environment variables, then try again.")
    if (errors.length) toast.error(errors.length === 1 ? "Could not read a photo" : `Could not read ${errors.length} photos`, errors.slice(0, 3).join(" · "))
    return done
  }

  // One hospital's photos.
  const readAll = async (m: PhotoMapSummary, only?: number, fresh = false) => {
    const done = await readPhotos(
      m.plans.filter((p) => only === undefined || p.index === only).map((p) => ({ m, index: p.index })),
      fresh
    )
    const placed = done.filter((d) => d.r.status === "placed")
    if (!placed.length) return
    const added = placed.reduce((n, d) => n + d.r.places.length, 0)
    const changed = placed.reduce((n, d) => n + changesOf(d.r), 0)
    toast.success(
      `Read ${m.venueName}`,
      `${added} new place${added === 1 ? "" : "s"}${changed ? `, ${changed} to update` : ""} lined up. Check the sketch, then approve.`
    )
  }

  // The ticked hospitals' photos, together.
  const readSelected = async (list: PhotoMapSummary[]) => {
    setSelected(new Set())
    const done = await readPhotos(list.flatMap((m) => m.plans.map((p) => ({ m, index: p.index }))))
    if (!done.length) return
    const lined = done.filter((d) => d.r.status === "placed").length
    const byHand = done.filter((d) => d.r.status === "not_placed").length
    const failed = done.filter((d) => d.r.status === "failed").length
    toast.success(
      `Read ${done.length} photo${done.length === 1 ? "" : "s"}`,
      [lined && `${lined} lined up with the map`, byHand && `${byHand} to place by hand`, failed && `${failed} could not be read`].filter(Boolean).join(", ") + "."
    )
  }

  // Place by hand: readings made before the names' positions were kept are
  // read again first.
  const startPlacing = async (m: PhotoMapSummary, r: PhotoReading) => {
    if (!r.labels?.length) await readAll(m, r.index)
    setPlacing(`${m.id}:${r.index}`)
  }

  const placeByHand = async (m: PhotoMapSummary, index: number, corners: PlanCorners, floor: number) => {
    setBusy(m.id)
    try {
      const r = (await adminSend("POST", "/api/admin/photo-maps/read", { id: m.id, index, corners, floor })) as { reading: PhotoReading }
      keep(m.id, r.reading)
      setPlacing(null)
      const n = r.reading.places.length
      toast.success(`Placed on ${m.venueName}`, `${n} new place${n === 1 ? "" : "s"} where the photo puts them. Check the list, then approve.`)
    } catch (err) {
      const code = err instanceof AdminError ? err.code : null
      toast.error(
        "Could not place it",
        code === "too_small"
          ? "Drag the corners further apart: TL to the top-left of the photo's area on the map, BR to the bottom-right."
          : code === "too_big"
            ? "That covers more than 5 km. Zoom in and drag the corners onto the hospital's site."
            : code === "read_first"
              ? "Read the photo first."
              : errorText(err)
      )
    } finally {
      setBusy(null)
    }
  }

  // The reviewer's say on one photo: its floor, which map is better, or a new
  // place left out or put back.
  const choose = async (m: PhotoMapSummary, index: number, choice: { floor: number } | { usePhoto: boolean } | { drop: string } | { restore: string }) => {
    setBusy(m.id)
    try {
      const r = (await adminSend("POST", "/api/admin/photo-maps/read", { id: m.id, index, ...choice })) as { reading: PhotoReading }
      keep(m.id, r.reading)
    } catch (err) {
      toast.error("Could not change it", errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const decide = async (m: PhotoMapSummary, decision: "approved" | "rejected") => {
    setBusy(m.id)
    try {
      const r = (await adminSend("POST", "/api/admin/photo-maps", { id: m.id, decision })) as { places?: number; updated?: number; plans?: number }
      const added = r.places ?? 0
      const updated = r.updated ?? 0
      if (decision === "approved" && added + updated > 0)
        toast.success(
          `${m.venueName} updated`,
          `${[added ? `${added} place${added === 1 ? "" : "s"} added` : "", updated ? `${updated} updated` : ""].filter(Boolean).join(", ")}, for everyone. The visitor's phone will thank them.`
        )
      else if (decision === "approved") toast.success(`Accepted for ${m.venueName}`, "Nothing was put on the map: build it from the photo, then publish it.")
      else toast.success("Rejected", "Nothing was added to the map.")
      setFresh((f) => {
        const next = { ...f }
        delete next[m.id]
        return next
      })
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

  const reopen = async (m: PhotoMapSummary) => {
    setBusy(m.id)
    try {
      await adminSend("POST", "/api/admin/photo-maps", { id: m.id, reopen: true })
      toast.success(`${m.venueName} is back in the queue`, "Read it and place it on the map (by hand if need be), then approve it.")
      reload()
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (err) {
      const onMap = err instanceof AdminError && err.code === "on_map"
      toast.error("Could not reopen it", onMap ? "Something from it is on the map: take it off the map first." : errorText(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Map photos"
        description="Photos visitors sent of a hospital's wall map. Read and place reads each photo and lines it up with the places already on that hospital's map. Where the photo shows more than the map has there, it updates the map: places it draws somewhere else are moved and ones it names differently renamed. Where the map is better, the map is kept and only what it is missing is added. Check, then approve to make it so for everyone; the visitor is thanked on their phone. Map it fully has Claude build the hospital's whole map from the photo instead, for you to check and put live."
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
              {canEdit && data.pending.some(photoOnly) && (
                <ReadBar
                  pending={data.pending.filter(photoOnly)}
                  readOf={readingsOf}
                  selected={selected}
                  setSelected={setSelected}
                  onRead={(list) => readSelected(list)}
                />
              )}
              {data.pending.map((m) => {
                const readings = readingsOf(m)
                const toAdd = readings.filter((r) => r.status === "placed").reduce((n, r) => n + r.places.length, 0)
                const toChange = readings.filter((r) => r.status === "placed").reduce((n, r) => n + changesOf(r), 0)
                const sentPlaces = photoOnly(m) ? 0 : m.places.length
                const readingThis = m.plans.some((p) => readingNow.has(`${m.id}:${p.index}`))
                return (
                  <Card
                    key={m.id}
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        {canEdit && photoOnly(m) && (
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[#1565D8]"
                            aria-label={`Select ${m.venueName} to read with others`}
                            checked={selected.has(m.id)}
                            disabled={readingThis}
                            onChange={(e) =>
                              setSelected((s) => {
                                const n = new Set(s)
                                if (e.target.checked) n.add(m.id)
                                else n.delete(m.id)
                                return n
                              })
                            }
                          />
                        )}
                        {m.venueName}
                        <Badge tone="amber">Waiting</Badge>
                        {readings.length === 0 && photoOnly(m) && <Badge tone="primary">Not read yet</Badge>}
                        {toAdd > 0 && <Badge tone="green">{toAdd} to add</Badge>}
                        {toChange > 0 && <Badge tone="primary">{toChange} to update</Badge>}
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
                    <div className="grid gap-5">
                      {m.plans.length === 0 && <p className="text-[13px] text-wf-muted">No photo: places only.</p>}
                      {m.plans.map((p) => {
                        const r = readings.find((x) => x.index === p.index)
                        return (
                          <div key={p.index} className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                            <figure>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/api/admin/photo-maps/${m.id}/image?i=${p.index}`}
                                alt={`Photo of the map: ${p.label}`}
                                className="max-h-[360px] w-full rounded-xl border border-wf-border bg-wf-surface object-contain"
                              />
                              <figcaption className="mt-1 text-[12.5px] text-wf-muted">
                                {p.label}
                                <TakenAt t={p.takenAt ?? r?.takenAt ?? null} venueName={m.venueName} />
                              </figcaption>
                            </figure>
                            <div className="min-w-0">
                              {readingNow.get(`${m.id}:${p.index}`) === "waiting" ? (
                                <Notice title="Waiting to be read…">Photos are read {READ_AT_ONCE} at a time; this one is next in line.</Notice>
                              ) : readingNow.has(`${m.id}:${p.index}`) ? (
                                <Notice title="Reading the photo…">Finding the names on it and lining them up with the map. This can take a minute.</Notice>
                              ) : r && placing === `${m.id}:${p.index}` ? (
                                <HandPlacer
                                  r={r}
                                  imageUrl={`/api/admin/photo-maps/${m.id}/image?i=${p.index}`}
                                  busy={busy === m.id}
                                  onPlace={(corners, floor) => placeByHand(m, p.index, corners, floor)}
                                  onCancel={() => setPlacing(null)}
                                />
                              ) : r ? (
                                <ReadingResult
                                  r={r}
                                  canEdit={canEdit}
                                  busy={busy === m.id || readingThis}
                                  onFloor={(floor) => choose(m, p.index, { floor })}
                                  onUsePhoto={(usePhoto) => choose(m, p.index, { usePhoto })}
                                  onDrop={(name) => choose(m, p.index, { drop: name })}
                                  onRestore={(name) => choose(m, p.index, { restore: name })}
                                  onPlaceByHand={() => startPlacing(m, r)}
                                />
                              ) : p.placed ? (
                                <p className="text-[13px] text-wf-muted">Lined up on the visitor&apos;s phone.</p>
                              ) : (
                                <p className="text-[13px] text-wf-muted">Not read yet. Read and place finds the names on the photo and puts them on the map.</p>
                              )}
                            </div>
                          </div>
                        )
                      })}
                      {fullMap(m)}
                      {sentPlaces > 0 && (
                        <div>
                          <p className="mb-2 text-[13px] text-wf-body">
                            <b>{sentPlaces}</b> place{sentPlaces === 1 ? "" : "s"} placed on the visitor&apos;s phone
                            {m.trails ? (
                              <>
                                , <b>{m.trails}</b> route{m.trails === 1 ? "" : "s"}
                              </>
                            ) : null}
                          </p>
                          <PlaceList places={m.places} />
                        </div>
                      )}
                      {canEdit && (
                        <div className="flex flex-wrap gap-2 border-t border-wf-border pt-3">
                          {photoOnly(m) && (
                            <Button tone={toAdd > 0 || readings.length ? "secondary" : "primary"} busy={readingThis} disabled={busy === m.id} onClick={() => readAll(m)}>
                              <ScanSearch size={15} aria-hidden="true" /> {readLabel(m, readings)}
                            </Button>
                          )}
                          <Button tone={toAdd + toChange > 0 || sentPlaces > 0 ? "primary" : "secondary"} busy={busy === m.id} disabled={readingThis} onClick={() => decide(m, "approved")}>
                            <Check size={15} aria-hidden="true" /> {approveLabel(toAdd, toChange, sentPlaces, readings.some((r) => r.status === "placed"))}
                          </Button>
                          <Button tone="secondary" disabled={busy === m.id || readingThis} onClick={() => decide(m, "rejected")}>
                            <X size={15} aria-hidden="true" /> Reject
                          </Button>
                          {photoOnly(m) && readings.some(canLineUpAgain) && (
                            <button
                              type="button"
                              className="ml-auto text-[12.5px] font-medium text-wf-muted underline-offset-2 hover:text-wf-ink hover:underline disabled:opacity-50"
                              disabled={readingThis || busy === m.id}
                              title="Only if names were read wrongly or missed: reading costs an AI reading, lining up again does not."
                              onClick={() => readAll(m, undefined, true)}
                            >
                              Read the photo{m.plans.length === 1 ? "" : "s"} again
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
          {data.decided.length > 0 && (
            <Card title="Decided in the last 30 days" className="mt-6">
              <ul className="divide-y divide-wf-border text-[13.5px]">
                {data.decided.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {m.venueName} ·{" "}
                      {m.status === "approved" && !m.onMap
                        ? "nothing on the map yet"
                        : `${m.addedPlaces ?? m.places.length} place${(m.addedPlaces ?? m.places.length) === 1 ? "" : "s"} added or updated`}
                    </span>
                    <span className="flex items-center gap-2 text-wf-muted">
                      <Badge tone={m.status === "approved" ? "green" : "red"}>{m.status === "approved" ? "Approved" : m.note ?? "Rejected"}</Badge>
                      {fmtAgo(m.decidedAt)} · {m.decidedBy}
                      {canEdit && m.onMap && (
                        <Button size="sm" tone="ghost" busy={busy === m.id} onClick={() => takeOff(m)}>
                          Take off map
                        </Button>
                      )}
                      {canEdit && !m.onMap && m.plans.length > 0 && (
                        <Button size="sm" tone="ghost" busy={busy === m.id} onClick={() => reopen(m)}>
                          Reopen
                        </Button>
                      )}
                    </span>
                    {m.plans.length > 0 && <div className="w-full">{fullMap(m, true)}</div>}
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

function ReadingResult({
  r,
  canEdit,
  busy,
  onFloor,
  onUsePhoto,
  onDrop,
  onRestore,
  onPlaceByHand,
}: {
  r: PhotoReading
  canEdit: boolean
  busy: boolean
  onFloor: (floor: number) => void
  onUsePhoto: (usePhoto: boolean) => void
  onDrop: (name: string) => void
  onRestore: (name: string) => void
  onPlaceByHand: () => void
}) {
  if (r.status === "failed") return <Notice tone="error">{r.message ?? "The photo could not be read."}</Notice>
  // Only where Findway knows where the hospital is, and the photo had names.
  // A reading made before this was kept has neither: reading again finds both.
  const canPlace = canEdit && r.read > 0 && (!!r.centre || !!r.takenAt || !r.labels)
  if (r.status === "not_placed") {
    return (
      <div className="space-y-2.5">
        <Notice tone="warning" title="Read, but not lined up">
          {r.message}
          {canPlace && " Place it by hand: drag the photo's corners onto the hospital on the street map, and every name goes where the photo puts it."}
        </Notice>
        {canPlace && (
          <Button tone="primary" busy={busy} onClick={onPlaceByHand}>
            <Move size={15} aria-hidden="true" /> {r.labels?.length ? "Place it on the map by hand" : "Read again and place it by hand"}
          </Button>
        )}
        {r.unplaced.length > 0 && (
          <details className="text-[12.5px] text-wf-muted" open={!canPlace}>
            <summary className="cursor-pointer">Read on the photo ({r.unplaced.length})</summary>
            <NameList names={r.unplaced} />
          </details>
        )}
      </div>
    )
  }
  const floorName = r.floors.find((f) => f.floor === r.floor)?.label ?? "this floor"
  return (
    <div className="space-y-2.5">
      {r.byHand ? (
        <p className="text-[13px] leading-snug text-wf-body">
          Placed by hand{r.spanM ? <> (the photo covers about {r.spanM} m)</> : null}.{" "}
          {r.byHand.planImage ? (
            <>
              Approving also shows the photo as the map of <b>{floorName}</b>.
            </>
          ) : (
            <span className="text-wf-muted">{floorName} already has a map picture: only the places are added.</span>
          )}
          {r.byHand.already.length > 0 && <span className="text-wf-muted"> Already on the map: {r.byHand.already.join(", ")}.</span>}
        </p>
      ) : (
        <p className="text-[13px] leading-snug text-wf-body">
          Lined up with <b>{r.anchors.length}</b> places already on the map
          {r.spanM ? <> (the photo covers about {r.spanM} m)</> : null}:{" "}
          <span className="text-wf-muted">{r.anchors.map((a) => `${a.name} (${a.offM} m off)`).join(", ")}</span>
        </p>
      )}
      {canPlace && (
        <button type="button" disabled={busy} onClick={onPlaceByHand} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-wf-primary disabled:opacity-50">
          <Move size={13} aria-hidden="true" /> {r.byHand ? "Move it on the map" : "Wrong place? Place it by hand instead"}
        </button>
      )}
      {r.sketch && <Sketch sketch={r.sketch} showMoves={r.usePhoto} />}
      <MapChoice r={r} canEdit={canEdit} busy={busy} onUsePhoto={onUsePhoto} />
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span>
          <b>{r.places.length}</b> new place{r.places.length === 1 ? "" : "s"}, on
        </span>
        <select
          className="rounded-lg border border-wf-border bg-white px-2 py-1 text-[13px]"
          value={r.floor ?? 0}
          disabled={!canEdit || busy}
          onChange={(e) => onFloor(Number(e.target.value))}
          aria-label="Floor for the new places"
        >
          {r.floors.map((f) => (
            <option key={f.floor} value={f.floor}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      {r.places.length > 0 ? (
        <PlaceList places={r.places} onDrop={canEdit && !busy ? onDrop : undefined} />
      ) : (
        <p className="text-[13px] text-wf-muted">Nothing new: every name on the photo is already on the map.</p>
      )}
      {(r.dropped ?? []).length > 0 && (
        <p className="text-[12.5px] text-wf-muted">
          Left out:{" "}
          {r.dropped!.map((d, i) => (
            <span key={d.name}>
              {i > 0 && " · "}
              {d.name}
              {canEdit && (
                <button type="button" disabled={busy} onClick={() => onRestore(d.name)} className="ml-1 inline-flex items-center gap-0.5 font-medium text-wf-primary disabled:opacity-50">
                  <Undo2 size={11} aria-hidden="true" /> put back
                </button>
              )}
            </span>
          ))}
        </p>
      )}
      {(r.differs ?? []).length > 0 && (
        <details className="text-[12.5px] text-wf-muted">
          <summary className="cursor-pointer">Kept as the map has them ({r.differs.length})</summary>
          <p className="mt-1">The photo puts these somewhere else, but the hospital changed them itself or they are too far off to be the same place:</p>
          <NameList names={r.differs.map((d) => `${d.name} (${d.offM} m off)`)} />
        </details>
      )}
      {r.unplaced.length > 0 && (
        <details className="text-[12.5px] text-wf-muted">
          <summary className="cursor-pointer">Read but not placed ({r.unplaced.length})</summary>
          <NameList names={r.unplaced} />
        </details>
      )}
    </div>
  )
}

// Which map is better where the photo covers, and what using the photo
// changes: Findway's verdict, which the reviewer can turn round.
function MapChoice({ r, canEdit, busy, onUsePhoto }: { r: PhotoReading; canEdit: boolean; busy: boolean; onUsePhoto: (usePhoto: boolean) => void }) {
  const updates = r.updates ?? []
  // Nothing to choose: the photo only adds (or was placed by hand).
  if (!r.verdict && !updates.length) return null
  return (
    <div className="space-y-2 rounded-xl border border-wf-border p-2.5">
      {r.verdict && <p className="text-[12.5px] leading-snug text-wf-muted">{r.verdict}</p>}
      {updates.length > 0 && (
        <>
          <div role="radiogroup" aria-label="Which map to use here" className="inline-flex rounded-lg border border-wf-border p-0.5 text-[12.5px]">
            {[
              { value: true, label: "Use the photo" },
              { value: false, label: "Keep the map" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={r.usePhoto === o.value}
                disabled={!canEdit || busy}
                onClick={() => r.usePhoto !== o.value && onUsePhoto(o.value)}
                className={`rounded-md px-2.5 py-1 font-medium ${r.usePhoto === o.value ? "bg-wf-primary text-white" : "text-wf-body"}`}
              >
                {o.label}
                {o.value === r.photoBetter ? " (suggested)" : ""}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-wf-body">
            {r.usePhoto ? (
              <>
                <b>{updates.length}</b> place{updates.length === 1 ? "" : "s"} on the map updated from the photo:
              </>
            ) : (
              <>The map is kept: these stay as they are.</>
            )}
          </p>
          <ul className={`max-h-[180px] space-y-1 overflow-y-auto rounded-xl border border-wf-border p-2.5 text-[13px] ${r.usePhoto ? "" : "opacity-60"}`}>
            {updates.map((u) => (
              <li key={u.placeId} className="flex justify-between gap-3">
                <span className="truncate text-wf-ink">{u.change.name ? `${u.name} → ${u.change.name}` : u.name}</span>
                <span className="flex-shrink-0 text-wf-muted">{u.change.name ? "renamed" : `moved ${u.movedM} m`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// The new places; with onDrop, each can be left out (a name read wrongly, or
// two run together).
function PlaceList({ places, onDrop }: { places: { name: string; type: string; floor: number }[]; onDrop?: (name: string) => void }) {
  return (
    <ul className="max-h-[260px] space-y-1 overflow-y-auto rounded-xl border border-wf-border p-2.5 text-[13px]">
      {places.map((p, i) => (
        <li key={i} className="flex items-center justify-between gap-3">
          <span className="truncate text-wf-ink">{p.name}</span>
          <span className="flex flex-shrink-0 items-center gap-2 text-wf-muted">
            {p.type}
            {onDrop && (
              <button type="button" onClick={() => onDrop(p.name)} aria-label={`Leave out ${p.name}`} title="Leave out" className="rounded p-0.5 hover:bg-wf-surface hover:text-wf-ink">
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

// Photos read at the same time: more would mostly wait on the AI service.
const READ_AT_ONCE = 3

// Photos read before are lined up again from what was read: only the others
// need reading.
const needsReading = (m: PhotoMapSummary, readings: PhotoReading[]) =>
  m.plans.filter((p) => {
    const r = readings.find((x) => x.index === p.index)
    return !r || !canLineUpAgain(r)
  }).length

function readLabel(m: PhotoMapSummary, readings: PhotoReading[]): string {
  if (!readings.length) return "Read and place"
  return needsReading(m, readings) ? "Read again" : "Line up again"
}

// Read several hospitals' photos at once: tick them (or every one not read
// yet) and read them together. Ones read before are lined up again.
function ReadBar({
  pending,
  readOf,
  selected,
  setSelected,
  onRead,
}: {
  pending: PhotoMapSummary[]
  readOf: (m: PhotoMapSummary) => PhotoReading[]
  selected: Set<string>
  setSelected: (s: Set<string>) => void
  onRead: (list: PhotoMapSummary[]) => void
}) {
  const notRead = pending.filter((m) => readOf(m).length === 0)
  const chosen = pending.filter((m) => selected.has(m.id))
  const photos = chosen.reduce((n, m) => n + m.plans.length, 0)
  const toRead = chosen.reduce((n, m) => n + needsReading(m, readOf(m)), 0)
  const allNotRead = notRead.length > 0 && notRead.every((m) => selected.has(m.id))
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-wf-border bg-white px-4 py-3 text-[13.5px] shadow-sm">
      {notRead.length > 0 && (
        <label className="flex items-center gap-2 font-medium text-wf-ink">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#1565D8]"
            checked={allNotRead}
            onChange={() => setSelected(new Set(allNotRead ? [] : notRead.map((m) => m.id)))}
          />
          All not read yet ({notRead.length})
        </label>
      )}
      <span className="flex-1 text-wf-muted">
        {chosen.length
          ? `${chosen.length} hospital${chosen.length === 1 ? "" : "s"}, ${photos} photo${photos === 1 ? "" : "s"}${
              toRead < photos ? `: ${toRead} to read, ${photos - toRead} already read (lined up again)` : ""
            }.`
          : "Tick hospitals to read several at once."}
      </span>
      {chosen.length > 0 && (
        <button type="button" className="text-[13px] font-medium text-wf-muted hover:text-wf-ink" onClick={() => setSelected(new Set())}>
          Clear
        </button>
      )}
      <Button size="sm" tone="primary" disabled={!chosen.length} onClick={() => onRead(chosen)}>
        <ScanSearch size={15} aria-hidden="true" /> {chosen.length ? `Read ${photos} photo${photos === 1 ? "" : "s"}` : "Read selected"}
      </Button>
    </div>
  )
}

// Where the photo was taken, and how far that is from the hospital's pin: far
// off, it may be a photo of another hospital.
function TakenAt({ t, venueName }: { t: PhotoTakenAt | null; venueName: string }) {
  if (!t) return null
  const from = t.source === "photo" ? "location saved in the photo" : "the phone's location when it was sent"
  const far = t.offM != null && t.offM > TAKEN_NEAR_M
  const dist = t.offM == null ? null : t.offM >= 1000 ? `${(t.offM / 1000).toFixed(1)} km` : `${t.offM} m`
  return (
    <span className={`block ${far ? "font-medium text-amber-800" : ""}`}>
      {far
        ? `Taken ${dist} from ${venueName} (${from}): check it is this hospital's map.`
        : `Taken ${dist ? `${dist} from the hospital's pin` : "here"} (${from}${t.accuracyM ? `, to about ${t.accuracyM} m` : ""}).`}
    </span>
  )
}

// Place a photo by hand: drag its corners onto the hospital on the street
// map; every name read on it goes where the photo puts it.
function HandPlacer({
  r,
  imageUrl,
  busy,
  onPlace,
  onCancel,
}: {
  r: PhotoReading
  imageUrl: string
  busy: boolean
  onPlace: (corners: PlanCorners, floor: number) => void
  onCancel: () => void
}) {
  const [floor, setFloor] = useState(r.floor ?? r.floors.find((f) => f.floor === 0)?.floor ?? r.floors[0]?.floor ?? 0)
  const [start] = useState<PlanCorners | null>(
    () => r.byHand?.corners ?? handStartCorners({ centre: r.centre ?? null, aspect: r.aspect ?? 0, spanM: START_SPAN_M, takenAt: r.takenAt, youAreHere: r.youAreHere })
  )
  const near = !!r.takenAt && (r.takenAt.offM == null || r.takenAt.offM <= TAKEN_NEAR_M)
  if (!start) return <Notice tone="warning">Findway does not know where this hospital is, so the photo cannot be placed on the street map.</Notice>
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] leading-snug text-wf-body">
        Drag the <b>TL</b> and <b>BR</b> corners until the photo sits over the hospital on the street map: line up its buildings, roads and car parks.
        {near && (r.youAreHere ? <> It starts with the photo&apos;s &ldquo;You are here&rdquo; on the red dot, where the photo was taken.</> : <> The red dot is where the photo was taken: usually where the map says &ldquo;You are here&rdquo;.</>)}
        {(r.mapDots ?? []).length > 0 && <> Blue rings are places already on the map.</>} Zoom in to be exact.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span>The photo shows</span>
        <select
          className="rounded-lg border border-wf-border bg-white px-2 py-1 text-[13px]"
          value={floor}
          disabled={busy}
          onChange={(e) => setFloor(Number(e.target.value))}
          aria-label="Floor the photo shows"
        >
          {r.floors.map((f) => (
            <option key={f.floor} value={f.floor}>
              {f.label}
            </option>
          ))}
        </select>
        <Button size="sm" tone="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <div className="h-[460px] overflow-hidden rounded-xl border border-wf-border">
        <GeoreferenceMap
          imageUrl={imageUrl}
          initialCorners={start}
          dots={r.mapDots ?? []}
          mark={near && r.takenAt ? { at: r.takenAt, label: "Photo taken here" } : null}
          busy={busy}
          confirmLabel={`Place ${r.labels?.length ?? 0} name${r.labels?.length === 1 ? "" : "s"} here`}
          onConfirm={(corners) => onPlace(corners, floor)}
        />
      </div>
    </div>
  )
}

function NameList({ names }: { names: string[] }) {
  return <p className="mt-1 max-h-[160px] overflow-y-auto rounded-xl border border-wf-border p-2.5 text-[12.5px] leading-relaxed text-wf-body">{names.join(" · ")}</p>
}

// Where the new places land against the hospital's map, north up: grey for the
// places already on it, blue for the ones the photo was lined up by, green for
// the new ones. A photo matched wrongly shows as green dots out on their own.
function Sketch({ sketch, showMoves }: { sketch: NonNullable<PhotoReading["sketch"]>; showMoves: boolean }) {
  const moved = showMoves ? (sketch.moved ?? []) : []
  const focus = [...sketch.anchors, ...sketch.added, ...moved.flat()]
  if (!focus.length) return null
  const xs = focus.map((p) => p[0])
  const ys = focus.map((p) => p[1])
  const pad = Math.max(30, (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) * 0.15)
  const x0 = Math.min(...xs) - pad
  const x1 = Math.max(...xs) + pad
  const y0 = Math.min(...ys) - pad
  const y1 = Math.max(...ys) + pad
  const w = x1 - x0
  const h = y1 - y0
  const inView = (p: [number, number]) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1
  const r = Math.max(w, h) / 90
  return (
    <figure>
      <svg viewBox={`${x0} ${-y1} ${w} ${h}`} className="h-[200px] w-full rounded-xl border border-wf-border bg-wf-surface" role="img" aria-label="Sketch of where the new places land">
        {sketch.known.filter(inView).map((p, i) => (
          <circle key={`k${i}`} cx={p[0]} cy={-p[1]} r={r * 0.8} fill="#9AA6B5" />
        ))}
        {sketch.anchors.map((p, i) => (
          <circle key={`a${i}`} cx={p[0]} cy={-p[1]} r={r * 1.6} fill="none" stroke="#1565D8" strokeWidth={r * 0.6} />
        ))}
        {moved.map(([a, b], i) => (
          <g key={`m${i}`}>
            <line x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} stroke="#D97706" strokeWidth={r * 0.5} strokeDasharray={`${r} ${r * 0.7}`} />
            <circle cx={b[0]} cy={-b[1]} r={r} fill="#D97706" />
          </g>
        ))}
        {sketch.added.map((p, i) => (
          <circle key={`n${i}`} cx={p[0]} cy={-p[1]} r={r} fill="#16A34A" />
        ))}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-3 text-[12px] text-wf-muted">
        <span>
          <span className="text-[#16A34A]">●</span> new
        </span>
        {moved.length > 0 && (
          <span>
            <span className="text-[#D97706]">●</span> moved to
          </span>
        )}
        <span>
          <span className="text-[#1565D8]">○</span> lined up by
        </span>
        <span>
          <span className="text-[#9AA6B5]">●</span> already on the map
        </span>
        <span>North up</span>
      </figcaption>
    </figure>
  )
}

// The places on the map a photo changes: none when the map is kept.
function changesOf(r: PhotoReading): number {
  return r.usePhoto ? (r.updates ?? []).length : 0
}

function approveLabel(toAdd: number, toChange: number, sentPlaces: number, placed: boolean): string {
  const s = (n: number) => (n === 1 ? "" : "s")
  if (toAdd && toChange) return `Add ${toAdd} and update ${toChange} place${s(toChange)}`
  if (toAdd) return `Add ${toAdd} place${s(toAdd)} to the map`
  if (toChange) return `Update ${toChange} place${s(toChange)} on the map`
  if (sentPlaces) return "Approve and add to map"
  // Read and lined up, and the map already has all of it.
  if (placed) return "Accept: the map has it all"
  return "Accept: we'll build it"
}

// A photo sent as it is: nothing read or placed on the phone.
function photoOnly(m: PhotoMapSummary): boolean {
  return m.plans.length > 0 && m.plans.every((p) => !p.placed)
}
