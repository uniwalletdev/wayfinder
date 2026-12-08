// The sound under each social video, in this order:
//
//   1. AI music made for this video (ai-media.mjs, with FAL_KEY): `bed`
//   2. otherwise one of your own royalty-free tracks in
//      scripts/social/assets/music/ (the post picks which)
//   3. otherwise none: the video goes out silent
//
// A scene with its own sound (the AI opening scene, story.mjs) is laid over
// the music where it plays. No music is written here note by note any more:
// that sounded synthetic.
//
//   addSoundtrack(video, { seed, bed: "music.mp3", scene: { file: "scene.mp4", at: 0, seconds: 5 } })
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, renameSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const MUSIC_DIR = fileURLToPath(new URL("../assets/music/", import.meta.url))

// The same post always picks the same track.
export function hash(s) {
  let h = 2166136261
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}

export function ownTracks(dir = MUSIC_DIR) {
  return existsSync(dir) ? readdirSync(dir).filter((f) => /\.(mp3|m4a|wav|aac)$/i.test(f)).sort().map((f) => join(dir, f)) : []
}

const seconds = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim())
export const hasAudio = (f) =>
  existsSync(f) && execFileSync("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", f]).toString().trim() !== ""

// Puts the sound under a video, in place. Returns what was used ("AI music",
// a track's file name, "scene sound only"), or null when the video stays
// silent.
export function addSoundtrack(video, { seed, bed = null, scene = null, ownDir = MUSIC_DIR, bitrate = "128k" } = {}) {
  const d = seconds(video)
  const own = ownTracks(ownDir)
  const music = bed && existsSync(bed) ? bed : own.length ? own[hash(`${seed}:track`) % own.length] : null
  const withScene = scene && hasAudio(scene.file) ? scene : null
  if (!music && !withScene) return null
  const out = `${video}.with-sound.mp4`
  const fadeOut = (len) => `afade=t=out:st=${Math.max(0, len - 1.8).toFixed(2)}:d=1.8`
  const inputs = ["-i", video]
  const parts = []
  let n = 1
  if (music) {
    inputs.push("-stream_loop", "-1", "-i", music)
    // Quieter while the scene's own sound plays, so its footsteps and doors come through.
    parts.push(`[${n}:a]atrim=0:${d},asetpts=N/SR/TB,afade=t=in:d=0.3,${fadeOut(d)},volume=${withScene ? 0.6 : 0.85}[m]`)
    n++
  }
  if (withScene) {
    inputs.push("-i", withScene.file)
    const ms = Math.round((withScene.at ?? 0) * 1000)
    const len = withScene.seconds
    parts.push(`[${n}:a]atrim=0:${len},asetpts=N/SR/TB,afade=t=out:st=${Math.max(0, len - 0.6).toFixed(2)}:d=0.6,adelay=${ms}|${ms},apad,atrim=0:${d}[s]`)
  }
  const mix = music && withScene ? "[m][s]amix=inputs=2:normalize=0:duration=first[a]" : music ? "[m]anull[a]" : "[s]anull[a]"
  try {
    execFileSync(
      "ffmpeg",
      ["-loglevel", "error", "-y", ...inputs, "-filter_complex", [...parts, mix].join(";"), "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", bitrate, "-t", String(d), "-movflags", "+faststart", out],
      { stdio: "inherit" },
    )
    renameSync(out, video)
  } finally {
    if (existsSync(out)) unlinkSync(out)
  }
  return music === bed && bed ? "AI music" : music ? music.split("/").pop() : "scene sound only"
}
