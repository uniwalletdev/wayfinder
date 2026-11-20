// Checks when the apps suggest an update (src/lib/app-update.ts).
//
// Run: node scripts/lib-test/app-update.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const U = await import(fileURLToPath(new URL("../../src/lib/app-update.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("reading versions")
{
  check("1.0.5", U.parseVersion("1.0.5").join() === "1,0,5")
  check("two parts", U.parseVersion("2.1").join() === "2,1,0")
  check("inside a Play release name", U.normalVersion("132 (1.0.5)") === "1.0.5")
  check("none", U.parseVersion("") === null && U.normalVersion(null) === null)
  check("1.0.10 is newer than 1.0.9", U.compareVersions("1.0.10", "1.0.9") > 0)
  check("equal", U.compareVersions("1.0.5", "1.0.5") === 0)
}

group("what the app shows")
{
  check("store has a newer version: available", U.updateNeed({ installed: "1.0.4", live: "1.0.5" }) === "available")
  check("up to date: nothing", U.updateNeed({ installed: "1.0.5", live: "1.0.5" }) === "none")
  check("installed newer than the store (in review, or a test build): nothing", U.updateNeed({ installed: "1.0.6", live: "1.0.5" }) === "none")
  check("store unknown: nothing", U.updateNeed({ installed: "1.0.4", live: null }) === "none")
  check("closed for this version: nothing", U.updateNeed({ installed: "1.0.4", live: "1.0.5", dismissed: "1.0.5" }) === "none")
  check("closed for an older version: shown again for the newer one", U.updateNeed({ installed: "1.0.4", live: "1.0.6", dismissed: "1.0.5" }) === "available")
  check("below the minimum: required, even if closed before", U.updateNeed({ installed: "1.0.3", live: "1.0.5", minimum: "1.0.4", dismissed: "1.0.5" }) === "required")
  check("at the minimum: not required", U.updateNeed({ installed: "1.0.4", live: "1.0.4", minimum: "1.0.4" }) === "none")
  check("an unreadable installed version: nothing", U.updateNeed({ installed: "", live: "1.0.5", minimum: "2.0.0" }) === "none")
}

report()
