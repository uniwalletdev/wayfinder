import Anthropic from "@anthropic-ai/sdk"
import { WaypointType } from "./types"
import { ALL_WAYPOINT_TYPES } from "./waypoint-meta"

// Reads a floor plan or a photo of a hospital's wall map with Claude's vision
// model, or ChatGPT's when only OPENAI_API_KEY is set. Server only.
// readPlanImage, for the upload in the app (src/app/api/parse-plan): the
// labelled rooms and the corridors, in coordinates normalised to the image,
// and for a trust's "site map sheet" its directory table too. readMapPhoto,
// for the back office reading a visitor's photo (Map photos,
// src/lib/photo-map-reading.ts): only what that uses (the names, where each
// is, the directory's names and "You are here"), so the AI writes less.

export interface DetectedRoom {
  name: string
  type: WaypointType
  x: number
  y: number
}

export interface DetectedCorridor {
  points: { x: number; y: number }[]
}

export interface DetectedZone {
  name: string
  color: string
}

export interface DetectedDirectoryEntry {
  name: string
  type: WaypointType
  floor: number
  zone: string
  section: string
}

export interface DetectedSheet {
  isSheet: boolean
  mapRegion: { x0: number; y0: number; x1: number; y1: number }
  zones: DetectedZone[]
  directory: DetectedDirectoryEntry[]
}

const MAX_ROOMS = 60
const MAX_CORRIDORS = 20
const MAX_DIRECTORY = 200
const MAX_ZONES = 10

export function parseDataUrl(dataUrl: string): { mediaType: string; base64: string } | null {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl)
  if (!match) return null
  return { mediaType: match[1], base64: match[2] }
}

const clamp01 = (n: unknown): number => (typeof n === "number" && isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

type ReaderError = { ok: false; error: "not_configured" | "api_error" | "unknown"; message?: string }

export type PlanReading = { ok: true; rooms: DetectedRoom[]; corridors: { x: number; y: number }[][]; sheet: DetectedSheet | null } | ReaderError

// youAreHere: where a wall map marks "You are here" (0..1), if it does.
export type PhotoMapRead = { ok: true; rooms: DetectedRoom[]; directory: string[]; youAreHere: { x: number; y: number } | null } | ReaderError

export function isPlanReaderConfigured(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim())
}

const ROOMS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string" },
      type: { type: "string", enum: ALL_WAYPOINT_TYPES },
      x: { type: "number" },
      y: { type: "number" },
    },
    required: ["name", "type", "x", "y"],
  },
}

const COORDINATES_PROMPT =
  "All coordinates you output are normalised to the FULL image: (0,0) is the top-left corner and (1,1) the " +
  "bottom-right (x increases rightward, y increases downward).\n\n"

// What a room is, and where a directory table's rows go instead (`directoryField`).
const roomsPrompt = (directoryField: string) =>
  "1) rooms: identify every distinct, clearly labelled room or space drawn ON THE MAP ARTWORK itself — e.g. a " +
  "named ward, department, lift, staircase, toilets, pharmacy, café/restaurant, reception, or an entrance/exit — " +
  "and classify each into the closest type. Only include a room if you can actually read its name or an " +
  "unambiguous label/icon on the drawing; do not guess or invent names, and do not include walls, furniture or " +
  "generic corridors as rooms. Give each room the normalised position of its label or centre. When one box or " +
  "building lists several departments on separate lines (e.g. 'Anti-Coag' / 'Bereavement Office' / 'Stoma Care'), " +
  "give each as its own room at that box's position, never run together into one name. Do NOT include " +
  `entries that appear only in a directory/index table — those go in ${directoryField} instead.\n\n`

