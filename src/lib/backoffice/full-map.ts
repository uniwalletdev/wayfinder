import "server-only"

// "Map it fully" for the back office's Map photos: starts Claude mapping a
// hospital from a visitor's photo (.github/workflows/map-photo.yml), reads
// where each mapping has got to, and puts a finished map live or throws it
// away (map-photo-decide.yml). Starting needs GITHUB_DISPATCH_TOKEN, like the
// other workflows the back office starts; reading needs nothing, the
// repository being public. What each state means: src/lib/full-map.ts.

import { REPOSITORY, canDispatch, forgetRuns, githubHeaders, recentRuns } from "./pipeline"
import {
  FULL_MAP_DECIDE_WORKFLOW,
  FULL_MAP_WORKFLOW,
  MAP_BRANCH,
  PHOTO_MAP_ID,
  floorLabel,
  fullMapState,
  mapImages,
  readMapCommit,
  type FullMapJob,
  type FullMapReady,
  type FullMapRun,
} from "../full-map"

// The most a mapping may spend on Claude, in US dollars.
export const FULL_MAP_BUDGET_USD = 40

const API = `https://api.github.com/repos/${REPOSITORY}`
const TTL_MS = 120_000

async function get<T>(path: string): Promise<T | null> {
  const res = await fetch(`${API}${path}`, { headers: githubHeaders(true), cache: "no-store", signal: AbortSignal.timeout(8000) })
  if (!res.ok) return null
  return (await res.json()) as T
}

