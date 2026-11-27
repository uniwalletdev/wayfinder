"use client"

import { useEffect, useState } from "react"
import { X } from "lucide-react"
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/store-links"
import { useT } from "@/lib/i18n/strings"

// A slim "get the app" bar at the bottom of the home page on phones, opening
// the store for that phone. Android always; an iPhone only in a browser other
// than Safari, because Safari already shows Apple's own app banner at the top
// (the itunes meta tag in layout.tsx). Closing it keeps it closed.

const DISMISSED_KEY = "wayfinder.appBarDismissed"

type Store = { href: string; label: string }

export function storeForUserAgent(ua: string): Store | null {
  if (/Android/i.test(ua)) return { href: PLAY_STORE_URL, label: "Free on Google Play" }
  const ios = /iPhone|iPad|iPod/i.test(ua)
  if (!ios || !APP_STORE_URL) return null
  // Safari on iOS names only "Safari"; Chrome, Firefox, Edge and in-app
  // browsers (Instagram, Facebook, Gmail…) add their own name.
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|Instagram|FBAN|FBAV|Line\/|Twitter|Snapchat|LinkedInApp/i.test(ua)
  return safari ? null : { href: APP_STORE_URL, label: "Free on the App Store" }
}

export default function AppBar() {
  const [store, setStore] = useState<Store | null>(null)
  const { tr, lang } = useT()

  useEffect(() => {
    let dismissed = false
    try {
      dismissed = window.localStorage.getItem(DISMISSED_KEY) === "1"
    } catch {}
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!dismissed) setStore(storeForUserAgent(navigator.userAgent))
  }, [])

  if (!store) return null
  return (
    <div className="wf-rise fixed inset-x-2.5 bottom-[calc(env(safe-area-inset-bottom)+10px)] z-50 flex items-center gap-3 rounded-[20px] border border-white/70 bg-white/80 px-3 py-2.5 shadow-[0_10px_30px_rgba(11,27,46,0.2)] backdrop-blur-xl lg:hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" className="h-11 w-11 rounded-[11px]" />
      <div className="min-w-0 flex-1 leading-tight">
        <b className="block text-[15px] text-wf-ink">Findway</b>
        <span className="text-[12.5px] text-wf-muted" lang={lang} dir="auto">
          {store.href === PLAY_STORE_URL ? tr("Free on Google Play") : tr("Free on the App Store")}
        </span>
      </div>
      <a href={store.href} target="_blank" rel="noopener noreferrer" className="rounded-full bg-wf-primary px-[18px] py-2 text-[14px] font-bold text-white">
        {tr("Get")}
      </a>
      <button
        type="button"
        aria-label={tr("Close")}
        onClick={() => {
          setStore(null)
          try {
            window.localStorage.setItem(DISMISSED_KEY, "1")
          } catch {}
        }}
        className="p-1 text-wf-faint"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
