// Free disk space taken by map downloads that nothing uses any more.
//
// Removes only:
//   - map/world/shared/: documents from shared health-system websites, kept
//     only to read the hospital's name inside them (attribute-shared.mjs). Each
//     is read once and its result recorded, so the copies are not needed; a
//     document given to a hospital is downloaded again by the usual fetch.
//   - files in map/world/auto/ and map/auto/ that no approved source and no
//     drafted sheet refers to: maps that were not approved, were replaced by a
//     newer copy, or were withdrawn (with their page pictures and reading
//     caches beside them).
// Keeps every file an approved source or a sheet uses, with its page pictures
// and the words already read from it, so nothing has to be downloaded or read
// again for the maps the app has or may get. Hand-placed files directly in map/
// are never touched.
//
// Report only by default; --apply deletes.
// Run: node scripts/maps/clean-map-files.mjs [--apply]
import { existsSync, readdirSync, statSync, rmSync } from "fs"
import { join, relative } from "path"
import { readJson, dataPath, repoPath } from "../nhs/lib/paths.mjs"

const APPLY = process.argv.includes("--apply")
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\//, "")

// Every file the pipeline still uses, as repo-relative paths.
const keep = new Set()
const addSources = (doc) => { for (const s of doc?.sources ?? []) if (s.file) keep.add(norm(s.file)) }
addSources(readJson(dataPath("plan-sources.json")))
const worldDir = dataPath("world")
if (existsSync(worldDir)) for (const f of readdirSync(worldDir)) if (/^plan-sources(-[a-z]{2})?\.json$/.test(f)) addSources(readJson(join(worldDir, f)))
for (const p of [dataPath("mapped-sites.json"), dataPath("world", "mapped-sites.json")]) {
  for (const s of readJson(p)?.sheets ?? []) {
    if (s.file) keep.add(norm(s.file))
    for (const f of s.floors ?? []) if (f.file) keep.add(norm(f.file))
  }
}
if (!keep.size) {
  console.error("No approved sources found (data/plan-sources.json, data/world/plan-sources-*.json): nothing removed, to be safe.")
  process.exit(1)
}
// A kept file's page pictures and reading caches start with its own name.
const kept = (rel) => keep.has(rel) || [...keepPrefixes(rel)].some((k) => keep.has(k))
function* keepPrefixes(rel) {
  for (let i = rel.indexOf(".", rel.lastIndexOf("/") + 1); i !== -1; i = rel.indexOf(".", i + 1)) yield rel.slice(0, i)
}

function* filesIn(dir) {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* filesIn(p)
    else yield p
  }
}
const root = repoPath()
const gb = (n) => `${(n / 1024 ** 3).toFixed(2)} GB`

const remove = []
let sharedBytes = 0, orphanBytes = 0, keptBytes = 0
for (const p of filesIn(repoPath("map", "world", "shared"))) {
  const b = statSync(p).size
  sharedBytes += b
  remove.push(p)
}
for (const dir of [repoPath("map", "world", "auto"), repoPath("map", "auto")]) {
  for (const p of filesIn(dir)) {
    const b = statSync(p).size
    if (kept(norm(relative(root, p)))) { keptBytes += b; continue }
    orphanBytes += b
    remove.push(p)
  }
}

console.log(`Map files no longer used:`)
console.log(`  ${gb(sharedBytes).padStart(9)}  documents read for a hospital's name (map/world/shared)`)
console.log(`  ${gb(orphanBytes).padStart(9)}  downloads no approved map uses (map/world/auto, map/auto)`)
console.log(`Kept: ${gb(keptBytes)} for the ${keep.size} map files in use.`)
if (!APPLY) {
  console.log(`\nNothing deleted. To free ${gb(sharedBytes + orphanBytes)}:  node scripts/maps/clean-map-files.mjs --apply`)
  process.exit(0)
}
let n = 0
for (const p of remove) { try { rmSync(p, { force: true }); n++ } catch {} }
console.log(`\nDeleted ${n} file(s), ${gb(sharedBytes + orphanBytes)} freed.`)
