// More maps for hospitals that have none: take the documents the full-site
// crawl found as well, accept medium-confidence floor plans and site maps and
// maps published as pictures (read with OCR: scripts/maps/extract-image.mjs), and
// run the rest of the pipeline. Nothing is published: afterwards, review and
// publish with scripts/world/publish-site-plans.mjs, which only adds a map
// where the app has none.
//
// Run: node scripts/world/site-plans/more-maps.mjs --countries US,CA
import { execFileSync } from "child_process"
import { log } from "../../nhs/lib/paths.mjs"

const STAGE = "more-maps"
const i = process.argv.indexOf("--countries")
if (i === -1) {
  console.error(`[${STAGE}] --countries is required, e.g. --countries US,CA`)
  process.exit(1)
}
const countries = process.argv[i + 1]
const steps = [
  ["merge-discovered.mjs", ["--countries", countries]],
  ["approve.mjs", ["--countries", countries, "--include-medium", "--images"]],
  ["fetch.mjs", ["--countries", countries]],
  ["draft.mjs", ["--countries", countries]],
  ["rasterize.mjs", []],
  ["build.mjs", []],
]
for (const [script, args] of steps) {
  log(STAGE, `--- ${script}`)
  try {
    execFileSync("node", [`scripts/world/site-plans/${script}`, ...args], { stdio: "inherit" })
  } catch (err) {
    log(STAGE, `${script} failed (${err.message}); carrying on with what it left`)
  }
}
log(STAGE, "done. Next: node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv --prefill")
