// Checks the back office's tidying of missed searches (src/lib/search-misses.ts):
// searches typed on the way fold into the full one, from the real list of
// December 2026.
//
// Run: node scripts/lib-test/search-misses.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { foldTypedOnTheWay, nameFromKey } = await import(fileURLToPath(new URL("../../src/lib/search-misses.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const row = (venueKey, query, lastSeen = "2026-12-16T08:00:00.000Z") => ({ venueKey, query, count: 1, suggested: 0, firstSeen: lastSeen, lastSeen })

group("searches typed on the way")
{
  const folded = foldTypedOnTheWay([
    row("heartlands", "diabetes and endocrinology department"), row("heartlands", "diabetes and endocr"), row("heartlands", "diabetes and e"),
    row("heartlands", "diabetes"), row("heartlands", "Endocri"),
    row("warrington", "Outpatient"), row("warrington", "Outpatient ap"), row("warrington", "Outpatient apl"), row("warrington", "Outpatient appl"),
    row("qeh", "Endoscopy department"), row("qeh", "Endoscopy"), row("other", "diabetes"),
  ])
  const at = (v) => folded.filter((g) => g.venueKey === v).map((g) => g.query)
  check("four rows of one person typing are one", at("heartlands").includes("diabetes and endocrinology department") && !at("heartlands").includes("diabetes and e") && !at("heartlands").includes("diabetes"), at("heartlands"))
  check("a different word stays its own row", at("heartlands").includes("Endocri"))
  check("what was typed on the way is kept for resolving", folded.find((g) => g.query === "diabetes and endocrinology department").alsoTyped.length === 3)
  check("two different endings stay apart", at("warrington").includes("Outpatient apl") && at("warrington").includes("Outpatient appl"), at("warrington"))
  check("Endoscopy folds into Endoscopy department", JSON.stringify(at("qeh")) === JSON.stringify(["Endoscopy department"]))
  check("never across hospitals", at("other").includes("diabetes"))
  check("typing on is not more people", folded.find((g) => g.query === "diabetes and endocrinology department").count === 1)
}

group("names for directory hospitals")
{
  check("nhs-warrington-hospital reads as Warrington Hospital", nameFromKey("nhs-warrington-hospital") === "Warrington Hospital")
  check("nhs-airedale-general-hospital-2 drops the number", nameFromKey("nhs-airedale-general-hospital-2") === "Airedale General Hospital")
}

report()
