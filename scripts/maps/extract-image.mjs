// Map labels from an IMAGE map (JPEG, PNG, GIF, WebP), and the image wrapped
// as the SVG the app shows.
//
// Plenty of hospitals publish their map as a picture rather than a PDF. A PDF
// carries its words as text, which extract.mjs reads to place each ward and
// clinic; a picture has none, so here the words are read off the pixels with
// OCR (tesseract.js, running locally, no network) and turned into the same
// labels: { text, nx, ny, type } with positions normalised to the image.
//
// OCR is noisier than a text layer, so a word only counts when tesseract is
// confident in it, a label must read like words (mostly letters, one word of
// three or more), and the usual label rules (lib/labels.mjs) drop streets, keys
// and titles exactly as they do for PDFs.
//
// tesseract.js is not a project dependency (it is only needed on the computer
// that builds maps). When it is missing, this says how to install it.
//
// Results are cached next to the image (<file>.labels.json), so drafting and
// building read each image once.
import { PDF_OPTIONS } from "./lib/pdf-options.mjs"
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "fs"
import { dirname, join } from "path"
import { createRequire } from "module"
import { cleanLabel, hasHan } from "./lib/labels.mjs"

export const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i
export const isImageFile = (file) => IMAGE_FILE.test(String(file ?? ""))

