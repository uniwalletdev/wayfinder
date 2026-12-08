// A short news-day video (quick.mjs --format video): a hook card on the day's
// topic, a calm card (the appointment and the clinic have not moved), a real
// walk recorded from the app inside a phone frame, and an end card. In
// Findway's type and colours, like render.mjs, with no other company's name or
// look: the topic is said in words only.
//
//   1080 x 1920, H.264, silent (each app adds its own music), under 4 MB so
//   the platforms can fetch it from the site in one piece.
import { execFileSync } from "node:child_process"
import { statSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { addSoundtrack } from "./music.mjs"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const asset = (p) => pathToFileURL(join(ROOT, p)).href
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
// The last word in the accent face, as the website does.
const accented = (t) => {
  const w = esc(t).split(" ")
  return w.length < 2 ? w.join(" ") : `${w.slice(0, -1).join(" ")} <span class="acc">${w[w.length - 1]}</span>`
}

const CSS = `
@font-face { font-family: "IS"; font-weight: 400 700; src: url(${asset("src/app/fonts/instrument-sans-latin.woff2")}) format("woff2"); }
@font-face { font-family: "ISerif"; font-style: italic; src: url(${asset("src/app/fonts/instrument-serif-italic-latin.woff2")}) format("woff2"); }
*{box-sizing:border-box;margin:0;padding:0} html,body{width:1080px;height:1920px;overflow:hidden;background:transparent}
body{font-family:"IS",system-ui,sans-serif;-webkit-font-smoothing:antialiased;color:#fff}
.bg{position:absolute;inset:0;background:radial-gradient(110% 60% at 100% 0%,#0A5DC2 0%,rgba(10,93,194,0) 55%),radial-gradient(80% 50% at 0% 100%,rgba(15,181,174,.35) 0%,rgba(15,181,174,0) 60%),linear-gradient(165deg,#0A1626 0%,#0A2A4F 100%)}
.blue{position:absolute;inset:0;background:radial-gradient(90% 50% at 50% 30%,rgba(34,201,255,.35),rgba(34,201,255,0) 70%),linear-gradient(160deg,#0A5DC2 0%,#06336B 100%)}
.pad{position:absolute;inset:0;padding:120px 96px;display:flex;flex-direction:column}
h1{font-weight:600;letter-spacing:-.03em;line-height:1.02}
.acc{font-family:"ISerif",serif;font-style:italic;font-weight:400;color:#22C9FF}
.chip{align-self:flex-start;font-weight:600;font-size:32px;padding:14px 30px;border-radius:999px;background:rgba(15,181,174,.18);color:#3EE0D6}
footer{margin-top:auto;display:flex;align-items:center;gap:22px} footer img{width:76px;height:76px;border-radius:20px} footer b{font-size:38px}
.inbox{margin-top:90px;background:#fff;color:#0B1B2E;border-radius:48px;padding:44px 48px;box-shadow:0 60px 120px -30px rgba(0,0,0,.6);transform:rotate(-2deg)}
.inbox .top{display:flex;align-items:center;gap:20px;font-size:40px;font-weight:700}
.row{display:flex;gap:24px;align-items:center;padding:30px 0;border-top:2px solid #E4EAF2}
.row:first-of-type{border-top:0}
.av{width:72px;height:72px;border-radius:50%;background:#E4EAF2;flex:none}
.ln{height:22px;border-radius:11px;background:#E4EAF2}
.err{margin-top:26px;display:flex;align-items:center;gap:18px;background:#FDECEC;color:#B42318;font-size:34px;font-weight:600;padding:24px 30px;border-radius:24px}
.spin{width:40px;height:40px;border-radius:50%;border:6px solid #F5C2C0;border-top-color:#B42318}
.big{font-size:128px}
.sub{font-size:46px;line-height:1.3;color:rgba(255,255,255,.82);margin-top:40px}
.cal{margin:auto 0;align-self:center;width:640px;background:#fff;color:#0B1B2E;border-radius:56px;overflow:hidden;box-shadow:0 60px 120px -30px rgba(0,0,0,.55);transform:rotate(2deg)}
.cal .h{background:#0FB5AE;color:#fff;font-weight:700;font-size:40px;padding:30px 44px;letter-spacing:.04em}
.cal .t{padding:40px 44px 50px} .cal .t div{font-size:116px;font-weight:700;letter-spacing:-.03em} .cal .t p{font-size:38px;color:#51627A;margin-top:6px}
.cal .t .tick{display:flex;gap:16px;align-items:center;font-size:36px;font-weight:600;color:#0B7A75;margin-top:22px}
.url{font-size:84px;font-weight:700;color:#22C9FF;margin-top:50px}
.pills{display:flex;flex-wrap:wrap;gap:18px;margin-top:44px}
.pills span{font-size:34px;font-weight:600;padding:16px 30px;border-radius:999px;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.2)}
.small{font-size:27px;line-height:1.4;color:rgba(255,255,255,.6);margin-top:46px}
.wt{position:absolute;left:0;right:0;top:110px;text-align:center}
.wt h1{font-size:92px} .wt p{font-size:40px;color:rgba(255,255,255,.75);margin-top:18px}
.glow{position:absolute;left:50%;top:900px;width:1100px;height:1100px;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle,rgba(34,201,255,.4),rgba(34,201,255,0) 65%)}
.bezel{position:absolute;left:156px;top:442px;width:768px;height:1368px;border-radius:84px;box-shadow:0 0 0 18px #05101D,0 0 0 21px rgba(255,255,255,.12),0 0 0 4000px transparent}
.mask{position:absolute;left:160px;top:446px;width:760px;height:1360px;border-radius:80px;box-shadow:0 0 0 30px #05101D}
`

const foot = `<footer><img src="${asset("public/icon-192.png")}"><b>Findway</b></footer>`
// A plain inbox that will not load: no product's look, just the idea.
const INBOX = `<div class="inbox"><div class="top">Inbox</div>
  ${[0, 1, 2].map((i) => `<div class="row"><div class="av"></div><div style="flex:1"><div class="ln" style="width:${[70, 55, 62][i]}%"></div><div class="ln" style="width:${[90, 80, 85][i]}%;margin-top:14px;opacity:.6"></div></div></div>`).join("")}
  <div class="err"><div class="spin"></div>Can't load your messages</div></div>`
const ROUTE = `<svg style="margin-top:110px;width:100%;height:auto" viewBox="0 0 600 300"><path d="M20 270 C 160 270, 140 120, 300 130 S 480 40, 560 40" fill="none" stroke="#22C9FF" stroke-width="14" stroke-linecap="round" stroke-dasharray="2 30"/><circle cx="20" cy="270" r="18" fill="#fff"/><circle cx="20" cy="270" r="9" fill="#0A8CFF"/><path d="M560 6c-19 0-34 15-34 34 0 26 34 58 34 58s34-32 34-58c0-19-15-34-34-34z" fill="#0FB5AE"/><circle cx="560" cy="40" r="12" fill="#fff"/></svg>`

const APPOINTMENT = { top: "Your appointment didn't move.", bottom: "Neither did the clinic.", label: "TODAY", big: "10:30", line: "Outpatients appointment", tick: "Still on" }

export function storyCards({ chip = "Today", headline, sub, picture = "none", place, pills = ["No sign-in", "Web", "Android"], card = APPOINTMENT, endChip }) {
  return {
    hook: `<div class="bg"></div><div class="pad"><span class="chip">${esc(chip)}</span>
    <h1 class="big" style="margin-top:56px">${accented(headline)}</h1>
    ${picture === "inbox" ? INBOX : ROUTE}
    ${sub ? `<p class="sub">${esc(sub)}</p>` : ""}${foot}</div>`,
    calm: `<div class="blue"></div><div class="pad"><h1 style="font-size:104px">${accented(card.top)}</h1>
    <div class="cal"><div class="h">${esc(card.label)}</div><div class="t"><div>${esc(card.big)}</div><p>${esc(card.line)}</p><div class="tick">✓ ${esc(card.tick)}</div></div></div>
    <h1 style="font-size:104px">${accented(card.bottom)}</h1></div>`,
    walkbg: `<div class="bg"></div><div class="glow"></div><div class="wt"><h1>Search it. <span class="acc">Walk it.</span></h1><p>${esc(place)}</p></div>`,
    bezel: `<div class="mask"></div>`,
    end: `<div class="blue"></div><div class="pad"><span class="chip" style="background:rgba(255,255,255,.14);color:#fff">${esc(endChip ?? `${chip}: appointment still on`)}</span>
    <h1 style="font-size:112px;margin-top:auto">Find any ward or clinic, <span class="acc">free.</span></h1>
    <div class="pills">${pills.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
    <div class="url">findway.ai</div>
    <p class="small">Directions only, not medical advice. Maps come from hospitals' published site maps and can change. Follow the signs and ask staff on the day.</p>
    <div style="margin-top:70px">${foot}</div></div>`,
  }
}

// Draws the cards to <name>.png in dir; the bezel keeps a transparent screen.
export async function renderStoryCards(browser, cards, dir) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  try {
    for (const [name, body] of Object.entries(cards)) {
      const html = join(dir, `.${name}.html`)
      writeFileSync(html, `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`)
      await page.goto(pathToFileURL(html).href, { waitUntil: "load" })
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: join(dir, `${name}.png`), omitBackground: name === "bezel" })
      unlinkSync(html)
    }
  } finally {
    await page.close()
  }
}

