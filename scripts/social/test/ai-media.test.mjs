// Checks the AI video and music (scripts/social/lib/fal.mjs, ai-media.mjs)
// against a stand-in for fal.ai and ChatGPT: nothing is sent anywhere and
// nothing is paid for.
//
// Run: node scripts/social/test/ai-media.test.mjs
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const F = await import("../lib/fal.mjs")
const A = await import("../lib/ai-media.mjs")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

// fal's queue: a request, two status answers, then the result; the file it
// points to; everything it was sent kept to look at.
function fakeFal(result, { statuses = ["IN_QUEUE", "IN_PROGRESS", "COMPLETED"], refuse = null } = {}) {
  const sent = []
  let asked = 0
  const fetchImpl = async (url, init = {}) => {
    sent.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null })
    if (String(url).startsWith("https://queue.fal.run/") && init.method === "POST") {
      if (refuse) return json({ detail: refuse }, 422)
      return json({ request_id: "req-1", status_url: "https://queue.fal.run/app/x/requests/req-1/status", response_url: "https://queue.fal.run/app/x/requests/req-1" })
    }
    if (String(url).endsWith("/status")) return json({ status: statuses[Math.min(asked++, statuses.length - 1)] })
    if (String(url).endsWith("/requests/req-1")) return json(result)
    if (String(url).startsWith("https://files.example/")) return new Response("FILE")
    return json({}, 404)
  }
  return { fetchImpl, sent }
}