// imageDataUrl: a data:image/...;base64 URL. venueName and floor go into the
// instructions (the floor a plan without its own label is on).
export async function readPlanImage(imageDataUrl: string, venueName: string, floor: number): Promise<PlanReading> {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      rooms: ROOMS_SCHEMA,
      corridors: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            points: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: { x: { type: "number" }, y: { type: "number" } },
                required: ["x", "y"],
              },
            },
          },
          required: ["points"],
        },
      },
      sheet: {
        type: "object",
        additionalProperties: false,
        properties: {
          isSheet: { type: "boolean" },
          mapRegion: {
            type: "object",
            additionalProperties: false,
            properties: {
              x0: { type: "number" },
              y0: { type: "number" },
              x1: { type: "number" },
              y1: { type: "number" },
            },
            required: ["x0", "y0", "x1", "y1"],
          },
          zones: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                name: { type: "string" },
                color: { type: "string" },
              },
              required: ["name", "color"],
            },
          },
          directory: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                name: { type: "string" },
                type: { type: "string", enum: ALL_WAYPOINT_TYPES },
                floor: { type: "integer" },
                zone: { type: "string" },
                section: { type: "string" },
              },
              required: ["name", "type", "floor", "zone", "section"],
            },
          },
        },
        required: ["isSheet", "mapRegion", "zones", "directory"],
      },
    },
    required: ["rooms", "corridors", "sheet"],
  }

  const prompt =
    `This is an uploaded floor plan / map sheet for ${venueName} (default floor if unstated: ${floor}). ` +
    COORDINATES_PROMPT +
    roomsPrompt("sheet.directory") +
    "2) corridors: trace the walkable corridor/hallway centreline(s) actually drawn on the plan as one or more " +
    "polylines connecting the rooms — each an ordered list of normalised {x,y} points running along the middle of " +
    "a hallway. Skip if no corridors are clearly drawn.\n\n" +
    "3) sheet: many hospital/campus map sheets pair the map artwork with a directory table (often titled " +
    "'Outpatients', 'Wards', 'Services' with Floor and Zone columns, where each row has a colour swatch matching a " +
    "colour-coded zone on the map). If this image is such a sheet, set sheet.isSheet=true and fill in:\n" +
    "- sheet.mapRegion: the bounding box of the MAP ARTWORK ONLY (normalised x0,y0,x1,y1), excluding the page " +
    "title, directory tables and any footer — but including the map's own key/legend if it sits inside the " +
    "artwork area.\n" +
    "- sheet.zones: each colour zone used on the map, as a simple colour name (e.g. 'Red', 'Green', 'Purple') and " +
    "its approximate hex colour as seen in the map's building fills (e.g. '#ec1e26').\n" +
    "- sheet.directory: EVERY row of every directory/index table, with its exact name as printed, the closest " +
    "waypoint type, its floor as an integer (Ground/G = 0, First/1 = 1, Basement = -1, and so on), its zone " +
    "colour name matching sheet.zones (or '' if the row has no zone swatch), and the section heading it appears " +
    "under (e.g. 'Outpatients', 'Wards', 'Services'). Read carefully — do not skip rows, do not invent rows.\n" +
    "If the image is NOT such a sheet (a plain floor plan, a photo, a drawing without a directory table), set " +
    "sheet.isSheet=false, sheet.mapRegion to the full image (0,0,1,1) and leave sheet.zones and sheet.directory " +
    "empty."

  const asked = await ask(imageDataUrl, prompt, schema)
  if (!asked.ok) return asked
  const data = asked.data as { rooms?: DetectedRoom[]; corridors?: DetectedCorridor[]; sheet?: DetectedSheet } | null
  if (!data) return { ok: true, rooms: [], corridors: [], sheet: null }
  try {
    const rooms = parseRooms(data.rooms)

    const corridors = (Array.isArray(data.corridors) ? data.corridors : [])
      .slice(0, MAX_CORRIDORS)
      .map((c) =>
        Array.isArray(c.points)
          ? c.points
              .filter((p) => typeof p?.x === "number" && typeof p?.y === "number")
              .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
          : []
      )
      .filter((points) => points.length >= 2)

    // The sheet block only survives when it's coherent: flagged as a sheet,
    // with a sane map region and at least one directory row to place.
    let sheet: DetectedSheet | null = null
    const rawSheet = data.sheet
    if (rawSheet && rawSheet.isSheet && rawSheet.mapRegion && Array.isArray(rawSheet.directory) && rawSheet.directory.length > 0) {
      const x0 = clamp01(rawSheet.mapRegion.x0)
      const y0 = clamp01(rawSheet.mapRegion.y0)
      const x1 = clamp01(rawSheet.mapRegion.x1)
      const y1 = clamp01(rawSheet.mapRegion.y1)
      if (x1 - x0 > 0.1 && y1 - y0 > 0.1) {
        const zones = (Array.isArray(rawSheet.zones) ? rawSheet.zones : [])
          .filter((z) => typeof z.name === "string" && z.name.trim() && HEX_COLOR.test(z.color ?? ""))
          .slice(0, MAX_ZONES)
          .map((z) => ({ name: z.name.trim(), color: z.color.toLowerCase() }))
        const zoneNames = new Set(zones.map((z) => z.name))
        const directory = rawSheet.directory
          .filter((d) => typeof d.name === "string" && d.name.trim())
          .slice(0, MAX_DIRECTORY)
          .map((d) => ({
            name: d.name.trim(),
            type: (ALL_WAYPOINT_TYPES.includes(d.type) ? d.type : "other") as WaypointType,
            floor: typeof d.floor === "number" && isFinite(d.floor) ? Math.max(-5, Math.min(30, Math.round(d.floor))) : 0,
            zone: typeof d.zone === "string" && zoneNames.has(d.zone.trim()) ? d.zone.trim() : "",
            section: typeof d.section === "string" ? d.section.trim() : "",
          }))
        if (directory.length > 0) {
          sheet = { isSheet: true, mapRegion: { x0, y0, x1, y1 }, zones, directory }
        }
      }
    }

    return { ok: true, rooms, corridors, sheet }
  } catch {
    return { ok: false, error: "unknown" }
  }
}

