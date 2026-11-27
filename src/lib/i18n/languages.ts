// The languages Findway gives directions in. Pure.
//
// Stage 1: English and six of the languages most spoken in England and
// Wales after English (2021 Census). Punjabi is written in Gurmukhi; many
// Pakistani Punjabi speakers read Urdu, which is offered too. Every
// translation is a draft until a native speaker has checked it
// (docs/languages.md).

export const LANGS = [
  { code: "en", name: "English", native: "English", dir: "ltr", speech: "en-GB" },
  { code: "pl", name: "Polish", native: "Polski", dir: "ltr", speech: "pl-PL" },
  { code: "ro", name: "Romanian", native: "Română", dir: "ltr", speech: "ro-RO" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", dir: "ltr", speech: "pa-IN" },
  { code: "ur", name: "Urdu", native: "اردو", dir: "rtl", speech: "ur-PK" },
  { code: "bn", name: "Bengali", native: "বাংলা", dir: "ltr", speech: "bn-BD" },
  { code: "ar", name: "Arabic", native: "العربية", dir: "rtl", speech: "ar-SA" },
] as const

export type Lang = (typeof LANGS)[number]["code"]
export type OtherLang = Exclude<Lang, "en">

export const isLang = (s: unknown): s is Lang => typeof s === "string" && LANGS.some((l) => l.code === s)
export const langInfo = (code: Lang) => LANGS.find((l) => l.code === code)!

// The first of the phone's languages Findway speaks, else English.
export function langFromPreferences(prefs: readonly string[]): Lang {
  for (const p of prefs) {
    const base = p.toLowerCase().split(/[-_]/)[0]
    if (isLang(base)) return base
  }
  return "en"
}

// Unicode isolates around text in another script (an English sign name in an
// Urdu sentence), so a right-to-left line keeps it in one piece and in order.
export const isolate = (s: string) => `⁨${s}⁩`
