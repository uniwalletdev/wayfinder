// Checks how the back office reads the App Store and Google Play
// (src/lib/app-stores.ts) from recorded answers, signs the tokens their APIs
// ask for (src/lib/jwt.ts), and that the version in the code matches the iOS
// and Android projects.
//
// Run: node scripts/lib-test/app-stores.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"
import { generateKeyPairSync, createVerify } from "node:crypto"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const S = await import(fileURLToPath(new URL("../../src/lib/app-stores.ts", import.meta.url)))
const J = await import(fileURLToPath(new URL("../../src/lib/jwt.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")
const root = new URL("../../", import.meta.url)

group("the version in the code")
{
  const pbx = readFileSync(new URL("ios/App/App.xcodeproj/project.pbxproj", root), "utf8")
  const gradle = readFileSync(new URL("android/app/build.gradle", root), "utf8")
  const ios = [...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1])
  const android = gradle.match(/findProperty\("versionName"\) \?: "([^"]+)"/)?.[1]
  check("iOS's MARKETING_VERSION is APP_VERSION", ios.length > 0 && ios.every((v) => v === S.APP_VERSION))
  check("Android's versionName is APP_VERSION", android === S.APP_VERSION)
}

group("the App Store listing")
{
  const r = S.parseItunesLookup({
    resultCount: 1,
    results: [{ version: "1.0.3", currentVersionReleaseDate: "2026-11-04T08:00:00Z", releaseNotes: "New home screen", averageUserRating: 4.75, userRatingCount: 12, averageUserRatingForCurrentVersion: 5, trackViewUrl: "https://apps.apple.com/gb/app/findway/id6818029311?uo=4" }],
  })
  check("the live version and date", r.version === "1.0.3" && r.releasedAt === "2026-11-04T08:00:00Z")
  check("the rating", r.rating === 4.75 && r.ratingCount === 12 && r.currentVersionRating === 5)
  check("the store link without tracking", r.url === "https://apps.apple.com/gb/app/findway/id6818029311")
  check("not on sale: null", S.parseItunesLookup({ resultCount: 0, results: [] }) === null && S.parseItunesLookup(null) === null)
}

group("App Store Connect")
{
  const v = S.parseAscVersions({
    data: [
      { attributes: { versionString: "1.0.4", appVersionState: "WAITING_FOR_REVIEW", createdDate: "2026-11-09T10:00:00Z", platform: "IOS" } },
      { attributes: { versionString: "1.0.3", appStoreState: "READY_FOR_SALE", platform: "IOS" } },
      { attributes: { versionString: "1.0.0", appVersionState: "SOME_NEW_STATE", platform: "IOS" } },
      { attributes: { versionString: "2.0", appVersionState: "READY_FOR_SALE", platform: "MAC_OS" } },
    ],
  })
  check("in review", v[0].version === "1.0.4" && v[0].status === "Waiting for review" && v[0].tone === "primary")
  check("live, from the older field", v[1].status === "Live" && v[1].tone === "green")
  check("an unknown state reads as words", v[2].status === "Some new state")
  check("other platforms left out", v.length === 3)
  check("rejected is red", S.ascState("REJECTED")[1] === "red")
  const b = S.parseAscBuilds({ data: [{ attributes: { version: "118", processingState: "VALID", uploadedDate: "2026-11-09T05:46:00Z" } }, { attributes: { version: "117", processingState: "PROCESSING" } }, { attributes: { version: "90", processingState: "VALID", expired: true } }] })
  check("builds", b[0].build === "118" && b[0].status === "Ready" && b[1].status === "Processing" && b[2].status === "Expired")
  const rv = S.parseAscReviews({ data: [{ attributes: { rating: 5, title: "Found the ward", body: "Easy", createdDate: "2026-11-08T00:00:00Z", territory: "GBR" } }, { attributes: { body: "no rating" } }] })
  check("reviews", rv.length === 1 && rv[0].rating === 5 && rv[0].title === "Found the ward" && rv[0].territory === "GBR")
}

group("Google Play")
{
  const t = S.parsePlayTracks({
    tracks: [
      { track: "internal", releases: [{ name: "1.0.4", versionCodes: ["118"], status: "completed" }] },
      { track: "production", releases: [{ name: "1.0.4", versionCodes: ["118"], status: "inProgress", userFraction: 0.2 }, { name: "1.0.3", versionCodes: ["97"], status: "completed" }] },
      { track: "beta", releases: [{ name: "1.0.5", status: "halted" }] },
    ],
  })
  check("production first", t[0].detail.startsWith("Production") && t[0].status === "Rolling out to 20%")
  check("production's live release", t[1].version === "1.0.3" && t[1].status === "Live")
  check("the live version is production's", S.playLive(t) === "1.0.3")
  check("testing tracks say so", t.some((r) => r.status === "Live in internal testing"))
  check("halted is red", t.some((r) => r.status === "Halted" && r.tone === "red"))
  check("the build number shown", t[0].detail.includes("build 118"))
  const rv = S.parsePlayReviews({ reviews: [{ comments: [{ userComment: { text: " Great ", starRating: 4, lastModified: { seconds: "1794200000" }, appVersionName: "1.0.3" } }] }, { comments: [{ developerComment: { text: "Thanks" } }] }] })
  check("reviews", rv.length === 1 && rv[0].rating === 4 && rv[0].text === "Great" && rv[0].version === "1.0.3" && !!rv[0].at)
  check("an average of reviews", S.averageOf([{ rating: 5, text: "" }, { rating: 3, text: "" }]).average === 4 && S.averageOf([]) === null)
}

group("signing the API tokens")
{
  const verify = (token, pub, alg) => {
    const [h, p, s] = token.split(".")
    const v = createVerify("SHA256")
    v.update(`${h}.${p}`)
    const sig = Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64")
    return alg === "ES256" ? v.verify({ key: pub, dsaEncoding: "ieee-p1363" }, sig) : v.verify(pub, sig)
  }
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" })
  const p8 = ec.privateKey.export({ type: "pkcs8", format: "pem" })
  const t = J.signJwt({ alg: "ES256", kid: "ABC123", typ: "JWT" }, { iss: "issuer", aud: "appstoreconnect-v1" }, p8, "ES256")
  check("App Store Connect: an ES256 JWT that verifies", verify(t, ec.publicKey, "ES256"))
  check("its signature is 64 raw bytes", Buffer.from(t.split(".")[2], "base64").length === 64)
  check("its header names the key", JSON.parse(Buffer.from(t.split(".")[0], "base64")).kid === "ABC123")
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const pk = rsa.privateKey.export({ type: "pkcs8", format: "pem" })
  check("Google: an RS256 JWT that verifies", verify(J.signJwt({ alg: "RS256" }, { iss: "sa@x" }, pk, "RS256"), rsa.publicKey, "RS256"))
  const oneLine = p8.replace(/\n/g, " ").replace("----- ", "-----").replace(" -----END", "-----END").trim()
  check("a .p8 pasted on one line still works", verify(J.signJwt({ alg: "ES256" }, {}, J.normalisePem(oneLine), "ES256"), ec.publicKey, "ES256"))
  check("a key with \\n written out still works", verify(J.signJwt({ alg: "ES256" }, {}, J.normalisePem(p8.replace(/\n/g, "\\n")), "ES256"), ec.publicKey, "ES256"))
}

report()