// A visitor's photo of a hospital's wall map or directory board (Map photos).
export async function readMapPhoto(imageDataUrl: string, venueName: string): Promise<PhotoMapRead> {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      rooms: ROOMS_SCHEMA,
      directory: { type: "array", items: { type: "string" } },
      youAreHere: {
        type: "object",
        additionalProperties: false,
        properties: { found: { type: "boolean" }, x: { type: "number" }, y: { type: "number" } },
        required: ["found", "x", "y"],
      },
    },
    required: ["rooms", "directory", "youAreHere"],
  }
  const prompt =
    `This is a visitor's photo of a wall map or directory board at ${venueName}. ` +
    COORDINATES_PROMPT +
    roomsPrompt("directory") +
    "2) directory: if the photo shows a directory or index table (rows of department names, often under headings " +
    "such as 'Outpatients', 'Wards', 'Services', with Floor or Zone columns), give EVERY row's name exactly as " +
    "printed. Read carefully — do not skip rows, do not invent rows. Empty if there is no such table.\n\n" +
    "3) youAreHere: if the map marks where the viewer is standing ('You are here', 'You are standing here', usually " +
    "a dot, star or arrow beside those words), set found=true and give the normalised position of that mark. " +
    "Otherwise found=false, x=0, y=0."

  const asked = await ask(imageDataUrl, prompt, schema)
  if (!asked.ok) return asked
  const data = asked.data as { rooms?: DetectedRoom[]; directory?: unknown[]; youAreHere?: { found?: boolean; x?: number; y?: number } } | null
  if (!data) return { ok: true, rooms: [], directory: [], youAreHere: null }
  const directory = (Array.isArray(data.directory) ? data.directory : [])
    .flatMap((d) => (typeof d === "string" && d.trim() ? [d.trim()] : []))
    .slice(0, MAX_DIRECTORY)
  const here = data.youAreHere
  const youAreHere = here?.found === true && typeof here.x === "number" && typeof here.y === "number" ? { x: clamp01(here.x), y: clamp01(here.y) } : null
  return { ok: true, rooms: parseRooms(data.rooms), directory, youAreHere }
}

// A visitor's photo of a sign near them ("Where are you now?"): the place
// names on it, as printed, for matching against the hospital's map. Quick:
// someone is standing in a corridor waiting.
export type SignRead = { ok: true; names: string[] } | ReaderError

export async function readSign(imageDataUrl: string, venueName: string): Promise<SignRead> {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: { names: { type: "array", items: { type: "string" } } },
    required: ["names"],
  }
  const prompt =
    `A visitor inside ${venueName} photographed the sign nearest to them to find out where they are. ` +
    "List the names of places printed on the sign that say where this spot is: a ward, department, clinic, " +
    "room name or number, lift or stair name, entrance, building, wing or floor (for example 'Kangaroo Ward', " +
    "'Lift Lobby C', 'Outpatients 2', 'Level 3'). Put the most specific name first. For a direction sign with " +
    "arrows, list the place the visitor is at if the sign says so, then the places it points to. Copy names " +
    "exactly as printed. Leave out opening hours, phone numbers, rules and other text. Empty if no place name is legible."
  const asked = await ask(imageDataUrl, prompt, schema, { effort: "low", maxTokens: 4000 })
  if (!asked.ok) return asked
  const data = asked.data as { names?: unknown[] } | null
  const names = (Array.isArray(data?.names) ? data!.names : [])
    .flatMap((n) => (typeof n === "string" && n.trim() ? [n.trim().slice(0, 120)] : []))
    .slice(0, 12)
  return { ok: true, names }
}

