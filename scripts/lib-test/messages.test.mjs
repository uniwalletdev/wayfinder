// Checks messages to customers and app users (src/lib/messages): who an email
// may go to, what a message may carry, how it is drawn, what a failed send
// means, and that delivery reports are really from the email service.
//
// Run: node scripts/lib-test/messages.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"
import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const SRC = new URL("../../src/lib/", import.meta.url)
const M = await import(fileURLToPath(new URL("messages/rules.ts", SRC)))
const W = await import(fileURLToPath(new URL("messages/webhook.ts", SRC)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("who gets an email")
{
  const c = (org, email) => ({ org, email })
  const r = M.pickRecipients(
    [c("A", "Sam@Trust.nhs.uk"), c("B", "sam@trust.nhs.uk"), c("C", "someone@gmail.com"), c("D", "gone@trust.nhs.uk"), c("E", "not an email")],
    new Set(["gone@trust.nhs.uk"]),
  )
  check("one email per person, first hospital wins", r.send.length === 1 && r.send[0].org === "A" && r.send[0].email === "sam@trust.nhs.uk")
  check("personal addresses are left out and counted", r.personal === 1)
  check("someone who unsubscribed is left out and counted", r.optedOut === 1)
  check("unfinished sign-ups are in no audience", Object.values(M.EMAIL_STATUSES).flat().every((s) => s !== "pending" && s !== "review"))
  check("every email audience has its statuses", M.AUDIENCES.email.every((a) => M.EMAIL_STATUSES[a.value]?.length))
}

group("what a message may carry")
{
  const base = { channel: "email", audience: "customers", title: "Hi", body: "Hello" }
  check("a plain email", M.parseMessage(base).ok)
  check("not to an audience of another kind", !M.parseMessage({ ...base, audience: "news" }).ok)
  check("not without words", !M.parseMessage({ ...base, title: " " }).ok && !M.parseMessage({ ...base, body: "" }).ok)
  check("a subject is one line", M.parseMessage({ ...base, title: "a\r\nBcc: x" }).message.title === "a Bcc: x")
  check("a banner has a short limit", !M.parseMessage({ channel: "banner", audience: "everyone", title: "t", body: "x".repeat(161) }).ok)
  check("{hospital} only in email", M.parseMessage({ ...base, body: "Hi {hospital}" }).ok && !M.parseMessage({ channel: "push", audience: "news", title: "t", body: "Hi {hospital}" }).ok)
  check("a link needs its button's words", !M.parseMessage({ ...base, linkUrl: "https://findway.ai" }).ok && M.parseMessage({ ...base, linkUrl: "https://findway.ai", linkLabel: "Open" }).ok)
  check("https or a page of this site", M.safeLink("https://x.org/a") === "https://x.org/a" && M.safeLink("/hospitals") === "/hospitals")
  check("nothing else", ["http://x.org", "javascript:alert(1)", "//evil.com", "/\\evil.com", "https://u:p@x.org", "x.org"].every((l) => M.safeLink(l) === null))
  const app = (audience, linkUrl) => M.parseMessage({ channel: "banner", audience, title: "t", body: "b", linkUrl, linkLabel: "Go" }).ok
  check("the apps never lead to paying", !app("everyone", "/for-hospitals") && !app("apps", "https://findway.ai/for-hospitals") && app("website", "/for-hospitals"))
}

group("templates")
{
  check("every one fits an email", M.TEMPLATES.every((t) => M.parseMessage({ channel: "email", audience: "customers", title: t.title, body: t.email }).ok))
  check("every short one fits a banner and a notification", M.TEMPLATES.filter((t) => t.short).every((t) => M.parseMessage({ channel: "banner", audience: "everyone", title: t.title, body: t.short }).ok && M.parseMessage({ channel: "push", audience: "news", title: t.title, body: t.short }).ok))
}

group("when")
{
  const now = Date.UTC(2026, 11, 25)
  check("nothing chosen is now", M.parseWhen(null, now).at.getTime() === now)
  check("not the past, nonsense or years away", !M.parseWhen("2026-12-24T00:00:00Z", now).ok && !M.parseWhen("soon", now).ok && !M.parseWhen("2028-12-25T00:00:00Z", now).ok)
  check("next week", M.parseWhen("2027-01-01T09:00:00Z", now).ok)
}

group("the email")
{
  const e = M.renderEmail({ title: "Hi {hospital}", body: "Dear {hospital}\n\n<b>x</b>", linkLabel: "Open", linkUrl: "/hospitals" }, "St $& <Mary>", "https://www.findway.ai", "https://www.findway.ai/unsubscribe?r=1")
  check("the hospital's name is filled in exactly", e.subject === "Hi St $& <Mary>" && e.text.startsWith("Dear St $& <Mary>"))
  check("nothing typed becomes HTML", !e.html.includes("<b>") && !e.html.includes("<Mary>") && e.html.includes("St $&amp; &lt;Mary&gt;"))
  check("a page of this site becomes a full address", e.html.includes('href="https://www.findway.ai/hospitals"'))
  check("both versions can unsubscribe and say who sent it", [e.html, e.text].every((s) => s.includes("/unsubscribe?r=1") && s.includes("Universal Wallet Ltd")))
}

group("phones")
{
  const ios = "AB".repeat(32)
  check("an iPhone's token", M.parsePushChoice({ platform: "ios", token: ios, news: true })?.token === ios.toLowerCase())
  check("a choice not made is no", M.parsePushChoice({ platform: "ios", token: ios }).news === false && M.parsePushChoice({ platform: "ios", token: ios, news: "yes" }).news === false)
  check("junk is refused", !M.parsePushChoice({ platform: "ios", token: "../../x" }) && !M.parsePushChoice({ platform: "web", token: ios }) && !M.parsePushChoice(null))
}

group("what a failure means")
{
  check("a phone that is gone is forgotten", M.apnsFailure(410, "Unregistered") === "gone" && M.apnsFailure(400, "BadDeviceToken") === "gone" && M.fcmFailure(404, "UNREGISTERED") === "gone")
  check("a wrong key stops the send, and forgets nobody", M.apnsFailure(403, "InvalidProviderToken") === "setup" && M.fcmFailure(403, "") === "setup" && M.resendFailure(401) === "setup")
  check("busy or down is tried again", [M.apnsFailure(429, ""), M.fcmFailure(503, ""), M.resendFailure(429), M.resendFailure(0)].every((f) => f === "retry"))
  check("a refused address is not", M.resendFailure(422) === "failed")
}

group("delivery reports")
{
  const secret = `whsec_${Buffer.from("a".repeat(24)).toString("base64")}`
  const now = 1_800_000_000
  const body = '{"type":"email.delivered"}'
  const sig = (b, t = now) => `v1,${createHmac("sha256", Buffer.from("a".repeat(24))).update(`id.${t}.${b}`).digest("base64")}`
  const ok = (over = {}, b = body) => W.verifyWebhook(b, { id: "id", timestamp: String(now), signature: sig(body), ...over }, secret, now)
  check("a signed report is taken", ok() && ok({ signature: `v1,AAAA ${sig(body)}` }))
  check("a changed, unsigned or old one is not", !ok({}, body + " ") && !ok({ signature: null }) && !ok({ signature: "v1,AAAA" }) && !ok({ timestamp: String(now - 600), signature: sig(body, now - 600) }))
  const us = "Findway <hello@news.findway.ai>"
  const ev = (type, extra = {}, sender = us) => W.emailEvent({ type, data: { email_id: "e1", from: us, to: ["A@b.org"], ...extra } }, sender)
  check("a dead address stops, a full mailbox does not", ev("email.bounced", { bounce: { type: "Permanent" } }).stop === "bounce" && ev("email.bounced", { bounce: { type: "Transient" } }).stop === null)
  check("a spam report stops", ev("email.complained").stop === "complaint" && ev("email.complained").to === "a@b.org")
  check("anything else is ignored", ev("email.opened") === null && W.emailEvent(null, us) === null)
  const from = (f, sender) => ev("email.complained", { from: f }, sender)
  check("our own sender is taken, however it is written", from("hello@NEWS.findway.ai") && from(us, "hello@news.findway.ai"))
  check("another domain on the same Resend account is ignored", ["Uniwallet <hi@uniwallet.ai>", "hi@findway.ai", "hi@news.findway.ai.evil.com", "hello@news.findway.ai <hi@uniwallet.ai>", undefined].every((f) => W.emailEvent({ type: "email.complained", data: { email_id: "e1", to: ["a@b.org"], from: f } }, us) === null))
  check("with no sender set, nothing is taken", W.emailEvent({ type: "email.complained", data: { email_id: "e1", from: us, to: ["a@b.org"] } }, undefined) === null)
}

group("the tables")
{
  const sql = readFileSync(new URL("../../db/migrations/0019_messages.sql", import.meta.url), "utf8").replace(/\r/g, "")
  const db = readFileSync(new URL("db.ts", SRC), "utf8").replace(/\r/g, "")
  check("the migration and the app's own schema match", db.includes(sql.slice(sql.indexOf("create table")).trim()))
}

report()
