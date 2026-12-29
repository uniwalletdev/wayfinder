// Lists the app's built screens (out/) file by file for over-the-air updates
// (docs/live-updates.md), and copies each file into a folder under its sha256,
// once per content. The phone downloads only the files whose sha256 it does
// not already have, so an update is the few files that changed, not the
// whole 20 MB of screens and floor plans.
//
// Usage: node scripts/app-bundle-files.mjs <out dir> <files dir>  → JSON list
// of { name, sha256 } on stdout.
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

const [outDir, filesDir] = process.argv.slice(2)
if (!outDir || !filesDir) {
  console.error("Usage: node scripts/app-bundle-files.mjs <out dir> <files dir>")
  process.exit(2)
}
mkdirSync(filesDir, { recursive: true })

const list = []
const walk = (dir) => {
  for (const entry of readdirSync(dir).sort()) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else {
      const sha256 = createHash("sha256").update(readFileSync(full)).digest("hex")
      const target = path.join(filesDir, sha256)
      if (!existsSync(target)) copyFileSync(full, target)
      list.push({ name: path.relative(outDir, full).split(path.sep).join("/"), sha256 })
    }
  }
}
walk(outDir)
process.stdout.write(JSON.stringify(list))
