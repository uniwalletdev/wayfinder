// Checks the funding finder's rules (docs/funding.md): the facts a draft may
// use (src/lib/funding/profile.ts), what the finder may add
// (src/lib/funding/opportunities.ts), how ChatGPT is asked and its answer read
// (src/lib/funding/finder.ts), Run now (src/lib/funding/run.ts), and who in
// the back office may see it.
//
// Run: node scripts/lib-test/funding.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const P = await import(fileURLToPath(new URL("funding/profile.ts", SRC)))
const O = await import(fileURLToPath(new URL("funding/opportunities.ts", SRC)))
const F = await import(fileURLToPath(new URL("funding/finder.ts", SRC)))
const N = await import(fileURLToPath(new URL("funding/run.ts", SRC)))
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

group("asking ChatGPT")
{
  const req = F.finderRequest("sk-test", "gpt-test", F.finderInstructions("2026-11-16"), F.finderInput([{ question: "Revenue", answer: "" }, { question: "Website", answer: "https://findway.ai" }], [{ name: "SBRI 30", url: "https://sbrihealthcare.co.uk/c/30" }], "from the page"))
  const body = JSON.parse(req.init.body)
  check("it goes to OpenAI's Responses API with the key", req.url === "https://api.openai.com/v1/responses" && req.init.headers.Authorization === "Bearer sk-test")
  check("with web search, and the model asked for", body.tools.some((t) => t.type === "web_search") && body.model === "gpt-test")
  check("asking for the answer in the schema", body.text.format.type === "json_schema" && body.text.format.strict === true && body.text.format.schema.required.includes("opportunities"))
  check("an empty fact is shown as [blank], never left out", body.input.includes("- Revenue: [blank]") && body.input.includes("- Website: https://findway.ai"))
  check("pages already listed are named so they are not suggested again", body.input.includes("https://sbrihealthcare.co.uk/c/30"))
  check("the note from the back office is passed on", body.input.includes("from the page"))
  check("the instructions carry today's date, the worldwide search and the no-applying rule", body.instructions.includes("2026-11-16") && /worldwide/.test(body.instructions) && /never apply/.test(body.instructions))
  const plain = JSON.parse(F.finderRequest("k", "m", "rules", "input", false).init.body)
  check("the fallback asks for plain JSON instead of a schema", !plain.text && /one JSON object only/.test(plain.instructions))
  check("every field ChatGPT returns is required (strict schemas need it)", F.FINDER_SCHEMA.properties.opportunities.items.required.length === Object.keys(F.FINDER_SCHEMA.properties.opportunities.items.properties).length)
}

group("reading ChatGPT's answer")
{
  const body = { output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text: '{"a":' }, { type: "output_text", text: "1}" }] }] }
  check("the text is every output_text part of its messages", F.responseText(body) === '{"a":1}')
  check("no output reads as empty", F.responseText({}) === "" && F.responseText(null) === "")
  const item = (o) => ({ name: "EIC Accelerator", url: "https://eic.ec.europa.eu/accelerator", kind: "grant", amount: "", nextDate: "", dateNote: "", fit: 4, why: "UK SME eligible, grant only", draft: "", ...o })
  const answer = JSON.stringify({
    opportunities: [
      item(),
      item({ name: "Listed already", url: "https://www.sbrihealthcare.co.uk/c/30/" }),
      item({ name: "Insecure", url: "http://example.org/fund" }),
      item({ name: "Twice", url: "https://eic.ec.europa.eu/accelerator?utm_source=x" }),
      item({ name: "With a draft", url: "https://example.org/a", nextDate: "2027-01-20", dateNote: "Deadline", draft: "Q1. …\n[blank]" }),
    ],
    regions: ["UK", "EU", 5],
    summary: "Two found.",
  })
  const r = F.readFinderAnswer(`Here you go:\n${answer}\n`, ["https://sbrihealthcare.co.uk/c/30"])
  check("the answer is read even with words around the JSON", r.ok)
  check("good ones are kept; listed, insecure and repeated ones are left out with a reason", r.good.map((o) => o.name).join() === "EIC Accelerator,With a draft" && r.rejected.map((x) => x.name).join() === "Listed already,Insecure,Twice")
  check("empty strings become missing values, so a row with no draft starts as New", r.good[0].amount === null && r.good[0].draft === null && r.good[0].nextDate === null)
  check("a draft and a date are kept", r.good[1].draft.startsWith("Q1.") && r.good[1].nextDate === "2027-01-20")
  check("regions are strings only; the summary is kept", r.regions.join() === "UK,EU" && r.summary === "Two found.")
  check("an unreadable answer says so", !F.readFinderAnswer("no json here", []).ok)
  const many = JSON.stringify({ opportunities: Array.from({ length: 14 }, (_, i) => item({ name: `F${i}`, url: `https://example.org/${i}` })), regions: [], summary: "" })
  check("at most 10 are kept a run", F.readFinderAnswer(many, []).good.length === 10)
  const weak = F.readFinderAnswer(JSON.stringify({ opportunities: [item({ name: "Fintech accelerator", url: "https://example.org/fintech", fit: 2 }), item({ name: "Unscored", url: "https://example.org/unscored", fit: null }), item({ name: "Worth a look", url: "https://example.org/look", fit: 3 })], regions: [], summary: "" }), [])
  check("anything scored below 3 is left out, whatever ChatGPT says", weak.good.map((o) => o.name).join() === "Worth a look" && weak.rejected.some((x) => x.name === "Fintech accelerator" && /below 3/.test(x.reason)))
  check("an opportunity with no fit score is left out", weak.rejected.some((x) => x.name === "Unscored" && /no fit/.test(x.reason)))
  const rules = F.finderInstructions("2026-11-17")
  check("ChatGPT is told what never to suggest", /calls for experts/.test(rules) && /universities, research organisations/.test(rules) && /fintech/.test(rules) && /below 3/.test(rules))
  const past = F.dropPast([{ name: "Old", nextDate: "2026-11-01" }, { name: "New", nextDate: "2026-12-01" }, { name: "Rolling", nextDate: null }], "2026-11-16")
  check("a date already past is dropped", past.kept.map((o) => o.name).join() === "New,Rolling" && past.dropped.join() === "Old")
}

