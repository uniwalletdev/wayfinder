// Whether the iPhone or Android app should suggest an update: pure rules for
// the update prompt (src/components/UpdatePrompt.tsx) and the version the
// stores have live (/api/app-version). The comparison is against the version
// the store is actually offering, never the version in the code, so nobody
// is asked to update to a version still in Apple's or Google's review.

// "1.0.5" → [1, 0, 5]; also finds the version inside "132 (1.0.5)". null if none.
export function parseVersion(raw: string | null | undefined): number[] | null {
  const m = (raw ?? "").match(/(\d+)\.(\d+)(?:\.(\d+))?/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null
}

// Negative when a is older than b, 0 when equal, positive when newer.
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

export const normalVersion = (raw: string | null | undefined): string | null => parseVersion(raw)?.join(".") ?? null

export type UpdateNeed = "none" | "available" | "required"

// What to show an app at `installed`, given the store's live version, an
// optional minimum (below it the app no longer works properly) and the
// version whose prompt was already dismissed.
export function updateNeed(o: { installed: string; live?: string | null; minimum?: string | null; dismissed?: string | null }): UpdateNeed {
  if (!parseVersion(o.installed)) return "none"
  if (o.minimum && parseVersion(o.minimum) && compareVersions(o.installed, o.minimum) < 0) return "required"
  if (!o.live || !parseVersion(o.live) || compareVersions(o.installed, o.live) >= 0) return "none"
  if (o.dismissed && compareVersions(o.dismissed, o.live) >= 0) return "none"
  return "available"
}

export interface AppVersions {
  ios: { live: string | null; url: string }
  android: { live: string | null; url: string }
  // Set APP_MIN_VERSION on the deployment only when older apps truly stop
  // working (an API they rely on has changed): those apps then ask to be
  // updated before going on.
  minimum: string | null
}
