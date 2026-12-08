// AI video and music for the social videos, when FAL_KEY is set (fal.mjs):
//
//   the opening scene   Seedance 2.5 (ByteDance): a short real-looking shot of
//                       the day's moment, with its own sound (ambience,
//                       footsteps), under the day's headline (story.mjs)
//   the music           ElevenLabs Music: an instrumental track the length of
//                       the whole video (music.mjs lays it under everything)
//
// ChatGPT (OPENAI_API_KEY) writes the directions for both from the post's
// topic; without it a written set is used. Each post still waits for a person
// to approve it in the back office. Without FAL_KEY none of this runs.
//
// Repository variables change the models without a code change:
//   SOCIAL_VIDEO_MODEL       default bytedance/seedance-2.5/us/text-to-video
//   SOCIAL_VIDEO_RESOLUTION  480p, 720p (default) or 1080p
//   SOCIAL_MUSIC_MODEL       default elevenlabs/music/v2.5 (or fal-ai/lyria3)
import { download, falKey, falRun } from "./fal.mjs"
import { hash } from "./music.mjs"
import { OPENAI_MODEL } from "./news.mjs"

export const VIDEO_MODEL = "bytedance/seedance-2.5/us/text-to-video"
export const MUSIC_MODEL = "elevenlabs/music/v2.5"
const RESOLUTIONS = ["480p", "720p", "1080p"]

export function aiMedia(env = process.env) {
  const key = falKey(env)
  if (!key) return null
  return {
    key,
    videoModel: env.SOCIAL_VIDEO_MODEL?.trim() || VIDEO_MODEL,
    musicModel: env.SOCIAL_MUSIC_MODEL?.trim() || MUSIC_MODEL,
    resolution: RESOLUTIONS.includes(env.SOCIAL_VIDEO_RESOLUTION?.trim()) ? env.SOCIAL_VIDEO_RESOLUTION.trim() : "720p",
    openai: env.OPENAI_API_KEY?.trim() ? { key: env.OPENAI_API_KEY.trim(), model: env.OPENAI_MODEL?.trim() || OPENAI_MODEL } : null,
  }
}

// ---- the directions ------------------------------------------------------------

const SYSTEM = `You direct the opening shot and the music of a short vertical social video for Findway, a free app that gives step-by-step directions inside hospitals, from the entrance to a ward, clinic or department.

scene: the prompt for a video model that makes one continuous, real-looking shot, vertical 9:16, of the length given. An everyday moment that fits the day's topic and leads naturally to finding your way inside a large hospital: for example someone arriving at a big modern hospital entrance and checking their phone, or walking calmly along a bright corridor. Filmed like a calm lifestyle advert: natural light, gentle camera movement, a warm and reassuring mood. Say the camera movement, the person, the setting, the light and the sound.
Rules for the scene, which cannot bend:
- No readable words anywhere: no signs, screens, posters, logos, brand names or uniforms with badges. Never name or show a real hospital, health service or place.
- No medical treatment, patients in beds, injuries, blood, needles, illness or distress. No children on their own.
- Nobody speaks or talks to the camera.
- Sound: only the natural sound of the place (footsteps, doors, a quiet busy hall). No music and no speech.
- Under 90 words.

music: the prompt for a music model, an instrumental track of the length given that sits under the whole video. Warm, calm and hopeful, modern and clean; pick instruments and a tempo that suit the topic. It starts softly, lifts a little, and ends on a gentle resolved note. No vocals. Never name an artist or a song. Under 60 words.`

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: { scene: { type: "string" }, music: { type: "string" } },
  required: ["scene", "music"],
}

// Used without ChatGPT, or when its answer does not pass: chosen by the post.
const SCENES = [
  "Slow push-in at the glass entrance of a large modern hospital on a bright morning. A woman in her thirties walks in, pauses, glances at her phone, then looks up with quiet relief and walks on. Soft natural light, shallow depth of field. Sound: footsteps on stone, automatic doors sliding, a calm busy hall. No music, no speech.",
  "A gentle tracking shot beside a man in his sixties walking along a wide, bright hospital corridor with large windows, holding his phone at his side and following the way with confidence. Warm daylight, clean modern interior. Sound: footsteps, a distant quiet hum of people. No music, no speech.",
  "Handheld but steady shot from behind a young woman stepping off a bus outside a large hospital in light rain, opening her umbrella and checking her phone before heading to the entrance. Soft overcast light. Sound: rain on the umbrella, the bus pulling away, footsteps. No music, no speech.",
  "Slow dolly across a calm, spacious hospital atrium with plants and daylight from a glass roof; a father and his teenage son walk through together, the son pointing the way ahead. Sound: footsteps, a soft echo, quiet voices far away. No music, no speech.",
]
const MUSIC = [
  "Warm, hopeful instrumental: soft felt piano over gentle synth pads and a light pulse, around 90 BPM. Starts softly, lifts a little in the middle, ends on a calm resolved chord. No vocals.",
  "Calm modern instrumental with plucked acoustic guitar, airy strings and soft brushed percussion, about 95 BPM, reassuring and bright. Builds gently and resolves at the end. No vocals.",
  "Light, uplifting electronic instrumental: mellow electric piano, warm bass and a soft steady beat, around 100 BPM, clean and friendly. Ends on a gentle resolved note. No vocals.",
  "Gentle cinematic instrumental with soft strings, a simple piano melody and a slow swell, about 80 BPM, calm and hopeful, ending softly. No vocals.",
]