export const OCR_INSTALL = "npm install --no-save tesseract.js@6.0.1 @tesseract.js-data/eng@1.0.0 @tesseract.js-data/chi_sim@1.0.0 @tesseract.js-data/chi_tra@1.0.0 playwright@1.49.1"
const CACHE_VERSION = 3
// The languages OCR reads, as tesseract names them, follow the map's own
// country: a map saved under map/world/auto/cn/ is read for simplified Chinese
// and English, Hong Kong, Macau and Taiwan for traditional Chinese and English,
// everything else for English alone. It never comes from a setting for the
// whole run: a build reads every country's pictures, and reading English maps
// for Chinese is slower and turns smudges into Chinese "names".
const LANGS_BY_COUNTRY = { cn: ["chi_sim", "eng"], hk: ["chi_tra", "eng"], mo: ["chi_tra", "eng"], tw: ["chi_tra", "eng"] }
export function ocrLangsFor(file, country) {
  const cc = (country ?? String(file ?? "").replace(/\\/g, "/").match(/(?:^|\/)map\/world\/auto\/([a-z]{2})\//i)?.[1] ?? "").toLowerCase()
  return LANGS_BY_COUNTRY[cc] ?? ["eng"]
}
// A word tesseract is less sure of than this is usually a smudge read as text.
const MIN_WORD_CONFIDENCE = 65
// OCR reads small print badly; scale small images up, huge ones down.
const OCR_MIN_SIDE = 2000
const OCR_MAX_SIDE = 4200
// Grey levels (0-255, after stretching the contrast) darker than this are ink.
const BLACK_BELOW = 160
// What the app is sent: big enough to read room names when zoomed, small
// enough for a phone.
const SHOW_MAX_SIDE = 2400

async function sharpOf() {
  try {
    return (await import("sharp")).default
  } catch {
    throw new Error("sharp is not installed: run npm install")
  }
}

// A scanned PDF is read and shown through a picture of its page,
// "<file>.pdf.p1.png", which is a working copy kept beside the PDF: a fresh
// download deletes it (it belongs to the old file), and the drafted sheet
// still names it. Draw it again from the PDF when it is missing.
const PAGE_IMAGE = /^(.*\.pdf)\.p(\d+)\.png$/i
export async function ensurePageImage(file) {
  if (existsSync(file)) return
  const m = PAGE_IMAGE.exec(String(file))
  if (m && existsSync(m[1])) await renderPdfPage(m[1], Number(m[2]), file)
}

export async function imageSize(file) {
  await ensurePageImage(file)
  const sharp = await sharpOf()
  const meta = await sharp(readFileSync(file)).rotate().metadata()
  // rotate() applies the EXIF orientation; metadata() still reports the stored
  // size, so swap for the rotated cases.
  const swap = meta.orientation && meta.orientation >= 5
  return { W: swap ? meta.height : meta.width, H: swap ? meta.width : meta.height }
}

// One OCR worker per set of languages, started when first needed.
const workers = new Map()
async function ocrWorker(langs) {
  const key = langs.join("+")
  if (workers.has(key)) return workers.get(key)
  let createWorker, langPath
  try {
    ;({ createWorker } = await import("tesseract.js"))
    const require = createRequire(join(process.cwd(), "package.json"))
    const dirs = langs.map((l) => join(dirname(require.resolve(`@tesseract.js-data/${l}/package.json`)), "4.0.0_best_int"))
    if (dirs.length === 1) langPath = dirs[0]
    else {
      // tesseract.js reads every language from one folder; each package has its own.
      langPath = join(process.cwd(), "node_modules", ".cache", "ocr-langs")
      mkdirSync(langPath, { recursive: true })
      langs.forEach((l, i) => {
        const to = join(langPath, `${l}.traineddata.gz`)
        if (!existsSync(to)) copyFileSync(join(dirs[i], `${l}.traineddata.gz`), to)
      })
    }
  } catch {
    throw new Error(`reading image maps needs OCR, which is not installed. Run once: ${OCR_INSTALL}`)
  }
  // The language data comes from the npm package, so nothing is downloaded at
  // run time and nothing is written to the working folder.
  const worker = await createWorker(key, 1, { langPath, gzip: true, cacheMethod: "none" })
  // Sparse text: a map is labels scattered over a drawing, not paragraphs.
  await worker.setParameters({ tessedit_pageseg_mode: "11" })
  workers.set(key, worker)
  return worker
}

export async function closeOcr() {
  for (const w of workers.values()) await w.terminate().catch(() => {})
  workers.clear()
}

// Whiten every straight run of dark pixels longer than minRun, across and down.
// Letters are made of short strokes; outlines, roads and frames are long.
export function eraseLines(buf, w, h, channels, minRun) {
  const out = Buffer.from(buf)
  const at = (x, y) => (y * w + x) * channels
  const clear = (i) => { for (let c = 0; c < channels; c++) out[i + c] = 255 }
  for (let y = 0; y < h; y++) {
    let s = -1
    for (let x = 0; x <= w; x++) {
      const d = x < w && buf[at(x, y)] < 128
      if (d && s < 0) s = x
      if (!d && s >= 0) { if (x - s >= minRun) for (let k = s; k < x; k++) clear(at(k, y)); s = -1 }
    }
  }
  for (let x = 0; x < w; x++) {
    let s = -1
    for (let y = 0; y <= h; y++) {
      const d = y < h && buf[at(x, y)] < 128
      if (d && s < 0) s = y
      if (!d && s >= 0) { if (y - s >= minRun) for (let k = s; k < y; k++) clear(at(x, k)); s = -1 }
    }
  }
  return out
}

const lettersShare = (s) => (s.replace(/[^A-Za-z]/g, "").length || 0) / Math.max(1, s.replace(/\s/g, "").length)

// One OCR line holds every word tesseract put on that row, which on a map is
// often two labels side by side ("Radiology        Cafeteria"). Split where the
// gap between words is wider than the text is tall.
function segmentsOf(line) {
  const words = (line.words ?? []).filter((w) => w.text?.trim() && w.confidence >= MIN_WORD_CONFIDENCE)
  const out = []
  let cur = []
  for (const w of words) {
    const prev = cur[cur.length - 1]
    const h = prev ? Math.max(prev.bbox.y1 - prev.bbox.y0, w.bbox.y1 - w.bbox.y0) : 0
    if (prev && w.bbox.x0 - prev.bbox.x1 > h * 1.2) {
      out.push(cur)
      cur = []
    }
    cur.push(w)
  }
  if (cur.length) out.push(cur)
  return out.map((ws) => {
    const x0 = Math.min(...ws.map((w) => w.bbox.x0)), x1 = Math.max(...ws.map((w) => w.bbox.x1))
    const y0 = Math.min(...ws.map((w) => w.bbox.y0)), y1 = Math.max(...ws.map((w) => w.bbox.y1))
    return { text: ws.map((w) => w.text.trim()).join(" "), cx: (x0 + x1) / 2, y: y0, cy: (y0 + y1) / 2, fs: y1 - y0 }
  })
}

export async function extractImageLabels(file, { country } = {}) {
  await ensurePageImage(file)
  const langs = ocrLangsFor(file, country)
  const cache = `${file}.labels.json`
  if (existsSync(cache)) {
    try {
      const c = JSON.parse(readFileSync(cache, "utf8"))
      if (c.v === CACHE_VERSION && (c.langs ?? "eng") === langs.join("+")) return { labels: c.labels, W: c.W, H: c.H }
    } catch {
      // A broken cache is read again from the image.
    }
  }
  const sharp = await sharpOf()
  const { W, H } = await imageSize(file)
  const long = Math.max(W, H)
  const scale = long < OCR_MIN_SIDE ? OCR_MIN_SIDE / long : long > OCR_MAX_SIDE ? OCR_MAX_SIDE / long : 1
  const ow = Math.round(W * scale), oh = Math.round(H * scale)
  const gray = sharp(readFileSync(file)).rotate().flatten({ background: "#ffffff" }).resize(ow, oh).grayscale().normalise()
  // Two passes over pure black and white. Tesseract skips text inside a shaded
  // shape (a building drawn in light blue) as if it were a picture, so light
  // shading is turned white; and maps that write white names on dark buildings
  // are read from the negative.
  // A third pass with the long straight lines rubbed out: tesseract takes a
  // name drawn inside a box (a building's outline) for part of a picture and
  // skips it. On a test map of nine boxed buildings it read two names; with the
  // outlines gone, all nine.
  const bw = await gray.clone().threshold(BLACK_BELOW).raw().toBuffer({ resolveWithObject: true })
  const passes = [
    await gray.clone().threshold(BLACK_BELOW).png().toBuffer(),
    await gray.clone().negate().threshold(BLACK_BELOW).png().toBuffer(),
    await sharp(eraseLines(bw.data, bw.info.width, bw.info.height, bw.info.channels, Math.max(80, Math.round(bw.info.width / 25))), {
      raw: { width: bw.info.width, height: bw.info.height, channels: bw.info.channels },
    }).png().toBuffer(),
  ]

  const w = await ocrWorker(langs)
  const frags = []
  for (const png of passes) {
    const { data } = await w.recognize(png, {}, { blocks: true })
    for (const block of data.blocks ?? [])
      for (const para of block.paragraphs ?? [])
        for (const line of para.lines ?? [])
          for (const seg of segmentsOf(line)) {
            if (seg.fs < 8) continue
            if (hasHan(seg.text)) {
              // Chinese: tesseract reads each character as its own word.
              seg.text = seg.text.replace(/\s+/g, "")
              const han = (seg.text.match(/\p{Script=Han}/gu) ?? []).length
              if (han < 2 && !/^[A-Za-z]{1,4}\p{Script=Han}$/u.test(seg.text)) continue
            } else if (lettersShare(seg.text) < 0.7 || !/[A-Za-z]{3}/.test(seg.text)) continue
          // Hatching and textured fills read as runs of one letter ("Gggg").
          if (/([a-z])\1\1/i.test(seg.text) && new Set(seg.text.toLowerCase().replace(/[^a-z]/g, "")).size <= 2) continue
            // The same words read in both passes count once.
            if (frags.some((f) => Math.abs(f.cx - seg.cx) < f.fs && Math.abs(f.cy - seg.cy) < f.fs * 0.6)) continue
            frags.push({ ...seg, ord: frags.length })
          }
  }

  // Stack labels written on two lines ("Emergency" over "Department") into
  // one, the same rule extract.mjs uses for PDFs: directly below, centred
  // alike, same text size.
  frags.sort((a, b) => a.y - b.y || a.cx - b.cx)
  const used = new Array(frags.length).fill(false)
  const labels = []
  for (let i = 0; i < frags.length; i++) {
    if (used[i]) continue
    const grp = [frags[i]]
    used[i] = true
    for (let changed = true; changed; ) {
      changed = false
      const g = grp[grp.length - 1]
      for (let j = 0; j < frags.length; j++) {
        if (used[j]) continue
        const dy = frags[j].y - g.y
        if (dy > 0 && dy < g.fs * 1.8 && Math.abs(frags[j].cx - g.cx) < g.fs * 2.5 && Math.abs(frags[j].fs - g.fs) < g.fs * 0.3) {
          grp.push(frags[j])
          used[j] = true
          changed = true
          break
        }
      }
    }
    labels.push({
      text: grp.map((f) => f.text).join(" ").replace(/\s+/g, " ").trim(),
      cx: grp.reduce((s, f) => s + f.cx, 0) / grp.length,
      cy: (grp[0].cy + grp[grp.length - 1].cy) / 2,
    })
  }

  const keep = []
  const seen = new Set()
  for (const l of labels) {
    const clean = cleanLabel(l.text)
    if (!clean) continue
    const key = clean.text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    keep.push({ text: clean.text, nx: l.cx / ow, ny: l.cy / oh, type: clean.type, floorFromLabel: clean.floorFromLabel, storeyLabel: clean.storeyLabel })
  }
  try {
    writeFileSync(cache, JSON.stringify({ v: CACHE_VERSION, langs: langs.join("+"), W, H, labels: keep }))
  } catch {
    // No cache is slower, not wrong.
  }
  return { labels: keep, W, H }
}

// All the words OCR reads on a picture, as plain text: for telling which
// hospital a map names in its title, not for placing anything.
export async function ocrText(file, { country } = {}) {
  const langs = ocrLangsFor(file, country)
  const cache = `${file}.text.json`
  if (existsSync(cache)) {
    try {
      const c = JSON.parse(readFileSync(cache, "utf8"))
      if (c.v === CACHE_VERSION && (c.langs ?? "eng") === langs.join("+")) return c.text
    } catch {}
  }
  const sharp = await sharpOf()
  const { W, H } = await imageSize(file)
  const long = Math.max(W, H)
  const scale = long < OCR_MIN_SIDE ? OCR_MIN_SIDE / long : long > OCR_MAX_SIDE ? OCR_MAX_SIDE / long : 1
  const png = await sharp(readFileSync(file)).rotate().flatten({ background: "#ffffff" }).resize(Math.round(W * scale), Math.round(H * scale))
    .grayscale().normalise().threshold(BLACK_BELOW).png().toBuffer()
  const w = await ocrWorker(langs)
  const { data } = await w.recognize(png)
  const text = String(data.text ?? "")
  try { writeFileSync(cache, JSON.stringify({ v: CACHE_VERSION, langs: langs.join("+"), text })) } catch {}
  return text
}

// The image as an SVG the app can lay over the map like any other plan: the
// picture embedded (an <img> may not load anything from outside the file),
// re-encoded as JPEG at a size a phone can handle.
export async function imageToSvg(file) {
  const sharp = await sharpOf()
  const { W, H } = await imageSize(file)
  const k = Math.min(1, SHOW_MAX_SIDE / Math.max(W, H))
  const width = Math.round(W * k), height = Math.round(H * k)
  const jpg = await sharp(readFileSync(file)).rotate().flatten({ background: "#ffffff" }).resize(width, height).jpeg({ quality: 80, mozjpeg: true }).toBuffer()
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<image href="data:image/jpeg;base64,${jpg.toString("base64")}" x="0" y="0" width="${width}" height="${height}"/></svg>`
  return { svg, width, height }
}

// A PDF page drawn as a picture, for scanned PDFs: a page that is one big
// photo or scan has no text layer, so extract.mjs finds no names on it. Drawn
// to a PNG (pdfjs with @napi-rs/canvas, which pdfjs-dist installs with
// itself), it is read and shown like any picture map. Long side ~3000 px.
export async function renderPdfPage(file, page, outPng, longSide = 3000) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const task = getDocument({ data: new Uint8Array(readFileSync(file)), ...PDF_OPTIONS })
  try {
    const pdf = await task.promise
    const p = await pdf.getPage(page)
    const base = p.getViewport({ scale: 1 })
    const scale = Math.min(8, longSide / Math.max(base.width, base.height))
    const viewport = p.getViewport({ scale })
    const factory = pdf.canvasFactory
    const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    await p.render({ canvasContext: context, canvas, viewport }).promise
    writeFileSync(outPng, await canvas.encode("png"))
    return { width: canvas.width, height: canvas.height }
  } finally {
    await task.destroy()
  }
}

// Is this download really a picture (a CMS often answers a missing file with
// an HTML page)?
export function looksLikeImage(buf) {
  const b = buf.subarray(0, 12)
  const ascii = b.toString("latin1")
  return (
    (b[0] === 0x89 && ascii.slice(1, 4) === "PNG") ||
    (b[0] === 0xff && b[1] === 0xd8) ||
    ascii.startsWith("GIF8") ||
    (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") ||
    ascii.startsWith("BM") ||
    ascii.startsWith("II*") || ascii.startsWith("MM\x00*")
  )
}

// The address of a picture's full-size original when the page showed a
// resized copy:
//   WordPress  .../campus-map-300x200.jpg                        -> .../campus-map.jpg
//   Drupal     .../files/styles/scale_975/public/2021/map.jpg     -> .../files/2021/map.jpg
//   Adobe AEM  .../map.jpg/_jcr_content/renditions/cq5dam.web.1440.1863.jpeg -> .../map.jpg
export function originalImageUrl(url) {
  return url
    .replace(/-\d{2,4}x\d{2,4}(\.(?:png|jpe?g|gif|webp))(\?|$)/i, "$1$2")
    .replace(/\/files\/styles\/[^/]+\/public\//i, "/files/")
    .replace(/(\.(?:png|jpe?g|gif|webp))\/_jcr_content\/renditions\/[^?#]*/i, "$1")
    .replace(/\?itok=[^&#]*$/i, "")
}

// One entry point for drafting and building: a PDF's text layer, or an
// image's OCR.
export async function extractAnyLabels(file, page = 1) {
  if (isImageFile(file)) return extractImageLabels(file)
  const { extractLabels } = await import("./extract.mjs")
  return extractLabels(file, page)
}
