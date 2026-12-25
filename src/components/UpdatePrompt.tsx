"use client"

import { useEffect, useState } from "react"
import { Download, X } from "lucide-react"
import { apiUrl, IS_APP_SHELL } from "@/lib/app-shell"
import { updateNeed, type AppVersions, type UpdateNeed } from "@/lib/app-update"
import AnnouncementBanner from "@/components/AnnouncementBanner"
import { useT } from "@/lib/i18n/strings"

// Inside the iPhone and Android apps: when the store has a newer version than
// the one installed, a small card says so, with Update (opens the store) and
// a close button. Closed, it stays away until there is a newer version still,
// and it leaves by itself after a while so it never sits over the map during
// a walk. Below the minimum version (APP_MIN_VERSION, for when older apps
// stop working properly) it asks to be updated before going on. Most phones
// update apps by themselves; this is for the ones that don't.

const DISMISSED_KEY = "wayfinder.updateDismissed"
const SHOW_FOR_MS = 20_000

interface Offer {
  need: UpdateNeed
  live: string | null
  url: string
}

function openStore(url: string, fallback: string) {
  // itms-apps:// and market:// open the store app itself; the web page if not.
  try {
    window.location.href = url
  } catch {
    window.open(fallback, "_blank")
  }
}

export default function UpdatePrompt() {
  const [offer, setOffer] = useState<Offer | null>(null)
  const { tr, lang } = useT()

  useEffect(() => {
    if (!IS_APP_SHELL) return
    let cancelled = false
    void (async () => {
      try {
        const [{ App }, res] = await Promise.all([import("@capacitor/app"), fetch(apiUrl("/api/app-version"))])
        if (!res.ok) return
        const versions = (await res.json()) as AppVersions
        const info = await App.getInfo()
        const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor
        const store = cap?.getPlatform?.() === "ios" ? versions.ios : versions.android
        let dismissed: string | null = null
        try {
          dismissed = window.localStorage.getItem(DISMISSED_KEY)
        } catch {}
        const need = updateNeed({ installed: info.version, live: store.live, minimum: versions.minimum, dismissed })
        if (!cancelled && need !== "none") setOffer({ need, live: store.live, url: store.url })
      } catch {
        // Offline, or an app build without the plugin: say nothing.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // The gentle card goes by itself; the required one stays.
  useEffect(() => {
    if (offer?.need !== "available") return
    const t = setTimeout(() => setOffer(null), SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [offer])

  // One card at a time: an update first, then a message from Findway if any.
  if (!offer) return <AnnouncementBanner />
  const fallback = offer.url.startsWith("market:") ? offer.url.replace("market://", "https://play.google.com/store/apps/") : offer.url.replace("itms-apps://", "https://")

  if (offer.need === "required") {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0A1626]/70 px-6 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="update-title">
        <div className="w-full max-w-[360px] rounded-[24px] bg-white p-6 text-center shadow-[0_20px_60px_rgba(11,27,46,0.35)]">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl wf-brand-grad text-white">
            <Download size={26} aria-hidden="true" />
          </span>
          <h2 id="update-title" className="mt-4 font-display text-[21px] font-bold text-wf-ink" lang={lang} dir="auto">
            {tr("Please update Findway")}
          </h2>
          <p className="mt-2 text-[14.5px] leading-snug text-wf-muted" lang={lang} dir="auto">
            {tr("This version no longer works properly. The update is free and takes a moment.")}
          </p>
          <button
            type="button"
            onClick={() => openStore(offer.url, fallback)}
            className="mt-5 w-full rounded-2xl bg-wf-primary py-3.5 text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(10,93,194,0.35)]"
          >
            {tr("Update")}
          </button>
        </div>
      </div>
    )
  }

  const dismiss = () => {
    try {
      if (offer.live) window.localStorage.setItem(DISMISSED_KEY, offer.live)
    } catch {}
    setOffer(null)
  }
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+64px)] z-[70] flex justify-center">
      <div className="wf-rise pointer-events-auto flex w-full max-w-[420px] items-center gap-3 rounded-[20px] border border-white/70 bg-white/90 px-3 py-2.5 shadow-[0_10px_30px_rgba(11,27,46,0.2)] backdrop-blur-xl" role="status">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="h-10 w-10 rounded-[10px]" />
        <div className="min-w-0 flex-1 leading-tight" lang={lang} dir="auto">
          <b className="block text-[14.5px] text-wf-ink">{tr("A new version of Findway")}</b>
          <span className="text-[12.5px] text-wf-muted">{offer.live ? tr("Version {version} is ready to install", { version: offer.live }) : tr("An update is ready to install")}</span>
        </div>
        <button type="button" onClick={() => { dismiss(); openStore(offer.url, fallback) }} className="rounded-full bg-wf-primary px-4 py-2 text-[13.5px] font-bold text-white">
          {tr("Update")}
        </button>
        <button type="button" aria-label={tr("Not now")} onClick={dismiss} className="p-1 text-wf-faint">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
