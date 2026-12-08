// Records a demo walk in the real app, then makes the post's video: a title
// card, the recording, and an end card, as a 1080 x 1920 MP4 the platforms
// all accept. The walk is what a poster's QR code opens (src/lib/share-link.ts):
// the hospital, the destination, and the visitor standing at the entrance.
//
// Needs the app running somewhere (APP_URL, `npm run dev` by default) and
// ffmpeg on the PATH for the MP4; without ffmpeg the raw recording is kept.
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { addSoundtrack } from "./music.mjs"
import { musicFor } from "./ai-media.mjs"

// The soundtrack's room in a size-limited video (about 25 s of AAC at 128k).
const AUDIO_BYTES = 450_000
const durationOf = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim())

// Guidance would send its walk to the database as a corridor trace, and a
// search miss would be logged: neither is real data (as in store-screenshots).
const NEVER_SEND = /\/api\/(signals|search-misses)\b/

export function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

async function clickIfThere(page, locator, wait = 0) {
  try {
    const el = locator.first()
    if ((await el.isVisible({ timeout: 4000 })) && (await el.isEnabled())) {
      await el.click({ timeout: 3000 })
      if (wait) await page.waitForTimeout(wait)
      return true
    }
  } catch {
    /* not on this screen */
  }
  return false
}

