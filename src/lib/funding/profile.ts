// The facts about Findway that the weekly funding finder may use when it
// drafts an application (docs/funding.md). Pure: no I/O, so the list is
// unit-tested (scripts/lib-test/funding.test.mjs) and the same questions
// drive the back office form (/admin/funding) and what the finder reads.
//
// Each answer is plain text an owner types in the back office. Drafts use
// only these answers, so anything left empty comes out as [blank] in a draft
// rather than as a guess.

export interface ProfileField {
  key: string
  section: ProfileSection
  label: string
  help?: string
  // A longer answer gets a bigger box.
  long?: boolean
  // What is already known, shown until an owner saves their own answer.
  starter?: string
}

export const PROFILE_SECTIONS = ["Company", "Traction", "Team", "Money"] as const
export type ProfileSection = (typeof PROFILE_SECTIONS)[number]

export const PROFILE_FIELDS: readonly ProfileField[] = [
  {
    key: "one_liner",
    section: "Company",
    label: "What Findway does, in one sentence",
    starter:
      "Findway gives patients and visitors turn-by-turn directions inside hospitals, from the front door to the ward, and builds the maps automatically from what hospitals already publish.",
    long: true,
  },
  {
    key: "company",
    section: "Company",
    label: "Company name, number and address",
    starter: "Universal Wallet Ltd, registered in England and Wales (16695347), 128 City Road, London EC1V 2NX.",
  },
  {
    key: "website",
    section: "Company",
    label: "Website",
    starter: "https://findway.ai",
  },
  {
    key: "started",
    section: "Company",
    label: "When Findway started",
    starter: "August 2026",
  },
  {
    key: "product",
    section: "Company",
    label: "What the product does today",
    help: "For patients, for hospitals and anything else that is live.",
    starter:
      "Patients and visitors search for a ward, clinic or department and follow the route floor by floor, with step-free routes, spoken directions, an AR view and offline maps, on the web and the iPhone app. Hospitals pay per site for an Official listing: they edit their own map live and see what visitors searched for. An MCP server lets ChatGPT and Claude answer where a ward is, with a link to directions.",
    long: true,
  },
  {
    key: "technology",
    section: "Company",
    label: "What is new about the technology",
    starter:
      "Maps without surveys: AI reads hospitals' published site maps and photos of signs, corridors are traced and the plans placed on the real buildings, and OpenStreetMap indoor and grounds data is refreshed monthly for every country. Positioning without beacons: printed QR posters plus step counting and the compass.",
    long: true,
  },
  {
    key: "prices",
    section: "Company",
    label: "Prices",
    starter:
      "Official listing per site per month: £290, £590 or £1,190 in the UK (€340, €690, €1,390 in the euro area; $370, $750, $1,490 elsewhere) by hospital size. A year costs ten months. Patients use Findway free.",
    long: true,
  },
  {
    key: "coverage",
    section: "Traction",
    label: "Hospitals mapped",
    starter:
      "67 UK hospitals mapped inside and every NHS hospital in the directory; hospitals listed in every country, with grounds maps for 2,936 hospitals in a 14-country sample.",
    long: true,
  },
  { key: "users", section: "Traction", label: "People using Findway each month", help: "For example: 1,200 people started a route in October." },
  { key: "hospitals_trialling", section: "Traction", label: "Hospitals on a free trial" },
  { key: "hospitals_paying", section: "Traction", label: "Hospitals paying" },
  { key: "revenue", section: "Traction", label: "Revenue each month", help: "Write 0 if nothing yet." },
  {
    key: "founders",
    section: "Team",
    label: "Founders, their roles and equity",
    help: "For example: Olayinka Josiah Falokun, CEO, 100%.",
  },
  {
    key: "founder_background",
    section: "Team",
    label: "Founder background",
    starter:
      "Olayinka Josiah Falokun, founder and CEO, London. BSc Mathematics and Computer Science, Federal University of Technology Minna. Eight years at UBA Group (2014–22), rising to Application Lead for chat banking; then senior application engineer at Leatherback (2022–23), where monitoring and alerting cut errors by 80%. AWS Certified Solutions Architect – Associate. Built Findway and Unitrader.",
    long: true,
  },
  { key: "full_time", section: "Team", label: "Full-time on Findway?", help: "Yes or no, and since when." },
  { key: "raised", section: "Money", label: "Money raised so far", help: "Write none if nothing yet." },
  { key: "raising", section: "Money", label: "How much you are raising now, and how", help: "For example: £500k on a SAFE." },
  {
    key: "applied",
    section: "Money",
    label: "Applications already made",
    starter: "Y Combinator Winter 2027 (applied); EIC Accelerator 2027 (drafting).",
  },
  { key: "relocate", section: "Money", label: "Would you move for a programme? Where?" },
  { key: "not_interested", section: "Money", label: "Anything you do not want", help: "Kinds of investor, countries or programmes to leave out." },
]

export const MAX_ANSWER_LENGTH = 2000

const KEYS = new Set(PROFILE_FIELDS.map((f) => f.key))

export function isProfileKey(key: unknown): key is string {
  return typeof key === "string" && KEYS.has(key)
}

// What a draft may use: each saved answer, else the starter text, else empty.
export function profileAnswers(saved: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of PROFILE_FIELDS) {
    const own = saved[f.key]
    out[f.key] = own !== undefined ? own : f.starter ?? ""
  }
  return out
}

// How many questions still have no answer at all.
export function emptyCount(answers: Record<string, string>): number {
  return PROFILE_FIELDS.filter((f) => !(answers[f.key] ?? "").trim()).length
}

// A save from the form: only known keys, trimmed and capped. Anything else is
// ignored, so a stale form cannot write junk.
export function cleanAnswers(input: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!input || typeof input !== "object" || Array.isArray(input)) return out
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (isProfileKey(k) && typeof v === "string") out[k] = v.trim().slice(0, MAX_ANSWER_LENGTH)
  }
  return out
}
