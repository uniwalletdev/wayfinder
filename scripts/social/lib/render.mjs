// Draws a brief's slides as images in Findway's own type and colours
// (Instrument Sans and Serif from src/app/fonts, the --wf-* tokens from
// globals.css), using the browser the store screenshots already use.
//
//   carousel   1080 x 1350, Instagram and LinkedIn's portrait size
//   video card 1080 x 1920, the title and end cards of a demo video
import { unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const asset = (p) => pathToFileURL(join(ROOT, p)).href

export const CAROUSEL = { width: 1080, height: 1350 }
export const VERTICAL = { width: 1080, height: 1920 }

const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

// The route motif from the app: a cyan path ending at a pin.
const ROUTE = `<svg class="route" viewBox="0 0 600 300" aria-hidden="true">
  <path d="M20 270 C 160 270, 140 120, 300 130 S 480 40, 560 40" fill="none" stroke="#22C9FF" stroke-width="14" stroke-linecap="round" stroke-dasharray="2 30"/>
  <circle cx="20" cy="270" r="18" fill="#fff"/><circle cx="20" cy="270" r="9" fill="#0A8CFF"/>
  <path d="M560 6c-19 0-34 15-34 34 0 26 34 58 34 58s34-32 34-58c0-19-15-34-34-34z" fill="#0FB5AE"/><circle cx="560" cy="40" r="12" fill="#fff"/>
</svg>`

const PIN = `<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z" fill="#0A5DC2"/><circle cx="12" cy="9" r="2.6" fill="#fff"/></svg>`

const ARROW_SMALL = `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M3 11 22 2 13 21 11 13 3 11Z" fill="#0A5DC2" stroke="#0A5DC2" stroke-width="1.6" stroke-linejoin="round"/></svg>`

const SEARCH = `<svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="#51627A" stroke-width="2.4"/><path d="M16.5 16.5L21 21" stroke="#51627A" stroke-width="2.4" stroke-linecap="round"/></svg>`

function css({ width, height }) {
  return `
  @font-face { font-family: "Instrument Sans"; font-weight: 400 700; src: url(${asset("src/app/fonts/instrument-sans-latin.woff2")}) format("woff2"); }
  @font-face { font-family: "Instrument Serif"; font-style: italic; src: url(${asset("src/app/fonts/instrument-serif-italic-latin.woff2")}) format("woff2"); }
  :root { --primary:#0A5DC2; --deep:#06336B; --ink:#0B1B2E; --hero:#0A1626; --teal:#0FB5AE; --teal-tint:#E9FBF6; --teal-text:#0B7A75;
          --cyan:#22C9FF; --body:#3D4E66; --muted:#51627A; --surface:#F2F6FB; --border:#E4EAF2; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
  body { font-family: "Instrument Sans", system-ui, sans-serif; color: var(--ink); -webkit-font-smoothing: antialiased; }
  .slide { position: relative; width: 100%; height: 100%; padding: 96px 88px; display: flex; flex-direction: column; }
  .dark { background: radial-gradient(120% 80% at 100% 0%, #0A5DC2 0%, rgba(10,93,194,0) 55%), linear-gradient(160deg, #0A1626 0%, #0A2A4F 100%); color: #fff; }
  .light { background: var(--surface); }
  .tint { background: var(--teal-tint); }
  .blue { background: linear-gradient(160deg, #0A5DC2 0%, #06336B 100%); color: #fff; }
  .eyebrow { align-self: flex-start; font-weight: 600; font-size: 30px; letter-spacing: .02em; padding: 12px 26px; border-radius: 999px;
             background: rgba(15,181,174,.16); color: var(--teal); }
  .light .eyebrow, .tint .eyebrow { background: #fff; color: var(--teal-text); border: 2px solid var(--border); }
  h1 { font-weight: 600; letter-spacing: -0.025em; line-height: 1.04; }
  .cover h1 { font-size: ${height > 1500 ? 104 : 92}px; margin-top: 56px; }
  .cover .sub { font-size: 40px; line-height: 1.3; margin-top: 36px; color: rgba(255,255,255,.78); max-width: 860px; }
  .accent { font-family: "Instrument Serif", serif; font-style: italic; font-weight: 400; color: var(--cyan); white-space: nowrap; }
  .route { position: absolute; left: 88px; right: 88px; bottom: ${height > 1500 ? 360 : 210}px; width: calc(100% - 176px); height: auto; opacity: .95; }
  .card { margin-top: 64px; background: #fff; border: 2px solid var(--border); border-radius: 44px; padding: 72px 64px; box-shadow: 0 30px 60px -30px rgba(11,27,46,.25); }
  .card h1 { font-size: 88px; }
  .where { display: flex; gap: 20px; align-items: flex-start; margin-top: 40px; font-size: 40px; line-height: 1.35; color: var(--body); }
  .where svg { flex: none; margin-top: 2px; }
  .search { margin-top: 48px; display: flex; align-items: center; gap: 22px; background: #fff; border: 2px solid var(--border); border-radius: 999px;
            padding: 22px 22px 22px 36px; font-size: 36px; color: var(--ink); }
  .search span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .search b { background: var(--primary); color: #fff; font-weight: 600; font-size: 32px; padding: 16px 40px; border-radius: 999px; }
  .screen { padding-bottom: 0; overflow: hidden; }
  .screen-head { display: flex; justify-content: space-between; align-items: center; }
  .mini { font-size: 28px; font-weight: 600; color: rgba(255,255,255,.6); }
  .screen-title { font-size: 76px; margin-top: 30px; color: #fff; }
  .screen-sub { font-size: 34px; line-height: 1.3; color: rgba(255,255,255,.8); margin-top: 18px; max-width: 900px; }
  .glow { position: absolute; left: 50%; top: 640px; width: 900px; height: 900px; transform: translateX(-50%); border-radius: 50%;
          background: radial-gradient(circle, rgba(34,201,255,.45) 0%, rgba(34,201,255,0) 65%); }
  .phone { position: absolute; left: 50%; transform: translateX(-50%) rotate(-3deg); top: 470px; width: 600px; height: 960px; border-radius: 80px;
           background: #05101D; padding: 16px; box-shadow: 0 50px 100px -20px rgba(0,0,0,.6), 0 0 0 3px rgba(255,255,255,.08); }
  /* The app's sheet (search, cards, the way in) is the lower part of the screen. */
  .phone img { width: 100%; height: 100%; object-fit: cover; object-position: bottom; border-radius: 66px; display: block; }
  .quiz-title { font-size: 76px; margin-top: 44px; line-height: 1.08; }
  .options { list-style: none; margin-top: 56px; display: flex; flex-direction: column; gap: 24px; }
  .options li { display: flex; align-items: center; gap: 28px; background: rgba(255,255,255,.08); border: 2px solid rgba(255,255,255,.16);
                border-radius: 999px; padding: 22px 36px 22px 22px; font-size: 46px; font-weight: 600; }
  .letter { width: 76px; height: 76px; border-radius: 50%; background: #22C9FF; color: #06336B; display: flex; align-items: center; justify-content: center; font-weight: 700; }
  .swipe { margin-top: 44px; font-size: 36px; font-weight: 600; color: #22C9FF; }
  .pins li svg { flex: none; width: 56px; height: 56px; margin-top: 2px; }
  .more { margin-top: 40px; font-size: 36px; font-weight: 600; color: var(--teal-text); }
  .steps-title { font-size: 72px; margin-top: 48px; }
  .steps { list-style: none; margin-top: 48px; display: flex; flex-direction: column; gap: 30px; }
  .steps li { display: flex; gap: 26px; align-items: flex-start; font-size: 40px; line-height: 1.3; color: var(--ink); }
  .steps .n { flex: none; width: 64px; height: 64px; border-radius: 50%; background: var(--primary); color: #fff; font-weight: 700; font-size: 34px; display: flex; align-items: center; justify-content: center; }
  .chat { margin-top: 64px; display: flex; flex-direction: column; gap: 28px; }
  .bubble { max-width: 860px; font-size: 42px; line-height: 1.35; padding: 34px 40px; border-radius: 40px; }
  .bubble.me { align-self: flex-end; background: var(--primary); color: #fff; border-bottom-right-radius: 12px; font-weight: 500; }
  .bubble.them { align-self: flex-start; background: #fff; color: var(--ink); border: 2px solid var(--border); border-bottom-left-radius: 12px; }
  .from { display: flex; align-items: center; gap: 10px; font-size: 28px; font-weight: 700; color: var(--primary); margin-bottom: 14px; }
  .quote { margin-top: 64px; font-size: 54px; line-height: 1.3; font-weight: 500; color: var(--ink); }
  .quote::before { content: "“"; display: block; font-family: "Instrument Serif", serif; font-size: 180px; line-height: .6; color: var(--teal); }
  .cta h1 { font-size: 96px; margin-top: auto; }
  .cta .sub { font-size: 42px; line-height: 1.3; margin-top: 32px; color: rgba(255,255,255,.85); }
  .cta .url { margin-top: 56px; font-size: 56px; font-weight: 600; color: var(--cyan); }
  .cta .stores { margin-top: 14px; font-size: 32px; color: rgba(255,255,255,.75); }
  .small { font-size: 26px; line-height: 1.4; color: var(--muted); }
  .dark .small, .blue .small { color: rgba(255,255,255,.6); }
  footer { margin-top: auto; padding-top: 48px; display: flex; align-items: center; gap: 22px; }
  .cta footer { margin-top: 72px; }
  footer img { width: 72px; height: 72px; border-radius: 18px; }
  footer .brand { font-weight: 700; font-size: 36px; letter-spacing: -0.01em; }
  footer .count { margin-left: auto; font-size: 28px; font-weight: 600; opacity: .6; }
  .source { margin-top: 36px; }
  `
}

const footer = (i, n) =>
  `<footer><img src="${asset("public/icon-192.png")}" alt=""><span class="brand">Findway</span>${n > 1 ? `<span class="count">${i + 1}/${n}</span>` : ""}</footer>`

// The last word of a cover title in the accent face, as the website does.
function accented(title) {
  const words = esc(title).split(" ")
  if (words.length < 3) return words.join(" ")
  return `${words.slice(0, -1).join(" ")} <span class="accent">${words[words.length - 1]}</span>`
}

export function slideHtml(slide, { index, total, brief, size = CAROUSEL }) {
  const hospital = brief.hospital?.name
  let inner
  switch (slide.kind) {
    case "cover":
      inner = `<div class="slide dark cover">
        ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : ""}
        <h1>${accented(slide.title)}</h1>
        ${slide.sub ? `<p class="sub">${esc(slide.sub)}</p>` : ""}
        ${ROUTE}
        ${footer(index, total)}
      </div>`
      break
    case "place":
      inner = `<div class="slide light">
        ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : hospital ? `<span class="eyebrow">${esc(hospital)}</span>` : ""}
        <div class="card"><h1>${esc(slide.title)}</h1><p class="where">${PIN}<span>${esc(slide.sub)}</span></p></div>
        <div class="search">${SEARCH}<span>${esc(slide.title)}</span><b>Go</b></div>
        ${hospital ? `<p class="small source">From ${esc(hospital)}'s map in Findway. Follow the signs and ask staff on the day.</p>` : ""}
        ${footer(index, total)}
      </div>`
      break
    case "chat":
      inner = `<div class="slide light">
        <span class="eyebrow">Asked in an AI assistant</span>
        <div class="chat">
          <p class="bubble me">${esc(slide.title)}</p>
          <div class="bubble them"><span class="from">${ARROW_SMALL} Findway</span>${esc(slide.sub)}</div>
        </div>
        <p class="small source">The answer comes from the hospital's map in Findway. Follow the signs and ask staff on the day.</p>
        ${footer(index, total)}
      </div>`
      break
    case "screen":
      inner = `<div class="slide dark screen">
        <div class="screen-head">
          ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : ""}
          <span class="mini">${index + 1}/${total}</span>
        </div>
        <h1 class="screen-title">${esc(slide.title)}</h1>
        ${slide.sub ? `<p class="screen-sub">${esc(slide.sub)}</p>` : ""}
        <div class="glow"></div>
        <div class="phone"><img src="${esc(slide.image ?? "")}" alt=""></div>
      </div>`
      break
    case "quiz":
      inner = `<div class="slide dark quiz">
        ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : ""}
        <h1 class="quiz-title">${esc(slide.title)}</h1>
        <ul class="options">${(slide.items ?? []).map((it) => {
          const [letter, ...rest] = it.split(/\s+/)
          return `<li><span class="letter">${esc(letter)}</span><span>${esc(rest.join(" "))}</span></li>`
        }).join("")}</ul>
        ${slide.sub ? `<p class="swipe">${esc(slide.sub)} &rarr;</p>` : ""}
        ${footer(index, total)}
      </div>`
      break
    case "list":
      inner = `<div class="slide tint">
        ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : ""}
        <h1 class="steps-title">${esc(slide.title)}</h1>
        <ul class="steps pins">${(slide.items ?? []).map((it) => `<li>${PIN}<span>${esc(it)}</span></li>`).join("")}</ul>
        ${slide.sub ? `<p class="more">${esc(slide.sub)}</p>` : ""}
        ${footer(index, total)}
      </div>`
      break
    case "steps":
      inner = `<div class="slide tint">
        ${slide.eyebrow ? `<span class="eyebrow">${esc(slide.eyebrow)}</span>` : ""}
        <h1 class="steps-title">${esc(slide.title)}</h1>
        <ol class="steps">${(slide.items ?? []).map((it, i) => `<li><span class="n">${i + 1}</span><span>${esc(it)}</span></li>`).join("")}</ol>
        ${footer(index, total)}
      </div>`
      break
    case "quote":
      inner = `<div class="slide tint">
        <span class="eyebrow">${esc(slide.title)}</span>
        <p class="quote">${esc(slide.sub)}</p>
        ${hospital ? `<p class="small source">Notes from ${esc(hospital)}'s map. Check the hospital's own access guide before you travel.</p>` : ""}
        ${footer(index, total)}
      </div>`
      break
    case "cta":
    default:
      inner = `<div class="slide blue cta">
        <h1>${esc(slide.title)}</h1>
        ${slide.sub ? `<p class="sub">${esc(slide.sub)}</p>` : ""}
        <p class="url">findway.ai</p>
        <p class="stores">Free on the web, iPhone and Android</p>
        <p class="small" style="margin-top:40px">Directions only, not medical advice. Maps come from hospitals' published site maps and can change.</p>
        ${footer(index, total)}
      </div>`
  }
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>${css(size)}</style></head><body>${inner}</body></html>`
}

// Renders each slide to `${prefix}-N.png` in `dir`; returns the file names.
export async function renderSlides(browser, brief, dir, { size = CAROUSEL, prefix = "slide", slides = brief.slides } = {}) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  const files = []
  try {
    for (const [index, slide] of slides.entries()) {
      const html = join(dir, `.${prefix}-${index + 1}.html`)
      writeFileSync(html, slideHtml(slide, { index, total: slides.length, brief, size }))
      await page.goto(pathToFileURL(html).href, { waitUntil: "load" })
      await page.evaluate(() => document.fonts.ready)
      const name = `${prefix}-${index + 1}.png`
      await page.screenshot({ path: join(dir, name) })
      // Instagram's API takes JPEG only: carousel slides are drawn as both.
      if (prefix === "slide") await page.screenshot({ path: join(dir, `${prefix}-${index + 1}.jpg`), type: "jpeg", quality: 92 })
      unlinkSync(html)
      files.push(name)
    }
  } finally {
    await page.close()
  }
  return files
}