const ff = (args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args], { stdio: "inherit" })
const seconds = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim())

// Cards (a slow push in), the walk in the phone, the end card, with a slide
// and fades between them -> video.mp4.
export function makeStoryVideo({ dir, walk, maxBytes = 4_000_000 }) {
  const p = (n) => join(dir, n)
  ff(["-f", "concat", "-safe", "0", "-i", walk, "-vf", "scale=760:1360,setsar=1,fps=30", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", p(".walk.mp4")])
  const d = seconds(p(".walk.mp4"))
  ff([
    "-loop", "1", "-i", p("walkbg.png"), "-i", p(".walk.mp4"), "-loop", "1", "-i", p("bezel.png"),
    "-filter_complex", "[0:v]scale=1080:1920,fps=30[bg];[bg][1:v]overlay=160:446:shortest=1[a];[a][2:v]overlay=0:0:shortest=1,format=yuv420p[out]",
    "-map", "[out]", "-t", String(d), "-c:v", "libx264", "-crf", "18", p(".walkc.mp4"),
  ])
  const zoom = "scale=2160:3840,zoompan=z='min(1+0.0009*on,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,format=yuv420p"
  for (const [name, t] of [["hook", 3.2], ["calm", 3.2], ["end", 4]]) ff(["-loop", "1", "-i", p(`${name}.png`), "-vf", zoom, "-t", String(t), "-c:v", "libx264", "-crf", "18", p(`.${name}.mp4`)])
  const out = p("video.mp4")
  for (const crf of [21, 25, 29, 33]) {
    ff([
      "-i", p(".hook.mp4"), "-i", p(".calm.mp4"), "-i", p(".walkc.mp4"), "-i", p(".end.mp4"),
      "-filter_complex",
      `[0][1]xfade=transition=slideleft:duration=0.4:offset=2.8[a];[a][2]xfade=transition=fade:duration=0.4:offset=5.6[b];[b][3]xfade=transition=fade:duration=0.4:offset=${(5.2 + d).toFixed(2)}[out]`,
      "-map", "[out]", "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", out,
    ])
    if (statSync(out).size <= maxBytes - 450_000) break
  }
  // Music under it: a whoosh on each cut, a chime as the end card comes in.
  addSoundtrack(out, {
    seed: basename(dir),
    cues: [{ at: 0, kind: "pop" }, { at: 2.8, kind: "whoosh" }, { at: 5.6, kind: "whoosh" }, { at: 5.2 + d, kind: "chime" }],
  })
  for (const n of [".walk.mp4", ".walkc.mp4", ".hook.mp4", ".calm.mp4", ".end.mp4"]) unlinkSync(p(n))
  if (statSync(out).size > maxBytes) throw new Error(`the video is still over ${Math.round(maxBytes / 1e6)} MB after compressing`)
  return out
}
