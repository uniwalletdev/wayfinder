#!/usr/bin/env node
// Builds Findway's Microsoft 365 Copilot agent package (copilot-agent/): a
// declarative agent whose one action is Findway's public MCP server
// (https://findway.ai/api/mcp), described from the same tool definitions the
// server uses (src/lib/mcp/server.ts), so the two cannot drift apart.
//
//   node scripts/copilot-package.mjs            writes copilot-agent/appPackage/
//   node scripts/copilot-package.mjs --zip out.zip   and zips it for Partner Center
//
// Schemas: Microsoft 365 app manifest v1.19, declarative agent v1.6, plugin
// manifest v2.4 (RemoteMCPServer runtime, no sign-in). See copilot-agent/README.md.

import { register } from "node:module"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

register(new URL("./lib-test/ts-hooks.mjs", import.meta.url), import.meta.url)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const { TOOLS } = await import(path.join(ROOT, "src/lib/mcp/server.ts"))
const sharp = (await import("sharp")).default

const OUT = path.join(ROOT, "copilot-agent/appPackage")
const SITE = "https://findway.ai"
// The app's identity in Microsoft 365. Never change it: Partner Center and
// every organisation that installed the agent know it by this id.
const APP_ID = "5b0f3c2e-8d4a-4f6b-9a1e-2c7d9e4f1a30"
const VERSION = "1.0.0"

const manifest = {
  $schema: "https://developer.microsoft.com/json-schemas/teams/v1.19/MicrosoftTeams.schema.json",
  manifestVersion: "1.19",
  version: VERSION,
  id: APP_ID,
  developer: {
    name: "Universal Wallet Ltd",
    websiteUrl: SITE,
    privacyUrl: `${SITE}/privacy`,
    termsOfUseUrl: `${SITE}/terms`,
  },
  icons: { color: "color.png", outline: "outline.png" },
  name: { short: "Findway", full: "Findway: find your way in hospitals" },
  description: {
    short: "Where wards, clinics and departments are in UK hospitals, with directions.",
    full:
      "Findway tells you where a ward, clinic, department, entrance or facility is inside a UK hospital, and gives a link to " +
      "step-by-step walking directions from the entrance. Ask in your own words, for example \"Where is Kangaroo Ward at Great " +
      "Ormond Street Hospital?\" or \"Which wards are at St Thomas' Hospital?\". It covers the hospitals Findway has mapped and " +
      "finds any NHS hospital with directions to it. Read-only, no sign-in, and nothing you ask is kept. Directions only, never " +
      "medical advice: follow the hospital's signs and ask staff on the day. Findway is a product of Universal Wallet Ltd " +
      "(company 16695347).",
  },
  accentColor: "#0A5DC2",
  copilotAgents: { declarativeAgents: [{ id: "findway", file: "declarativeAgent.json" }] },
  validDomains: ["findway.ai"],
}

const agent = {
  $schema: "https://developer.microsoft.com/json-schemas/copilot/declarative-agent/v1.6/schema.json",
  version: "v1.6",
  name: "Findway",
  description: "Finds wards, clinics, departments and facilities inside UK hospitals, with links to step-by-step walking directions.",
  instructions: [
    "You help people find their way inside UK hospitals with Findway.",
    "- For 'where is X at Y hospital' use find_place. To identify a hospital, or for directions to it, use find_hospital. To see what a hospital's map holds (its wards, clinics, entrances), use list_places.",
    "- Say where the place is (building and floor as the map gives them) and always give the directions link Findway returns, so the person can be guided from the entrance.",
    "- If Findway has no inside map of a hospital, say so plainly and give the directions to the hospital instead. Never guess a location.",
    "- Findway gives directions only. Never give medical advice. Remind people to follow the hospital's signs and ask staff on the day.",
    "- Hospital staff may use this to direct patients: keep answers short enough to read out or paste into a message.",
  ].join("\n"),
  conversation_starters: [
    { title: "Find a ward", text: "Where is Kangaroo Ward at Great Ormond Street Hospital?" },
    { title: "A department", text: "Where is X-ray at St Thomas' Hospital?" },
    { title: "A hospital's wards", text: "Which wards are at the Royal London Hospital?" },
    { title: "Find a hospital", text: "Find the nearest hospitals to Bromley." },
  ],
  actions: [{ id: "findwayMcp", file: "findway-plugin.json" }],
}

const plugin = {
  $schema: "https://developer.microsoft.com/json-schemas/copilot/plugin/v2.4/schema.json",
  schema_version: "v2.4",
  name_for_human: "Findway",
  description_for_human: "Where wards, clinics and departments are in UK hospitals, with walking directions.",
  logo_url: `${SITE}/icon-192.png`,
  legal_info_url: `${SITE}/terms`,
  privacy_policy_url: `${SITE}/privacy`,
  functions: TOOLS.map((t) => ({ name: t.name, description: t.description })),
  runtimes: [
    {
      type: "RemoteMCPServer",
      auth: { type: "None" },
      run_for_functions: TOOLS.map((t) => t.name),
      spec: {
        url: `${SITE}/api/mcp`,
        mcp_tool_description: {
          tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })),
        },
      },
    },
  ],
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const json = (f, v) => writeFileSync(path.join(OUT, f), JSON.stringify(v, null, 2) + "\n")
json("manifest.json", manifest)
json("declarativeAgent.json", agent)
json("findway-plugin.json", plugin)

// Icons: the colour icon 192 × 192; the outline icon 32 × 32, white on
// transparent (Microsoft's rule), here the arrow from Findway's logo.
const ICON = path.join(ROOT, "chatgpt-plugin/assets/findway-icon.png")
await sharp(ICON).resize(192, 192).png().toFile(path.join(OUT, "color.png"))
const arrow = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"><path d="M21 3 3 10.5l7.2 2.3L12.5 20z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`
)
await sharp(arrow).resize(32, 32).png().toFile(path.join(OUT, "outline.png"))

const zipAt = process.argv.indexOf("--zip")
if (zipAt > 0) {
  const zip = path.resolve(process.argv[zipAt + 1] ?? "findway-copilot.zip")
  rmSync(zip, { force: true })
  execFileSync("zip", ["-j", "-q", zip, ...["manifest.json", "declarativeAgent.json", "findway-plugin.json", "color.png", "outline.png"].map((f) => path.join(OUT, f))])
  console.log(`Zipped: ${zip}`)
}
console.log(`Wrote ${OUT}: manifest ${manifest.manifestVersion}, agent ${agent.version}, plugin ${plugin.schema_version}, ${TOOLS.length} tools`)
