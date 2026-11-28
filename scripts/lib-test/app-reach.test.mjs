// Checks how the back office reads whether the apps can reach the site
// (src/lib/backoffice/app-reach.ts).
//
// Run: node scripts/lib-test/app-reach.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const R = await import(fileURLToPath(new URL("../../src/lib/backoffice/app-reach.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const URL_ = "https://findway.ai"

group("the address the apps call")
{
  check("findway.ai unless the build was told otherwise", R.appApiUrl({}) === URL_)
  check("FINDWAY_API_URL, without a trailing slash", R.appApiUrl({ FINDWAY_API_URL: " https://www.findway.ai/ " }) === "https://www.findway.ai")
}

group("what the answer to the apps' preflight means")
{
  check("answered, labelled for the apps: they can reach it", R.judgeAppReach(URL_, 204, null, "capacitor://localhost").ok)
  const moved = R.judgeAppReach(URL_, 308, "https://www.findway.ai/api/app-version", null)
  check("a redirect (findway.ai to www): they cannot, and where it goes is said", !moved.ok && moved.problem === "redirect" && moved.redirectsTo === "https://www.findway.ai/api/app-version")
  check("answered but not labelled for the apps: they cannot", R.judgeAppReach(URL_, 204, null, null).problem === "no_cors")
  check("an error: they cannot", R.judgeAppReach(URL_, 500, null, "capacitor://localhost").problem === "error")
}

report()
