// Over-the-air updates of the apps' screens (docs/live-updates.md), on the
// phone. Each start: tell the updater this bundle came up (a new bundle that
// never does is rolled back), then ask /api/app-bundle whether a newer one is
// published for this app, download it in the background, and set it for the
// next start. Nothing changes under someone while they use the app.
import { Capacitor } from "@capacitor/core"
import { apiUrl, IS_APP_SHELL } from "./app-shell"
import type { ManifestEntry } from "./live-update-rules"

// The commit time this bundle was built from (scripts/app-shell-build.mjs).
export const BUNDLE_STAMP = Number(process.env.NEXT_PUBLIC_BUNDLE_STAMP ?? 0) || 0

let started = false

export async function runLiveUpdate(): Promise<void> {
  if (started || !IS_APP_SHELL || !Capacitor.isNativePlatform()) return
  started = true
  try {
    const [{ CapacitorUpdater }, { App }] = await Promise.all([import("@capgo/capacitor-updater"), import("@capacitor/app")])
    // First, before anything can fail: this bundle works.
    await CapacitorUpdater.notifyAppReady()
    const info = await App.getInfo()
    const q = new URLSearchParams({ platform: Capacitor.getPlatform(), native: info.version, stamp: String(BUNDLE_STAMP) })
    const res = await fetch(apiUrl(`/api/app-bundle?${q}`))
    if (!res.ok) return
    const { update } = (await res.json()) as { update: { version: string; manifest: ManifestEntry[] } | null }
    if (!update || !update.manifest?.length) return
    // Downloaded already (an earlier start), or now: only the files this
    // phone does not have, the rest reused from what it already holds.
    const { bundles } = await CapacitorUpdater.list()
    const have = bundles.find((b) => b.version === update.version && b.status !== "error")
    const bundle = have ?? (await CapacitorUpdater.download({ url: update.manifest[0].download_url, version: update.version, manifest: update.manifest }))
    await CapacitorUpdater.next({ id: bundle.id })
  } catch {
    // Offline, or the download failed: the app as it is, and another try at
    // the next start.
  }
}
