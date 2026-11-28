// The list of Findway's own maps with a fingerprint of each (public/maps-manifest.json).
//
// The Android and iOS apps carry a copy of every map. Without this, a map
// improved on the website stays old in the apps until the next app release.
// Both the website build and the app build write this file from the same
// source, so the apps can compare:
//   - the copy inside the app (its own maps-manifest.json);
//   - the website's copy (https://findway.ai/maps-manifest.json).
// A map whose fingerprint differs is fetched from the website
// (/api/maps/<id>). A map added since the app was built appears in the app's
// list too. Everything else opens from the app's own copy, instantly and
// offline.
//
// A fingerprint covers what a map is drawn from: its venue module's source
// and the floor plan images it names. Pure apart from the two readers passed
// in. Tested in scripts/maps/test/maps-manifest.test.mjs.

import { createHash } from "node:crypto"

// The summaries and the module behind each id, from the generated
// src/lib/venues/catalog-data.ts. That file writes one summary per line as
// JSON and one loader per line, which is what is read here.
export function parseCatalogData(source) {
  const summaries = []
  for (const m of source.matchAll(/^\s*(\{"id":.*\}),?\s*$/gm)) summaries.push(JSON.parse(m[1]))
  const modules = new Map()
  for (const m of source.matchAll(/^\s*"([^"]+)":\s*\(\)\s*=>\s*import\("\.\/([^"]+)"\)/gm)) modules.set(m[1], m[2])
  return { summaries, modules }
}

// The floor plan images a venue module names, each once, sorted.
export function planPaths(moduleSource) {
  const found = new Set()
  for (const m of moduleSource.matchAll(/["'`](\/floorplans\/[^"'`?#\s]+)/g)) found.add(m[1])
  return [...found].sort()
}

// A short hash of the parts, in order. Each part is length-prefixed, so
// moving bytes from one part to the next changes the result.
export function fingerprint(parts) {
  const h = createHash("sha256")
  for (const part of parts) {
    const bytes = typeof part === "string" ? Buffer.from(part, "utf8") : part
    h.update(`${bytes.length}:`)
    h.update(bytes)
  }
  return h.digest("hex").slice(0, 16)
}

// The manifest. readModule(name) gives a venue module's source (name as in
// catalog-data.ts, without ".ts"); readPublic(path) gives a file under
// public/, or null when it is not there. A missing plan still counts, by its
// path, so adding it later changes the fingerprint.
export function buildManifest(catalogSource, readModule, readPublic) {
  const { summaries, modules } = parseCatalogData(catalogSource)
  const venues = summaries.map((summary) => {
    const name = modules.get(summary.id)
    if (!name) throw new Error(`catalog-data.ts lists ${summary.id} with no module to load it from`)
    const source = readModule(name)
    const parts = [source]
    for (const path of planPaths(source)) {
      parts.push(path)
      parts.push(readPublic(path) ?? "")
    }
    return { ...summary, rev: fingerprint(parts) }
  })
  return { version: 1, venues }
}