group("the answer helper")
{
  const A = await import(fileURLToPath(new URL("funding/answers.ts", SRC)))
  check("pasted questions are kept, tidied", (() => { const c = A.cleanQuestions("  1. What do you do?\r\n\r\n\r\n\r\n2. Who pays? (100 words)  "); return c.ok && c.text === "1. What do you do?\n\n2. Who pays? (100 words)" })())
  check("nothing pasted, or too little, says what to do", !A.cleanQuestions("").ok && !A.cleanQuestions("   hi  ").ok && !A.cleanQuestions(undefined).ok && /Paste/.test(A.cleanQuestions("").reason))
  check("a whole long form is refused with a way forward", (() => { const c = A.cleanQuestions("Q? ".repeat(5000)); return !c.ok && /one section/.test(c.reason) })())
  const input = A.answerInput({ name: "EIC Accelerator", url: "https://eic.ec.europa.eu/x", why: "UK SMEs eligible" }, [{ question: "Revenue", answer: "" }, { question: "Website", answer: "https://findway.ai" }], "1. What is your innovation?")
  check("the funder, the facts and the questions all reach ChatGPT", input.includes("EIC Accelerator") && input.includes("- Revenue: [blank]") && input.includes("- Website: https://findway.ai") && input.includes("1. What is your innovation?"))
  check("ChatGPT is told to use only the facts, keep to limits, and leave declarations to the founder", /ONLY the facts/.test(A.ANSWER_INSTRUCTIONS) && /word or character limit/.test(A.ANSWER_INSTRUCTIONS) && /\[founder to complete\]/.test(A.ANSWER_INSTRUCTIONS) && /Check eligibility:/.test(A.ANSWER_INSTRUCTIONS))
  const req = A.answerRequest("sk-x", "m", "input")
  const body = JSON.parse(req.init.body)
  check("the request goes to the Responses API, with no web search", req.url === "https://api.openai.com/v1/responses" && req.init.headers.Authorization === "Bearer sk-x" && !body.tools && body.instructions === A.ANSWER_INSTRUCTIONS)
  check("not set up says what to add", /OPENAI_API_KEY/.test(A.ANSWERS_NOT_SET_UP))
}

group("Run now")
{
  const now = Date.parse("2026-11-16T12:00:00Z")
  check("no earlier run: start at once", N.cooldownLeft(null, now) === 0)
  check("a run 5 minutes ago: wait 10 more", N.cooldownLeft("2026-11-16T11:55:00Z", now) === 10)
  check("a run 20 minutes ago: start at once", N.cooldownLeft("2026-11-16T11:40:00Z", now) === 0)
  check("a nonsense time does not block", N.cooldownLeft("not a date", now) === 0)
  check("pressed 5 minutes ago and no report since: still running", N.stillRunning("2026-11-16T11:55:00Z", "2026-11-09T07:50:00Z", now))
  check("a report after the press: finished", !N.stillRunning("2026-11-16T11:40:00Z", "2026-11-16T11:52:00Z", now))
  check("pressed over half an hour ago: no longer shown as running", !N.stillRunning("2026-11-16T11:20:00Z", null, now))
  check("never pressed: not running", !N.stillRunning(null, null, now))
  check("GitHub's refusals read as what to do", /expired/.test(N.dispatchFailure(401)) && /Actions read and write/.test(N.dispatchFailure(403)) && /on main/.test(N.dispatchFailure(404)) && /Try again/.test(N.dispatchFailure(500)) && /Try again/.test(N.dispatchFailure(undefined)))
  check("not set up says what to add", /GITHUB_DISPATCH_TOKEN/.test(N.RUN_NOT_SET_UP))
}

group("who sees funding")
{
  check("owners and admins see and edit it", R.can("owner", "funding.view") && R.can("admin", "funding.edit"))
  check("editors and viewers do not see it", !R.can("editor", "funding.view") && !R.can("viewer", "funding.view"))
}

report()