const fits = (s, max) => typeof s === "string" && s.trim().length > 20 && s.trim().length <= max
// A scene that slips a readable word, a name or speech in is not used.
const RISKY = /\b(NHS|logo|brand|sign(s|age)? (says|reading|reads)|text (says|reading)|named|dialogue|speaks|says|talks to (the )?camera|blood|needle|injur|patient in (a )?bed|surgery|ambulance crew)\b/i

export function writtenDirections(seed) {
  const h = hash(String(seed))
  return { scene: SCENES[h % SCENES.length], music: MUSIC[(h >>> 8) % MUSIC.length], by: "written" }
}

// { scene, music, by: "chatgpt" | "written", note? } for this post.
export async function directions({ headline, sub, place, sceneSeconds, videoSeconds, seed }, { openai, fetchImpl = fetch } = {}) {
  const fallback = writtenDirections(seed)
  if (!openai) return fallback
  const user = [
    `Today's topic: ${headline ?? "Finding your way to an appointment"}`,
    sub ? `More: ${sub}` : null,
    place ? `The video then shows Findway's directions to: ${place}` : null,
    `scene: ${sceneSeconds} seconds. music: ${Math.round(videoSeconds)} seconds.`,
  ]
    .filter(Boolean)
    .join("\n")
  try {
    const r = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${openai.key}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: openai.model,
        max_completion_tokens: 3000,
        response_format: { type: "json_schema", json_schema: { name: "video_directions", strict: true, schema: SCHEMA } },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: user },
        ],
      }),
    })
    const body = await r.json().catch(() => ({}))
    if (!r.ok) return { ...fallback, note: `ChatGPT: ${body?.error?.message ?? `HTTP ${r.status}`}` }
    const message = body?.choices?.[0]?.message
    if (message?.refusal) return { ...fallback, note: "ChatGPT declined" }
    const out = JSON.parse(message?.content ?? "{}")
    const scene = fits(out.scene, 900) && !RISKY.test(out.scene) ? out.scene.trim() : null
    const music = fits(out.music, 600) ? out.music.trim() : null
    return {
      scene: scene ?? fallback.scene,
      music: music ?? fallback.music,
      by: scene && music ? "chatgpt" : "written",
      ...(scene && music ? {} : { note: "ChatGPT's directions did not pass the rules; the written ones were used" }),
    }
  } catch (err) {
    return { ...fallback, note: `ChatGPT: ${err instanceof Error ? err.message.split("\n")[0] : "failed"}` }
  }
}

// ---- making them -----------------------------------------------------------------

// The opening scene, with its own sound -> out (MP4).
export async function makeScene({ prompt, seconds, out }, ai, { fetchImpl = fetch, ...opts } = {}) {
  const input = { prompt, aspect_ratio: "9:16", duration: String(Math.max(4, Math.min(30, Math.round(seconds)))), resolution: ai.resolution, generate_audio: true }
  const r = await falRun(ai.videoModel, input, { key: ai.key, fetchImpl, ...opts })
  return download(r?.video?.url, out, { fetchImpl })
}

// The music, the length of the video -> out (MP3).
export async function makeMusic({ prompt, seconds, out }, ai, { fetchImpl = fetch, ...opts } = {}) {
  const input = /^(fal-ai\/)?elevenlabs\/music/.test(ai.musicModel)
    ? { prompt, music_length_ms: Math.max(3000, Math.round(seconds * 1000)), force_instrumental: true }
    : { prompt }
  const r = await falRun(ai.musicModel, input, { key: ai.key, fetchImpl, ...opts })
  return download(r?.audio?.url, out, { fetchImpl })
}

// Music for a video of `seconds`, or null (with why) when it could not be made.
export async function musicFor({ seconds, out, seed, topic }, ai = aiMedia(), opts = {}) {
  if (!ai) return { file: null, why: null }
  const d = await directions({ headline: topic, sceneSeconds: 0, videoSeconds: seconds, seed }, { openai: ai.openai, fetchImpl: opts.fetchImpl })
  try {
    return { file: await makeMusic({ prompt: d.music, seconds, out }, ai, opts), why: null, by: d.by }
  } catch (err) {
    return { file: null, why: `AI music: ${err instanceof Error ? err.message : "failed"}` }
  }
}
