// Checks the funding finder's rules (docs/funding.md): the facts a draft may
// use (src/lib/funding/profile.ts), what the finder may add
// (src/lib/funding/opportunities.ts), the token that lets it in
// (src/lib/funding/token.ts), and who in the back office may see it.
//
// Run: node scripts/lib-test/funding.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const P = await import(fileURLToPath(new URL("funding/profile.ts", SRC)))
const O = await import(fileURLToPath(new URL("funding/opportunities.ts", SRC)))
const T = await import(fileURLToPath(new URL("funding/token.ts", SRC)))
const R = await import(fileURLToPath(new URL("backoffice/roles.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("the facts a draft may use")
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

group("what the finder may add")
{
  const good = { name: " Innovate UK Smart ", url: "https://apply-for-innovation-funding.service.gov.uk/competition/123/overview#top", kind: "grant", fit: 4, nextDate: "2027-01-14", amount: "Up to £500k", why: "UK SME, health tech" }
  const c = O.checkOpportunity(good)
  check("a complete opportunity is accepted", c.ok)
  check("its name is trimmed and the link loses its #fragment", c.ok && c.value.name === "Innovate UK Smart" && !c.value.url.includes("#"))
  check("it starts as New without a draft", c.ok && O.initialStatus(c.value) === "new")
  check("and as Draft ready with one", O.initialStatus({ draft: "Q1: …" }) === "ready")
  check("a name is required", !O.checkOpportunity({ ...good, name: "  " }).ok)
  check("a plain http link is refused", !O.checkOpportunity({ ...good, url: "http://example.com/grant" }).ok)
  check("a link with credentials in it is refused", !O.checkOpportunity({ ...good, url: "https://user:pass@example.com/" }).ok)
  check("a javascript: link is refused", !O.checkOpportunity({ ...good, url: "javascript:alert(1)" }).ok)
  check("an unknown kind is refused", !O.checkOpportunity({ ...good, kind: "loan" }).ok)
  check("fit must be 1 to 5", !O.checkOpportunity({ ...good, fit: 0 }).ok && !O.checkOpportunity({ ...good, fit: 6 }).ok && !O.checkOpportunity({ ...good, fit: 3.5 }).ok)
  check("no fit is fine", O.checkOpportunity({ ...good, fit: undefined }).ok)
  check("a date must exist", !O.checkOpportunity({ ...good, nextDate: "2027-02-30" }).ok && !O.checkOpportunity({ ...good, nextDate: "14/01/2027" }).ok)
  check("no date is fine (rolling)", O.checkOpportunity({ ...good, nextDate: "" }).ok && O.checkOpportunity({ ...good, nextDate: null }).ok)
  const long = O.checkOpportunity({ ...good, draft: "x".repeat(O.MAX_DRAFT_LENGTH + 50), why: "y".repeat(2000) })
  check("a long draft and reason are cut to size", long.ok && long.value.draft.length === O.MAX_DRAFT_LENGTH && long.value.why.length === 1000)
  check("anything but an object is refused", !O.checkOpportunity(null).ok && !O.checkOpportunity("x").ok && !O.checkOpportunity([good]).ok)
}

group("the same page is one opportunity")
{
  const k = (u) => O.urlKey(u)
  check("www. and a trailing slash do not matter", k("https://www.example.com/fund/") === k("https://example.com/fund"))
  check("tracking parameters do not matter", k("https://example.com/fund?utm_source=x&ref=y") === k("https://example.com/fund"))
  check("other parameters do", k("https://example.com/fund?id=1") !== k("https://example.com/fund?id=2"))
  check("the host is not case-sensitive", k("https://Example.COM/fund") === k("https://example.com/fund"))
  check("different pages differ", k("https://example.com/a") !== k("https://example.com/b"))
}

group("statuses")
{
  check("every status has a label", O.STATUSES.every((s) => typeof O.STATUS_LABELS[s] === "string"))
  check("every kind has a label", O.KINDS.every((k) => typeof O.KIND_LABELS[k] === "string"))
  check("open statuses are statuses", O.OPEN_STATUSES.every(O.isStatus))
  check("isStatus refuses the unknown", !O.isStatus("approved") && !O.isStatus(undefined))
}

group("the finder's token")
{
  const token = "f".repeat(20) + "0123456789abcdef"
  check("the right bearer token opens it", T.tokenMatches(`Bearer ${token}`, token))
  check("any case of Bearer, and spaces around it", T.tokenMatches(`  bearer   ${token} `, token))
  check("a wrong token does not", !T.tokenMatches(`Bearer ${token}x`, token) && !T.tokenMatches("Bearer nope", token))
  check("no header does not", !T.tokenMatches(null, token) && !T.tokenMatches("", token) && !T.tokenMatches(token, token))
  check("with no token configured, nothing opens it", !T.tokenMatches("Bearer ", "") && !T.tokenMatches("Bearer x", undefined))
  check("a short configured token is refused outright", !T.agentTokenConfigured("short-token") && !T.tokenMatches("Bearer short-token", "short-token"))
  check("a long one counts as configured", T.agentTokenConfigured(token))
  const d = T.describeAuth(`Bearer ${token}`)
  check("a refusal reports the scheme and length sent, not the characters", d.sent === "bearer" && d.length === token.length && Object.keys(d).join() === "sent,length")
  check("no header, and a header that is not Bearer, are told apart", T.describeAuth(null).sent === "none" && T.describeAuth("Basic abc").sent === "other" && T.describeAuth("Basic abc").length === 0)
  check("the configured length ignores spaces around it", T.configuredLength(`  ${token} \n`) === token.length && T.configuredLength(undefined) === 0)
}

group("Run now")
{
  const N = await import(fileURLToPath(new URL("funding/run.ts", SRC)))
  const url = "https://api.anthropic.com/v1/claude_code/routines/trig_01BowF49Taxr88u5dQw1Re7E/fire"
  const token = "sk-ant-oat01-abcdefghijklmnopqrstuvwxyz"
  const good = N.runConfig({ FUNDING_RUN_URL: ` ${url} `, FUNDING_RUN_TOKEN: token })
  check("the routine's fire URL and token are accepted, trimmed", good.ok && good.url === url && good.token === token)
  check("neither set: not set up", N.runConfig({}).problem === "missing")
  check("a URL that is not Anthropic's fire endpoint is refused", N.runConfig({ FUNDING_RUN_URL: "https://example.com/v1/claude_code/routines/trig_01BowF49Taxr88u5dQw1Re7E/fire", FUNDING_RUN_TOKEN: token }).problem === "bad_url")
  check("so is http, or a URL with more after /fire", N.runConfig({ FUNDING_RUN_URL: url.replace("https", "http"), FUNDING_RUN_TOKEN: token }).problem === "bad_url" && N.runConfig({ FUNDING_RUN_URL: url + "/x", FUNDING_RUN_TOKEN: token }).problem === "bad_url")
  check("a token that is not a routine token is refused", N.runConfig({ FUNDING_RUN_URL: url, FUNDING_RUN_TOKEN: "hunter2" }).problem === "bad_token")
  check("every problem has words for the page", ["missing", "bad_url", "bad_token"].every((p) => typeof N.RUN_PROBLEMS[p] === "string"))
  const now = Date.parse("2026-11-16T12:00:00Z")
  check("no earlier run: start at once", N.cooldownLeft(null, now) === 0)
  check("a run 5 minutes ago: wait 10 more", N.cooldownLeft("2026-11-16T11:55:00Z", now) === 10)
  check("a run 20 minutes ago: start at once", N.cooldownLeft("2026-11-16T11:40:00Z", now) === 0)
  check("a nonsense time does not block", N.cooldownLeft("not a date", now) === 0)
  const req = N.fireRequest(url, token, "x".repeat(5000))
  const h = req.init.headers
  check("the request posts to the fire URL with the token and a version", req.url === url && req.init.method === "POST" && h.Authorization === `Bearer ${token}` && !!h["anthropic-version"])
  check("its note is short", JSON.parse(req.init.body).text.length === 2000)
  check("pressed 5 minutes ago and no report since: still running", N.stillRunning("2026-11-16T11:55:00Z", "2026-11-09T07:50:00Z", now))
  check("a report after the press: finished", !N.stillRunning("2026-11-16T11:40:00Z", "2026-11-16T11:52:00Z", now))
  check("pressed over half an hour ago: no longer shown as running", !N.stillRunning("2026-11-16T11:20:00Z", null, now))
  check("never pressed: not running", !N.stillRunning(null, null, now))
  check("refusals read as what to do", /new token/.test(N.fireFailure(401)) && /paused/.test(N.fireFailure(400)) && /too often/.test(N.fireFailure(429)) && /try again/i.test(N.fireFailure(500)))
}

group("who sees funding")
{
  check("owners and admins see and edit it", R.can("owner", "funding.view") && R.can("admin", "funding.edit"))
  check("editors and viewers do not see it", !R.can("editor", "funding.view") && !R.can("viewer", "funding.view"))
}

report()
