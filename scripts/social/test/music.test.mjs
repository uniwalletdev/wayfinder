// Checks the soundtracks (scripts/social/lib/music.mjs): each post gets its
// own style and keeps it, the music fills the video and fades out, your own
// tracks join the turn, and a video comes out with sound.
//
// Run: node scripts/social/test/music.test.mjs
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const M = await import("../lib/music.mjs")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

group("styles")
check("six styles", M.STYLES.length === 6)
check("a post keeps its style", M.pickStyle("2026-12-07-demo-x").name === M.pickStyle("2026-12-07-demo-x").name)
const styles = new Set(Array.from({ length: 40 }, (_, i) => M.pickStyle(`2026-12-07-post-${i}`).name))
check("posts get different styles", styles.size >= 4, [...styles].join(", "))

group("the music")
const a = M.compose({ seconds: 6, seed: "x", cues: [{ at: 2, kind: "whoosh" }, { at: 4, kind: "chime" }] })
check("as long as the video", a.L.length === 6 * 44100 && a.R.length === a.L.length)
const peak = a.L.subarray(0, 44100 * 5).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
check("loud enough, never clipping", peak > 0.3 && peak <= 0.81, String(peak))
const tail = a.L.subarray(a.L.length - 200).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
check("fades out at the end", tail < 0.02, String(tail))
const b = M.compose({ seconds: 6, seed: "x" })
check("the same post, the same notes", a.style === b.style)

group("a video with sound")
const dir = mkdtempSync(join(tmpdir(), "music-"))
try {
  const v = join(dir, "video.mp4")
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=180x320:d=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", v])
  const used = M.addSoundtrack(v, { seed: "test", cues: [{ at: 1, kind: "whoosh" }], ownDir: join(dir, "none") })
  const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", v]).toString().trim().split("\n")
  check("video and audio", streams.includes("video") && streams.includes("audio"), streams.join(","))
  check("names what it used", M.STYLES.some((s) => s.name === used), used)

  group("your own tracks")
  const own = join(dir, "music")
  mkdirSync(own)
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", join(own, "my-track.mp3")])
  writeFileSync(join(own, "notes.txt"), "not a track")
  check("found, and only audio", M.ownTracks(own).length === 1)
  let usedOwn = false
  for (let i = 0; i < 40 && !usedOwn; i++) {
    const w = join(dir, `v${i}.mp4`)
    execFileSync("cp", [v, w])
    usedOwn = M.addSoundtrack(w, { seed: `post-${i}`, ownDir: own }) === "my-track.mp3"
  }
  check("used in turn with the styles (looped to the video's length)", usedOwn)
} finally {
  rmSync(dir, { recursive: true, force: true })
}

report()
