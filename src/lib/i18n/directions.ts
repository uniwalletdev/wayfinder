// Directions in each language. A route step carries what it means (src/lib/
// routing.ts sets `say`), and it is written here in the walker's language:
// the hospital's English sign wording stays, with the translation beside it,
// because that is what the signs on the walls say. Pure.
//
// Drafts until checked by native speakers (docs/languages.md).

import type { FloorNaming } from "../types"
import { glossPlace } from "./glossary"
import { isolate, langInfo, type Lang } from "./languages"

export type Compass = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw"

export type AccessSay = { blocked: "closed" | "staff"; label?: string } | { staffWay: string | null }

export type StepSay =
  | { k: "toward"; dir: Compass; place: string; approx?: boolean; access?: AccessSay }
  // past: a named place the walk goes by ("past Main Reception"), when the
  // way follows mapped corridors; approx: the way is a direction guide.
  | { k: "headTo"; place: string; access?: AccessSay; past?: string; approx?: boolean }
  | { k: "lift" | "stairs"; floor: number; naming?: FloorNaming; storey?: string }
  | { k: "exitTo"; place: string; access?: AccessSay; past?: string }
  | { k: "arrive"; place: string }

export function compassOf(deg: number): Compass {
  if (deg > 337.5 || deg <= 22.5) return "n"
  if (deg <= 67.5) return "ne"
  if (deg <= 112.5) return "e"
  if (deg <= 157.5) return "se"
  if (deg <= 202.5) return "s"
  if (deg <= 247.5) return "sw"
  if (deg <= 292.5) return "w"
  return "nw"
}

interface Phrases {
  head: Record<Compass, string>
  toward: string // {dir} {place}
  headTo: string
  lift: string
  stairs: string
  exitTo: string
  arrive: string
  approx: string
  past: string // {past}: a landmark the walk goes by
  blocked: string // {named}
  closedArea: string
  staffArea: string
  closedTag: string
  staffTag: string
  staffWay: string // {label}
  staffCorridor: string
  ground: string
  floorN: string
  basementN: string
  groundTag: string // after a hospital's own "Level 2"
  signedHere: string // {floor} {storey}: the floor as this building's own lift shows it
  letsGo: string
  about: string // {n}
  takeCare: string
  voiceOn: string
}

const EN: Phrases = {
  head: { n: "Head north", ne: "Head north-east", e: "Head east", se: "Head south-east", s: "Head south", sw: "Head south-west", w: "Head west", nw: "Head north-west" },
  toward: "{dir} toward {place}",
  headTo: "Head to {place}",
  lift: "Take lift to {floor}",
  stairs: "Take the stairs to {floor}",
  exitTo: "Exit and head to {place}",
  arrive: "You have arrived at {place}",
  approx: " — follow the corridor signs",
  past: ", past {past}",
  blocked: " — the mapped way runs through {named}, so ask at reception or follow the signs",
  closedArea: "a closed area",
  staffArea: "a staff-only area",
  closedTag: "(closed)",
  staffTag: "(staff only)",
  staffWay: " — through {label}",
  staffCorridor: "the staff-only corridor",
  ground: "Ground Floor",
  floorN: "Floor {n}",
  basementN: "Basement {n}",
  groundTag: "(ground floor)",
  signedHere: "{floor}, signed {storey} in this building",
  letsGo: "Let's go. ",
  about: ", for about {n} metres",
  takeCare: "Take care.",
  voiceOn: "Spoken directions are on. I'll guide you, step by step.",
}

