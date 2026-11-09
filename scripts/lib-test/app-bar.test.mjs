// Checks which phones see the home page's "get the app" bar, and for which
// store (src/components/AppBar.tsx): Android always, an iPhone only outside
// Safari, which shows Apple's own banner, and never a computer.
//
// Run: node scripts/lib-test/app-bar.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { storeForUserAgent } = await import(fileURLToPath(new URL("../../src/components/AppBar.tsx", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

const UA = {
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36",
  iosSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iosChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1",
  iosInstagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36",
}

group("who sees the bar")
{
  check("Android: Google Play", storeForUserAgent(UA.android)?.href.includes("play.google.com"))
  check("iPhone Safari: nothing (Apple's banner shows instead)", storeForUserAgent(UA.iosSafari) === null)
  check("iPhone Chrome: the App Store", storeForUserAgent(UA.iosChrome)?.href.includes("apps.apple.com"))
  check("an app's own browser on iPhone: the App Store", storeForUserAgent(UA.iosInstagram)?.href.includes("apps.apple.com"))
  check("computers: nothing", storeForUserAgent(UA.mac) === null && storeForUserAgent(UA.windows) === null)
}

report()
