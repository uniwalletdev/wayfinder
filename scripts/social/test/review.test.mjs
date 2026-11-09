// Checks what the back office and the proxy rely on for social posts: how a
// post moves through review (src/lib/social/status.ts), which visits count
// and what is kept of them (src/lib/social/campaign.ts), the store links that
// carry a post's campaign, and the byte ranges a video player asks for
// (src/lib/social/range.ts).
//
// Run: node scripts/social/test/review.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../../src/lib/social/", import.meta.url)
const S = await import(fileURLToPath(new URL("status.ts", SRC)))
const C = await import(fileURLToPath(new URL("campaign.ts", SRC)))
const { parseRange } = await import(fileURLToPath(new URL("range.ts", SRC)))
const { group, check, report } = await import("../../nhs/test/harness.mjs")

group("review")
const to = (from, action, blocked = false) => {
  const r = S.applyAction(from, action, blocked)
  return r.status ?? `error:${r.error}`
}
check("a draft can be approved", to("needs-review", "approve") === "approved")
check("a blocked draft cannot", to("blocked", "approve", true) === "error:blocked")
check("nor a draft whose checks block", to("needs-review", "approve", true) === "error:blocked")
check("approving twice is refused", to("approved", "approve") === "error:not_reviewable")
check("a draft can be rejected", to("needs-review", "reject") === "rejected")
check("so can a blocked one", to("blocked", "reject", true) === "rejected")
check("and an approved one, before it goes out", to("approved", "reject") === "rejected")
check("a published post cannot be rejected", to("published", "reject") === "error:not_reviewable")
check("only an approved post can be marked published", to("approved", "published") === "published" && to("needs-review", "published") === "error:not_approved")
check("reopening an approved post sends it back to review", to("approved", "reopen") === "needs-review")
check("reopening one that breaks a rule leaves it blocked", to("rejected", "reopen", true) === "blocked")
check("a draft has nothing to reopen", to("needs-review", "reopen") === "error:not_decided")
check("editing an approved post's captions sends it back to review", S.afterEdit("approved", false) === "needs-review")
check("editing in a rule break blocks it", S.afterEdit("needs-review", true) === "blocked")
check("editing a published post leaves it published", S.afterEdit("published", false) === "published")
check("the generator may replace only undecided drafts", S.replaceable("needs-review") && S.replaceable("blocked") && !S.replaceable("approved") && !S.replaceable("rejected") && !S.replaceable("published"))
check("actions are recognised", S.isAction("approve") && !S.isAction("delete") && !S.isAction(undefined))

