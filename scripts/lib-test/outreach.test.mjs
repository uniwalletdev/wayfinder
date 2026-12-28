// Checks how the investor outreach sheet is read (src/lib/funding/outreach.ts):
// which group a status falls in, the fund and channel key, and dates.
//
// Run: node scripts/lib-test/outreach.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const O = await import(fileURLToPath(new URL("../../src/lib/funding/outreach.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("status groups")
{
  const is = (g, ...list) => check(`${g}: ${list.join(" / ")}`, list.every((s) => O.statusGroup(s) === g))
  is("sent", "Sent", "Submitted", "Sent (auto-reply)", "Submitted (no thank-you page)")
  is("reply", "Replied: reviewing deck", "Call booked for 5 Jan", "Wants a call", "Submitted (waitlist): call invited")
  is("passed", "Passed", "Passed: too early", "Passed after call")
  is("bounced", "Bounced", "Bounced (mailbox full)")
  is("blocked", "Blocked: needs account", "blocked: founder to book a call")
  is("todo", "TO DO (form)", "Not open until May 2027", "Closed", "Not open: 2027 call not posted", "Closed: 2027 call ended 27 Sept 2026")
  is("skipped", "Skipped: poor fit", "Skipped: no open call found")
  is("sent", "Emailed a@example.org", "Out of office until 3 Jan")
  is("reply", "Meeting on 5 Jan", "Offer received")
  is("todo", "Step 1 done", "Partner left; re-pitch later")
  is("bounced", "Not reached (unmonitored)", "Unconfirmed: form hangs")
  is("passed", "Rejected", "Declined")
  is("other", "Automatically declined", "Something else", "")
  check("every group has a label", O.GROUPS.every((g) => typeof O.GROUP_LABELS[g] === "string"))
}

group("reading the sheet")
{
  const head = ["Fund", "Contact", "Email", "Channel", "Status", "Date", "Notes"]
  const r = O.parseSheet([
    head,
    ["Alpha", "Ann", "ann@example.com", "Email", "Sent", "2026-12-23", "First"],
    ["Alpha", "", "", "Form/portal", "Submitted"],
    ["", "", "", "Email", "Sent"],
    [],
    [" Alpha  ", "Ann", "ann@example.com", "Email", "Replied: yes", 46379, "Later row"],
  ])
  check("one row per fund and channel, without blank ones", r.ok && r.rows.length === 2)
  check("the lower of two rows for the same pair wins", r.rows[0].status === "Replied: yes" && r.rows[0].statusGroup === "reply" && r.rows[0].fund === "Alpha")
  check("cells Google leaves off the end are empty", r.rows[1].notes === "" && r.rows[1].date === null)
  const moved = O.parseSheet([[...head].reverse(), ["n", "2026-01-02", "Sent", "Email", "e", "c", "Beta"]])
  check("columns are found by their heading", moved.ok && moved.rows[0].fund === "Beta" && moved.rows[0].date === "2026-01-02")
  const gone = O.parseSheet([head.filter((h) => h !== "Status"), ["Alpha"]])
  check("a missing column stops the sync and is named", !gone.ok && /status/.test(gone.reason))
  check("an empty sheet stops the sync", !O.parseSheet(undefined).ok && !O.parseSheet([]).ok)
}

group("dates")
{
  check("a date typed as text", O.sheetDate("2026-12-23") === "2026-12-23" && O.sheetDate("2026-12-23 09:45") === "2026-12-23")
  check("a real date cell", O.sheetDate(46379) === "2026-12-23" && O.sheetDate(46379.9) === "2026-12-23")
  check("anything else is empty, not a guess", [null, "", "soon", "01/02/2027", "2026-02-30", 0, -5].every((v) => O.sheetDate(v) === null))
}

group("links in the notes")
{
  check("a link opens, without the full stop after it", O.linkIn("See https://example.org/apply. Then wait") === "https://example.org/apply")
  check("no other kind of link does", O.linkIn("http://example.org javascript:alert(1)") === null && O.linkIn("https://u:p@example.org/") === null && O.linkIn("") === null)
}

group("Google's refusals")
{
  check("403 names the address to share with", O.sheetFailure(403, "PERMISSION_DENIED", "a@b.iam").includes("a@b.iam"))
  check("403 for an API that is off says so", /turned off/.test(O.sheetFailure(403, "SERVICE_DISABLED", "a@b.iam")))
  check("a renamed tab says so", /renamed/.test(O.sheetFailure(400, "", "a@b.iam")))
}

report()
