"use client"

import { useCallback, useEffect, useRef, useState } from "react"

// Speak a search instead of typing it, where the browser can listen: Chrome,
// Edge and Safari on the web. The apps' web views cannot, so there the
// microphone button simply does not appear.

interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>
}

interface Recognition {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  onresult: ((e: RecognitionResultEvent) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  abort(): void
}

type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function useVoiceSearch(onText: (text: string, final: boolean) => void) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const onTextRef = useRef(onText)
  useEffect(() => {
    onTextRef.current = onText
  }, [onText])

  useEffect(() => {
    // Known only in the browser, after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(recognitionCtor() !== null)
    return () => rec.current?.abort()
  }, [])

  const stop = useCallback(() => {
    rec.current?.abort()
    rec.current = null
    setListening(false)
  }, [])

  const start = useCallback(() => {
    const Ctor = recognitionCtor()
    if (!Ctor) return
    rec.current?.abort()
    const r = new Ctor()
    r.lang = typeof navigator !== "undefined" ? navigator.language || "en-GB" : "en-GB"
    r.interimResults = true
    r.maxAlternatives = 1
    r.continuous = false
    r.onresult = (e) => {
      let text = ""
      let final = false
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0]?.transcript ?? ""
        if (e.results[i].isFinal) final = true
      }
      onTextRef.current(text.trim(), final)
    }
    r.onend = () => {
      setListening(false)
      rec.current = null
    }
    r.onerror = () => {
      setListening(false)
      rec.current = null
    }
    rec.current = r
    setListening(true)
    try {
      r.start()
    } catch {
      setListening(false)
      rec.current = null
    }
  }, [])

  return { supported, listening, start, stop }
}
