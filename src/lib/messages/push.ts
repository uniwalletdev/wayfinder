import "server-only"
import http2 from "node:http2"
import { normalisePem, signJwt } from "../jwt"
import { apnsFailure, fcmFailure, type Platform } from "./rules"
import type { SendResult } from "./email"

// Notifications, straight to Apple (APNs) and Google (Firebase Cloud
// Messaging), with no service in between.
//   iPhone:  APNS_KEY_ID, APNS_KEY_P8, APPLE_TEAM_ID
//   Android: FCM_SERVICE_ACCOUNT_JSON

const APP_ID = "ai.findway.app"

export interface PushPayload {
  id: string
  kind: string
  title: string
  body: string
  url: string | null
}

interface ServiceAccount {
  client_email: string
  private_key: string
  project_id: string
}

function serviceAccount(): ServiceAccount | null {
  try {
    const sa = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON ?? "") as Partial<ServiceAccount>
    return sa.client_email && sa.private_key && sa.project_id ? (sa as ServiceAccount) : null
  } catch {
    return null
  }
}

export function pushConfigured(): Record<Platform, boolean> {
  return {
    ios: !!process.env.APNS_KEY_ID?.trim() && !!process.env.APNS_KEY_P8?.trim() && !!process.env.APPLE_TEAM_ID?.trim(),
    android: !!serviceAccount(),
  }
}

export interface PushSender {
  send(platform: Platform, token: string, payload: PushPayload): Promise<SendResult>
  close(): void
}

const failed = (failure: "retry" | "setup", error: string): SendResult => ({ ok: false, failure, error: error.slice(0, 300) })
const reason = (err: unknown) => (err instanceof Error ? err.message : "unreachable")

// One connection and one set of credentials for a whole send. Apple refuses a
// token older than an hour or renewed too often; a run lasts minutes.
export function openPush(): PushSender {
  let session: http2.ClientHttp2Session | null = null
  let apnsJwt: string | null = null
  let google: Promise<string> | null = null

  const apns = (token: string, p: PushPayload): Promise<SendResult> =>
    new Promise((resolve) => {
      try {
        apnsJwt ??= signJwt(
          { alg: "ES256", kid: process.env.APNS_KEY_ID!.trim() },
          { iss: process.env.APPLE_TEAM_ID!.trim(), iat: Math.floor(Date.now() / 1000) },
          normalisePem(process.env.APNS_KEY_P8!),
          "ES256",
        )
      } catch (err) {
        return resolve(failed("setup", `Apple key: ${reason(err)}`))
      }
      if (!session || session.closed || session.destroyed) {
        session = http2.connect("https://api.push.apple.com")
        // Each request reports its own failure; without this a dropped
        // connection would end the process.
        session.on("error", () => {})
      }
      const req = session.request({
        ":method": "POST",
        ":path": `/3/device/${token}`,
        authorization: `bearer ${apnsJwt}`,
        "apns-topic": APP_ID,
        "apns-push-type": "alert",
        // 5: when it suits the phone's battery. None of these are urgent.
        "apns-priority": "5",
        "apns-expiration": String(Math.floor(Date.now() / 1000) + 86_400),
        "apns-collapse-id": p.id,
      })
      let status = 0
      let data = ""
      req.setEncoding("utf8")
      req.setTimeout(15_000, () => req.close(http2.constants.NGHTTP2_CANCEL))
      req.on("response", (h) => (status = Number(h[":status"]) || 0))
      req.on("data", (d) => (data += d))
      req.on("error", (err) => resolve(failed("retry", `Apple: ${err.message}`)))
      req.on("close", () => {
        if (status === 200) return resolve({ ok: true, id: null })
        let why = ""
        try {
          why = String((JSON.parse(data) as { reason?: unknown }).reason ?? "")
        } catch {}
        resolve({ ok: false, failure: apnsFailure(status, why), error: `Apple ${status || "no answer"}: ${why}`.slice(0, 300) })
      })
      req.end(JSON.stringify({ aps: { alert: { title: p.title, body: p.body }, sound: "default", "thread-id": p.kind }, ...(p.url ? { url: p.url } : {}) }))
    })

  const googleToken = async (sa: ServiceAccount): Promise<string> => {
    const now = Math.floor(Date.now() / 1000)
    const aud = "https://oauth2.googleapis.com/token"
    const assertion = signJwt(
      { alg: "RS256", typ: "JWT" },
      { iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud, iat: now, exp: now + 3600 },
      normalisePem(sa.private_key),
      "RS256",
    )
    const res = await fetch(aud, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    const data = (await res.json().catch(() => ({}))) as { access_token?: string }
    if (!data.access_token) throw new Error(`sign-in answered ${res.status}`)
    return data.access_token
  }

  const fcm = async (token: string, p: PushPayload): Promise<SendResult> => {
    const sa = serviceAccount()
    if (!sa) return failed("setup", "Google: FCM_SERVICE_ACCOUNT_JSON is not a service account")
    let access: string
    try {
      access = await (google ??= googleToken(sa))
    } catch (err) {
      return failed("setup", `Google: ${reason(err)}`)
    }
    try {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: p.title, body: p.body },
            ...(p.url ? { data: { url: p.url } } : {}),
            android: { priority: "NORMAL", ttl: "86400s", notification: { channel_id: p.kind, tag: p.id } },
          },
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) return { ok: true, id: null }
      const err = ((await res.json().catch(() => ({}))) as { error?: { message?: string; details?: { errorCode?: string }[] } }).error
      const code = err?.details?.find((d) => d.errorCode)?.errorCode ?? ""
      return { ok: false, failure: fcmFailure(res.status, code), error: `Google ${res.status}: ${code || err?.message || ""}`.slice(0, 300) }
    } catch (err) {
      return failed("retry", `Google: ${reason(err)}`)
    }
  }

  return {
    send: (platform, token, payload) => (platform === "ios" ? apns(token, payload) : fcm(token, payload)),
    close: () => session?.close(),
  }
}