const PHRASES: Record<Lang, Phrases> = {
  en: EN,
  pl: {
    head: { n: "Idź na północ", ne: "Idź na północny wschód", e: "Idź na wschód", se: "Idź na południowy wschód", s: "Idź na południe", sw: "Idź na południowy zachód", w: "Idź na zachód", nw: "Idź na północny zachód" },
    toward: "{dir} w kierunku: {place}",
    headTo: "Idź do: {place}",
    lift: "Jedź windą na: {floor}",
    stairs: "Idź schodami na: {floor}",
    exitTo: "Wyjdź i idź do: {place}",
    arrive: "Jesteś na miejscu: {place}",
    approx: " — kieruj się oznakowaniem na korytarzu",
    past: ", obok: {past}",
    blocked: " — wyznaczona trasa prowadzi przez: {named}, więc zapytaj w recepcji lub kieruj się oznakowaniem",
    closedArea: "zamknięty obszar",
    staffArea: "obszar tylko dla personelu",
    closedTag: "(zamknięte)",
    staffTag: "(tylko dla personelu)",
    staffWay: " — przez: {label}",
    staffCorridor: "korytarz tylko dla personelu",
    ground: "Parter",
    floorN: "Piętro {n}",
    basementN: "Piwnica {n}",
    groundTag: "(parter)",
    signedHere: "{floor} (w tym budynku oznaczone {storey})",
    letsGo: "Ruszamy. ",
    about: ", około {n} metrów",
    takeCare: "Wszystkiego dobrego.",
    voiceOn: "Wskazówki głosowe są włączone. Poprowadzę cię krok po kroku.",
  },
  ro: {
    head: { n: "Mergeți spre nord", ne: "Mergeți spre nord-est", e: "Mergeți spre est", se: "Mergeți spre sud-est", s: "Mergeți spre sud", sw: "Mergeți spre sud-vest", w: "Mergeți spre vest", nw: "Mergeți spre nord-vest" },
    toward: "{dir}, către: {place}",
    headTo: "Mergeți la: {place}",
    lift: "Luați liftul până la: {floor}",
    stairs: "Luați scările până la: {floor}",
    exitTo: "Ieșiți și mergeți la: {place}",
    arrive: "Ați ajuns la: {place}",
    approx: " — urmați indicatoarele de pe coridor",
    past: ", pe lângă {past}",
    blocked: " — traseul trece prin: {named}, așa că întrebați la recepție sau urmați indicatoarele",
    closedArea: "o zonă închisă",
    staffArea: "o zonă rezervată personalului",
    closedTag: "(închis)",
    staffTag: "(doar personal)",
    staffWay: " — prin: {label}",
    staffCorridor: "coridorul rezervat personalului",
    ground: "Parter",
    floorN: "Etajul {n}",
    basementN: "Subsolul {n}",
    groundTag: "(parter)",
    signedHere: "{floor} (marcat {storey} în această clădire)",
    letsGo: "Să mergem. ",
    about: ", aproximativ {n} metri",
    takeCare: "Aveți grijă de dumneavoastră.",
    voiceOn: "Indicațiile vocale sunt pornite. Vă voi ghida pas cu pas.",
  },
  pa: {
    head: { n: "ਉੱਤਰ ਵੱਲ ਜਾਓ", ne: "ਉੱਤਰ-ਪੂਰਬ ਵੱਲ ਜਾਓ", e: "ਪੂਰਬ ਵੱਲ ਜਾਓ", se: "ਦੱਖਣ-ਪੂਰਬ ਵੱਲ ਜਾਓ", s: "ਦੱਖਣ ਵੱਲ ਜਾਓ", sw: "ਦੱਖਣ-ਪੱਛਮ ਵੱਲ ਜਾਓ", w: "ਪੱਛਮ ਵੱਲ ਜਾਓ", nw: "ਉੱਤਰ-ਪੱਛਮ ਵੱਲ ਜਾਓ" },
    toward: "{dir} — {place} ਵੱਲ",
    headTo: "{place} ਵੱਲ ਜਾਓ",
    lift: "ਲਿਫ਼ਟ ਰਾਹੀਂ {floor} 'ਤੇ ਜਾਓ",
    stairs: "ਪੌੜੀਆਂ ਰਾਹੀਂ {floor} 'ਤੇ ਜਾਓ",
    exitTo: "ਬਾਹਰ ਨਿਕਲੋ ਅਤੇ {place} ਵੱਲ ਜਾਓ",
    arrive: "ਤੁਸੀਂ {place} ਪਹੁੰਚ ਗਏ ਹੋ",
    approx: " — ਗਲਿਆਰੇ ਵਿੱਚ ਲੱਗੇ ਨਿਸ਼ਾਨਾਂ ਦੀ ਪਾਲਣਾ ਕਰੋ",
    past: ", {past} ਦੇ ਕੋਲੋਂ ਲੰਘ ਕੇ",
    blocked: " — ਨਕਸ਼ੇ ਵਾਲਾ ਰਸਤਾ {named} ਵਿੱਚੋਂ ਲੰਘਦਾ ਹੈ, ਇਸ ਲਈ ਰਿਸੈਪਸ਼ਨ 'ਤੇ ਪੁੱਛੋ ਜਾਂ ਨਿਸ਼ਾਨਾਂ ਦੀ ਪਾਲਣਾ ਕਰੋ",
    closedArea: "ਇੱਕ ਬੰਦ ਹਿੱਸੇ",
    staffArea: "ਸਿਰਫ਼ ਸਟਾਫ਼ ਵਾਲੇ ਹਿੱਸੇ",
    closedTag: "(ਬੰਦ)",
    staffTag: "(ਸਿਰਫ਼ ਸਟਾਫ਼)",
    staffWay: " — {label} ਰਾਹੀਂ",
    staffCorridor: "ਸਿਰਫ਼ ਸਟਾਫ਼ ਵਾਲੇ ਗਲਿਆਰੇ",
    ground: "ਗਰਾਊਂਡ ਫ਼ਲੋਰ",
    floorN: "ਮੰਜ਼ਿਲ {n}",
    basementN: "ਬੇਸਮੈਂਟ {n}",
    groundTag: "(ਗਰਾਊਂਡ ਫ਼ਲੋਰ)",
    signedHere: "{floor} (ਇਸ ਇਮਾਰਤ ਵਿੱਚ {storey} ਲਿਖਿਆ ਹੈ)",
    letsGo: "ਚੱਲੋ ਚੱਲੀਏ। ",
    about: ", ਲਗਭਗ {n} ਮੀਟਰ",
    takeCare: "ਆਪਣਾ ਖ਼ਿਆਲ ਰੱਖਣਾ।",
    voiceOn: "ਬੋਲ ਕੇ ਰਾਹ ਦੱਸਣਾ ਚਾਲੂ ਹੈ। ਮੈਂ ਤੁਹਾਨੂੰ ਕਦਮ-ਦਰ-ਕਦਮ ਰਾਹ ਦੱਸਾਂਗੀ।",
  },
  ur: {
    head: { n: "شمال کی طرف جائیں", ne: "شمال مشرق کی طرف جائیں", e: "مشرق کی طرف جائیں", se: "جنوب مشرق کی طرف جائیں", s: "جنوب کی طرف جائیں", sw: "جنوب مغرب کی طرف جائیں", w: "مغرب کی طرف جائیں", nw: "شمال مغرب کی طرف جائیں" },
    toward: "{dir} — {place} کی طرف",
    headTo: "{place} کی طرف جائیں",
    lift: "لفٹ کے ذریعے {floor} پر جائیں",
    stairs: "سیڑھیوں کے ذریعے {floor} پر جائیں",
    exitTo: "باہر نکلیں اور {place} کی طرف جائیں",
    arrive: "آپ {place} پہنچ گئے ہیں",
    approx: " — راہداری میں لگے نشانات پر عمل کریں",
    past: "، {past} کے پاس سے گزرتے ہوئے",
    blocked: " — نقشے والا راستہ {named} سے گزرتا ہے، اس لیے استقبالیہ پر پوچھیں یا نشانات پر عمل کریں",
    closedArea: "ایک بند حصے",
    staffArea: "صرف عملے کے لیے مخصوص حصے",
    closedTag: "(بند)",
    staffTag: "(صرف عملہ)",
    staffWay: " — {label} کے ذریعے",
    staffCorridor: "صرف عملے کی راہداری",
    ground: "گراؤنڈ فلور",
    floorN: "منزل {n}",
    basementN: "تہہ خانہ {n}",
    groundTag: "(گراؤنڈ فلور)",
    signedHere: "{floor} (اس عمارت میں {storey} لکھا ہے)",
    letsGo: "چلیں۔ ",
    about: "، تقریباً {n} میٹر",
    takeCare: "اپنا خیال رکھیں۔",
    voiceOn: "بول کر رہنمائی آن ہے۔ میں آپ کو قدم بہ قدم راستہ بتاؤں گی۔",
  },
  bn: {
    head: { n: "উত্তর দিকে যান", ne: "উত্তর-পূর্ব দিকে যান", e: "পূর্ব দিকে যান", se: "দক্ষিণ-পূর্ব দিকে যান", s: "দক্ষিণ দিকে যান", sw: "দক্ষিণ-পশ্চিম দিকে যান", w: "পশ্চিম দিকে যান", nw: "উত্তর-পশ্চিম দিকে যান" },
    toward: "{dir} — {place} এর দিকে",
    headTo: "{place} এর দিকে যান",
    lift: "লিফটে করে {floor} এ যান",
    stairs: "সিঁড়ি দিয়ে {floor} এ যান",
    exitTo: "বেরিয়ে {place} এর দিকে যান",
    arrive: "আপনি {place} এ পৌঁছে গেছেন",
    approx: " — করিডোরের চিহ্ন অনুসরণ করুন",
    past: ", {past}-এর পাশ দিয়ে",
    blocked: " — মানচিত্রের পথটি {named} এর মধ্য দিয়ে যায়, তাই রিসেপশনে জিজ্ঞাসা করুন বা চিহ্ন অনুসরণ করুন",
    closedArea: "একটি বন্ধ এলাকা",
    staffArea: "শুধু কর্মীদের এলাকা",
    closedTag: "(বন্ধ)",
    staffTag: "(শুধু কর্মী)",
    staffWay: " — {label} দিয়ে",
    staffCorridor: "শুধু কর্মীদের করিডোর",
    ground: "গ্রাউন্ড ফ্লোর",
    floorN: "ফ্লোর {n}",
    basementN: "বেসমেন্ট {n}",
    groundTag: "(গ্রাউন্ড ফ্লোর)",
    signedHere: "{floor} (এই ভবনে {storey} লেখা)",
    letsGo: "চলুন যাই। ",
    about: ", প্রায় {n} মিটার",
    takeCare: "ভালো থাকবেন।",
    voiceOn: "কণ্ঠে দিকনির্দেশনা চালু আছে। আমি আপনাকে ধাপে ধাপে পথ দেখাব।",
  },
  ar: {
    head: { n: "اتجه شمالاً", ne: "اتجه نحو الشمال الشرقي", e: "اتجه شرقاً", se: "اتجه نحو الجنوب الشرقي", s: "اتجه جنوباً", sw: "اتجه نحو الجنوب الغربي", w: "اتجه غرباً", nw: "اتجه نحو الشمال الغربي" },
    toward: "{dir} باتجاه {place}",
    headTo: "توجّه إلى {place}",
    lift: "استخدم المصعد إلى {floor}",
    stairs: "استخدم الدرج إلى {floor}",
    exitTo: "اخرج وتوجّه إلى {place}",
    arrive: "لقد وصلت إلى {place}",
    approx: " — اتبع اللافتات في الممر",
    past: "، مرورًا بـ {past}",
    blocked: " — يمر المسار المرسوم عبر {named}، لذا اسأل في الاستقبال أو اتبع اللافتات",
    closedArea: "منطقة مغلقة",
    staffArea: "منطقة مخصصة للموظفين",
    closedTag: "(مغلقة)",
    staffTag: "(للموظفين فقط)",
    staffWay: " — عبر {label}",
    staffCorridor: "الممر المخصص للموظفين",
    ground: "الطابق الأرضي",
    floorN: "الطابق {n}",
    basementN: "الطابق السفلي {n}",
    groundTag: "(الطابق الأرضي)",
    signedHere: "{floor} (مكتوب {storey} في هذا المبنى)",
    letsGo: "هيا بنا. ",
    about: "، لمسافة {n} متراً تقريباً",
    takeCare: "اعتنِ بنفسك.",
    voiceOn: "الإرشادات الصوتية مفعّلة. سأرشدك خطوة بخطوة.",
  },
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "")

