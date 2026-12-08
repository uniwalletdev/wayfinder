// Checks the sound under the social videos (scripts/social/lib/music.mjs):
// AI music when there is some, else your own track, else silent, never music
// synthesised here; the AI scene's own sound laid over the music where it
// plays; and the video keeps its length.
//
// Run: node scripts/social/test/music.test.mjs
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const M = await import("../lib/music.mjs")
const { group, check, report } = await import("../../nhs/test/harness.mjs")

const ff = (args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args])
const streams = (f) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", f]).toString().trim().split("\n")
const length = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim())
// The loudest moment between from and to seconds, in dB (-91 is silence).
const peakDb = (f, from, to) => {
  const r = execFileSync("sh", ["-c", `ffmpeg -hide_banner -ss ${from} -t ${to - from} -i "${f}" -af volumedetect -f null - 2>&1`]).toString()
  return Number(r.match(/max_volume: (-?[\d.]+) dB/)?.[1] ?? -91)
}

group("nothing synthesised")
check("no styles or note-by-note music any more", !("STYLES" in M) && !("compose" in M))
check("the same post picks the same track", M.hash("2026-12-07-demo-x") === M.hash("2026-12-07-demo-x"))

const dir = mkdtempSync(join(tmpdir(), "music-"))
try {
  const v = join(dir, "video.mp4")
  ff(["-f", "lavfi", "-i", "color=c=black:s=180x320:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", v])
  const copy = (name) => {
    const w = join(dir, name)
    copyFileSync(v, w)
    return w
  }
  const none = join(dir, "none")

  group("no music at all")
  const silent = copy("silent.mp4")
  check("left silent, not given made-up music", M.addSoundtrack(silent, { seed: "a", ownDir: none }) === null)
  check("no sound track added", !streams(silent).includes("audio"), streams(silent).join(","))

  group("AI music")
  const bed = join(dir, "ai.mp3")
  ff(["-f", "lavfi", "-i", "sine=frequency=330:duration=6", bed])
  const withBed = copy("bed.mp4")
  check("used", M.addSoundtrack(withBed, { seed: "b", bed, ownDir: none }) === "AI music")
  check("video and audio", streams(withBed).includes("video") && streams(withBed).includes("audio"))
  check("keeps the video's length", Math.abs(length(withBed) - 6) < 0.15, String(length(withBed)))
  check("fades out at the end", peakDb(withBed, 5.85, 6) < peakDb(withBed, 1, 3) - 6, `${peakDb(withBed, 5.85, 6)} vs ${peakDb(withBed, 1, 3)}`)

  group("the AI scene's own sound over the music")
  const scene = join(dir, "scene.mp4")
  ff(["-f", "lavfi", "-i", "color=c=gray:s=180x320:d=2", "-f", "lavfi", "-i", "sine=frequency=1000:duration=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", scene])
  const mixed = copy("mixed.mp4")
  M.addSoundtrack(mixed, { seed: "c", bed, scene: { file: scene, at: 0, seconds: 2 }, ownDir: none })
  check("louder while the scene plays", peakDb(mixed, 0.2, 1.2) > peakDb(mixed, 3, 5), `${peakDb(mixed, 0.2, 1.2)} vs ${peakDb(mixed, 3, 5)}`)
  check("the music goes on after it", peakDb(mixed, 3, 5) > -40, String(peakDb(mixed, 3, 5)))
  const sceneOnly = copy("scene-only.mp4")
  check("the scene's sound alone when there is no music", M.addSoundtrack(sceneOnly, { seed: "d", scene: { file: scene, at: 0, seconds: 2 }, ownDir: none }) === "scene sound only")
  check("then quiet", peakDb(sceneOnly, 3, 5) < -60, String(peakDb(sceneOnly, 3, 5)))
  const silentScene = join(dir, "silent-scene.mp4")
  ff(["-f", "lavfi", "-i", "color=c=gray:s=180x320:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", silentScene])
  const noSound = copy("no-sound.mp4")
  check("a scene without sound adds none", M.addSoundtrack(noSound, { seed: "e", scene: { file: silentScene, at: 0, seconds: 2 }, ownDir: none }) === null)

  group("your own tracks")
  const own = join(dir, "music")
  mkdirSync(own)
  ff(["-f", "lavfi", "-i", "sine=frequency=440:duration=2", join(own, "my-track.mp3")])
  writeFileSync(join(own, "notes.txt"), "not a track")
  check("found, and only audio", M.ownTracks(own).length === 1)
  const mine = copy("mine.mp4")
  check("used when there is no AI music", M.addSoundtrack(mine, { seed: "f", ownDir: own }) === "my-track.mp3")
  check("looped to the video's length", Math.abs(length(mine) - 6) < 0.15 && peakDb(mine, 4, 5.5) > -40, `${length(mine)} s, ${peakDb(mine, 4, 5.5)} dB`)
  const both = copy("both.mp4")
  check("AI music comes before your tracks", M.addSoundtrack(both, { seed: "g", bed, ownDir: own }) === "AI music")
} finally {
  rmSync(dir, { recursive: true, force: true })
}

report()
