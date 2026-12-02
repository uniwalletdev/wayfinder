// The app's screen text in other languages. A component writes its English
// as is, through tr() from useT(): tr("Hospitals near you"), or with values,
// tr("{n} hospitals", { n: 5 }). The English is the key; the translations
// live in strings/*.ts, one file per part of the app. English, or text with
// no translation yet, shows as written. scripts/lib-test/screen-text.test.mjs
// checks that every tr("…") in the components has all six languages.

import { useCallback } from "react"
import type { Lang, OtherLang } from "./languages"
import { useLang } from "./lang-store"
import { EXPLORE } from "./strings/explore"
import { ROUTE } from "./strings/route"
import { APP } from "./strings/app"
import { PHOTO } from "./strings/photo"

export type Dict = Record<string, Record<OtherLang, string>>

export const SCREEN_TEXT: Dict = { ...EXPLORE, ...ROUTE, ...APP, ...PHOTO }

export type Vars = Record<string, string | number>

export function translate(en: string, lang: Lang, vars?: Vars): string {
  const s = lang === "en" ? en : (SCREEN_TEXT[en]?.[lang] ?? en)
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

// tr() in the chosen language, and the language itself (for lang= and dir=).
export function useT(): { tr: (en: string, vars?: Vars) => string; lang: Lang } {
  const lang = useLang()
  const tr = useCallback((en: string, vars?: Vars) => translate(en, lang, vars), [lang])
  return { tr, lang }
}
