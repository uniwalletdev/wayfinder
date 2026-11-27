"use client"

// The language chosen on this device: the phone's own language at first,
// then whatever is picked in Findway. Kept in this browser's storage only.

import { useSyncExternalStore } from "react"
import { isLang, langFromPreferences, type Lang } from "./languages"

const KEY = "wayfinder.lang"
const EVENT = "wayfinder:lang"

function read(): Lang {
  try {
    const saved = window.localStorage.getItem(KEY)
    if (isLang(saved)) return saved
  } catch {}
  const prefs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []
  return langFromPreferences(prefs.filter(Boolean))
}

export function getLang(): Lang {
  return typeof window === "undefined" ? "en" : read()
}

export function setLang(lang: Lang) {
  try {
    window.localStorage.setItem(KEY, lang)
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb)
  window.addEventListener("storage", cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener("storage", cb)
  }
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => "en")
}
