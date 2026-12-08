// A soundtrack for each social video: music written here, note by note, so
// there is no licence to worry about and no platform mutes it, in a style
// that changes from post to post (the post's id picks it), with sounds on the
// cuts: a whoosh into each scene and a chime when the walk arrives.
//
// Your own tracks can join the turn: put royalty-free .mp3/.m4a/.wav files
// (with a licence that allows social use, e.g. the YouTube Audio Library) in
// scripts/social/assets/music/, and they are used alongside the styles here.
//
//   addSoundtrack(video, { seed, cues: [{ at: 2.5, kind: "whoosh" }, …] })
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const RATE = 44100
const MUSIC_DIR = fileURLToPath(new URL("../assets/music/", import.meta.url))

// ---- small deterministic random, so a post always gets the same music ------

export function hash(s) {
  let h = 2166136261
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
function rng(seed) {
  let a = seed >>> 0 || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const freq = (midi) => 440 * 2 ** ((midi - 69) / 12)

// ---- a stereo buffer and the instruments that write into it -----------------

class Mix {
  constructor(seconds) {
    this.n = Math.ceil(seconds * RATE)
    this.L = new Float32Array(this.n)
    this.R = new Float32Array(this.n)
    this.sendL = new Float32Array(this.n)
    this.sendR = new Float32Array(this.n)
  }
  add(t0, samples, { gain = 1, pan = 0, send = 0 } = {}) {
    const start = Math.floor(t0 * RATE)
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4)
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4)
    for (let i = 0; i < samples.length; i++) {
      const j = start + i
      if (j < 0) continue
      if (j >= this.n) break
      const v = samples[i]
      this.L[j] += v * gl
      this.R[j] += v * gr
      if (send) {
        this.sendL[j] += v * gl * send
        this.sendR[j] += v * gr * send
      }
    }
  }
}

const env = (i, n, attack, release) => {
  const a = Math.floor(attack * RATE)
  const r = Math.floor(release * RATE)
  if (i < a) return i / a
  if (i > n - r) return Math.max(0, (n - i) / r)
  return 1
}

function kick() {
  const n = Math.floor(0.35 * RATE)
  const out = new Float32Array(n)
  let ph = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const f = 45 + 110 * Math.exp(-t * 28)
    ph += (2 * Math.PI * f) / RATE
    out[i] = Math.sin(ph) * Math.exp(-t * 9) + (i < 60 ? (Math.random() * 2 - 1) * 0.3 : 0)
  }
  return out
}
function snare(r, clap = false) {
  const n = Math.floor(0.22 * RATE)
  const out = new Float32Array(n)
  let prev = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const noise = r() * 2 - 1
    const hp = noise - prev
    prev = noise
    const tone = clap ? 0 : Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 30) * 0.5
    const burst = clap ? (t < 0.03 ? Math.exp(-((t % 0.01) * 300)) : Math.exp(-(t - 0.03) * 22)) : Math.exp(-t * 20)
    out[i] = (hp * 0.7 * burst + tone) * 0.8
  }
  return out
}
function hat(r, open = false) {
  const n = Math.floor((open ? 0.18 : 0.05) * RATE)
  const out = new Float32Array(n)
  let p1 = 0
  let p2 = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const x = r() * 2 - 1
    const hp = x - 2 * p1 + p2
    p2 = p1
    p1 = x
    out[i] = hp * 0.25 * Math.exp(-t * (open ? 14 : 70))
  }
  return out
}
// A plucked string (Karplus-Strong): guitar, harp, koto, depending on damping.
function pluck(midi, dur, r, { damp = 0.996, bright = 0.5 } = {}) {
  const n = Math.floor(dur * RATE)
  const period = Math.max(2, Math.round(RATE / freq(midi)))
  const buf = new Float32Array(period)
  for (let i = 0; i < period; i++) buf[i] = r() * 2 - 1
  const out = new Float32Array(n)
  let idx = 0
  for (let i = 0; i < n; i++) {
    const a = buf[idx]
    const b = buf[(idx + 1) % period]
    buf[idx] = damp * (bright * a + (1 - bright) * b)
    out[i] = a * env(i, n, 0.002, 0.05)
    idx = (idx + 1) % period
  }
  return out
}
// Mallets: a sine with a hollow partial and a fast decay (marimba, bell).
function mallet(midi, dur, { partial = 4, decay = 6 } = {}) {
  const n = Math.floor(dur * RATE)
  const out = new Float32Array(n)
  const f = freq(midi)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    out[i] = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * partial * t) * Math.exp(-t * 18)) * Math.exp(-t * decay) * env(i, n, 0.002, 0.03)
  }
  return out
}
// Electric-piano-ish: two sines, the upper one fading faster.
function keys(midi, dur) {
  const n = Math.floor(dur * RATE)
  const out = new Float32Array(n)
  const f = freq(midi)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const tremolo = 1 + 0.08 * Math.sin(2 * Math.PI * 4.5 * t)
    out[i] = (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 4)) * Math.exp(-t * 1.6) * tremolo * env(i, n, 0.005, 0.12)
  }
  return out
}
// Saws through a low-pass: a warm pad or a round bass.
function saw(midi, dur, { cutoff = 900, detune = 0, attack = 0.01, release = 0.1, voices = 1, sweep = 0 } = {}) {
  const n = Math.floor(dur * RATE)
  const out = new Float32Array(n)
  const phases = Array.from({ length: voices }, (_, v) => v / voices)
  let y = 0
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let v = 0; v < voices; v++) {
      const f = freq(midi) * (1 + (v - (voices - 1) / 2) * detune)
      phases[v] = (phases[v] + f / RATE) % 1
      s += phases[v] * 2 - 1
    }
    s /= voices
    const c = cutoff * (1 + sweep * Math.sin((Math.PI * i) / n))
    const k = 1 - Math.exp((-2 * Math.PI * c) / RATE)
    y += k * (s - y)
    out[i] = y * env(i, n, attack, release)
  }
  return out
}
function whoosh(r, dur = 0.5) {
  const n = Math.floor(dur * RATE)
  const out = new Float32Array(n)
  let y = 0
  for (let i = 0; i < n; i++) {
    const u = i / n
    const c = 300 + 5000 * Math.sin(Math.PI * u)
    const k = 1 - Math.exp((-2 * Math.PI * c) / RATE)
    y += k * (r() * 2 - 1 - y)
    out[i] = y * Math.sin(Math.PI * u) ** 2 * 0.6
  }
  return out
}

