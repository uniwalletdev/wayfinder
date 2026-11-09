// Checks the direct connections to each platform (src/lib/social/accounts.ts
// and payload.ts): the sign-in links, the state that proves a sign-in came
// back to the browser that started it, the encryption of stored tokens, and
// what Instagram, YouTube, LinkedIn and TikTok are sent.
//
// Run: node scripts/social/test/connectors.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("../../lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)

const A = await import(fileURLToPath(new URL("../../../src/lib/social/accounts.ts", import.meta.url)))
const P = await import(fileURLToPath(new URL("../../../src/lib/social/payload.ts", import.meta.url)))
const { group, check, report } = await import("../../nhs/test/harness.mjs")

const SECRET = "s".repeat(40)
const REDIRECT = "https://findway.ai/api/admin/social/connect/meta/callback"

group("which platform each connection covers")
check("Meta covers Instagram and Facebook", A.providerOf("instagram") === "meta" && A.providerOf("facebook") === "meta")
check("the others their own", A.providerOf("youtube") === "youtube" && A.providerOf("linkedin") === "linkedin" && A.providerOf("tiktok") === "tiktok")
check("an unknown platform has none", A.providerOf("myspace") === null)
check("every platform has a connection", ["instagram", "tiktok", "youtube", "facebook", "linkedin"].every((p) => A.providerOf(p)))
check("each app needs an id and a secret", Object.values(A.PROVIDER_INFO).every((i) => i.env.length === 2 && i.env.every((e) => /^[A-Z_]+$/.test(e))))
check("the redirect address", A.redirectUri("https://findway.ai/", "meta") === REDIRECT)

group("sign-in links")
const link = (p, o = {}) => new URL(A.authorizeUrl(p, { clientId: "id1", redirectUri: REDIRECT, state: "st", env: {}, ...o }))
const meta = link("meta")
check("Meta: Facebook's dialog", meta.origin === "https://www.facebook.com" && meta.pathname.endsWith("/dialog/oauth"))
check("Meta: posting to the Page and Instagram", ["pages_manage_posts", "instagram_content_publish", "pages_show_list"].every((s) => meta.searchParams.get("scope").split(",").includes(s)))
check("Meta: the state and the way back", meta.searchParams.get("state") === "st" && meta.searchParams.get("redirect_uri") === REDIRECT && meta.searchParams.get("client_id") === "id1")
const metaCfg = new URL(A.authorizeUrl("meta", { clientId: "id1", redirectUri: REDIRECT, state: "st", metaConfigId: "cfg123", env: {} }))
check("Meta with a login configuration: config_id, no scope list", metaCfg.searchParams.get("config_id") === "cfg123" && !metaCfg.searchParams.has("scope"))
check("Meta without one: the scope list", meta.searchParams.has("scope") && !meta.searchParams.has("config_id"))
const yt = link("youtube")
check("YouTube: Google's sign-in, upload scope", yt.origin === "https://accounts.google.com" && yt.searchParams.get("scope").includes("youtube.upload"))
check("YouTube: always a refresh token, and the account chooser", yt.searchParams.get("access_type") === "offline" && yt.searchParams.get("prompt") === "select_account consent")
const li = link("linkedin")
check("LinkedIn: posting as the person by default", li.searchParams.get("scope").split(" ").includes("w_member_social") && !li.searchParams.get("scope").includes("organization"))
check("LinkedIn: as the company Page once approved", link("linkedin", { linkedinOrganisation: true }).searchParams.get("scope").includes("w_organization_social"))
const tt = link("tiktok")
check("TikTok: client_key, posting scope", tt.searchParams.get("client_key") === "id1" && tt.searchParams.get("scope").includes("video.publish"))
check("a test server only outside production", A.host("graph", { SOCIAL_TEST_API: "http://localhost:5600" }) === "http://localhost:5600/graph" && A.host("graph", { SOCIAL_TEST_API: "http://x", NODE_ENV: "production" }) === "https://graph.facebook.com")
check("LinkedIn's version is two months back", A.linkedinVersion(new Date("2026-11-04T00:00:00Z")) === "202609" && A.linkedinVersion(new Date("2026-01-15T00:00:00Z")) === "202511")

