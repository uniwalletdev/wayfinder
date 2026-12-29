// Checks which over-the-air bundle a phone is offered (src/lib/live-update-rules.ts).
//
// Run: node scripts/lib-test/live-update.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { parseManifest, offerFor } = await import(fileURLToPath(new URL("../../src/lib/live-update-rules.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const a = "a".repeat(64), b = "b".repeat(64)
const files = [{ name: "index.html", sha256: a }, { name: "_next/static/chunks/x.js", sha256: b }]
const raw = { stamp: 1767000000, minNative: "1.0.12", commit: "abc", bundles: { ios: { files }, android: { files } } }
const base = "https://github.com/x/releases/download/app-bundle-1767000000/"
const m = parseManifest(raw)

group("the manifest")
{
  check("read, with the version from the stamp", m?.version === "s1767000000" && m.bundles.ios?.length === 2)
  check("a bad sha256 drops that platform", !parseManifest({ ...raw, bundles: { ios: { files: [{ name: "index.html", sha256: "nope" }] } } })?.bundles.ios)
  check("a path out of the bundle drops that platform", !parseManifest({ ...raw, bundles: { ios: { files: [{ name: "index.html", sha256: a }, { name: "../x", sha256: a }] } } })?.bundles.ios)
  check("no index.html, no bundle", !parseManifest({ ...raw, bundles: { ios: { files: [{ name: "a.js", sha256: a }] } } })?.bundles.ios)
  check("no stamp or minimum, no manifest", parseManifest({ ...raw, stamp: 0 }) === null && parseManifest({ ...raw, minNative: "x" }) === null)
}

group("what a phone is offered")
{
  const offer = offerFor(m, { platform: "ios", native: "1.0.12", stamp: 1766000000 }, base)
  check("an older bundle on a new enough app: the new one, file by file", offer?.manifest.length === 2 && offer.manifest[1].download_url === base + b && offer.manifest[1].file_name === "_next/static/chunks/x.js")
  check("the same or newer bundle: nothing", offerFor(m, { platform: "ios", native: "1.0.12", stamp: 1767000000 }, base) === null && offerFor(m, { platform: "android", native: "1.0.13", stamp: 1768000000 }, base) === null)
  check("an app too old for it: nothing (the store update first)", offerFor(m, { platform: "android", native: "1.0.11", stamp: 0 }, base) === null)
  check("anything but iPhone or Android: nothing", offerFor(m, { platform: "web", native: "1.0.12", stamp: 0 }, base) === null)
  check("no manifest: nothing", offerFor(null, { platform: "ios", native: "1.0.12", stamp: 0 }, base) === null)
}

report()
