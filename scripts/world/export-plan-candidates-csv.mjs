// Turn data/world/plan-candidates.json into a spreadsheet you can open in Excel.
//   node scripts/world/export-plan-candidates-csv.mjs
// Writes plan-candidates.csv in the folder you run it from. Best first: high
// confidence floor plans, then other high confidence, then the rest.
import { readFileSync, writeFileSync } from "fs"

const d = JSON.parse(readFileSync("data/world/plan-candidates.json", "utf8"))
const cols = ["country", "hospitalName", "kind", "confidence", "format", "linkText", "url", "website", "note"]
const q = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/\s+/g, " ")}"`
const rank = (c) => (c.confidence === "high" ? 0 : 2) + (c.kind === "floor-plan" ? 0 : 1)
const rows = [...d.candidates].sort((a, b) => rank(a) - rank(b) || String(a.country).localeCompare(b.country) || String(a.hospitalName).localeCompare(b.hospitalName))
const out = [cols.join(","), ...rows.map((c) => cols.map((k) => q(c[k])).join(","))].join("\r\n")
writeFileSync("plan-candidates.csv", "﻿" + out, "utf8") // BOM so Excel reads accents
console.log(`${rows.length} candidates written to plan-candidates.csv`)