// Captures what the page draws, at full phone resolution, as timed frames.
// Playwright's own recorder writes CSS pixels, so a 2x phone came out as a
// quarter-size picture in a grey frame; the DevTools screencast sends device
// pixels.
async function screencast(page, dir) {
  const cdp = await page.context().newCDPSession(page)
  const frames = []
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    const file = join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`)
    writeFileSync(file, Buffer.from(data, "base64"))
    frames.push({ file, t: metadata.timestamp })
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
  })
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 })
  return async () => {
    const end = Date.now() / 1000
    await cdp.send("Page.stopScreencast").catch(() => {})
    return { frames, end }
  }
}

// ffmpeg's concat list: each frame held until the next one arrived (the
// screencast only sends a frame when something changed).
// Frames can arrive faster than the video's 30 a second; the extras are
// dropped rather than each held for a thirtieth, which slowed the walk down.
function frameList(all, end, file) {
  const frames = []
  for (const f of all) if (!frames.length || f.t - frames[frames.length - 1].t >= 1 / 30) frames.push(f)
  const lines = ["ffconcat version 1.0"]
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : Math.max(end, f.t + 1 / 30)
    lines.push(`file '${f.file}'`, `duration ${(next - f.t).toFixed(4)}`)
  })
  lines.push(`file '${frames[frames.length - 1].file}'`)
  writeFileSync(file, lines.join("\n"))
  return file
}

// Records the walk; returns the frame list for makeVideo.
export async function recordWalk(browser, { appUrl, demo, start, dir }) {
  const tmp = mkdtempSync(join(dir, ".rec-"))
  const context = await browser.newContext({
    viewport: { width: 540, height: 960 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "en-GB",
    colorScheme: "light",
    geolocation: { latitude: start.lat, longitude: start.lng, accuracy: 5 },
    permissions: ["geolocation"],
  })
  await context.route(NEVER_SEND, (route) => route.fulfill({ status: 204, body: "" }))
  const page = await context.newPage()
  const problems = []
  page.on("pageerror", (e) => problems.push(e.message))
  let frames = []
  let end = 0
  try {
    await page.goto(new URL(demo.url, appUrl).href, { waitUntil: "load", timeout: 90_000 })
    // The live site never goes fully quiet (the street map keeps loading
    // tiles): wait for quiet a short while, then go on.
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
    // The development server's own badge is not part of the app.
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }).catch(() => {})
    const stop = await screencast(page, tmp)
    await page.waitForTimeout(3500) // the route draws and the map settles
    if (!(await clickIfThere(page, page.getByRole("button", { name: /^Start/ }), 4000))) problems.push("no Start button")
    // Step through the instructions so the video shows guidance moving.
    for (let i = 0; i < 4; i++) {
      if (!(await clickIfThere(page, page.getByRole("button", { name: /^Next/i }), 2400))) break
    }
    await page.waitForTimeout(2000)
    ;({ frames, end } = await stop())
  } catch (err) {
    // One page that will not load costs this video, not the week's drafts.
    problems.push(err instanceof Error ? err.message.split("\n")[0] : String(err))
  } finally {
    await context.close()
  }
  if (frames.length < 2) {
    rmSync(tmp, { recursive: true, force: true })
    return { walk: null, problems: [...problems, "nothing was recorded"] }
  }
  return { walk: frameList(frames, end, join(tmp, "frames.txt")), tmp, problems }
}

// Music under a finished video: AI music made for it (with FAL_KEY), or your
// own track, or none. Returns a line on what was used, or why AI music was not.
async function soundFor(video, dir, topic) {
  const d = durationOf(video)
  const ai = await musicFor({ seconds: d, out: join(dir, ".music.mp3"), seed: basename(dir), topic })
  try {
    const used = addSoundtrack(video, { seed: basename(dir), bed: ai.file })
    return ai.why ?? (used ? `sound: ${used}` : "silent (no FAL_KEY and no tracks of your own)")
  } finally {
    rmSync(join(dir, ".music.mp3"), { force: true })
  }
}

// Title card, walk, end card -> video.mp4 (H.264, 30 fps, 1080 x 1920).
export async function makeVideo({ dir, titleCard, walk, endCard, seconds = 2.5, topic }) {
  const out = join(dir, "video.mp4")
  const v = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#0A1626,setsar=1,fps=30,format=yuv420p"
  execFileSync(
    "ffmpeg",
    [
      "-loglevel", "error", "-y",
      "-loop", "1", "-t", String(seconds), "-i", join(dir, titleCard),
      "-f", "concat", "-safe", "0", "-i", walk,
      "-loop", "1", "-t", String(seconds + 0.5), "-i", join(dir, endCard),
      "-filter_complex", `[0:v]${v}[a];[1:v]${v}[b];[2:v]${v}[c];[a][b][c]concat=n=3:v=1:a=0[out]`,
      "-map", "[out]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-movflags", "+faststart",
      out,
    ],
    { stdio: "inherit" },
  )
  const note = await soundFor(out, dir, topic)
  if (note) console.log(`  ${note}`)
  return out
}

// An existing recording (the ChatGPT demo) between a title card and an end
// card, as a 720 x 1280 MP4 with music under it (the recording is silent):
// AI music, your own track, or none (soundFor).
// Instagram and Facebook fetch the file from the site in one piece, which a
// serverless response keeps under about 4.5 MB, so it is compressed until it
// fits.
export async function makeClipVideo({ dir, titleCard, clip, endCard, seconds = 2.5, maxBytes = 4_000_000, topic }) {
  const out = join(dir, "video.mp4")
  const v = "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=#0A1626,setsar=1,fps=30,format=yuv420p"
  for (const crf of [26, 30, 34, 38]) {
    execFileSync(
      "ffmpeg",
      [
        "-loglevel", "error", "-y",
        "-loop", "1", "-t", String(seconds), "-i", join(dir, titleCard),
        "-i", clip,
        "-loop", "1", "-t", String(seconds + 0.5), "-i", join(dir, endCard),
        "-filter_complex", `[0:v]${v}[a];[1:v]${v}[b];[2:v]${v}[c];[a][b][c]concat=n=3:v=1:a=0[out]`,
        "-map", "[out]", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-movflags", "+faststart",
        out,
      ],
      { stdio: "inherit" },
    )
    if (statSync(out).size > maxBytes - AUDIO_BYTES) continue
    const note = await soundFor(out, dir, topic)
    if (note) console.log(`  ${note}`)
    if (statSync(out).size <= maxBytes) return out
  }
  throw new Error(`the video is still over ${Math.round(maxBytes / 1e6)} MB after compressing`)
}
