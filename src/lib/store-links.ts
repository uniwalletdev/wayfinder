// Where to get the apps, for the website's pages and structured data. The App
// Store id is Findway Map's Apple ID in App Store Connect (App Information).
// A link without a country opens each visitor's own App Store.
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=ai.findway.app"
export const APP_STORE_ID = "6818029311"
export const APP_STORE_URL: string | null = `https://apps.apple.com/app/id${APP_STORE_ID}`

// Findway's listing in ChatGPT's app directory (published December 2026).
// "Use in ChatGPT" on the home page and /ai open it.
export const CHATGPT_APP_URL: string | null = "https://chatgpt.com/plugins/plugin_asdk_app_6aee611262f481918a5c48a9f2ba24d0"

// "Add Findway to Siri" without the app: a shortcut for Apple's built-in
// Shortcuts app, shared from an iPhone as an iCloud link
// (https://www.icloud.com/shortcuts/…). Null until it is made; docs/siri.md
// has the steps. /ai shows the button once it is set.
export const SIRI_SHORTCUT_URL: string | null = null

// Findway's MCP server, for AI apps that connect to one by address.
export const MCP_PATH = "/api/mcp"

// A 90-second recording of Findway in ChatGPT, from the question to the map.
// Shown on /ai and given to OpenAI's and Anthropic's reviewers. Web only: the
// apps' build leaves public/review out, so pages link to it on the website.
export const DEMO_VIDEO_PATH = "/review/findway-demo.mp4"
export const DEMO_POSTER_PATH = "/review/findway-demo-poster.jpg"

// Where Findway runs, for a sentence: "free on the web, iPhone and Android".
export function appAvailability(appStore: string | null = APP_STORE_URL): string {
  return appStore ? "on the web, iPhone and Android" : "on the web and Android"
}