// ---- reverb (Schroeder: four combs into two all-passes) ---------------------

function reverb(input, size = 1) {
  const n = input.length
  const out = new Float32Array(n)
  for (const [d, g] of [[1557, 0.84], [1617, 0.83], [1491, 0.82], [1422, 0.81]]) {
    const len = Math.floor(d * size)
    const line = new Float32Array(len)
    let idx = 0
    for (let i = 0; i < n; i++) {
      const y = line[idx]
      line[idx] = input[i] + y * g
      out[i] += y * 0.25
      idx = (idx + 1) % len
    }
  }
  for (const [d, g] of [[225, 0.5], [556, 0.5]]) {
    const line = new Float32Array(d)
    let idx = 0
    for (let i = 0; i < n; i++) {
      const b = line[idx]
      const x = out[i]
      line[idx] = x + b * g
      out[i] = b - x * g
      idx = (idx + 1) % d
    }
  }
  return out
}

// ---- styles -------------------------------------------------------------------

// Chords by scale degree in a major key: I ii iii IV V vi.
const DEGREE = { 1: [0, 4, 7], 2: [2, 5, 9], 3: [4, 7, 11], 4: [5, 9, 12], 5: [7, 11, 14], 6: [9, 12, 16] }
const PROGRESSIONS = [
  [1, 5, 6, 4],
  [6, 4, 1, 5],
  [1, 6, 4, 5],
  [4, 1, 5, 6],
  [2, 5, 1, 6],
]

export const STYLES = [
  { name: "Upbeat pop", bpm: 122, drums: "four", bass: "eighths", lead: "pluck", pad: true },
  { name: "Lo-fi", bpm: 84, drums: "lofi", bass: "roots", lead: "keys", pad: true, vinyl: true },
  { name: "Marimba bounce", bpm: 108, drums: "light", bass: "bounce", lead: "marimba", pad: false },
  { name: "Calm keys", bpm: 72, drums: "none", bass: "roots", lead: "keys", pad: true },
  { name: "Funky", bpm: 104, drums: "funk", bass: "funk", lead: "pluck", pad: false },
  { name: "Bright bells", bpm: 116, drums: "four", bass: "roots", lead: "bells", pad: true },
]

export function pickStyle(seed) {
  return STYLES[hash(seed) % STYLES.length]
}

