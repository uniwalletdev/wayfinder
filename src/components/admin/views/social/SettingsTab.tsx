"use client"
import { useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Hand, Zap, Bot, Copy, CircleCheck, CircleDashed, ExternalLink, Save, Link2, Unlink, RefreshCw, CircleAlert } from "lucide-react"
import { adminSend, Button, Card, Notice, errorText, fmtAgo, fmtDate, ConfirmDialog, type ConfirmRequest } from "../../ui"
import { useStaff } from "../../AdminShell"
import { toast } from "@/components/Toast"
import { SOCIAL_PLATFORMS, bioLink } from "@/lib/social/campaign"
import { MODE_LABELS, PLATFORM_LABELS, type ProviderStatus, type Run, type Settings, type SettingsData } from "./shared"

// How posts go out: the accounts Findway posts from (each connected straight
// to the platform's own free API), the mode, the platforms, and the links for
// each profile's bio.

const MODES: { id: Settings["mode"]; icon: typeof Hand; text: string }[] = [
  { id: "manual", icon: Hand, text: "Nothing is posted for you. Approve posts here, export the schedule, and post them yourself." },
  { id: "auto", icon: Zap, text: "Every post you approve goes out by itself at its time, to the connected platforms ticked below. Unapprove one before then and it stays put." },
  {
    id: "autopilot",
    icon: Bot,
    text: "As auto, and a post whose checks found nothing at all is approved by itself when its time comes. Anything with a warning still waits for you; anything blocked never goes.",
  },
]

// What each platform needs, in the order to do it.
const SETUP: Record<string, { steps: string[]; review: string | null }> = {
  meta: {
    steps: [
      "Make @findwaymap a professional (Business) account and link it to the Findway Map Facebook Page.",
      "At developers.facebook.com, create an app (type Business) and add the Instagram and Facebook Login for Business products.",
      "In Facebook Login for Business, create a configuration with the permissions pages_show_list, pages_read_engagement, pages_manage_posts, business_management, instagram_basic and instagram_content_publish. Copy its configuration ID into META_LOGIN_CONFIG_ID.",
      "In Facebook Login settings, add the redirect address below as a valid OAuth redirect URI.",
      "Copy the App ID and App Secret into META_APP_ID and META_APP_SECRET on the host, and redeploy.",
    ],
    review: null,
  },
  youtube: {
    steps: [
      "At console.cloud.google.com, create a project and enable the YouTube Data API v3.",
      "Set up the OAuth consent screen (External), add yourself as a test user, then create an OAuth client ID of type Web application with the redirect address below.",
      "Copy the client ID and secret into GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the host, and redeploy.",
    ],
    review: "Uploads stay private until Google audits the app (free; apply from the YouTube API Services audit form). Until then, make each video public in YouTube Studio.",
  },
  linkedin: {
    steps: [
      "At linkedin.com/developers, create an app linked to the Findway company Page, and add the products Share on LinkedIn and Sign In with LinkedIn using OpenID Connect.",
      "Under Auth, add the redirect address below.",
      "Copy the client ID and secret into LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET on the host, and redeploy.",
    ],
    review: "This posts as the person who connects. To post as the company Page, request the Community Management API for the app; once approved, set LINKEDIN_ORGANIZATION_ID and connect again. LinkedIn asks to reconnect every 60 days.",
  },
  tiktok: {
    steps: [
      "At developers.tiktok.com, create an app and add Login Kit and Content Posting API (it asks for video.upload and video.publish).",
      "Add the redirect address below, and verify the site's domain under URL properties (TikTok fetches photo posts from it).",
      "Copy the client key and secret into TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET on the host, and redeploy.",
    ],
    review: "Each post arrives in the account's TikTok inbox as a draft: open it in the TikTok app, add the caption and tap Post. TikTok allows direct posting only once it has audited the app (then set TIKTOK_AUDITED=1). It holds five waiting drafts a day.",
  },
}

const PROBLEMS: Record<string, string> = {
  no_secret: "Set SOCIAL_SECRET (32 characters or more) on the host first.",
  no_app: "The app's ID and secret are not set on the host yet.",
  no_database: "The database is not set up.",
  state: "The sign-in did not match the one started here (it may have taken over ten minutes). Try again.",
  denied: "Permission was not given on the platform's page.",
  no_code: "The platform did not send the sign-in back. Try again.",
  failed: "Connecting failed.",
}

