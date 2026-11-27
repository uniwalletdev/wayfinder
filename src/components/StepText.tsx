"use client"

import type { RouteStep } from "@/lib/types"
import type { Lang } from "@/lib/i18n/languages"
import { stepIn } from "@/lib/i18n/directions"

// A route step in the walker's language (src/lib/i18n/directions.ts), or in
// English when it is English or the step has no meaning attached.
export function stepText(step: RouteStep, lang: Lang): string {
  return lang !== "en" && step.say ? stepIn(step.say, lang) : step.instruction
}

export function StepText({ step, lang, className = "", english = false, englishClassName = "" }: { step: RouteStep; lang: Lang; className?: string; english?: boolean; englishClassName?: string }) {
  const text = stepText(step, lang)
  const translated = text !== step.instruction
  return (
    <>
      <span lang={translated ? lang : "en"} dir="auto" className={className}>
        {text}
      </span>
      {english && translated && (
        <span lang="en" dir="ltr" className={englishClassName}>
          {step.instruction}
        </span>
      )}
    </>
  )
}