function parseRooms(v: unknown): DetectedRoom[] {
  return (Array.isArray(v) ? (v as DetectedRoom[]) : [])
    .filter((r) => typeof r?.name === "string" && r.name.trim())
    .slice(0, MAX_ROOMS)
    .map((r) => ({
      name: r.name.trim(),
      type: (ALL_WAYPOINT_TYPES.includes(r.type) ? r.type : "other") as WaypointType,
      x: clamp01(r.x),
      y: clamp01(r.y),
    }))
}

// One reading: the image and the instructions to the AI service, its answer
// as the schema's JSON (null when it gave none).
// effort and maxTokens: a quick reading (a sign) asks for less than a plan.
async function ask(
  imageDataUrl: string,
  prompt: string,
  schema: Record<string, unknown>,
  opts: { effort?: "low" | "medium"; maxTokens?: number } = {}
): Promise<{ ok: true; data: unknown } | ReaderError> {
  // Claude reads the plan when ANTHROPIC_API_KEY is set; otherwise ChatGPT,
  // with the OPENAI_API_KEY the back office's funding tools already use.
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  const openaiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey && !openaiKey) return { ok: false, error: "not_configured" }
  const parsed = parseDataUrl(imageDataUrl)
  if (!parsed) return { ok: false, error: "unknown", message: "Not an image" }
  let text: string | null
  try {
    if (!apiKey) {
      text = await readWithOpenAI(openaiKey!, imageDataUrl, prompt, schema)
    } else {
      const client = new Anthropic({ apiKey })
      const response = await client.messages.create({
        model: "claude-opus-5-5",
        // Room for its thinking as well as the answer: a long directory board
        // runs to a few thousand tokens.
        max_tokens: 16000,
        thinking: { type: "adaptive" },
        // Medium: reads a wall map as well as more effort does on the older
        // model, for far less.
        output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema } },
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: parsed.mediaType as "image/jpeg", data: parsed.base64 } },
              { type: "text", text: prompt },
            ],
          },
        ],
      })
      if (response.stop_reason === "refusal") return { ok: false, error: "api_error", message: "The AI service declined to read this image. Try again." }
      if (response.stop_reason === "max_tokens") return { ok: false, error: "api_error", message: "There was too much on the image to finish reading it." }
      const textBlock = response.content.find((b) => b.type === "text")
      text = textBlock && textBlock.type === "text" ? textBlock.text : null
    }
  } catch (err) {
    if (err instanceof Anthropic.APIError || err instanceof OpenAIError) return { ok: false, error: "api_error", message: err.message }
    return { ok: false, error: "unknown" }
  }
  if (!text) return { ok: true, data: null }
  try {
    return { ok: true, data: JSON.parse(text) }
  } catch {
    return { ok: false, error: "unknown" }
  }
}

// ChatGPT's reading of the plan (OpenAI Responses API), returning the same
// JSON text as Claude's: the same instructions and the same schema, strict.
// OPENAI_VISION_MODEL picks the model, else OPENAI_MODEL, else a default.
class OpenAIError extends Error {}

async function readWithOpenAI(
  key: string,
  imageDataUrl: string,
  prompt: string,
  schema: Record<string, unknown>
): Promise<string | null> {
  const model = process.env.OPENAI_VISION_MODEL?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-5.4-mini"
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      max_output_tokens: 16000,
      input: [
        {
          role: "user",
          content: [
            { type: "input_image", image_url: imageDataUrl, detail: "high" },
            { type: "input_text", text: prompt },
          ],
        },
      ],
      text: { format: { type: "json_schema", name: "floor_plan", schema, strict: true } },
    }),
    signal: AbortSignal.timeout(120_000),
  })
  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string } | null
    output_text?: string
    output?: { type: string; content?: { type: string; text?: string }[] }[]
  } | null
  if (!res.ok) throw new OpenAIError(data?.error?.message ?? `OpenAI answered ${res.status}`)
  if (typeof data?.output_text === "string" && data.output_text) return data.output_text
  for (const item of data?.output ?? []) {
    if (item.type !== "message") continue
    for (const c of item.content ?? []) if (c.type === "output_text" && c.text) return c.text
  }
  return null
}