export default function SettingsTab({ data, workflow, onSaved }: { data: SettingsData; workflow: { canDispatch: boolean; url: string; runs: Run[] } | null; onSaved: () => void }) {
  const staff = useStaff()
  const router = useRouter()
  const search = useSearchParams()
  const canEdit = staff.can("social.settings")
  const [mode, setMode] = useState(data.settings.mode)
  const [platforms, setPlatforms] = useState<string[]>(data.settings.platforms)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const dirty = mode !== data.settings.mode || platforms.join() !== data.settings.platforms.join()
  const connected = new Set(data.secret ? data.accounts.flatMap((a) => a.ready) : [])
  const site = typeof window === "undefined" ? "" : window.location.origin

  // Back from a platform's sign-in.
  const returned = search.get("connect")
  const returnedName = data.accounts.find((a) => a.provider === returned)?.name
  const dismiss = () => router.replace("/admin/social?tab=settings")

  const save = async () => {
    setBusy(true)
    try {
      await adminSend("PUT", "/api/admin/social/settings", { mode, platforms: SOCIAL_PLATFORMS.filter((p) => platforms.includes(p)) })
      toast.success("Publishing settings saved", MODE_LABELS[mode].label)
      onSaved()
    } catch (err) {
      toast.error("Could not save the settings", errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = (a: ProviderStatus) =>
    setConfirm({
      title: `Disconnect ${a.name}?`,
      body: "Findway stops posting there and forgets the connection. Posts already out stay up. You can connect again at any time.",
      confirmLabel: "Disconnect",
      danger: true,
      run: async () => {
        const res = await adminSend<{ cancelled?: boolean }>("DELETE", `/api/admin/social/connect/${a.provider}`)
        if (res?.cancelled === false) toast.error(`${a.name} disconnected, but Google did not confirm`, "Findway has forgotten the connection. Remove Findway's access yourself at myaccount.google.com/permissions.")
        else toast.success(`${a.name} disconnected`)
        onSaved()
      },
    })

  return (
    <div className="space-y-5">
      {returned && returnedName && (
        <div onClick={dismiss}>
          {search.get("connected") ? (
            <Notice title={`${returnedName} connected`}>Posts can now go there. Click to dismiss.</Notice>
          ) : (
            <Notice tone="error" title={`${returnedName} was not connected`}>
              {PROBLEMS[search.get("problem") ?? "failed"] ?? "Connecting failed."} {search.get("detail") ?? ""}
              {/w_organization_social/.test(search.get("detail") ?? "") && (
                <span className="mt-1 block font-medium">
                  LinkedIn has not approved the Community Management API for this app yet, so it will not let Findway post as the company Page. Remove
                  LINKEDIN_ORGANIZATION_ID on the host and redeploy until LinkedIn approves it, then add it back and Reconnect.
                </span>
              )}
            </Notice>
          )}
        </div>
      )}
      {mode !== "manual" && connected.size === 0 && (
        <Notice tone="warning" title="Automatic posting is on, but no account is connected yet">
          Nothing is posted until an account below is connected.
        </Notice>
      )}

      <Card title="Connected accounts">
        <p className="mb-4 text-[13.5px] leading-relaxed text-wf-muted">
          Findway posts straight to each platform&apos;s own free API. Set up the platform&apos;s app once, then press Connect and sign in as Findway&apos;s account. The connection is kept encrypted and renewed by itself.
        </p>
        {data.deployment && (
          <p className="-mt-2 mb-4 rounded-xl bg-wf-surface px-3 py-2 text-[12.5px] leading-relaxed text-wf-muted">
            This site runs on <span className="font-semibold text-wf-ink">{data.deployment.host}</span>
            {data.deployment.environment && <> ({data.deployment.environment})</>}
            {data.deployment.commit && <>, version {data.deployment.commit}</>}
            {data.deployment.id && <>, deployment {data.deployment.id.slice(0, 14)}</>}. A key added there reaches the site only after the next deployment; this line changes when it has.
          </p>
        )}
        {!data.secret && (
          <div className="mb-4">
            <Notice tone="warning" title="First, set SOCIAL_SECRET">
              Choose a long random value (32 characters or more) and set it as SOCIAL_SECRET on the host and as a GitHub repository secret. It protects the stored connections and runs the 15-minute posting check.
            </Notice>
          </div>
        )}
        <ul className="space-y-3">
          {data.accounts.map((a) => (
            <AccountRow key={a.provider} a={a} canEdit={canEdit && data.secret} onDisconnect={() => disconnect(a)} />
          ))}
        </ul>
      </Card>

      <Card title="How posts go out">
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Publishing mode">
          {MODES.map((m) => {
            const on = mode === m.id
            const Icon = m.icon
            return (
              <button
                key={m.id}
                role="radio"
                aria-checked={on}
                disabled={!canEdit}
                onClick={() => setMode(m.id)}
                className={`flex flex-col gap-2 rounded-2xl border-2 p-4 text-left transition-colors disabled:cursor-default ${on ? "border-wf-primary bg-[#F2F8FF]" : "border-wf-border bg-white hover:border-[#BFD6F2]"}`}
              >
                <span className="flex items-center gap-2">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${on ? "bg-wf-primary text-white" : "bg-wf-surface text-wf-body"}`}>
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span className="text-[15px] font-semibold text-wf-ink">{MODE_LABELS[m.id].label}</span>
                </span>
                <span className="text-[13px] leading-relaxed text-wf-muted">{m.text}</span>
              </button>
            )
          })}
        </div>

        <h3 className="mb-2 mt-5 text-[12px] font-semibold uppercase tracking-wide text-wf-muted">Post automatically to</h3>
        <div className="flex flex-wrap gap-2">
          {SOCIAL_PLATFORMS.map((p) => {
            const on = platforms.includes(p)
            return (
              <label key={p} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[13.5px] ${on ? "border-wf-primary bg-[#F2F8FF] text-wf-ink" : "border-wf-border text-wf-body"} ${canEdit ? "cursor-pointer" : ""}`}>
                <input type="checkbox" checked={on} disabled={!canEdit} onChange={(e) => setPlatforms((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
                <span className="font-semibold">{PLATFORM_LABELS[p]}</span>
                <span className={`text-[11.5px] font-semibold ${connected.has(p) ? "text-wf-green-text" : "text-wf-faint"}`}>{connected.has(p) ? "Connected" : "Not connected"}</span>
              </label>
            )
          })}
        </div>
        <p className="mt-2 text-[12.5px] text-wf-muted">A platform that is unticked or not connected is never posted to automatically: its posts wait for you to post them and mark them published.</p>

        {canEdit ? (
          <div className="mt-5 flex items-center justify-end gap-2 border-t border-wf-border-faint pt-4">
            {dirty && (
              <Button
                tone="ghost"
                onClick={() => {
                  setMode(data.settings.mode)
                  setPlatforms(data.settings.platforms)
                }}
              >
                Undo
              </Button>
            )}
            <Button tone="primary" busy={busy} disabled={!dirty} onClick={save}>
              <Save size={14} aria-hidden="true" /> Save
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-[12.5px] text-wf-faint">Only an admin can change how posts go out.</p>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Profile links">
          <p className="mb-3 text-[13px] text-wf-muted">One for each platform&apos;s bio. It opens a page with this week&apos;s hospitals and the app, and its visits count under Results.</p>
          <ul className="divide-y divide-wf-border-faint">
            {SOCIAL_PLATFORMS.map((p) => {
              const link = bioLink(site, p)
              return (
                <li key={p} className="flex items-center gap-2 py-2">
                  <span className="w-20 flex-none text-[13.5px] font-semibold text-wf-ink">{PLATFORM_LABELS[p]}</span>
                  <code className="min-w-0 flex-1 truncate text-[12px] text-wf-muted">{link}</code>
                  <CopyButton text={link} what={`${PLATFORM_LABELS[p]} link`} />
                </li>
              )
            })}
          </ul>
        </Card>

        <Card title="Weekly drafting">
          <p className="text-[13px] leading-relaxed text-wf-muted">
            Every Wednesday the next week&apos;s posts are drafted from the hospital maps and appear under Posts.{" "}
            {workflow?.canDispatch ? "Admins can also draft any week with Draft a week." : "To draft a week from here, set GITHUB_DISPATCH_TOKEN on the host."}
          </p>
          {workflow && (
            <>
              <ul className="mt-3 space-y-1.5">
                {workflow.runs.map((r) => (
                  <li key={r.number} className="flex items-center justify-between text-[13px]">
                    <span className="text-wf-body">Run #{r.number}</span>
                    <span className={r.conclusion === "success" ? "text-wf-green-text" : r.conclusion ? "text-red-700" : "text-wf-muted"}>
                      {r.conclusion ?? r.status} · {fmtAgo(r.createdAt)}
                    </span>
                  </li>
                ))}
                {workflow.runs.length === 0 && <li className="text-[13px] text-wf-faint">No runs yet.</li>}
              </ul>
              <a href={workflow.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-wf-primary hover:underline">
                <ExternalLink size={13} aria-hidden="true" /> Open on GitHub
              </a>
            </>
          )}
        </Card>
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </div>
  )
}

function CopyButton({ text, what }: { text: string; what: string }) {
  return (
    <Button
      size="sm"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => toast.success(`${what} copied`),
          () => toast.error("Could not copy it"),
        )
      }
    >
      <Copy size={13} aria-hidden="true" /> Copy
    </Button>
  )
}

function AccountRow({ a, canEdit, onDisconnect }: { a: ProviderStatus; canEdit: boolean; onDisconnect: () => void }) {
  const setup = SETUP[a.provider]
  const state = a.connected ? "connected" : a.appReady ? "ready" : "setup"
  return (
    <li className="rounded-2xl border border-wf-border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          {state === "connected" ? (
            <CircleCheck size={20} className="mt-0.5 flex-none text-wf-green" aria-label="Connected" />
          ) : a.problem ? (
            <CircleAlert size={20} className="mt-0.5 flex-none text-red-600" aria-label="Problem" />
          ) : (
            <CircleDashed size={20} className="mt-0.5 flex-none text-wf-faint" aria-label="Not connected" />
          )}
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-wf-ink">{a.name}</p>
            {state === "connected" ? (
              <p className="text-[13px] text-wf-body">
                {a.label}
                <span className="block text-[12px] text-wf-faint">
                  Connected by {a.connectedBy} {fmtAgo(a.connectedAt)}
                  {a.expiresAt && <span className={a.expiresSoon ? "font-semibold text-amber-700" : ""}> · reconnect by {fmtDate(a.expiresAt, false)}</span>}
                </span>
                {a.issues.length > 0 && (
                  <span className="mt-1.5 block space-y-1">
                    {a.issues.map((issue) => (
                      <span key={issue} className="block text-[12.5px] font-medium text-amber-800">
                        Not ready: {issue}
                      </span>
                    ))}
                  </span>
                )}
              </p>
            ) : a.problem ? (
              <p className="text-[13px] text-red-700">{a.problem}</p>
            ) : state === "ready" ? (
              <p className="text-[13px] text-wf-muted">The app is set up. Connect Findway&apos;s account.</p>
            ) : (
              <p className="text-[13px] text-wf-muted">
                Needs {a.missing.map((m, i) => (
                  <span key={m}>
                    {i > 0 && " and "}
                    <code>{m}</code>
                  </span>
                ))}{" "}
                on the host.
              </p>
            )}
          </div>
        </div>
        {canEdit && (
          <div className="flex flex-none flex-wrap gap-2">
            {state === "connected" && (
              <>
                <a href={`/api/admin/social/connect/${a.provider}`} className="inline-flex items-center gap-1.5 rounded-xl border border-wf-border bg-white px-2.5 py-1.5 text-[12.5px] font-semibold text-wf-body hover:border-wf-primary hover:text-wf-primary">
                  <RefreshCw size={13} aria-hidden="true" /> Reconnect
                </a>
                <Button size="sm" tone="ghost" onClick={onDisconnect}>
                  <Unlink size={13} aria-hidden="true" /> Disconnect
                </Button>
              </>
            )}
            {state !== "connected" && a.appReady && (
              <a href={`/api/admin/social/connect/${a.provider}`} className="inline-flex items-center gap-1.5 rounded-xl bg-wf-primary px-3.5 py-2 text-[13.5px] font-semibold text-white hover:bg-wf-primary-deep">
                <Link2 size={14} aria-hidden="true" /> Connect
              </a>
            )}
          </div>
        )}
      </div>

      <details className="mt-3" open={state === "setup" && a.provider === "meta"}>
        <summary className="cursor-pointer text-[13px] font-semibold text-wf-primary">How to set it up</summary>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-wf-body">
          {setup.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
          <li>Press Connect here and sign in as Findway&apos;s account.</li>
        </ol>
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-wf-surface px-3 py-2">
          <span className="text-[12px] font-semibold text-wf-muted">Redirect address</span>
          <code className="min-w-0 flex-1 truncate text-[12px] text-wf-ink">{a.redirectUri}</code>
          <CopyButton text={a.redirectUri} what="Redirect address" />
        </div>
        {setup.review && <p className="mt-2 text-[12.5px] leading-relaxed text-amber-800">{setup.review}</p>}
        <a href={a.console} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-wf-primary hover:underline">
          <ExternalLink size={12} aria-hidden="true" /> Open the developer site
        </a>
      </details>
    </li>
  )
}
