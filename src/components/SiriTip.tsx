"use client"

// "Try it with Siri: 'Hey Siri, Findway find a ward'". Shown once, in the
// iPhone app only, on a hospital's screen, with the phrase in the language
// the phone (and so Siri) speaks when Findway has Siri phrases in it
// (src/lib/siri-locales.ts). Gone for good once closed.
import { useEffect, useState } from "react"
import { Capacitor } from "@capacitor/core"
import { Mic, X } from "lucide-react"
import { IS_APP_SHELL } from "@/lib/app-shell"
import { useT } from "@/lib/i18n/strings"
import { siriLangOf, siriTipPhrase } from "@/lib/siri-locales"

const KEY = "wayfinder.siriTip"

export default function SiriTip() {
  const { tr, lang } = useT()
  const [phrase, setPhrase] = useState<{ text: string; lang: string } | null>(null)

  useEffect(() => {
    if (!IS_APP_SHELL || Capacitor.getPlatform() !== "ios") return
    try {
      if (window.localStorage.getItem(KEY)) return
    } catch {
      return
    }
    const siri = siriLangOf(navigator.language)
    // Read once on opening: the phone's language and storage are outside React.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhrase({ text: siriTipPhrase(siri, "ward"), lang: siri ?? "en" })
  }, [])

  if (!phrase) return null
  const close = () => {
    try {
      window.localStorage.setItem(KEY, "1")
    } catch {
      // Shown again next time; nothing worse.
    }
    setPhrase(null)
  }
  return (
    <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-wf-border bg-wf-surface px-3 py-2.5">
      <Mic size={15} className="mt-0.5 flex-shrink-0 text-wf-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-wf-body">
        <span className="font-semibold text-wf-ink" lang={lang} dir="auto">{tr("Try it with Siri")}</span>{" "}
        <span lang={phrase.lang} dir="auto">“{phrase.text}”</span>
      </p>
      <button onClick={close} aria-label={tr("Not now")} className="-mr-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-wf-muted hover:bg-white">
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  )
}
