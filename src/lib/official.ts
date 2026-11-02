"use client"
import { useEffect, useState } from "react"
import { Capacitor } from "@capacitor/core"
import { IS_APP_SHELL, apiUrl, publicOrigin } from "./app-shell"

// Which hospitals are Official (listed and kept up to date by the hospital
// itself; src/lib/billing/), for the badge in the venue header and the places
// list. Fetched once per page life and shared. Offline or on a deployment
// without billing it is simply empty: no badge, nothing else changes.

export interface OfficialListing {
  org: string
  orgId: string
  brandColor: string | null
  logo: boolean
}

type Listings = Record<string, OfficialListing>

let cached: Listings | null = null
let pending: Promise<Listings> | null = null

function load(): Promise<Listings> {
  if (cached) return Promise.resolve(cached)
  if (!pending) {
    pending = fetch(apiUrl("/api/official"))
      .then((r) => (r.ok ? r.json() : { sites: {} }))
      .then((d: { sites?: Listings }) => (cached = d.sites ?? {}))
      .catch(() => {
        // Tried again on the next page that asks.
        pending = null
        return {}
      })
  }
  return pending
}

// The listings, and whether they have arrived (or failed to): a link to a
// place on an Official map waits for them, so it opens the place as the
// hospital last edited it.
export function useOfficialListingsState(): { listings: Listings; loaded: boolean } {
  const [state, setState] = useState<{ listings: Listings; loaded: boolean }>({ listings: cached ?? {}, loaded: cached !== null })
  useEffect(() => {
    let live = true
    load().then((l) => live && setState({ listings: l, loaded: true }))
    return () => {
      live = false
    }
  }, [])
  return state
}

export function useOfficialListings(): Listings {
  const [listings, setListings] = useState<Listings>(cached ?? {})
  useEffect(() => {
    let live = true
    load().then((l) => live && setListings(l))
    return () => {
      live = false
    }
  }, [])
  return listings
}

export function officialLogoUrl(listing: OfficialListing): string | null {
  return listing.logo ? apiUrl(`/api/official/logo/${listing.orgId}`) : null
}

// Where a hospital signs up for an Official listing, with the hospital already
// chosen when there is one. The sign-up pages are on the website only, so
// inside the apps the link goes to the website.
export function hospitalSignupUrl(venueId?: string): string {
  const path = venueId ? `/for-hospitals?venue=${encodeURIComponent(venueId)}#sign-up` : "/for-hospitals"
  return IS_APP_SHELL ? `${publicOrigin()}${path}` : path
}

// Whether to invite hospitals to sign up at all. Not in the iOS app: the App
// Store does not allow apps to send people to pay outside it, and hospital
// staff can reach the website directly.
export function showHospitalSignup(): boolean {
  return !(IS_APP_SHELL && Capacitor.getPlatform() === "ios")
}