group("which visits count")
const q = (s) => new URLSearchParams(s)
const post = "utm_source=instagram&utm_medium=social&utm_campaign=2026-11-09-demo-great-ormond-street-hospital"
check("a post's link names its platform and post", JSON.stringify(C.parseCampaign(q(post))) === JSON.stringify({ source: "instagram", campaign: "2026-11-09-demo-great-ormond-street-hospital" }))
check("the profile link counts as bio", C.parseCampaign(q("utm_source=tiktok&utm_medium=social&utm_campaign=bio"))?.campaign === "bio")
check("another medium is not ours", C.parseCampaign(q("utm_source=instagram&utm_medium=cpc&utm_campaign=x")) === null)
check("an unknown platform is ignored", C.parseCampaign(q("utm_source=myspace&utm_medium=social&utm_campaign=x")) === null)
check("a campaign that is not a post id is ignored", C.parseCampaign(q("utm_source=instagram&utm_medium=social&utm_campaign=%3Cscript%3E")) === null)
check("an over-long campaign is ignored", C.parseCampaign(q(`utm_source=instagram&utm_medium=social&utm_campaign=${"a".repeat(101)}`)) === null)
const visit = (over = {}) => ({ method: "GET", path: "/hospitals/gosh", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", dest: "document", prefetch: false, ...over })
check("a person opening the page counts", C.isCountableVisit(visit()))
check("a link preview does not", !C.isCountableVisit(visit({ userAgent: "facebookexternalhit/1.1" })) && !C.isCountableVisit(visit({ userAgent: "LinkedInBot/1.0" })) && !C.isCountableVisit(visit({ userAgent: "TelegramBot (like TwitterBot)" })))
check("a prefetch does not", !C.isCountableVisit(visit({ prefetch: true })))
check("an image or script request does not", !C.isCountableVisit(visit({ dest: "image" })))
check("a request with no browser does not", !C.isCountableVisit(visit({ userAgent: null })) && !C.isCountableVisit(visit({ userAgent: "curl/8.0" })))
check("the API and the back office do not", !C.isCountableVisit(visit({ path: "/api/x" })) && !C.isCountableVisit(visit({ path: "/admin/social" })))
check("a POST does not", !C.isCountableVisit(visit({ method: "POST" })))
check("only the page is kept, not its query", C.visitPath("/hospitals/gosh?utm_source=x&name=me") === "/hospitals/gosh")
check("and not too much of it", C.visitPath(`/${"x".repeat(300)}`).length === 120)

group("store links")
const c = { source: "instagram", campaign: "2026-11-09-demo-gosh" }
const plain = C.storeLinks(null, "")
check("with no campaign, the plain store pages", plain.play === "https://play.google.com/store/apps/details?id=ai.findway.app" && /^https:\/\/apps\.apple\.com\/app\/id\d+$/.test(plain.apple))
const play = new URL(C.storeLinks(c, "").play)
check("Google Play is told the post", play.searchParams.get("id") === "ai.findway.app" && play.searchParams.get("referrer") === "utm_source=instagram&utm_medium=social&utm_campaign=2026-11-09-demo-gosh")
check("Apple gets no campaign without the provider token", !new URL(C.storeLinks(c, "").apple).searchParams.has("ct"))
const apple = new URL(C.storeLinks(c, "123456").apple)
check("with it, Apple is told the post", apple.searchParams.get("pt") === "123456" && apple.searchParams.get("ct") === "instagram-2026-11-09-demo-gosh" && apple.searchParams.get("mt") === "8")
check("Apple's campaign fits its 40 characters", new URL(C.storeLinks({ source: "facebook", campaign: "2026-11-09-first-visit-st-georges-hospital-tooting" }, "1").apple).searchParams.get("ct").length <= 40)
check("a link on the bio page carries the post on", C.withCampaign("/hospitals/gosh", c) === "/hospitals/gosh?utm_source=instagram&utm_medium=social&utm_campaign=2026-11-09-demo-gosh")
check("keeping the link's own query", C.withCampaign("/navigate?venue=gosh", c).startsWith("/navigate?venue=gosh&utm_source=instagram"))
check("the profile link for each platform", C.bioLink("https://findway.ai/", "tiktok") === "https://findway.ai/links?utm_source=tiktok&utm_medium=social&utm_campaign=bio")

group("byte ranges")
const r = (h, size = 1000, max) => JSON.stringify(parseRange(h, size, max))
check("a range from the start", r("bytes=0-99") === JSON.stringify({ start: 0, end: 99 }))
check("to the end", r("bytes=900-") === JSON.stringify({ start: 900, end: 999 }))
check("the last bytes", r("bytes=-100") === JSON.stringify({ start: 900, end: 999 }))
check("an end past the file is clipped", r("bytes=990-5000") === JSON.stringify({ start: 990, end: 999 }))
check("a long range is cut to a chunk", r("bytes=0-", 10_000_000, 1000) === JSON.stringify({ start: 0, end: 999 }))
check("a start past the file is refused", parseRange("bytes=1000-", 1000) === null)
check("several ranges are refused", parseRange("bytes=0-1,5-6", 1000) === null)
check("no header, no range", parseRange(null, 1000) === null && parseRange("bytes=-", 1000) === null)

report()
