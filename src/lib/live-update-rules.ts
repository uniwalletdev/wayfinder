// Over-the-air updates of the apps' screens (docs/live-updates.md): which
// published bundle a phone should take. Pure: used by /api/app-bundle and
// tested by scripts/lib-test/live-update.test.mjs.
//
// Every bundle carries a stamp, the time of the commit it was built from,
// baked into the bundle as NEXT_PUBLIC_BUNDLE_STAMP. A phone takes a bundle
// only when its stamp is newer than the one it is running, and only when the
// app around it is new enough (minNative): screens that rely on something the
// native app gained later wait for the store update.
//
// A bundle is a list of files, each published once under its sha256: the
// phone downloads only the ones it does not already have.
import { compareVersions, parseVersion } from "./app-update"

export type BundlePlatform = "ios" | "android"

export interface BundleFile {
  name: string
  sha256: string
}

export interface BundleManifest {
  stamp: number
  version: string
  minNative: string
  commit?: string
  bundles: Partial<Record<BundlePlatform, BundleFile[]>>
}

// What the updater plugin takes (@capgo/capacitor-updater's ManifestEntry).
export interface ManifestEntry {
  file_name: string
  file_hash: string
  download_url: string
}

export interface BundleOffer {
  version: string
  stamp: number
  manifest: ManifestEntry[]
}

const SHA256 = /^[0-9a-f]{64}$/
// Paths inside the bundle: relative, no "..", nothing odd.
const SAFE_NAME = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[\w@~.+\-/%]{1,300}$/

export function parseManifest(v: unknown): BundleManifest | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const stamp = Number(o.stamp)
  if (!Number.isInteger(stamp) || stamp <= 0 || typeof o.minNative !== "string" || !parseVersion(o.minNative)) return null
  const bundles: BundleManifest["bundles"] = {}
  const raw = (o.bundles ?? {}) as Record<string, { files?: unknown }>
  for (const p of ["ios", "android"] as const) {
    const files = raw[p]?.files
    if (!Array.isArray(files) || !files.length) continue
    const ok = files.every((f) => f && typeof f.name === "string" && SAFE_NAME.test(f.name) && typeof f.sha256 === "string" && SHA256.test(f.sha256))
    if (ok && files.some((f) => f.name === "index.html")) bundles[p] = files.map((f) => ({ name: f.name, sha256: f.sha256 }))
  }
  return { stamp, version: `s${stamp}`, minNative: o.minNative, ...(typeof o.commit === "string" ? { commit: o.commit } : {}), bundles }
}

// `base`: where the files are, each under its sha256 (a release's download
// address, ending in /).
export function offerFor(manifest: BundleManifest | null, phone: { platform: string; native: string; stamp: number }, base: string): BundleOffer | null {
  if (!manifest) return null
  if (phone.platform !== "ios" && phone.platform !== "android") return null
  const files = manifest.bundles[phone.platform]
  if (!files) return null
  if (!parseVersion(phone.native) || compareVersions(phone.native, manifest.minNative) < 0) return null
  if (!(manifest.stamp > phone.stamp)) return null
  return {
    version: manifest.version,
    stamp: manifest.stamp,
    manifest: files.map((f) => ({ file_name: f.name, file_hash: f.sha256, download_url: `${base}${f.sha256}` })),
  }
}
