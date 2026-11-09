// Reading the stores' download reports, for the back office's Growth page.
// Pure: src/lib/backoffice/store-stats.ts fetches the files and the tests
// feed recorded ones.
//
//   App Store   Sales and Trends "SALES / SUMMARY" reports: tab-separated,
//               one row per product type, country and day (or month).
//   Google Play the monthly "installs" CSV files in Play's Cloud Storage
//               bucket: UTF-16, one row per day (and country).

export interface StoreRow {
  // "YYYY-MM-DD": the day, or the first of the month for a monthly report.
  period: string
  metric: "downloads" | "redownloads" | "updates" | "uninstalls" | "active_devices"
  country: string
  value: number
}

// App Store product type identifiers: 1… a first download, 3… a re-download,
// 7… an update (F: universal, T: iPad).
function appleMetric(type: string): StoreRow["metric"] | null {
  if (/^1[A-Z]*$/.test(type)) return "downloads"
  if (/^3[A-Z]*$/.test(type)) return "redownloads"
  if (/^7[A-Z]*$/.test(type)) return "updates"
  return null
}

// "MM/DD/YYYY" → "YYYY-MM-DD".
function usDate(s: string): string | null {
  const m = s.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null
}

export function parseAppleSales(tsv: string, appleId: string, monthly = false): StoreRow[] {
  const lines = tsv.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const head = lines[0].split("\t").map((h) => h.trim())
  const col = (name: string) => head.indexOf(name)
  const [iType, iUnits, iCountry, iId, iBegin] = [col("Product Type Identifier"), col("Units"), col("Country Code"), col("Apple Identifier"), col("Begin Date")]
  if ([iType, iUnits, iCountry, iBegin].some((i) => i < 0)) return []
  const sums = new Map<string, StoreRow>()
  for (const line of lines.slice(1)) {
    const f = line.split("\t")
    if (iId >= 0 && f[iId]?.trim() && f[iId].trim() !== appleId) continue
    const metric = appleMetric((f[iType] ?? "").trim())
    const day = usDate(f[iBegin] ?? "")
    const units = Number(f[iUnits])
    if (!metric || !day || !Number.isFinite(units)) continue
    const period = monthly ? `${day.slice(0, 7)}-01` : day
    const country = /^[A-Z]{2}$/.test((f[iCountry] ?? "").trim()) ? f[iCountry].trim() : "ZZ"
    const key = `${period}|${metric}|${country}`
    const row = sums.get(key) ?? { period, metric, country, value: 0 }
    row.value += units
    sums.set(key, row)
  }
  return [...sums.values()]
}

// Play's files are UTF-16 with a byte-order mark.
export function decodePlayCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2))
  return new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "")
}

function csvCells(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out.map((c) => c.trim())
}

// One month's installs file (overview or by country). Daily rows: first-time
// installs by users, uninstalls, and the devices it is installed on that day.
export function parsePlayInstalls(csv: string): StoreRow[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const head = csvCells(lines[0]).map((h) => h.toLowerCase())
  const col = (...names: string[]) => names.map((n) => head.indexOf(n.toLowerCase())).find((i) => i >= 0) ?? -1
  const iDate = col("Date")
  const iCountry = col("Country")
  const metrics: [StoreRow["metric"], number][] = [
    ["downloads", col("Daily User Installs", "Install events")],
    ["uninstalls", col("Daily User Uninstalls", "Uninstall events")],
    ["active_devices", col("Active Device Installs")],
  ]
  if (iDate < 0) return []
  const out: StoreRow[] = []
  for (const line of lines.slice(1)) {
    const f = csvCells(line)
    const period = /^\d{4}-\d{2}-\d{2}$/.test(f[iDate] ?? "") ? f[iDate] : null
    if (!period) continue
    const country = iCountry >= 0 && /^[A-Z]{2}$/.test(f[iCountry] ?? "") ? f[iCountry] : "ZZ"
    for (const [metric, i] of metrics) {
      if (i < 0) continue
      const value = Number(f[i])
      if (Number.isFinite(value) && value !== 0) out.push({ period, metric, country, value })
    }
  }
  return out
}

// The bucket Play exports reports to. Its name carries an id Play shows under
// Download reports → "Copy Cloud Storage URI"; when that is not set, the
// developer account id is tried, which is the same number for newer accounts.
export function playBucketCandidates(explicit: string | undefined, developerId: string): string[] {
  const set = explicit?.trim().replace(/^gs:\/\//, "").split("/")[0]
  return set ? [set] : [`pubsite_prod_${developerId}`, `pubsite_prod_rev_${developerId}`]
}

// The months to read, oldest first: "YYYYMM" for the twelve months up to `today`.
export function recentMonths(today: string, n = 13): string[] {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const out: string[] = []
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(Date.UTC(y, m - 1 - k, 1))
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`)
  }
  return out
}
