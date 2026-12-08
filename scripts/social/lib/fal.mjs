// fal.ai: one key (FAL_KEY) for the AI video and music in the social posts
// (ai-media.mjs). A model is called through fal's queue: the request is sent,
// its status asked until it is done, then the result fetched (as fal's own
// client, @fal-ai/client, does).
//
//   const out = await falRun("bytedance/seedance-2.5/us/text-to-video", { prompt: "…" })
//   await download(out.video.url, "scene.mp4")
import { writeFileSync } from "node:fs"

const QUEUE = "https://queue.fal.run"

export const falKey = (env = process.env) => env.FAL_KEY?.trim() || null

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// What fal said went wrong, in one line.
async function why(res) {
  const body = await res.json().catch(() => null)
  const d = body?.detail ?? body?.error ?? body?.message
  const text = typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x?.msg ?? JSON.stringify(x)).join("; ") : d ? JSON.stringify(d) : ""
  return `fal ${res.status}${text ? `: ${text}` : ""}`.slice(0, 300)
}

// The model's output (its JSON), or throws with fal's reason. pollMs and
// timeoutMs bound the wait: a video takes a few minutes.
export async function falRun(model, input, { key = falKey(), fetchImpl = fetch, pollMs = 4000, timeoutMs = 15 * 60_000, wait = sleep } = {}) {
  if (!key) throw new Error("FAL_KEY is not set")
  const headers = { Authorization: `Key ${key}`, "Content-Type": "application/json" }
  const sent = await fetchImpl(`${QUEUE}/${model}`, { method: "POST", headers, body: JSON.stringify(input) })
  if (!sent.ok) throw new Error(await why(sent))
  const job = await sent.json()
  if (!job?.request_id) throw new Error("fal gave no request id")
  // The app (owner/alias) without the endpoint's path, as fal's client builds it.
  const app = model.split("/").slice(0, 2).join("/")
  const statusUrl = job.status_url ?? `${QUEUE}/${app}/requests/${job.request_id}/status`
  const resultUrl = job.response_url ?? `${QUEUE}/${app}/requests/${job.request_id}`
  const until = Date.now() + timeoutMs
  for (;;) {
    const s = await fetchImpl(statusUrl, { headers })
    if (!s.ok) throw new Error(await why(s))
    const status = (await s.json())?.status
    if (status === "COMPLETED") break
    if (status !== "IN_QUEUE" && status !== "IN_PROGRESS") throw new Error(`fal: the request ended ${status ?? "without a status"}`)
    if (Date.now() > until) throw new Error(`fal: no result after ${Math.round(timeoutMs / 60_000)} minutes`)
    await wait(pollMs)
  }
  const r = await fetchImpl(resultUrl, { headers })
  if (!r.ok) throw new Error(await why(r))
  return r.json()
}

// A generated file, saved to path.
export async function download(url, path, { fetchImpl = fetch } = {}) {
  if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new Error("fal gave no file")
  const r = await fetchImpl(url)
  if (!r.ok) throw new Error(`could not download the file (${r.status})`)
  writeFileSync(path, Buffer.from(await r.arrayBuffer()))
  return path
}