// A place as the walker should look for it: the sign's English name, with
// the translation beside it when Findway knows the word.
export function placeIn(name: string, lang: Lang): string {
  if (lang === "en") return name
  const gloss = glossPlace(name, lang)
  return isolate(gloss ? `${name} (${gloss})` : name)
}

// A floor in the walker's language. A hospital's own numbering ("Level 2")
// is sign wording, so it stays; generic floors are translated.
export function floorIn(floor: number, naming: FloorNaming | undefined, lang: Lang): string {
  const p = PHRASES[lang]
  if (naming) {
    const label = `${naming.word ?? "Level"} ${naming.signs?.[String(floor)] ?? floor + naming.groundLevel}`
    const shown = lang === "en" ? label : isolate(label)
    return floor === 0 ? `${shown} ${p.groundTag}` : shown
  }
  if (floor === 0) return p.ground
  if (floor < 0) return fill(p.basementN, { n: String(Math.abs(floor)) })
  return fill(p.floorN, { n: String(floor) })
}

function accessIn(a: AccessSay | undefined, lang: Lang): string {
  if (!a) return ""
  const p = PHRASES[lang]
  if ("blocked" in a) {
    const what = a.blocked === "closed" ? p.closedArea : p.staffArea
    const named = a.label ? `${placeIn(a.label, lang)} ${a.blocked === "closed" ? p.closedTag : p.staffTag}` : what
    return fill(p.blocked, { named })
  }
  return fill(p.staffWay, { label: a.staffWay ? placeIn(a.staffWay, lang) : p.staffCorridor })
}

