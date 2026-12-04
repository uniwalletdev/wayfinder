// Hospitals mapped as part of another Findway map (data/mapped-within.json):
// read, and each one's place found in that map's module.
import { readdirSync, readFileSync } from "fs"
import { repoPath, dataPath, readJson } from "./paths.mjs"

export function readMappedWithin() {
  return readJson(dataPath("mapped-within.json"), { sites: [] }).sites ?? []
}

// Register code -> its entry.
export function withinByOds(entries = readMappedWithin()) {
  const out = new Map()
  for (const e of entries) for (const code of e.ods ?? []) out.set(code, e)
  return out
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// Where a place is in a venue module: { lat, lng, name }, or null when the
// venue or the place is not there.
export function placeIn(venueId, placeId, dir = repoPath("src", "lib", "venues")) {
  const idLine = new RegExp(`^\\s*id: "${esc(venueId)}",`, "m")
  const placeRe = new RegExp(`\\{ id: "${esc(placeId)}", name: "((?:[^"\\\\]|\\\\.)*)", type: "[a-z]+", coordinates: \\{ lat: (-?[\\d.]+), lng: (-?[\\d.]+) \\}`)
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const src = readFileSync(`${dir}/${f}`, "utf8")
    if (!idLine.test(src.slice(0, 4000))) continue
    const m = placeRe.exec(src)
    return m ? { name: JSON.parse(`"${m[1]}"`), lat: Number(m[2]), lng: Number(m[3]) } : null
  }
  return null
}