group("the state that comes back")
const t0 = Date.parse("2026-11-04T10:00:00Z")
const st = A.newState()
const cookie = A.stateCookie("meta", st, SECRET, t0)
check("states are random", st !== A.newState() && st.length >= 20)
check("the one this browser started passes", A.checkState(cookie, "meta", st, SECRET, t0 + 60_000))
check("not after ten minutes", !A.checkState(cookie, "meta", st, SECRET, t0 + 11 * 60_000))
check("not for another platform", !A.checkState(cookie, "youtube", st, SECRET, t0))
check("not with another state", !A.checkState(cookie, "meta", "other", SECRET, t0))
check("not without the cookie", !A.checkState(undefined, "meta", st, SECRET, t0))
check("not with an edited cookie", !A.checkState(cookie.replace(/\.(\d+)\./, (_m, n) => `.${Number(n) + 9999}.`), "meta", st, SECRET, t0))
check("not under another secret", !A.checkState(cookie, "meta", st, "t".repeat(40), t0))

group("stored tokens")
const sealed = A.seal({ pageToken: "EAAB-secret", pageId: "123" }, SECRET)
check("sealed tokens do not show the token", !sealed.includes("EAAB-secret") && sealed.startsWith("v1."))
check("they open with the secret", A.unseal(sealed, SECRET)?.pageToken === "EAAB-secret")
check("not with another", A.unseal(sealed, "x".repeat(40)) === null)
check("an altered one does not open", A.unseal(sealed.slice(0, -3) + "AAA", SECRET) === null)
check("sealing twice differs", A.seal({ a: 1 }, SECRET) !== A.seal({ a: 1 }, SECRET))
check("the secret must be 32 characters", A.secretOk("x".repeat(32)) && !A.secretOk("short") && !A.secretOk(undefined))
check("the media key differs from the secret", A.mediaKey(SECRET) !== SECRET && A.mediaKey(SECRET).length === 64 && A.mediaKey("") === "")

group("what each platform is sent")
const names = ["card-1.png", "slide-10.png", "slide-2.png", "slide-1.png", "slide-1.jpg", "slide-2.jpg", "slide-10.jpg"]
check("slides in order, as JPEG when drawn so", JSON.stringify(P.pickMedia(names).images) === JSON.stringify(["slide-1.jpg", "slide-2.jpg", "slide-10.jpg"]))
check("PNG when there is no JPEG", JSON.stringify(P.pickMedia(["slide-2.png", "slide-1.png"]).images) === JSON.stringify(["slide-1.png", "slide-2.png"]))
check("a video wins, cards are never sent", P.pickMedia(["card-1.png", "video.mp4"]).video === "video.mp4" && P.pickMedia(["card-1.png", "video.mp4"]).images.length === 0)
check("at most ten images (Instagram's carousel)", P.pickMedia(Array.from({ length: 14 }, (_, i) => `slide-${i + 1}.jpg`)).images.length === 10)
const ym = P.youtubeMetadata("A <b>title</b> " + "x".repeat(120), "Caption <here>", "public")
check("YouTube: 100-character title without angle brackets", ym.snippet.title.length === 100 && !/[<>]/.test(ym.snippet.title))
check("YouTube: marked as a Short, public, not for children", ym.snippet.description.endsWith("#Shorts") && ym.status.privacyStatus === "public" && ym.status.selfDeclaredMadeForKids === false)
check("YouTube: an unknown privacy is public", P.youtubeMetadata("t", "c", "everyone").status.privacyStatus === "public")
check("TikTok: private until audited", P.tiktokPrivacy(["PUBLIC_TO_EVERYONE", "SELF_ONLY"], false) === "SELF_ONLY")
check("TikTok: public once audited", P.tiktokPrivacy(["PUBLIC_TO_EVERYONE", "SELF_ONLY"], true) === "PUBLIC_TO_EVERYONE")
check("TikTok: photo title is the first line, 90 characters", P.tiktokPhotoTitle("First line " + "y".repeat(100) + "\nsecond") .length === 90 && !P.tiktokPhotoTitle("One\nTwo").includes("Two"))
check("LinkedIn: markup characters escaped", P.littleText("Ward (Level 2) [new] @team a_b *x*") === "Ward \\(Level 2\\) \\[new\\] \\@team a\\_b \\*x\\*")
check("LinkedIn: hashtags still link", P.littleText("Hello #healthtech #patientexperience") === "Hello {hashtag|\\#|healthtech} {hashtag|\\#|patientexperience}")
check("LinkedIn: a lone # is just escaped", P.littleText("Room # 4") === "Room \\# 4")
const lp = P.linkedinPost("urn:li:person:x", "Hi (there)", P.linkedinContent("image", ["urn:li:image:1", "urn:li:image:2"], "T"))
check("LinkedIn: a public post by the author", lp.author === "urn:li:person:x" && lp.visibility === "PUBLIC" && lp.lifecycleState === "PUBLISHED" && lp.commentary === "Hi \\(there\\)")
check("LinkedIn: several images as multiImage", lp.content.multiImage.images.length === 2)
check("LinkedIn: one image as media", P.linkedinContent("image", ["urn:li:image:1"], "T").media.id === "urn:li:image:1")
check("LinkedIn: a video with its title", P.linkedinContent("video", ["urn:li:video:1"], "T").media.title === "T")
check("LinkedIn: no media, no content", P.linkedinContent("image", [], "T") === null && !("content" in P.linkedinPost("a", "b", null)))
check("LinkedIn: video parts as byte ranges", JSON.stringify(P.slices([{ firstByte: 0, lastByte: 99 }, { firstByte: 100, lastByte: 149 }])) === JSON.stringify([[0, 100], [100, 150]]))

