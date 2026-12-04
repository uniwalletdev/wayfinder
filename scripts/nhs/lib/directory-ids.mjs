// The NHS directory's ids, numbered as the app numbers them
// (src/lib/venues/nhs-hospitals.ts), for the pipeline: which ids a refresh
// takes out of the directory, so that saved hospitals and shared links that
// carry them can be sent to the map that took the hospital over
// (src/lib/venues/directory-moved.json). scripts/lib-test/directory-ids.test.mjs
// checks the two numberings agree.
import { readFileSync, writeFileSync } from "node:fs"
import { repoPath } from "./paths.mjs"

export const MOVED_PATH = repoPath("src", "lib", "venues", "directory-moved.json")

export function slugify(name) {
  return String(name)
    .toLowerCase()
    .replace(/['’]/g, "")
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

// [{ name, ods }] in directory order → ids in the same order. An id in
// `moved` is skipped, never reused.
export function directoryIds(rows, moved = new Set()) {
  const used = new Map()
  return rows.map(({ name }) => {
    const base = slugify(name) || "nhs-hospital"
    let seen = used.get(base) ?? 0
    let slug = seen === 0 ? base : `${base}-${seen + 1}`
    while (moved.has(`nhs-${slug}`)) slug = `${base}-${++seen + 1}`
    used.set(base, seen + 1)
    return `nhs-${slug}`
  })
}

// The rows of src/lib/venues/nhs-hospitals-data.ts as written.
export function readDirectoryRows(source) {
  return [...source.matchAll(/\["((?:[^"\\]|\\.)*)", ([\d.-]+), ([\d.-]+), "([A-Z0-9]*)", "([^"]*)"\]/g)].map((m) => ({
    name: JSON.parse(`"${m[1]}"`),
    ods: m[4],
  }))
}

export function readMoved() {
  return JSON.parse(readFileSync(MOVED_PATH, "utf8"))
}

export function writeMoved(doc) {
  const ids = Object.fromEntries(Object.entries(doc.ids).sort(([a], [b]) => a.localeCompare(b)))
  const lines = Object.entries(ids).map(([id, to]) => `    ${JSON.stringify(id)}: ${JSON.stringify(to).replace(/^\{/, "{ ").replace(/\}$/, " }").replace(/,"/g, ', "').replace(/":/g, '": ')}`)
  writeFileSync(MOVED_PATH, `{\n  "description": ${JSON.stringify(doc.description)},\n  "ids": {\n${lines.join(",\n")}\n  }\n}\n`)
}

// What a refresh does to the ids. `gone`: the old rows no longer in the
// directory (matched by register code), each with the map that covers its
// hospital now when there is one (`cover` gives it by register code), else
// null: closed. Their ids are reserved either way, so another hospital of the
// same name keeps its own. `shifted`: rows still there whose id changed all
// the same (a new hospital of the same name sorted in ahead of them).
export function movedByRefresh(oldRows, newRows, moved, cover) {
  const before = directoryIds(oldRows, moved)
  const stays = new Set(newRows.map((r) => r.ods).filter(Boolean))
  const gone = []
  oldRows.forEach((row, i) => {
    if (row.ods ? stays.has(row.ods) : newRows.some((r) => !r.ods && r.name === row.name)) return
    gone.push({ id: before[i], ods: row.ods, to: cover(row.ods) })
  })
  const reserved = new Set([...moved, ...gone.map((g) => g.id)])
  const ids = directoryIds(newRows, reserved)
  const after = new Map(newRows.map((r, i) => [r.ods, ids[i]]))
  const shifted = oldRows
    .map((row, i) => ({ ods: row.ods, from: before[i], to: after.get(row.ods) }))
    .filter((r) => r.ods && r.to && r.to !== r.from)
  return { gone, shifted }
}