export function compose({ seconds, seed, cues = [] }) {
  const r = rng(hash(seed))
  const style = pickStyle(seed)
  const key = 48 + Math.floor(r() * 7) // C3 to F#3
  const prog = PROGRESSIONS[Math.floor(r() * PROGRESSIONS.length)]
  const beat = 60 / style.bpm
  const bar = beat * 4
  const mix = new Mix(seconds + 2)
  const K = kick()
  const bars = Math.ceil(seconds / bar) + 1

  for (let b = 0; b < bars; b++) {
    const t0 = b * bar
    const chord = DEGREE[prog[b % prog.length]].map((s) => key + 12 + s)
    const root = key - 12 + DEGREE[prog[b % prog.length]][0]
    // The first bar builds up: a lighter beat.
    const intro = b === 0

    // Drums.
    for (let s = 0; s < 16; s++) {
      const t = t0 + (s * beat) / 4
      const swing = style.drums === "lofi" && s % 2 ? beat * 0.08 : 0
      if (style.drums === "four" && s % 4 === 0) mix.add(t, K, { gain: 0.9 })
      if (style.drums === "four" && s % 4 === 2) mix.add(t, hat(r, s % 8 === 6), { gain: 0.6, pan: 0.3 })
      if (style.drums === "four" && !intro && (s === 4 || s === 12)) mix.add(t, snare(r, true), { gain: 0.5, send: 0.2 })
      if (style.drums === "lofi") {
        if (s === 0 || s === 10) mix.add(t, K, { gain: 0.7 })
        if (!intro && (s === 4 || s === 12)) mix.add(t + swing, snare(r), { gain: 0.35, send: 0.3 })
        if (s % 2 === 0) mix.add(t + swing, hat(r), { gain: 0.35, pan: -0.2 })
      }
      if (style.drums === "light" && (s === 0 || s === 8)) mix.add(t, K, { gain: 0.6 })
      if (style.drums === "light" && s % 4 === 2) mix.add(t, hat(r), { gain: 0.45, pan: 0.4 })
      if (style.drums === "funk") {
        if ([0, 3, 6, 10].includes(s)) mix.add(t, K, { gain: 0.8 })
        if (!intro && (s === 4 || s === 12)) mix.add(t, snare(r), { gain: 0.45, send: 0.15 })
        if (s % 2 === 0) mix.add(t, hat(r, s === 14), { gain: 0.4, pan: 0.25 })
      }
    }

    // Bass.
    const bassNote = (t, m, d) => mix.add(t, saw(m, d, { cutoff: 380, release: 0.06 }), { gain: 0.55 })
    if (style.bass === "eighths") for (let e = 0; e < 8; e++) bassNote(t0 + (e * beat) / 2, root, beat / 2 - 0.02)
    if (style.bass === "roots") bassNote(t0, root, bar - 0.05)
    if (style.bass === "bounce") for (const [o, m] of [[0, 0], [1.5, 7], [2, 12], [3, 7]]) bassNote(t0 + o * beat, root + m, beat * 0.45)
    if (style.bass === "funk") for (const [o, m] of [[0, 0], [0.75, 0], [1.5, 12], [2.5, 10], [3, 7], [3.5, 5]]) bassNote(t0 + o * beat, root + m, beat * 0.3)

    // Pad under it all.
    if (style.pad) for (const m of chord) mix.add(t0, saw(m, bar + 0.1, { cutoff: 700, detune: 0.006, voices: 3, attack: 0.25, release: 0.4, sweep: 0.5 }), { gain: 0.09, send: 0.5 })

    // The melody instrument: arpeggios of the chord.
    const arp = [...chord, chord[0] + 12, chord[1] + 12]
    const steps = style.lead === "keys" ? 4 : 8
    for (let s = 0; s < steps; s++) {
      if (intro && s % 2) continue
      const t = t0 + (s * bar) / steps
      const pattern = [0, 2, 1, 3, 2, 4, 3, 1]
      const m = arp[pattern[s % pattern.length] % arp.length]
      const d = bar / steps
      const pan = s % 2 ? 0.35 : -0.35
      if (style.lead === "pluck") mix.add(t, pluck(m + 12, d * 1.6, r, { damp: 0.995, bright: 0.55 }), { gain: 0.35, pan, send: 0.25 })
      if (style.lead === "marimba") mix.add(t, mallet(m + 12, d * 1.2, { partial: 4, decay: 7 }), { gain: 0.3, pan, send: 0.2 })
      if (style.lead === "bells") mix.add(t, mallet(m + 24, d * 2.2, { partial: 2.76, decay: 3 }), { gain: 0.16, pan, send: 0.4 })
      if (style.lead === "keys" && s % 2 === 0) for (const c of chord) mix.add(t, keys(c, d * 1.8), { gain: 0.12, pan: pan * 0.5, send: 0.35 })
    }
  }

  // Sounds on the cuts.
  for (const c of cues) {
    if (c.kind === "whoosh") mix.add(c.at - 0.3, whoosh(r, 0.55), { gain: 0.5, send: 0.3 })
    if (c.kind === "chime")
      [0, 4, 7, 12].forEach((s, i) => mix.add(c.at + i * 0.07, mallet(key + 36 + s, 1.2, { partial: 2.76, decay: 4 }), { gain: 0.2, pan: -0.3 + i * 0.2, send: 0.5 }))
    if (c.kind === "pop") mix.add(c.at, mallet(key + 31, 0.3, { partial: 2, decay: 18 }), { gain: 0.3 })
  }

  // Room, a little warmth, and the ends faded.
  const wetL = reverb(mix.sendL, style.drums === "lofi" ? 1.25 : 1)
  const wetR = reverb(mix.sendR, style.drums === "lofi" ? 1.3 : 1.05)
  const n = Math.ceil(seconds * RATE)
  const L = new Float32Array(n)
  const R = new Float32Array(n)
  let peak = 0
  for (let i = 0; i < n; i++) {
    let l = mix.L[i] + wetL[i] * 0.5
    let rr = mix.R[i] + wetR[i] * 0.5
    if (style.vinyl) {
      const crackle = r() < 0.0004 ? (r() - 0.5) * 0.3 : 0
      l += crackle + (r() - 0.5) * 0.006
      rr += crackle + (r() - 0.5) * 0.006
    }
    L[i] = Math.tanh(l * 1.1)
    R[i] = Math.tanh(rr * 1.1)
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
  }
  const norm = peak > 0 ? 0.8 / peak : 1
  const fadeIn = 0.15 * RATE
  const fadeOut = 1.8 * RATE
  for (let i = 0; i < n; i++) {
    const f = Math.min(1, i / fadeIn, (n - i) / fadeOut)
    L[i] *= norm * f
    R[i] *= norm * f
  }
  return { L, R, style: style.name }
}

