"use client"
import { useSyncExternalStore } from "react"
import { parseCampaign, storeLinks } from "@/lib/social/campaign"

// The App Store and Google Play buttons. A visitor who came from one of
// Findway's social posts (utm_* in the address) takes the post's campaign on
// to the store, which reports installs per campaign in its own console;
// nothing is stored here. The page itself is static, so this is read in the
// browser.
const noop = () => () => {}
const search = () => window.location.search
const none = () => ""

export default function StoreButtons({ className }: { className: string }) {
  const query = useSyncExternalStore(noop, search, none)
  const links = storeLinks(parseCampaign(new URLSearchParams(query)))
  return (
    <>
      <a href={links.play} className={className}>
        Get it on Google Play
      </a>
      <a href={links.apple} className={className}>
        Download on the App Store
      </a>
    </>
  )
}