const dir = mkdtempSync(join(tmpdir(), "ai-media-"))
try {
  group("settings")
  check("off without FAL_KEY", A.aiMedia({}) === null)
  const ai = A.aiMedia({ FAL_KEY: " k ", OPENAI_API_KEY: "o" })
  check("Seedance 2.5 and ElevenLabs Music by default", ai.videoModel === "bytedance/seedance-2.5/us/text-to-video" && ai.musicModel === "elevenlabs/music/v2.5")
  check("720p by default", ai.resolution === "720p")
  check("ChatGPT writes the directions when its key is there", ai.openai?.key === "o" && !!ai.openai.model)
  const other = A.aiMedia({ FAL_KEY: "k", SOCIAL_VIDEO_MODEL: "fal-ai/veo3.1", SOCIAL_VIDEO_RESOLUTION: "1080p", SOCIAL_MUSIC_MODEL: "fal-ai/lyria3" })
  check("models and resolution from repository variables", other.videoModel === "fal-ai/veo3.1" && other.resolution === "1080p" && other.musicModel === "fal-ai/lyria3")
  check("an unknown resolution falls back to 720p", A.aiMedia({ FAL_KEY: "k", SOCIAL_VIDEO_RESOLUTION: "8k" }).resolution === "720p")

  group("fal's queue")
  const q = fakeFal({ video: { url: "https://files.example/v.mp4" } })
  const out = await F.falRun("bytedance/seedance-2.5/us/text-to-video", { prompt: "p" }, { key: "k", fetchImpl: q.fetchImpl, pollMs: 0 })
  check("sent to the model's queue", q.sent[0].url === "https://queue.fal.run/bytedance/seedance-2.5/us/text-to-video" && q.sent[0].method === "POST")
  check("with the key", q.sent[0].headers.Authorization === "Key k")
  check("waits until it is done", q.sent.filter((s) => s.url.endsWith("/status")).length === 3)
  check("returns the result", out.video.url === "https://files.example/v.mp4")
  const refused = fakeFal({}, { refuse: [{ msg: "prompt flagged" }] })
  const err = await F.falRun("m/x", { prompt: "p" }, { key: "k", fetchImpl: refused.fetchImpl, pollMs: 0 }).catch((e) => e.message)
  check("says why fal refused", /422: prompt flagged/.test(err), err)
  const failed = fakeFal({}, { statuses: ["IN_QUEUE", "FAILED"] })
  check("a failed request is an error", /ended FAILED/.test(await F.falRun("m/x", {}, { key: "k", fetchImpl: failed.fetchImpl, pollMs: 0 }).catch((e) => e.message)))
  const slow = fakeFal({}, { statuses: ["IN_QUEUE"] })
  check("gives up after the time allowed", /no result after/.test(await F.falRun("m/x", {}, { key: "k", fetchImpl: slow.fetchImpl, pollMs: 0, timeoutMs: 0 }).catch((e) => e.message)))
  check("no key, no call", /FAL_KEY/.test(await F.falRun("m/x", {}, { key: null, fetchImpl: slow.fetchImpl }).catch((e) => e.message)))

  group("the opening scene (Seedance)")
  const s = fakeFal({ video: { url: "https://files.example/scene.mp4" }, seed: 1 })
  const file = await A.makeScene({ prompt: "A calm hospital entrance", seconds: 5, out: join(dir, "scene.mp4") }, ai, { fetchImpl: s.fetchImpl, pollMs: 0 })
  const input = s.sent[0].body
  check("vertical, five seconds, with its own sound", input.aspect_ratio === "9:16" && input.duration === "5" && input.generate_audio === true, JSON.stringify(input))
  check("at the chosen resolution", input.resolution === "720p")
  check("saved", readFileSync(file, "utf8") === "FILE")
  check("never shorter than Seedance allows", (await (async () => {
    const t = fakeFal({ video: { url: "https://files.example/scene.mp4" } })
    await A.makeScene({ prompt: "p", seconds: 2, out: join(dir, "s2.mp4") }, ai, { fetchImpl: t.fetchImpl, pollMs: 0 })
    return t.sent[0].body.duration
  })()) === "4")

  group("the music (ElevenLabs)")
  const m = fakeFal({ audio: { url: "https://files.example/music.mp3" } })
  await A.makeMusic({ prompt: "Warm piano", seconds: 21.4, out: join(dir, "music.mp3") }, ai, { fetchImpl: m.fetchImpl, pollMs: 0 })
  check("instrumental, the video's length", m.sent[0].body.force_instrumental === true && m.sent[0].body.music_length_ms === 21400, JSON.stringify(m.sent[0].body))
  check("to ElevenLabs Music", m.sent[0].url.endsWith("/elevenlabs/music/v2.5"))
  const l = fakeFal({ audio: { url: "https://files.example/music.mp3" } })
  await A.makeMusic({ prompt: "Warm piano", seconds: 20, out: join(dir, "music2.mp3") }, other, { fetchImpl: l.fetchImpl, pollMs: 0 })
  check("Lyria is sent only the prompt", JSON.stringify(l.sent[0].body) === JSON.stringify({ prompt: "Warm piano" }))
  check("no file, an error", /no file/.test(await A.makeMusic({ prompt: "p", seconds: 5, out: join(dir, "x.mp3") }, ai, { fetchImpl: fakeFal({ audio: {} }).fetchImpl, pollMs: 0 }).catch((e) => e.message)))

  group("ChatGPT's directions")
  const story = { headline: "Email down?", sub: "And your appointment letter is in there.", place: "Main Entrance to Outpatients, Somewhere General", sceneSeconds: 5, videoSeconds: 21, seed: "2026-12-08-daily" }
  const written = await A.directions(story, { openai: null })
  check("without ChatGPT: the written set", written.by === "written" && written.scene.length > 50 && /No music/.test(written.scene))
  check("the same post, the same written set", JSON.stringify(written) === JSON.stringify(await A.directions(story, { openai: null })))
  const chat = (content, status = 200) => {
    const sent = []
    return {
      sent,
      fetchImpl: async (url, init) => {
        sent.push({ url: String(url), body: JSON.parse(init.body) })
        return status === 200 ? json({ choices: [{ message: { content: JSON.stringify(content) } }] }) : json({ error: { message: "quota" } }, status)
      },
    }
  }
  const good = chat({
    scene: "Slow push-in at a bright glass hospital entrance; a woman checks her phone, looks up relieved and walks in. Soft morning light. Sound: footsteps, sliding doors, a calm hall. No music, no speech.",
    music: "Warm hopeful instrumental, soft piano and pads, 90 BPM, ending on a resolved chord. No vocals.",
  })
  const d = await A.directions(story, { openai: { key: "o", model: "gpt-x" }, fetchImpl: good.fetchImpl })
  check("used when it follows the rules", d.by === "chatgpt" && /glass hospital entrance/.test(d.scene))
  const req = good.sent[0].body
  check("given the day's topic and the place", /Email down\?/.test(req.messages[1].content) && /Outpatients/.test(req.messages[1].content))
  check("asked for both as strict JSON", req.response_format.json_schema.strict === true && req.model === "gpt-x")
  check("told the rules (no readable words, no speech, no treatment)", /No readable words/.test(req.messages[0].content) && /Nobody speaks/.test(req.messages[0].content) && /No medical treatment/.test(req.messages[0].content))
  const risky = await A.directions(story, {
    openai: { key: "o", model: "gpt-x" },
    fetchImpl: chat({ scene: "A nurse in an NHS uniform says hello to camera at the reception desk, with the hospital logo behind her, soft light.", music: "Calm piano, 90 BPM, no vocals, gentle ending." }).fetchImpl,
  })
  check("a scene with a name, a logo or speech is not used", risky.by === "written" && !/NHS/.test(risky.scene) && /did not pass/.test(risky.note ?? ""))
  const down = await A.directions(story, { openai: { key: "o", model: "gpt-x" }, fetchImpl: chat({}, 429).fetchImpl })
  check("ChatGPT failing: the written set, and why", down.by === "written" && /quota/.test(down.note ?? ""))
} finally {
  rmSync(dir, { recursive: true, force: true })
}

report()
