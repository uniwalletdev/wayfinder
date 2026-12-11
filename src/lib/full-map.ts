// "Map it fully" in the back office's Map photos: where Claude's mapping of a
// hospital from a visitor's photo has got to, read from GitHub
// (.github/workflows/map-photo.yml builds the map and leaves it on a branch,
// map-photo-decide.yml puts it live or throws it away). Pure, so the rules are
// tested (scripts/lib-test/full-map.test.mjs); src/lib/backoffice/full-map.ts
// does the fetching.

export type FullMapState =
  | "mapping" // Claude is building it
  | "ready" // built and checked, waiting for a person
  | "going_live"
  | "throwing_away"
  | "live"
  | "thrown_away"
  | "skipped" // Claude looked and found nothing to map
  | "failed"

export interface FullMapReady {
  title: string
  summary: string
  images: { label: string; url: string }[]
  changesUrl: string
  previewUrl?: string
  at: string
}

export interface FullMapJob {
  state: FullMapState
  since: string
  runUrl?: string
  runId?: number
  reason?: string
  branch?: string
  ready?: FullMapReady
  // The last "Put it live" for a map still waiting: why it did not go.
  liveFailed?: { runId: number; runUrl: string; reason?: string }
}

export interface FullMapRun {
  id: number
  status: string
  conclusion: string | null
  title: string
  createdAt: string
  updatedAt: string
  url: string
}

export const FULL_MAP_WORKFLOW = "map-photo.yml"
export const FULL_MAP_DECIDE_WORKFLOW = "map-photo-decide.yml"

export const PHOTO_MAP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAP_BRANCH = /^map-photo\/[a-z0-9][a-z0-9-]{0,79}-[0-9a-f]{8}$/

// The workflows put the photo map's id in each run's name, in brackets.
const runFor = (id: string) => (r: FullMapRun) => r.title.includes(`(${id.toLowerCase()})`) || r.title.includes(`(${id})`)
const branchFor = (id: string) => (name: string) => name.endsWith(`-${id.slice(0, 8).toLowerCase()}`)
const active = (r: FullMapRun | undefined): boolean => !!r && r.status !== "completed"
const putLive = (r: FullMapRun) => r.title.startsWith("Put it live")

// `mapRuns` and `decideRuns` newest first, as GitHub lists them.
export function fullMapState(
  id: string,
  mapRuns: FullMapRun[],
  decideRuns: FullMapRun[],
  branches: string[]
): FullMapJob | null {
  const map = mapRuns.find(runFor(id))
  const decides = decideRuns.filter(runFor(id))
  const decide = decides[0]
  const branch = branches.find(branchFor(id))
  const after = (a: FullMapRun | undefined, b: FullMapRun | undefined) => !!a && (!b || a.createdAt > b.createdAt)

  if (decide && active(decide)) return { state: putLive(decide) ? "going_live" : "throwing_away", since: decide.createdAt, runUrl: decide.url, runId: decide.id, branch }
  if (map && active(map)) return { state: "mapping", since: map.createdAt, runUrl: map.url, runId: map.id }
  if (branch) {
    const job: FullMapJob = { state: "ready", since: map?.updatedAt ?? "", branch, runUrl: map?.url, runId: map?.id }
    if (decide && after(decide, map) && decide.conclusion !== "success") job.liveFailed = { runId: decide.id, runUrl: decide.url }
    return job
  }
  const done = decides.find((r) => r.conclusion === "success")
  if (done && after(done, map)) return { state: putLive(done) ? "live" : "thrown_away", since: done.updatedAt, runUrl: done.url, runId: done.id }
  if (map) {
    const ok = map.conclusion === "success"
    return { state: ok ? "skipped" : "failed", since: map.updatedAt, runUrl: map.url, runId: map.id }
  }
  return null
}

// The commit map-photo.yml leaves on the branch: its first line is the title,
// then Claude's summary, then "Venue: <id>" and "Photo map: <id>".
export function readMapCommit(message: string): { title: string; summary: string; venueId: string | null } {
  const lines = message.replace(/\r/g, "").split("\n")
  const title = lines[0]?.trim() ?? ""
  const body: string[] = []
  let venueId: string | null = null
  for (const line of lines.slice(1)) {
    const v = /^Venue: ([a-z0-9][a-z0-9-]{0,120})$/.exec(line.trim())
    if (v) venueId = v[1]
    else if (!/^Photo map: /.test(line.trim())) body.push(line)
  }
  return { title, summary: body.join("\n").trim(), venueId }
}

// "public/floorplans/trafford/floor-1.webp" -> "Floor 1"; "ground" -> "Ground floor".
export function floorLabel(path: string): string {
  const name = path.split("/").pop()?.replace(/\.webp$/i, "") ?? ""
  if (/^ground$/i.test(name)) return "Ground floor"
  if (/^basement$/i.test(name)) return "Basement"
  if (/^lower-ground$/i.test(name)) return "Lower ground floor"
  if (/^site$/i.test(name)) return "Site map"
  const n = /^floor-?(-?[a-z0-9]+)$/i.exec(name)
  if (n) return `Floor ${n[1].toUpperCase()}`
  const words = name.replace(/[-_]+/g, " ").trim()
  return words ? words[0].toUpperCase() + words.slice(1) : "Map"
}

// The drawings a map's commit adds or changes, in floor order.
export function mapImages(files: { filename: string; status: string }[]): string[] {
  const order = (p: string) => {
    const name = p.split("/").pop() ?? ""
    if (/^(basement|lower-ground|floor-b\.)/.test(name)) return -1
    if (/^(ground|site)\./.test(name)) return 0
    const n = /^floor-?(-?\d+)/.exec(name)
    return n ? Number(n[1]) : 50
  }
  return files
    .filter((f) => f.status !== "removed" && /^public\/floorplans\/[a-z0-9-]+\/[a-z0-9_-]+\.webp$/.test(f.filename))
    .map((f) => f.filename)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
}

// Claude's summary is Markdown; the back office shows it as plain lines and
// bullets, without the marks.
export function plainSummary(md: string): { kind: "p" | "li"; text: string }[] {
  const out: { kind: "p" | "li"; text: string }[] = []
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const line = raw.trim()
    if (!line || /^[-*_]{3,}$/.test(line)) continue
    const bullet = /^([-*+]|\d+[.)])\s+/.test(line)
    const text = line
      .replace(/^#+\s*/, "")
      .replace(/^([-*+]|\d+[.)])\s+/, "")
      .replace(/\*\*|__|`/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .trim()
    if (text) out.push({ kind: bullet ? "li" : "p", text })
  }
  return out
}
