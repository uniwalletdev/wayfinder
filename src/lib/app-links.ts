// App links: a findway.ai/navigate link (from ChatGPT, Claude, a QR code, a
// message) opens the Findway app when it is installed, instead of the website.
//
// The website says which app may open which links:
//   iOS      /.well-known/apple-app-site-association   (Universal Links)
//   Android  /.well-known/assetlinks.json               (App Links)
// and each app declares the domain: ios/App/App/App.entitlements and the
// intent filter in android/app/src/main/AndroidManifest.xml. The app then
// receives the link and opens that page inside itself (AppLinkListener).

export const APP_ID = "ai.findway.app"
export const APP_LINK_HOSTS = ["findway.ai", "www.findway.ai"]

// Only the wayfinding screen is claimed: the hospital pages, the back office
// and everything else stay on the website.
export const APP_LINK_PATH = "/navigate"

// Apple's team id (developer.apple.com → Membership) prefixes the app id in
// the association file. Set APPLE_TEAM_ID on the deployment.
export function appleAppIds(teamId = process.env.APPLE_TEAM_ID?.trim() ?? ""): string[] {
  return /^[A-Z0-9]{10}$/.test(teamId) ? [`${teamId}.${APP_ID}`] : []
}

// The SHA-256 fingerprints of the certificates the Android app is signed
// with: Google Play's app signing key (Play Console → Test and release → App
// integrity) and, for builds installed outside Play, the upload key. Set
// ANDROID_APP_LINK_SHA256 on the deployment, comma-separated.
export function androidFingerprints(raw = process.env.ANDROID_APP_LINK_SHA256 ?? ""): string[] {
  return raw
    .split(/[,\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s))
}

// The page inside the app for a link the app was opened with: "/navigate?…"
// for a findway.ai/navigate link, null for anything else.
export function appPathOfLink(url: string | null | undefined): string | null {
  if (!url) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== "https:" || !APP_LINK_HOSTS.includes(u.hostname.toLowerCase())) return null
  const path = u.pathname.replace(/\/+$/, "") || "/"
  if (path !== APP_LINK_PATH && !path.startsWith(`${APP_LINK_PATH}/`)) return null
  return `${APP_LINK_PATH}${u.search}`
}
