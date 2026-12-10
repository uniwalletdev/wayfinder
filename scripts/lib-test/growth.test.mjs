// Checks the Growth page's counting (src/lib/usage.ts): what a phone works
// out for itself when it opens Findway, and what the server accepts; and the
// reading of the stores' download reports (src/lib/store-reports.ts).
//
// Run: node scripts/lib-test/growth.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const U = await import(fileURLToPath(new URL("../../src/lib/usage.ts", import.meta.url)))
const R = await import(fileURLToPath(new URL("../../src/lib/store-reports.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("weeks and months")
{
  check("a Monday is its own week", U.weekOf("2026-11-09") === "2026-11-09")
  check("a Sunday belongs to the Monday before", U.weekOf("2026-11-15") === "2026-11-09")
  check("across a month end", U.weekOf("2026-11-01") === "2026-10-26")
  check("month", U.monthOf("2026-11-09") === "2026-11-01")
}

group("what a phone sends when it opens Findway")
{
  const first = U.activeFlags("2026-11-09", null)
  check("the first open ever: new, and first of the day, week and month", first.flags.new && first.flags.day && first.flags.week && first.flags.month)
  check("its cohort is this week", first.flags.cohort === "2026-11-09")
  check("it remembers the first and last day", first.next.first === "2026-11-09" && first.next.last === "2026-11-09")
  const again = U.activeFlags("2026-11-09", first.next)
  check("again the same day: nothing new to count", !again.flags.day && !again.flags.week && !again.flags.month && !again.flags.new)
  const tomorrow = U.activeFlags("2026-11-10", first.next)
  check("the next day: a new day, same week and month", tomorrow.flags.day && !tomorrow.flags.week && !tomorrow.flags.month && !tomorrow.flags.new)
  const nextWeek = U.activeFlags("2026-11-17", { first: "2026-11-09", last: "2026-11-10" })
  check("next week: day and week, same month, same cohort", nextWeek.flags.day && nextWeek.flags.week && !nextWeek.flags.month && nextWeek.flags.cohort === "2026-11-09")
  const december = U.activeFlags("2026-12-01", { first: "2026-11-09", last: "2026-11-30" })
  check("a new month", december.flags.month)
  const junk = U.activeFlags("2026-11-09", { first: "rubbish", last: 5 })
  check("rubbish remembered is treated as unknown", junk.flags.day && junk.next.first === "2026-11-09")
}

group("what the server accepts")
{
  check("an app's open", U.parseUsageReport({ surface: "ios", active: { day: true, week: false, month: false, new: false, cohort: "2026-11-09" } })?.active?.day === true)
  check("a cohort that is not a Monday is dropped", U.parseUsageReport({ surface: "ios", active: { day: true, cohort: "2026-11-10" } }) === null)
  check("the website cannot send app opens", U.parseUsageReport({ surface: "web", active: { day: true, cohort: "2026-11-09" } }) === null)
  const ev = U.parseUsageReport({ surface: "android", events: { route_start: 2, arrival: 1, nonsense: 4, share: -1, qr_scan: 1.5, hospital_open: 999 } })
  check("known events kept", ev.events.route_start === 2 && ev.events.arrival === 1)
  check("unknown, negative and fractional counts dropped", !("nonsense" in ev.events) && !("share" in ev.events) && !("qr_scan" in ev.events))
  check("large counts capped", ev.events.hospital_open === 50)
  check("an unknown surface is refused", U.parseUsageReport({ surface: "tv", events: { arrival: 1 } }) === null)
  check("an empty report is refused", U.parseUsageReport({ surface: "web" }) === null && U.parseUsageReport(null) === null)
}

group("growth between periods")
{
  check("up", U.growthPct(150, 100) === 50)
  check("down", U.growthPct(75, 100) === -25)
  check("nothing before", U.growthPct(10, 0) === null)
}

group("App Store sales reports")
{
  const head = "Provider\tProvider Country\tSKU\tDeveloper\tTitle\tVersion\tProduct Type Identifier\tUnits\tDeveloper Proceeds\tBegin Date\tEnd Date\tCustomer Currency\tCountry Code\tCurrency of Proceeds\tApple Identifier"
  const row = (type, units, cc, id = "6818029311", date = "11/08/2026") => ["APPLE", "US", "findway", "Universal Wallet", "Findway", "1.0.3", type, units, "0", date, date, "GBP", cc, "GBP", id].join("\t")
  const tsv = [head, row("1F", "12", "GB"), row("1", "3", "GB"), row("3F", "2", "GB"), row("7F", "40", "US"), row("1F", "5", "US"), row("1F", "99", "GB", "123")].join("\n")
  const rows = R.parseAppleSales(tsv, "6818029311")
  const get = (m, c) => rows.find((r) => r.metric === m && r.country === c)?.value
  check("first downloads summed across device types", get("downloads", "GB") === 15)
  check("re-downloads", get("redownloads", "GB") === 2)
  check("updates", get("updates", "US") === 40)
  check("per country", get("downloads", "US") === 5)
  check("other apps left out", !rows.some((r) => r.value === 99 || r.value === 114))
  check("the day", rows.every((r) => r.period === "2026-11-08"))
  check("a monthly report dates to the month", R.parseAppleSales(tsv, "6818029311", true).every((r) => r.period === "2026-11-01"))
  check("an empty report", R.parseAppleSales("", "1").length === 0)
}

group("Google Play installs files")
{
  const csv = [
    "Date,Package Name,Country,Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Total User Installs,Daily User Installs,Daily User Uninstalls,Active Device Installs",
    "2026-11-01,ai.findway.app,GB,5,1,0,40,4,1,33",
    "2026-11-01,ai.findway.app,NG,2,0,0,9,2,0,8",
    "2026-11-02,ai.findway.app,GB,0,0,0,40,0,0,33",
  ].join("\r\n")
  const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from(csv, "utf16le")])
  const text = R.decodePlayCsv(utf16)
  check("UTF-16 with a byte-order mark is read", text.startsWith("Date,Package Name"))
  const rows = R.parsePlayInstalls(text)
  const get = (d, m, c) => rows.find((r) => r.period === d && r.metric === m && r.country === c)?.value
  check("installs per day and country", get("2026-11-01", "downloads", "GB") === 4 && get("2026-11-01", "downloads", "NG") === 2)
  check("uninstalls", get("2026-11-01", "uninstalls", "GB") === 1)
  check("devices it is installed on", get("2026-11-02", "active_devices", "GB") === 33)
  check("zeros are not stored", get("2026-11-02", "downloads", "GB") === undefined)
  const overview = R.parsePlayInstalls('"Date","Package Name","Daily User Installs"\n"2026-11-03","ai.findway.app","7"')
  check("an overview file without countries, quoted", overview[0].country === "ZZ" && overview[0].value === 7)
}

group("finding Play's reports")
{
  check("the developer id names the bucket", R.playBucketCandidates(undefined, "123").join() === "pubsite_prod_123,pubsite_prod_rev_123")
  check("a copied gs:// address wins", R.playBucketCandidates("gs://pubsite_prod_rev_999/stats", "123").join() === "pubsite_prod_rev_999")
  const m = R.recentMonths("2026-11-09", 13)
  check("thirteen months, oldest first", m.length === 13 && m[0] === "202511" && m[12] === "202611")
}

group("the period the Growth page shows")
{
  const today = "2026-12-10"
  const d30 = U.growthPeriod("30d", today)
  check("last 30 days: today and the 29 before", d30.from === "2026-11-11" && d30.to === today && d30.days === 30)
  check("compared with the 30 days just before", d30.prev.from === "2026-10-12" && d30.prev.to === "2026-11-10")
  check("last 7 days", U.growthPeriod("7d", today).from === "2026-12-04")
  check("last 12 months is a year of days", U.growthPeriod("12m", today).days === 365)
  check("nothing asked for is the last 30 days", U.growthPeriod(null, today).key === "30d" && U.growthPeriod("rubbish", today).key === "30d")

  const all = U.growthPeriod("all", today, { start: "2026-03-05" })
  check("all time runs from the first day counted", all.from === "2026-03-05" && all.to === today && all.days === 281)
  check("all time is compared with nothing", all.prev === null)
  check("all time with nothing counted yet is today", U.growthPeriod("all", today, { start: null }).from === today)

  const c = U.growthPeriod("custom", today, { from: "2026-06-01", to: "2026-06-30" })
  check("chosen dates, both included", c.key === "custom" && c.days === 30)
  check("chosen dates compared with as many days before", c.prev.from === "2026-05-02" && c.prev.to === "2026-05-31")
  const swapped = U.growthPeriod("custom", today, { from: "2026-06-30", to: "2026-06-01" })
  check("dates the wrong way round are swapped", swapped.from === "2026-06-01" && swapped.to === "2026-06-30")
  check("a future end stops at today", U.growthPeriod("custom", today, { from: "2026-12-01", to: "2027-02-01" }).to === today)
  check("an impossible date falls back to 30 days", U.growthPeriod("custom", today, { from: "2026-02-30", to: "2026-03-10" }).key === "30d")
  check("a missing date falls back to 30 days", U.growthPeriod("custom", today, { from: "2026-02-01" }).key === "30d")
  const one = U.growthPeriod("custom", today, { from: "2026-12-01", to: "2026-12-01" })
  check("a single day", one.days === 1 && one.prev.from === "2026-11-30" && one.prev.to === "2026-11-30")
}

group("the months and days the Growth page charts")
{
  const months = U.growthMonths({ from: "2026-11-11", to: "2026-12-10" })
  check("a short period still shows twelve months", months.length === 12 && months[0] === "2026-01-01" && months.at(-1) === "2026-12-01")
  const long = U.growthMonths({ from: "2025-03-05", to: "2026-12-10" })
  check("a longer period shows every month it touches", long.length === 22 && long[0] === "2025-03-01")
  const past = U.growthMonths({ from: "2026-06-01", to: "2026-06-30" })
  check("a past period ends at its own month", past.at(-1) === "2026-06-01" && past[0] === "2025-07-01")

  const today = "2026-12-10"
  const d = U.growthChartDays({ from: "2026-11-11", to: today }, today)
  check("a period ending today leaves today out", d.days.length === 29 && d.days.at(-1) === "2026-12-09" && !d.weekly)
  const past30 = U.growthChartDays({ from: "2026-06-01", to: "2026-06-30" }, today)
  check("a past period keeps its last day", past30.days.length === 30 && past30.days.at(-1) === "2026-06-30")
  check("past half a year, drawn a week at a time", U.growthChartDays({ from: "2025-12-11", to: today }, today).weekly)
  check("a period that is only today shows today, as it has nothing else", U.growthChartDays({ from: today, to: today }, today).days.length === 1)
}

report()
