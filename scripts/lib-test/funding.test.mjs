// Checks the Funding page's rules (docs/funding.md): the facts used to answer
// funders (src/lib/funding/profile.ts), and who in the back office may see it.
// The applications are checked by outreach.test.mjs.
//
// Run: node scripts/lib-test/funding.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const P = await import(fileURLToPath(new URL("funding/profile.ts", SRC)))
const R = await import(fileURLToPath(new URL("backoffice/roles.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("the facts used to answer funders")
{
  const keys = P.PROFILE_FIELDS.map((f) => f.key)
  check("every question has its own key", new Set(keys).size === keys.length)
  check("every key fits the table", keys.every((k) => /^[a-z_]{1,60}$/.test(k)))
  check("every question sits in a known section", P.PROFILE_FIELDS.every((f) => P.PROFILE_SECTIONS.includes(f.section)))
  check("every section has questions", P.PROFILE_SECTIONS.every((s) => P.PROFILE_FIELDS.some((f) => f.section === s)))
  check("no starter text is longer than an answer may be", P.PROFILE_FIELDS.every((f) => (f.starter ?? "").length <= P.MAX_ANSWER_LENGTH))
  const a = P.profileAnswers({ users: "1,200 a month", one_liner: "" })
  check("an owner's answer wins", a.users === "1,200 a month")
  check("an answer saved empty stays empty, not the starter", a.one_liner === "")
  check("an unanswered question uses its starter text", a.company.startsWith("Universal Wallet Ltd"))
  check("a question with no starter is empty until answered", a.revenue === "")
  check("emptyCount counts unanswered questions", P.emptyCount(a) === P.PROFILE_FIELDS.filter((f) => !(a[f.key] ?? "").trim()).length && P.emptyCount(a) > 0)
  const clean = P.cleanAnswers({ users: "  12  ", not_a_question: "x", revenue: 5, raised: "y".repeat(5000) })
  check("a save keeps known questions only", Object.keys(clean).sort().join() === "raised,users")
  check("answers are trimmed and capped", clean.users === "12" && clean.raised.length === P.MAX_ANSWER_LENGTH)
  check("junk saves nothing", Object.keys(P.cleanAnswers(null)).length === 0 && Object.keys(P.cleanAnswers(["users"])).length === 0)
}

group("who sees funding")
{
  check("owners and admins see and edit it", R.can("owner", "funding.view") && R.can("admin", "funding.edit"))
  check("editors and viewers do not see it", !R.can("editor", "funding.view") && !R.can("viewer", "funding.view"))
}

report()