group("what Meta must have granted")
const all = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_manage_posts", "pages_read_engagement"]
check("everything granted: nothing missing", A.missingPermissions("instagram", all).length === 0 && A.missingPermissions("facebook", all).length === 0)
check("Instagram without publishing permission", JSON.stringify(A.missingPermissions("instagram", ["instagram_basic", "pages_show_list"])) === JSON.stringify(["instagram_content_publish"]))
check("Facebook without posting permission", JSON.stringify(A.missingPermissions("facebook", ["pages_show_list", "instagram_content_publish"])) === JSON.stringify(["pages_manage_posts"]))
check("an unknown answer is not treated as missing", A.missingPermissions("instagram", null).length === 0)
check("other platforms have no Meta permissions", A.missingPermissions("youtube", []).length === 0)

group("explaining a refusal")
const ig = P.explainError("instagram", "Instagram Reel: (#10) Requires instagram_content_publish permission to manage the object")
check("a permission refusal says to add it and reconnect", ig.startsWith("Instagram Reel: (#10)") && /Reconnect/.test(ig) && /permission/.test(ig))
check("Facebook's too", /Reconnect/.test(P.explainError("facebook", "Facebook photo: (#200) The user hasn't authorized the application to perform this action")))
check("an expired connection says to reconnect", /expired/.test(P.explainError("facebook", "Facebook post: Error validating access token: Session has expired")))
check("anything else is left as it was", P.explainError("instagram", "Instagram media status: video too long") === "Instagram media status: video too long")
check("other platforms are left as they were", P.explainError("tiktok", "TikTok: (#10) Requires permission") === "TikTok: (#10) Requires permission")
const ttPrivate = P.explainError("tiktok", "TikTok video: unaudited_client_can_only_post_to_private_accounts: Please review our integration guidelines")
check("TikTok before its audit: make the account private, then Retry", /Private account/.test(ttPrivate) && /Retry/.test(ttPrivate) && /TIKTOK_AUDITED/.test(ttPrivate))
check("the same when TikTok gives only its message", /Private account/.test(P.explainError("tiktok", "TikTok video: Please review our integration guidelines at https://developers.tiktok.com/doc/content-sharing-guidelines/")))
check("TikTok's posting limit says to wait", /try again later/.test(P.explainError("tiktok", "TikTok video: spam_risk_too_many_posts")))

report()
