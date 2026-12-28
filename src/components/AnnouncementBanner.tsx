"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { X } from "lucide-react"
import { apiUrl, IS_APP_SHELL, publicOrigin } from "@/lib/app-shell"
import { isGuiding, onGuiding } from "@/lib/guiding"
import { useT } from "@/lib/i18n/strings"

// A short message from Findway (Messages in the back office): a greeting or
// news. It never shows while someone is being guided, leaves by itself, and
// once closed or shown through does not come back. Only which banner was seen
// is remembered, on the device.

const SEEN_KEY = "wayfinder.bannerSeen"
const SHOW_FOR_MS = 20_000

interface Banner {
  id: string
  title: string
  body: string
  linkLabel: string | null
  linkUrl: string | null
  endsAt: string
}

function remember(id: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, id)
  } catch {}
}

export default function AnnouncementBanner() {
  const [banner, setBanner] = useState<Banner | null>(null)
  const guiding = useSyncExternalStore(onGuiding, isGuiding, () => false)
  const pathname = usePathname()
  // Staff at work, and pages someone came to for one thing.
  const quiet = /^\/(admin|unsubscribe|for-hospitals\/account)(\/|$)/.test(pathname ?? "")
  const { tr } = useT()

  useEffect(() => {
    if (quiet) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(apiUrl(`/api/announcement?in=${IS_APP_SHELL ? "apps" : "website"}`))
        if (!res.ok) return
        const { banner: b } = (await res.json()) as { banner: Banner | null }
        // Edge caches can hold a banner a few minutes past its end.
        if (cancelled || !b || new Date(b.endsAt).getTime() <= Date.now()) return
        let seen: string | null = null
        try {
          seen = window.localStorage.getItem(SEEN_KEY)
        } catch {}
        if (seen !== b.id) setBanner(b)
      } catch {
        // Offline: say nothing.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [quiet])

  const showing = !!banner && !guiding && !quiet
  useEffect(() => {
    if (!showing || !banner) return
    const t = setTimeout(() => {
      remember(banner.id)
      setBanner(null)
    }, SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [showing, banner])

  if (!showing || !banner) return null
  const close = () => {
    remember(banner.id)
    setBanner(null)
  }
  // Inside the apps a page of this site is the website's.
  const href = banner.linkUrl && (IS_APP_SHELL && banner.linkUrl.startsWith("/") ? `${publicOrigin()}${banner.linkUrl}` : banner.linkUrl)
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+64px)] z-[70] flex justify-center">
      <div className="wf-rise pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-[20px] border border-white/70 bg-white/95 px-3 py-3 shadow-[0_10px_30px_rgba(11,27,46,0.2)] backdrop-blur-xl" role="status">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="h-10 w-10 rounded-[10px]" />
        <div className="min-w-0 flex-1 leading-snug" lang="en" dir="ltr">
          <b className="block text-[14.5px] text-wf-ink">{banner.title}</b>
          <span className="block text-[13px] text-wf-muted">{banner.body}</span>
          {href && (
            <a href={href} target={href.startsWith("/") ? undefined : "_blank"} rel="noreferrer" onClick={close} className="mt-1.5 inline-block text-[13.5px] font-bold text-wf-primary">
              {banner.linkLabel}
            </a>
          )}
        </div>
        <button type="button" aria-label={tr("Close")} onClick={close} className="-m-1 p-2 text-wf-faint">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
