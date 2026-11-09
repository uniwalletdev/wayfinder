"use client"

import { useEffect } from "react"
import { IS_APP_SHELL } from "@/lib/app-shell"
import { appPathOfLink } from "@/lib/app-links"

// Inside the iOS and Android apps: a findway.ai/navigate link the app was
// opened with (Universal Links, App Links) opens that page here, so the
// hospital and destination in the link come up as they would on the website.
// The page reads ?venue=&to= when it loads (WayfinderApp), so going to the
// link's address is all it takes.

const HANDLED_KEY = "wayfinder.appLinkHandled"

function open(url: string) {
  const path = appPathOfLink(url)
  if (!path) return
  // The launch link is reported again after the page reloads; open it once.
  try {
    if (window.sessionStorage.getItem(HANDLED_KEY) === url) return
    window.sessionStorage.setItem(HANDLED_KEY, url)
  } catch {}
  if (`${window.location.pathname}${window.location.search}` !== path) window.location.assign(path)
}

export default function AppLinkListener() {
  useEffect(() => {
    if (!IS_APP_SHELL) return
    let remove: (() => void) | undefined
    let cancelled = false
    void import("@capacitor/app")
      .then(async ({ App }) => {
        const handle = await App.addListener("appUrlOpen", (e) => open(e.url))
        if (cancelled) return void handle.remove()
        remove = () => void handle.remove()
        const launch = await App.getLaunchUrl()
        if (!cancelled && launch?.url) open(launch.url)
      })
      .catch(() => {
        // An app build without the plugin: links open the website, as before.
      })
    return () => {
      cancelled = true
      remove?.()
    }
  }, [])
  return null
}
