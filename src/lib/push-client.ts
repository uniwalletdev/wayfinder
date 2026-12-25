// Notifications in the iPhone and Android apps: off until someone turns them
// on (Help, Notifications), and never asked for unprompted.
//
// PUSH_IN_APP is baked in by the app build, and only when that build carries
// what the phone needs (.github/workflows/mobile.yml): on Android the plugin
// crashes the app without Firebase's google-services.json, so without the
// flag nothing here touches it. docs/messages.md.

import { apiUrl, IS_APP_SHELL } from "./app-shell"

export const PUSH_IN_APP = IS_APP_SHELL && process.env.NEXT_PUBLIC_PUSH === "1"

export interface PushPrefs {
  news: boolean
  updates: boolean
}

interface Saved extends PushPrefs {
  token: string
  // When the server last heard this token, so it is renewed now and then.
  at: number
}

const KEY = "wayfinder.notifications"
const RENEW_MS = 7 * 86_400_000

function saved(): Saved | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Saved | null
    return v && typeof v.token === "string" ? v : null
  } catch {
    return null
  }
}

function save(v: Saved | null) {
  try {
    if (v) window.localStorage.setItem(KEY, JSON.stringify(v))
    else window.localStorage.removeItem(KEY)
  } catch {}
}

export function pushPrefs(): PushPrefs {
  const s = saved()
  return { news: !!s?.news, updates: !!s?.updates }
}

const platform = () => ((window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === "ios" ? "ios" : "android")

async function tell(method: "POST" | "DELETE", token: string, prefs: PushPrefs): Promise<void> {
  const res = await fetch(apiUrl("/api/push"), {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platform: platform(), token, news: prefs.news, updates: prefs.updates }),
  })
  if (!res.ok) throw new Error(`server ${res.status}`)
}

// The phone's address for notifications, from Apple or Google.
async function register(): Promise<string> {
  const { PushNotifications } = await import("@capacitor/push-notifications")
  if (platform() === "android") {
    await PushNotifications.createChannel({ id: "news", name: "News and greetings", importance: 3 })
    await PushNotifications.createChannel({ id: "updates", name: "Findway updates", importance: 3 })
  }
  let stop = () => {}
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 20_000)
      const handles = [
        PushNotifications.addListener("registration", (t) => resolve(t.value)),
        PushNotifications.addListener("registrationError", (e) => reject(new Error(e.error))),
      ]
      stop = () => {
        clearTimeout(timer)
        handles.forEach((h) => void h.then((x) => x.remove()))
      }
      Promise.all(handles).then(() => PushNotifications.register()).catch(reject)
    })
  } finally {
    stop()
  }
}

export type PushOutcome = "ok" | "denied" | "failed"

export async function setPushPrefs(next: PushPrefs): Promise<PushOutcome> {
  if (!PUSH_IN_APP) return "failed"
  const before = saved()
  try {
    if (!next.news && !next.updates) {
      // Off here only once the server has forgotten the phone.
      if (before) await tell("DELETE", before.token, next)
      save(null)
      const { PushNotifications } = await import("@capacitor/push-notifications")
      await PushNotifications.unregister().catch(() => {})
      return "ok"
    }
    const { PushNotifications } = await import("@capacitor/push-notifications")
    const { receive } = await PushNotifications.requestPermissions()
    if (receive !== "granted") return "denied"
    const token = await register()
    await tell("POST", token, next)
    save({ ...next, token, at: Date.now() })
    return "ok"
  } catch {
    return "failed"
  }
}

// Once per opening: renew the token for someone who has notifications on,
// drop it if they have since been turned off in the phone's settings.
export async function refreshPush(): Promise<void> {
  const s = PUSH_IN_APP ? saved() : null
  if (!s) return
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications")
    const { receive } = await PushNotifications.checkPermissions()
    if (receive !== "granted") {
      await tell("DELETE", s.token, { news: false, updates: false })
      save(null)
      return
    }
    if (Date.now() - s.at < RENEW_MS) return
    const token = await register()
    await tell("POST", token, s)
    if (token !== s.token) await tell("DELETE", s.token, { news: false, updates: false }).catch(() => {})
    save({ news: s.news, updates: s.updates, token, at: Date.now() })
  } catch {
    // Offline: next time.
  }
}