// A step, written.
export function stepIn(say: StepSay, lang: Lang): string {
  const p = PHRASES[lang]
  switch (say.k) {
    case "toward":
      return (
        fill(p.toward, { dir: p.head[say.dir], place: placeIn(say.place, lang) }) + (accessIn(say.access, lang) || (say.approx ? p.approx : ""))
      )
    case "headTo":
      return (
        fill(p.headTo, { place: placeIn(say.place, lang) }) +
        (say.past ? fill(p.past, { past: placeIn(say.past, lang) }) : "") +
        (accessIn(say.access, lang) || (say.approx ? p.approx : ""))
      )
    case "lift":
    case "stairs": {
      const floor = floorIn(say.floor, say.naming, lang)
      const signed = say.storey ? fill(p.signedHere, { floor, storey: lang === "en" ? say.storey : isolate(say.storey) }) : floor
      return fill(say.k === "lift" ? p.lift : p.stairs, { floor: signed })
    }
    case "exitTo":
      return fill(p.exitTo, { place: placeIn(say.place, lang) }) + (say.past ? fill(p.past, { past: placeIn(say.past, lang) }) : "") + accessIn(say.access, lang)
    case "arrive":
      return fill(p.arrive, { place: placeIn(say.place, lang) })
  }
}

function roundDistance(m: number): number {
  if (m < 10) return Math.max(1, Math.round(m))
  if (m < 100) return Math.round(m / 5) * 5
  return Math.round(m / 10) * 10
}

// A step, said aloud: without the bracketed translations (the voice reads
// the walker's language; the English name is still said as on the sign).
export function spokenIn(say: StepSay, distance: number, lang: Lang, opts: { first?: boolean } = {}): string {
  const p = PHRASES[lang]
  const text = stepIn(say, lang)
    .replace(/[\u2068\u2069]/g, "")
    .replace(/\s+—\s+/g, ". ")
  if (say.k === "arrive") return `${text}. ${p.takeCare}`
  const far = distance > 0 ? fill(p.about, { n: String(roundDistance(distance)) }) : ""
  return `${opts.first ? p.letsGo : ""}${text}${far}.`
}

export const voiceOnIn = (lang: Lang) => PHRASES[lang].voiceOn
export const speechLangOf = (lang: Lang) => langInfo(lang).speech
