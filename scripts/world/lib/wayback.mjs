// The Internet Archive's saved copies of a hospital website's map files.
//
// When a hospital's site refuses the search even in a real browser, the
// Wayback Machine (web.archive.org) has often saved its map PDFs and pictures
// already. Its CDX index lists every file it holds from a site; the newest copy
// of each is downloaded from the archive, never from the hospital's server.
// Pure helpers, checked by scripts/world/test/sources.test.mjs.

// The archive's list of PDFs and pictures saved from a host and its
// subdomains, captured since `from` (a year), answered 200.
export function cdxQuery(host, { from = 2019, limit = 20000 } = {}) {
  const q = new URLSearchParams({
    url: host,
    matchType: "domain",
    output: "json",
    fl: "original,timestamp,mimetype,length",
    from: String(from),
    limit: String(limit),
  })
  q.append("filter", "statuscode:200")
  q.append("filter", "mimetype:(application/pdf|image/(jpeg|png|gif|webp))")
  return `https://web.archive.org/cdx/search/cdx?${q}`
}

// The CDX answer ([header, ...rows]) as the newest copy of each file:
// [{ original, timestamp, mimetype, bytes }], one per address ignoring
// http/https, "www." and the query string's order.
export function latestCopies(json) {
  if (!Array.isArray(json) || json.length < 2) return []
  const [head, ...rows] = json
  const at = (name) => head.indexOf(name)
  const [o, t, m, l] = ["original", "timestamp", "mimetype", "length"].map(at)
  const key = (url) => {
    try {
      const u = new URL(url)
      return `${u.hostname.replace(/^www\./i, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`
    } catch {
      return url
    }
  }
  const best = new Map()
  for (const r of rows) {
    const copy = { original: r[o], timestamp: r[t], mimetype: r[m], bytes: Number(r[l]) || null }
    if (!copy.original || !/^\d{14}$/.test(copy.timestamp ?? "")) continue
    const k = key(copy.original)
    const held = best.get(k)
    if (!held || copy.timestamp > held.timestamp) best.set(k, copy)
  }
  return [...best.values()]
}

// The address of the archived file itself, exactly as saved ("id_": without
// the archive's banner or rewritten links).
export const archivedUrl = (timestamp, original) => `https://web.archive.org/web/${timestamp}id_/${original}`

// The hospital's own address inside an archive address, or the address itself.
export function unarchived(url) {
  const m = /^https?:\/\/web\.archive\.org\/web\/\d{1,14}[a-z_]*\/(.+)$/i.exec(String(url ?? ""))
  return m ? m[1] : url
}

// A link text for a file found with no page around it: its name, as words
// ("Campus-Map_2024.pdf" -> "Campus Map 2024").
export function textFromFileName(url) {
  let name = ""
  try {
    name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "")
  } catch {
    name = String(url).split("/").pop() ?? ""
  }
  return name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+.]+/g, " ").replace(/\s+/g, " ").trim()
}

// "20240315093000" -> "2024-03-15"
export const dayOf = (timestamp) => `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`
