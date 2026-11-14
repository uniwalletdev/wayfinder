// The Sunday verse: on Sunday Findway posts no advert, only a verse of
// comfort from the King James Bible on a calm card, for Instagram and
// Facebook. No link to the app in it, no "download". It waits for a person to
// approve it, like every post.
//
// The verses are about comfort, peace, strength, rest and guidance (and a few
// about the way, as Findway is about finding it): none about judgement, none
// promising healing, nothing that could read as medical advice. One a week,
// in turn, so none comes back for thirty weeks.
import { writeFileSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { checkBrief } from "../../../src/lib/social/checks.ts"

export const VERSES = [
  { ref: "Isaiah 30:21", text: "And thine ears shall hear a word behind thee, saying, This is the way, walk ye in it, when ye turn to the right hand, and when ye turn to the left." },
  { ref: "Isaiah 41:10", text: "Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness." },
  { ref: "Matthew 11:28", text: "Come unto me, all ye that labour and are heavy laden, and I will give you rest." },
  { ref: "Proverbs 3:5–6", text: "Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths." },
  { ref: "Psalm 46:1", text: "God is our refuge and strength, a very present help in trouble." },
  { ref: "Joshua 1:9", text: "Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest." },
  { ref: "Psalm 23:1", text: "The LORD is my shepherd; I shall not want." },
  { ref: "Psalm 121:1–2", text: "I will lift up mine eyes unto the hills, from whence cometh my help. My help cometh from the LORD, which made heaven and earth." },
  { ref: "John 14:27", text: "Peace I leave with you, my peace I give unto you: not as the world giveth, give I unto you. Let not your heart be troubled, neither let it be afraid." },
  { ref: "Psalm 32:8", text: "I will instruct thee and teach thee in the way which thou shalt go: I will guide thee with mine eye." },
  { ref: "Isaiah 40:31", text: "But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint." },
  { ref: "Psalm 119:105", text: "Thy word is a lamp unto my feet, and a light unto my path." },
  { ref: "Deuteronomy 31:8", text: "And the LORD, he it is that doth go before thee; he will be with thee, he will not fail thee, neither forsake thee: fear not, neither be dismayed." },
  { ref: "1 Peter 5:7", text: "Casting all your care upon him; for he careth for you." },
  { ref: "Philippians 4:6–7", text: "Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God. And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus." },
  { ref: "Psalm 121:8", text: "The LORD shall preserve thy going out and thy coming in from this time forth, and even for evermore." },
  { ref: "Numbers 6:24–26", text: "The LORD bless thee, and keep thee: The LORD make his face shine upon thee, and be gracious unto thee: The LORD lift up his countenance upon thee, and give thee peace." },
  { ref: "Psalm 34:18", text: "The LORD is nigh unto them that are of a broken heart; and saveth such as be of a contrite spirit." },
  { ref: "Isaiah 26:3", text: "Thou wilt keep him in perfect peace, whose mind is stayed on thee: because he trusteth in thee." },
  { ref: "Psalm 37:23", text: "The steps of a good man are ordered by the LORD: and he delighteth in his way." },
  { ref: "Romans 15:13", text: "Now the God of hope fill you with all joy and peace in believing, that ye may abound in hope, through the power of the Holy Ghost." },
  { ref: "Psalm 27:1", text: "The LORD is my light and my salvation; whom shall I fear? the LORD is the strength of my life; of whom shall I be afraid?" },
  { ref: "Galatians 6:2", text: "Bear ye one another's burdens, and so fulfil the law of Christ." },
  { ref: "Lamentations 3:22–23", text: "It is of the LORD's mercies that we are not consumed, because his compassions fail not. They are new every morning: great is thy faithfulness." },
  { ref: "Psalm 91:11", text: "For he shall give his angels charge over thee, to keep thee in all thy ways." },
  { ref: "2 Timothy 1:7", text: "For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind." },
  { ref: "Exodus 33:14", text: "And he said, My presence shall go with thee, and I will give thee rest." },
  { ref: "Psalm 55:22", text: "Cast thy burden upon the LORD, and he shall sustain thee: he shall never suffer the righteous to be moved." },
  { ref: "Psalm 16:11", text: "Thou wilt shew me the path of life: in thy presence is fulness of joy; at thy right hand there are pleasures for evermore." },
  { ref: "Psalm 118:24", text: "This is the day which the LORD hath made; we will rejoice and be glad in it." },
]

export const BLESSING = "Wishing peace to everyone in hospital today, and to those who care for them."

// The verse for the week whose Monday is `week` (YYYY-MM-DD): in turn.
export function verseFor(week) {
  const n = Math.floor(Date.parse(`${week}T00:00:00Z`) / (7 * 86_400_000))
  return VERSES[((n % VERSES.length) + VERSES.length) % VERSES.length]
}

// The week's Sunday verse as a draft, for Sunday at 10:00 London time.
export function verseBrief({ week }) {
  const v = verseFor(week)
  const sunday = new Date(`${week}T00:00:00Z`)
  sunday.setUTCDate(sunday.getUTCDate() + 6)
  const date = sunday.toISOString().slice(0, 10)
  const platforms = ["instagram", "facebook"]
  const caption = `“${v.text}”\n— ${v.ref} (KJV)\n\n${BLESSING}\n\n#SundayVerse #KJV #Bible`
  const brief = {
    id: `${week}-sunday-verse`,
    format: "sunday-verse",
    audience: "everyone",
    platforms,
    hospital: null,
    siteChanging: false,
    status: "draft",
    hook: v.text,
    verse: v,
    slides: [{ kind: "quote", eyebrow: "Sunday verse", title: v.text, sub: `${v.ref} (KJV)` }],
    facts: [{ text: `${v.ref}, King James Version`, source: { scripture: v.ref } }],
    body: `${v.text} (${v.ref}, KJV) ${BLESSING}`,
    hashtags: ["SundayVerse", "KJV", "Bible"],
    // No link in the post itself: the profile's own link is there for anyone looking.
    links: {},
    captions: Object.fromEntries(platforms.map((p) => [p, caption])),
    when: { date, time: "10:00", timezone: "Europe/London" },
  }
  brief.checks = checkBrief(brief)
  brief.status = brief.checks.some((c) => c.level === "block") ? "blocked" : "needs-review"
  return brief
}

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const asset = (p) => pathToFileURL(join(ROOT, p)).href
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

export function verseHtml(v) {
  // Long verses get a smaller face, so every verse sits well on the card.
  const size = v.text.length > 190 ? 52 : v.text.length > 130 ? 60 : v.text.length > 80 ? 70 : 82
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>
  @font-face { font-family: "IS"; font-weight: 400 700; src: url(${asset("src/app/fonts/instrument-sans-latin.woff2")}) format("woff2"); }
  @font-face { font-family: "ISerif"; font-style: italic; src: url(${asset("src/app/fonts/instrument-serif-italic-latin.woff2")}) format("woff2"); }
  * { box-sizing: border-box; margin: 0; padding: 0 }
  html, body { width: 1080px; height: 1350px; overflow: hidden }
  body { font-family: "IS", system-ui, sans-serif; color: #fff; -webkit-font-smoothing: antialiased;
    background: radial-gradient(90% 55% at 50% 0%, rgba(34,201,255,.22) 0%, rgba(34,201,255,0) 70%), radial-gradient(70% 45% at 50% 100%, rgba(15,181,174,.22) 0%, rgba(15,181,174,0) 70%), linear-gradient(170deg, #0A1626 0%, #0A2A4F 100%) }
  .wrap { position: absolute; inset: 0; padding: 120px 110px; display: flex; flex-direction: column; align-items: center; text-align: center }
  .chip { font-weight: 600; font-size: 28px; letter-spacing: .14em; text-transform: uppercase; color: #3EE0D6 }
  .rule { width: 90px; height: 3px; border-radius: 2px; background: rgba(62,224,214,.5); margin-top: 28px }
  .verse { margin: auto 0; font-family: "ISerif", serif; font-style: italic; font-size: ${size}px; line-height: 1.25; color: #fff }
  .ref { font-weight: 600; font-size: 34px; color: #22C9FF; letter-spacing: .02em }
  .bless { margin-top: 26px; font-size: 27px; line-height: 1.4; color: rgba(255,255,255,.62); max-width: 760px }
  .mark { margin-top: 56px; display: flex; align-items: center; gap: 14px; opacity: .55; font-weight: 600; font-size: 26px }
  .mark img { width: 40px; height: 40px; border-radius: 11px }
  </style></head><body><div class="wrap">
    <div class="chip">Sunday verse</div><div class="rule"></div>
    <p class="verse">“${esc(v.text)}”</p>
    <p class="ref">${esc(v.ref)} · KJV</p>
    <p class="bless">${esc(BLESSING)}</p>
    <div class="mark"><img src="${asset("public/icon-192.png")}" alt=""><span>Findway</span></div>
  </div></body></html>`
}

// slide-1.png and slide-1.jpg (Instagram takes JPEG) in dir.
export async function renderVerse(browser, brief, dir) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } })
  try {
    const html = join(dir, ".verse.html")
    writeFileSync(html, verseHtml(brief.verse))
    await page.goto(pathToFileURL(html).href, { waitUntil: "load" })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: join(dir, "slide-1.png") })
    await page.screenshot({ path: join(dir, "slide-1.jpg"), type: "jpeg", quality: 92 })
    unlinkSync(html)
  } finally {
    await page.close()
  }
  return ["slide-1.png"]
}
