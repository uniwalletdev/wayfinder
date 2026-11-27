// The words around the directions (the picker, the step card), in each
// language. The rest of the app's screens follow in stage 1's next part.
// Drafts until checked by native speakers (docs/languages.md). Pure.

import type { Lang } from "./languages"

const UI = {
  pickTitle: { en: "Language for directions", pl: "Język wskazówek", ro: "Limba indicațiilor", pa: "ਰਾਹ ਦੱਸਣ ਦੀ ਭਾਸ਼ਾ", ur: "رہنمائی کی زبان", bn: "দিকনির্দেশনার ভাষা", ar: "لغة الإرشادات" },
  pickNote: {
    en: "Hospital signs are in English, so their words stay in English with a translation beside them.",
    pl: "Oznaczenia w szpitalu są po angielsku, więc ich nazwy zostają po angielsku, a obok jest tłumaczenie.",
    ro: "Indicatoarele din spital sunt în engleză, așa că denumirile rămân în engleză, cu traducerea alături.",
    pa: "ਹਸਪਤਾਲ ਦੇ ਨਿਸ਼ਾਨ ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਹਨ, ਇਸ ਲਈ ਉਨ੍ਹਾਂ ਦੇ ਨਾਮ ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਰਹਿੰਦੇ ਹਨ ਅਤੇ ਨਾਲ ਅਨੁਵਾਦ ਦਿੱਤਾ ਜਾਂਦਾ ਹੈ।",
    ur: "ہسپتال کے نشانات انگریزی میں ہیں، اس لیے ان کے نام انگریزی میں رہتے ہیں اور ساتھ ترجمہ دیا جاتا ہے۔",
    bn: "হাসপাতালের চিহ্নগুলো ইংরেজিতে, তাই নামগুলো ইংরেজিতেই থাকে, পাশে অনুবাদ দেওয়া হয়।",
    ar: "لافتات المستشفى باللغة الإنجليزية، لذلك تبقى أسماؤها بالإنجليزية مع ترجمة بجانبها.",
  },
  draft: {
    en: "These translations are new. If something reads wrong, tell us.",
    pl: "Te tłumaczenia są nowe. Jeśli coś brzmi źle, daj nam znać.",
    ro: "Aceste traduceri sunt noi. Dacă ceva sună greșit, spuneți-ne.",
    pa: "ਇਹ ਅਨੁਵਾਦ ਨਵੇਂ ਹਨ। ਜੇ ਕੁਝ ਗ਼ਲਤ ਲੱਗੇ ਤਾਂ ਸਾਨੂੰ ਦੱਸੋ।",
    ur: "یہ ترجمے نئے ہیں۔ اگر کچھ غلط لگے تو ہمیں بتائیں۔",
    bn: "এই অনুবাদগুলো নতুন। কিছু ভুল মনে হলে আমাদের জানান।",
    ar: "هذه الترجمات جديدة. إذا بدا شيء غير صحيح، أخبرنا.",
  },
  noVoice: {
    en: "",
    pl: "Czytane po angielsku: ten telefon nie ma polskiego głosu.",
    ro: "Citite în engleză: acest telefon nu are o voce în limba română.",
    pa: "ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਪੜ੍ਹਿਆ ਜਾਵੇਗਾ: ਇਸ ਫ਼ੋਨ ਵਿੱਚ ਪੰਜਾਬੀ ਅਵਾਜ਼ ਨਹੀਂ ਹੈ।",
    ur: "انگریزی میں پڑھا جائے گا: اس فون میں اردو آواز موجود نہیں۔",
    bn: "ইংরেজিতে পড়া হবে: এই ফোনে বাংলা কণ্ঠ নেই।",
    ar: "ستُقرأ بالإنجليزية: لا يوجد صوت عربي على هذا الهاتف.",
  },
  back: { en: "Back", pl: "Wstecz", ro: "Înapoi", pa: "ਪਿੱਛੇ", ur: "پیچھے", bn: "পেছনে", ar: "رجوع" },
  next: { en: "Next", pl: "Dalej", ro: "Înainte", pa: "ਅੱਗੇ", ur: "آگے", bn: "পরবর্তী", ar: "التالي" },
  allSteps: { en: "All steps", pl: "Wszystkie kroki", ro: "Toți pașii", pa: "ਸਾਰੇ ਕਦਮ", ur: "تمام مراحل", bn: "সব ধাপ", ar: "كل الخطوات" },
  stepOf: { en: "Step {i} of {n}", pl: "Krok {i} z {n}", ro: "Pasul {i} din {n}", pa: "ਕਦਮ {i} / {n}", ur: "مرحلہ {i} از {n}", bn: "ধাপ {i} / {n}", ar: "الخطوة {i} من {n}" },
  spoken: { en: "Spoken directions", pl: "Wskazówki głosowe", ro: "Indicații vocale", pa: "ਬੋਲ ਕੇ ਰਾਹ ਦੱਸਣਾ", ur: "بول کر رہنمائی", bn: "কণ্ঠে দিকনির্দেশনা", ar: "الإرشادات الصوتية" },
  language: { en: "Language", pl: "Język", ro: "Limbă", pa: "ਭਾਸ਼ਾ", ur: "زبان", bn: "ভাষা", ar: "اللغة" },
} satisfies Record<string, Record<Lang, string>>

export type UiKey = keyof typeof UI

export function t(key: UiKey, lang: Lang, vars: Record<string, string | number> = {}): string {
  return UI[key][lang].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""))
}