function wav(path, L, R) {
  const n = L.length
  const buf = Buffer.alloc(44 + n * 4)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + n * 4, 4)
  buf.write("WAVEfmt ", 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 4, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4)
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4)
  }
  writeFileSync(path, buf)
}

// Your own tracks, if any, in turn with the styles written here.
export function ownTracks(dir = MUSIC_DIR) {
  return existsSync(dir) ? readdirSync(dir).filter((f) => /\.(mp3|m4a|wav|aac)$/i.test(f)).sort().map((f) => join(dir, f)) : []
}

const seconds = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim())

// Puts music (and the cue sounds) under a video, in place. Returns the name of
// what was used.
export function addSoundtrack(video, { seed, cues = [], ownDir = MUSIC_DIR, bitrate = "128k" } = {}) {
  const d = seconds(video)
  const tmp = `${video}.music.wav`
  const out = `${video}.with-sound.mp4`
  const own = ownTracks(ownDir)
  const choice = hash(`${seed}:track`) % (STYLES.length + own.length)
  let used
  try {
    if (choice >= STYLES.length) {
      // One of yours, with the cue sounds over it.
      const track = own[choice - STYLES.length]
      const cueOnly = cuesOnly(d, seed, cues)
      wav(tmp, cueOnly.L, cueOnly.R)
      execFileSync(
        "ffmpeg",
        [
          "-loglevel", "error", "-y",
          "-i", video, "-stream_loop", "-1", "-i", track, "-i", tmp,
          "-filter_complex", `[1:a]atrim=0:${d},afade=t=in:d=0.2,afade=t=out:st=${Math.max(0, d - 1.8)}:d=1.8,volume=0.8[m];[m][2:a]amix=inputs=2:normalize=0[a]`,
          "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", bitrate, "-shortest", "-movflags", "+faststart", out,
        ],
        { stdio: "inherit" },
      )
      used = track.split("/").pop()
    } else {
      const { L, R, style } = compose({ seconds: d, seed, cues })
      wav(tmp, L, R)
      execFileSync(
        "ffmpeg",
        ["-loglevel", "error", "-y", "-i", video, "-i", tmp, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", bitrate, "-shortest", "-movflags", "+faststart", out],
        { stdio: "inherit" },
      )
      used = style
    }
    renameSync(out, video)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
    if (existsSync(out)) unlinkSync(out)
  }
  return used
}

// Only the whooshes and chimes, for laying over a track of your own.
function cuesOnly(d, seed, cues) {
  const r = rng(hash(seed))
  const mix = new Mix(d + 2)
  for (const c of cues) {
    if (c.kind === "whoosh") mix.add(c.at - 0.3, whoosh(r, 0.55), { gain: 0.45 })
    if (c.kind === "chime") [0, 4, 7, 12].forEach((s, i) => mix.add(c.at + i * 0.07, mallet(84 + s, 1.2, { partial: 2.76, decay: 4 }), { gain: 0.18 }))
    if (c.kind === "pop") mix.add(c.at, mallet(79, 0.3, { partial: 2, decay: 18 }), { gain: 0.25 })
  }
  const n = Math.ceil(d * RATE)
  return { L: mix.L.subarray(0, n), R: mix.R.subarray(0, n) }
}
