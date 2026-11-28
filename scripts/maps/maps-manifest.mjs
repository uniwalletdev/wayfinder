// Write public/maps-manifest.json: Findway's own maps, each with a
// fingerprint, so the apps can tell which of their built-in maps the website
// has since improved (see scripts/maps/lib/maps-manifest.mjs).
//
// Run by `npm run build` (the website) and scripts/app-shell-build.mjs (the
// apps), so each build carries its own copy. Not committed: it is written
// fresh by every build.
//
//   node scripts/maps/maps-manifest.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { buildManifest } from "./lib/maps-manifest.mjs"

const VENUES = new URL("../../src/lib/venues/", import.meta.url)
const PUBLIC = new URL("../../public/", import.meta.url)
const OUT = new URL("maps-manifest.json", PUBLIC)

const manifest = buildManifest(
  readFileSync(new URL("catalog-data.ts", VENUES), "utf8"),
  (name) => readFileSync(new URL(`${name}.ts`, VENUES), "utf8"),
  (path) => {
    const file = new URL(`.${path}`, PUBLIC)
    return existsSync(file) ? readFileSync(file) : null
  },
)
writeFileSync(OUT, JSON.stringify(manifest))
console.log(`maps-manifest.json: ${manifest.venues.length} maps`)
