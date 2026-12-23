// Checks the Funding page's rules (docs/funding.md): the facts used to answer
// funders (src/lib/funding/profile.ts), how the tracker file is read and what
// each status means (src/lib/funding/applications.ts), and who in the back
// office may see it.
//
// Run: node scripts/lib-test/funding.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const P = await import(fileURLToPath(new URL("funding/profile.ts", SRC)))
const T = await import(fileURLToPath(new URL("funding/applications.ts", SRC)))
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

group("reading the tracker")
{
  const csv = '\uFEFFFund,Contact,Email,Channel,Status,Date,Notes\r\n"Example, Ventures",Ann,ann@example.org,Email,Sent,2026-12-22,"Said ""yes, maybe""\nsecond line"\r\n,,,,Sent,,\r\nOther Fund,,,Form/portal,Blocked: needs account,22/12/2026,\r\n'
  const r = T.readTracker(csv)
  check("commas, quotes and line breaks inside a cell survive", r.ok && r.rows[0].name === "Example, Ventures" && r.rows[0].notes === 'Said "yes, maybe"\nsecond line')
  check("a row with no name is left out", r.ok && r.rows.length === 2)
  check("an empty cell is null, and a date that is not YYYY-MM-DD is left out", r.ok && r.rows[1].contact === null && r.rows[1].appliedOn === null && r.rows[0].appliedOn === "2026-12-22")
  const moved = T.readTracker("Status,Fund\nPassed,A Fund")
  check("columns are found by heading, in any order", moved.ok && moved.rows[0].name === "A Fund" && moved.rows[0].status === "Passed")
  check("a missing status says so rather than failing", T.readTracker("Fund,Status\nA,").rows[0].status === "No status")
  check("another file, an empty one or junk is refused", !T.readTracker("a,b\n1,2").ok && !T.readTracker("  ").ok && !T.readTracker(null).ok && !T.readTracker("Fund,Status\n").ok)
  check("a last line without a line break is read", T.readTracker("Fund,Status\nA,Sent\nB,Sent").rows.length === 2)
  check("a file under half the size of the list is refused", T.looksWrong(200, 99) && !T.looksWrong(200, 100) && !T.looksWrong(10, 1) && !T.looksWrong(0, 5))
}

group("reading the tracker from Google Sheets")
{
  const r = T.readSheet([["Fund", "Contact", "Email", "Channel", "Status", "Date", "Notes"], ["A Fund", "", "", "Email", "Sent", "2026-12-23"], [], ["B Fund", null, "", "", 5]])
  check("short rows, empty rows and numbers are read", r.ok && r.rows.length === 2 && r.rows[0].notes === null && r.rows[0].appliedOn === "2026-12-23" && r.rows[1].status === "5")
  const csv = T.readTracker("Fund,Contact,Email,Channel,Status,Date,Notes\nA Fund,,,Email,Sent,2026-12-23,\nB Fund,,,,5,,\n")
  check("the sheet and its CSV file give the same list", csv.ok && T.sameList(r.rows, csv.rows))
  check("any change is noticed", !T.sameList(r.rows, [r.rows[0], { ...r.rows[1], status: "Passed" }]) && !T.sameList(r.rows, [r.rows[0]]) && !T.sameList(r.rows, [r.rows[1], r.rows[0]]))
  check("an empty sheet or another one is refused", !T.readSheet(undefined).ok && !T.readSheet([]).ok && !T.readSheet([["a", "b"], ["1", "2"]]).ok && !T.readSheet([["Fund", "Status"]]).ok)
  check("a sheet that is too long is refused, not cut short", !T.readSheet([["Fund", "Status"], ...Array.from({ length: T.MAX_ROWS + 1 }, () => ["A", "Sent"])]).ok)
  const id = "abcDEF123_-abcDEF123_-xyz"
  check("the setting may be the sheet's id or its address", T.sheetIdFrom(id) === id && T.sheetIdFrom(` "https://docs.google.com/spreadsheets/d/${id}/edit#gid=0" `) === id)
  check("anything else counts as not set", T.sheetIdFrom(undefined) === null && T.sheetIdFrom("my sheet") === null && T.sheetIdFrom("https://example.org/") === null)
  const say = (m) => T.sheetProblem(m, "robot@example.org")
  check("each problem says what to do", /switched off/.test(say("403: Google Sheets API has not been used in project 1 before or it is disabled")) && /robot@example\.org/.test(say("403: The caller does not have permission")) && /FUNDING_SHEET_ID/.test(say("404: Requested entity was not found")) && /tried again/.test(say("The operation timed out")))
}

group("what each status means")
{
  const is = (g, ...list) => list.every((s) => T.groupOf(s) === g)
  check("waiting on the founder", is("needs_you", "Blocked: needs account"))
  check("sent", is("submitted", "Submitted", "Submitted (no thank-you page)") && is("emailed", "Sent", "Sent (auto-reply)", "Emailed a@example.org", "Out of office until 4 Jan"))
  check("answered", is("replied", "Replied: reviewing") && is("passed", "Passed"))
  check("for later", is("later", "TO DO (form)", "Step 1 done", "Not open until 4 Jan 2027", "Closed until 18 Jan 2027"))
  check("did not get through", is("not_reached", "Bounced (mailbox full)", "Not reached (unmonitored)", "Unconfirmed: form hangs"))
  check("left out", is("skipped", "Skipped: poor fit", "Closed: not actively investing"))
  check("anything new still shows, as Other", is("other", "Something else"))
  check("every group has a name", T.GROUPS.every((g) => T.GROUP_LABELS[g]))
  check("a link in the notes opens, without the full stop after it", T.linkIn("See https://example.org/apply. Then wait") === "https://example.org/apply")
  check("no other kind of link does", T.linkIn("http://example.org javascript:alert(1)") === null && T.linkIn("https://u:p@example.org/") === null && T.linkIn(null) === null)
}

group("who sees funding")
{
  check("owners and admins see and edit it", R.can("owner", "funding.view") && R.can("admin", "funding.edit"))
  check("editors and viewers do not see it", !R.can("editor", "funding.view") && !R.can("viewer", "funding.view"))
}

report()
