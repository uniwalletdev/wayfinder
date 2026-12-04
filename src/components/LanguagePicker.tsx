"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Globe, X } from "lucide-react"
import { LANGS, langInfo, type Lang } from "@/lib/i18n/languages"
import { setLang, useLang } from "@/lib/i18n/lang-store"
import { speechLangOf } from "@/lib/i18n/directions"
import { t } from "@/lib/i18n/ui"
import { hasVoiceFor } from "@/lib/voice"

// The language Findway gives directions in: a small button showing the
// current one, opening a list of every language by its own name.

// `compact`: the globe alone on a phone, where the destination's name needs
// the room (the guidance card); the language's name from lg up.
export function LanguageButton({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const lang = useLang()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${t("language", lang)}: ${langInfo(lang).native}`}
        className={`flex items-center gap-1.5 rounded-full bg-wf-ink/[0.06] ${compact ? "h-8 w-8 justify-center lg:h-auto lg:w-auto lg:px-2.5 lg:py-1" : "px-2.5 py-1"} text-[12.5px] font-semibold text-wf-ink ${className}`}
      >
        <Globe size={14} aria-hidden="true" />
        <span lang={lang} className={compact ? "hidden lg:inline" : ""}>{langInfo(lang).native}</span>
      </button>
      {open && <LanguageSheet onClose={() => setOpen(false)} />}
    </>
  )
}

export function LanguageSheet({ onClose }: { onClose: () => void }) {
  const lang = useLang()
  const closeRef = useRef<HTMLButtonElement>(null)
  const [voiceMissing, setVoiceMissing] = useState(false)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  useEffect(() => {
    let live = true
    if (lang === "en") return
    void hasVoiceFor(speechLangOf(lang)).then((ok) => live && setVoiceMissing(!ok))
    return () => {
      live = false
    }
  }, [lang])

  const pick = (l: Lang) => {
    setVoiceMissing(false)
    setLang(l)
  }

  // Over the whole screen, whatever panel it was opened from (a panel with
  // a blur effect would otherwise hold it inside).
  return createPortal(
    <div className="fixed inset-0 z-[230] flex items-end justify-center bg-wf-ink/35 lg:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lang-title"
        onClick={(e) => e.stopPropagation()}
        className="wf-rise relative m-2.5 max-h-[calc(100%-20px)] w-full max-w-[420px] overflow-y-auto rounded-[28px] bg-white px-5 pb-6 pt-5 shadow-[0_-10px_40px_rgba(11,27,46,0.18)] pb-safe-snug"
      >
        <div className="flex items-center gap-3">
          <Globe size={22} className="text-wf-primary" aria-hidden="true" />
          <h2 id="lang-title" className="flex-1 font-display text-[20px] font-bold text-wf-ink" lang={lang} dir="auto">
            {t("pickTitle", lang)}
          </h2>
          <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-wf-ink/[0.07] text-wf-muted">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <ul className="mt-4 divide-y divide-wf-ink/10 overflow-hidden rounded-2xl bg-[#F4F6FA]">
          {LANGS.map((l) => (
            <li key={l.code}>
              <button type="button" onClick={() => pick(l.code)} aria-pressed={lang === l.code} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                <span className="min-w-0 flex-1">
                  <span lang={l.code} dir={l.dir} className="block text-[16px] font-semibold text-wf-ink">
                    {l.native}
                  </span>
                  {l.code !== "en" && <span className="block text-[12.5px] text-wf-muted">{l.name}</span>}
                </span>
                {lang === l.code && <Check size={18} className="text-wf-primary" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
        {lang !== "en" && (
          <div lang={lang} dir="auto" className="mt-3 space-y-1.5 text-[13px] leading-snug text-wf-muted">
            <p>{t("pickNote", lang)}</p>
            {voiceMissing && <p>{t("noVoice", lang)}</p>}
            <p>{t("draft", lang)}</p>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