// The maps waiting on their branches.
let branchCache: { at: number; refs: { name: string; sha: string }[] } | null = null
async function mapBranches(): Promise<{ name: string; sha: string }[]> {
  if (branchCache && Date.now() - branchCache.at < TTL_MS) return branchCache.refs
  const refs = await get<{ ref: string; object: { sha: string } }[]>("/git/matching-refs/heads/map-photo/")
  if (!refs) return branchCache?.refs ?? []
  const list = refs.map((r) => ({ name: r.ref.replace(/^refs\/heads\//, ""), sha: r.object.sha })).filter((r) => MAP_BRANCH.test(r.name))
  branchCache = { at: Date.now(), refs: list }
  return list
}

// A finished map, from its commit: kept for good (a commit never changes),
// except that its preview on Vercel is looked for again until it is there.
const readyCache = new Map<string, FullMapReady>()
const venueOf = new Map<string, string | null>()
const previewChecked = new Map<string, number>()
async function readyMap(sha: string): Promise<FullMapReady | null> {
  let ready = readyCache.get(sha)
  if (!ready) {
    const c = await get<{ commit: { message: string; committer: { date: string } }; files?: { filename: string; status: string }[] }>(`/commits/${sha}`)
    if (!c) return null
    const { title, summary, venueId } = readMapCommit(c.commit.message)
    ready = {
      title,
      summary,
      images: mapImages(c.files ?? []).map((path) => ({ label: floorLabel(path), url: `https://raw.githubusercontent.com/${REPOSITORY}/${sha}/${path}` })),
      changesUrl: `https://github.com/${REPOSITORY}/commit/${sha}`,
      at: c.commit.committer.date,
    }
    venueOf.set(sha, venueId)
    readyCache.set(sha, ready)
  }
  if (!ready.previewUrl && Date.now() - (previewChecked.get(sha) ?? 0) > TTL_MS) {
    previewChecked.set(sha, Date.now())
    const preview = await previewOf(sha)
    if (preview) {
      const venueId = venueOf.get(sha)
      ready.previewUrl = venueId ? `${preview}/navigate?venue=${encodeURIComponent(venueId)}` : preview
    }
  }
  return ready
}

// Vercel builds a preview of every branch and tells GitHub where it is.
async function previewOf(sha: string): Promise<string | null> {
  const deployments = await get<{ statuses_url: string }[]>(`/deployments?sha=${sha}&per_page=5`)
  for (const d of deployments ?? []) {
    const res = await fetch(d.statuses_url, { headers: githubHeaders(true), cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null)
    if (!res?.ok) continue
    const statuses = (await res.json()) as { state: string; environment_url?: string; target_url?: string }[]
    const done = statuses.find((s) => s.state === "success")
    const url = done?.environment_url || done?.target_url
    if (url && /^https:\/\/[a-z0-9.-]+\.vercel\.app\/?$/i.test(url)) return url.replace(/\/$/, "")
  }
  return null
}

// Why a run ended as it did: its "Result" annotation. Kept for good.
const reasonCache = new Map<number, string | null>()
async function runReason(runId: number): Promise<string | undefined> {
  if (reasonCache.has(runId)) return reasonCache.get(runId) ?? undefined
  const jobs = await get<{ jobs: { id: number }[] }>(`/actions/runs/${runId}/jobs`)
  if (!jobs) return undefined
  let reason: string | null = null
  for (const job of jobs.jobs) {
    const notes = await get<{ title?: string; message: string }[]>(`/check-runs/${job.id}/annotations`)
    const hit = notes?.find((a) => a.title === "Result")
    if (hit) {
      reason = hit.message.slice(0, 400)
      break
    }
  }
  reasonCache.set(runId, reason)
  return reason ?? undefined
}

const asRuns = (runs: { id: number; status: string; conclusion: string | null; title: string; createdAt: string; updatedAt: string; url: string }[]): FullMapRun[] =>
  runs.map(({ id, status, conclusion, title, createdAt, updatedAt, url }) => ({ id, status, conclusion, title, createdAt, updatedAt, url }))

export async function fullMapJobs(ids: string[]): Promise<{ jobs: Record<string, FullMapJob>; error?: string }> {
  const [maps, decides, branches] = await Promise.all([recentRuns(FULL_MAP_WORKFLOW, 50), recentRuns(FULL_MAP_DECIDE_WORKFLOW, 50), mapBranches()])
  const jobs: Record<string, FullMapJob> = {}
  await Promise.all(
    ids.map(async (id) => {
      const job = fullMapState(id, asRuns(maps.runs), asRuns(decides.runs), branches.map((b) => b.name))
      if (!job) return
      if (job.state === "ready" && job.branch) {
        const sha = branches.find((b) => b.name === job.branch)?.sha
        const ready = sha ? await readyMap(sha) : null
        if (ready) job.ready = ready
        if (job.liveFailed) job.liveFailed.reason = await runReason(job.liveFailed.runId)
      }
      if ((job.state === "skipped" || job.state === "failed") && job.runId) job.reason = await runReason(job.runId)
      jobs[id] = job
    })
  )
  return { jobs, error: maps.error ?? decides.error }
}

async function dispatch(file: string, inputs: Record<string, string>): Promise<{ ok: boolean; status?: number }> {
  if (!canDispatch()) return { ok: false }
  const res = await fetch(`${API}/actions/workflows/${file}/dispatches`, {
    method: "POST",
    headers: { ...githubHeaders(true), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs }),
    signal: AbortSignal.timeout(10_000),
  })
  if (res.status === 204) {
    forgetRuns(file)
    branchCache = null
    return { ok: true }
  }
  return { ok: false, status: res.status }
}

export function startFullMap(photoMap: string) {
  if (!PHOTO_MAP_ID.test(photoMap)) return Promise.resolve({ ok: false, status: 400 })
  return dispatch(FULL_MAP_WORKFLOW, { photo_map: photoMap.toLowerCase(), budget_usd: String(FULL_MAP_BUDGET_USD) })
}

// Only a branch this photo map's mapping left.
export async function decideFullMap(photoMap: string, action: "live" | "discard"): Promise<{ ok: boolean; status?: number; error?: "no_map" }> {
  if (!PHOTO_MAP_ID.test(photoMap)) return { ok: false, status: 400 }
  branchCache = null
  const branch = (await mapBranches()).find((b) => b.name.endsWith(`-${photoMap.slice(0, 8).toLowerCase()}`))
  if (!branch) return { ok: false, error: "no_map" }
  return dispatch(FULL_MAP_DECIDE_WORKFLOW, { photo_map: photoMap.toLowerCase(), branch: branch.name, action })
}

export function fullMapDispatchFailure(status: number | undefined): string {
  if (status === 401) return "GitHub refused GITHUB_DISPATCH_TOKEN: it has expired or was revoked. Make a new one and update it in Vercel."
  if (status === 403) return "GITHUB_DISPATCH_TOKEN cannot start workflows: give it Actions read and write on this repository."
  if (status === 404 || status === 422) return "GitHub cannot find the mapping workflow on main yet. Try again in a few minutes."
  return "Could not reach GitHub. Try again in a few minutes."
}
