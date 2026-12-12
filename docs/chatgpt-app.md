# Findway in ChatGPT, Claude and other AI assistants

Findway runs an MCP server at **`https://findway.ai/api/mcp`**. It is submitted to ChatGPT's plugin directory and published in Claude's connector directory; Gemini and Copilot are below, and any assistant that connects to MCP servers can use it by address. How to use it is on [findway.ai/ai](https://findway.ai/ai), which both directories link to as documentation.

The server is read-only and needs no sign-in. It answers from the same map data as the app and the hospital pages, and keeps nothing it is asked.

| Tool | Answers | Example |
| --- | --- | --- |
| `find_place` | Where a ward, clinic, department, entrance or facility is inside a mapped hospital, with a directions link | "Where is Kangaroo Ward at Great Ormond Street?" |
| `find_hospital` | Which hospital: its address, whether Findway maps its inside, its page, directions there | "Find Medway Maritime Hospital" |
| `list_places` | What a mapped hospital's map holds, optionally one kind (entrances, wards, departments, facilities, other) | "What wards are at Great Ormond Street?" |

Common words are understood: A&E (Emergency Department), X-ray (Radiology, Imaging), blood test (Phlebotomy), café, toilets and others. For a hospital Findway has no inside map of, the answer says so and gives directions to the hospital rather than guessing.

Code: `src/lib/mcp/` and `src/app/api/mcp/route.ts`. Tests: `scripts/lib-test/mcp.test.mjs`.

## Where it stands (November 2026)

| Where | Status | Managed at |
| --- | --- | --- |
| ChatGPT plugin directory | **Published** (UK): [chatgpt.com/plugins/plugin_asdk_app_6aee…](https://chatgpt.com/plugins/plugin_asdk_app_6aee611262f481918a5c48a9f2ba24d0) | [platform.openai.com/plugins](https://platform.openai.com/plugins) |
| Claude connector directory | **Published** (slug `findway`; usage in the portal) | [claude.ai/directory/manage](https://claude.ai/directory/manage) |
| Google Gemini (Connected Apps Platform) | To apply: preview, US developers first, by waitlist | Google Connected Console |
| Microsoft Copilot | Consumer app takes no outside apps yet; Microsoft 365 Copilot (work) can, via the Agent Store | Partner Center |
| Official MCP Registry | Listed as `io.github.uniwalletdev/findway` | `server.json`, *Actions → MCP Registry* |

When ChatGPT approves it and it is published, set `CHATGPT_APP_URL` in `src/lib/store-links.ts` to the listing's link: the home page's "Use in ChatGPT" and `/ai` then open it.

## Counting what AI assistants bring

The back office's Overview shows **From AI assistants, 30 days**: visits that came from an assistant (on the website or in the app) and the questions Findway answered for one, per assistant. Only the assistant, the kind and the day are kept (`public.ai_counts`, 400 days), as the Privacy page says.

- **Questions:** each `tools/call` to `/api/mcp` adds one for its tool, the assistant told apart by its User-Agent.
- **Visits:** the links in an answer carry `via=<assistant>`; ChatGPT also adds `utm_source=chatgpt.com`, and the page an assistant opens a link from counts too. `src/components/AiVisitBeacon.tsx` sends one count per link (`/api/ai-visits`) and takes the tags out of the address.

Code: `src/lib/ai-visits.ts`, `src/lib/ai-counts.ts`. Tests: `scripts/lib-test/ai-links.test.mjs`.

## Demo video

`public/review/findway-demo.mp4` (cover still: `findway-demo-poster.jpg`, the route on the map at 1:20), served at **https://findway.ai/review/findway-demo.mp4** (93 s, recorded on an iPhone): asking `@Findway` where Kangaroo Ward is at Great Ormond Street, the answer with building and floor, "I am at the pharmacy, direct me there", and the directions opening on Findway's map through to arrival. It is the review video for both directories and is shown on `/ai`. The apps' build leaves it out (`scripts/app-shell-build.mjs`), so pages link to it on the website (`DEMO_VIDEO_PATH` in `src/lib/store-links.ts`).

## Try it yourself first

These menu names were current when this was written. Both products rename them from time to time.

- **ChatGPT:** **Settings → Apps → Advanced settings**, turn on **Developer mode**, then **Create**: name Findway, MCP server URL `https://findway.ai/api/mcp`, authentication None. In a chat, type **@Findway** and ask.
- **Claude:** **Settings → Connectors → Add custom connector**: name Findway, the same URL, no authentication. Turn it on in a chat and ask.

## ChatGPT: the plugin package

OpenAI's directory takes a ZIP built from `chatgpt-plugin/` (see its README): `.codex-plugin/plugin.json`, `.mcp.json` and the icon. The manifest carries the listing and, under `extensions.com.openai`, everything the review asks for, so the portal fills itself in on upload:

- **Listing:** name, subtitle "Indoor hospital navigation", description, category Travel, the four URLs (website, support, privacy, terms), three starter prompts.
- **Review:** the five positive and three negative test cases below, the demo video URL, no commerce.
- **Publication:** countries `GB`, release notes.

Steps on [platform.openai.com/plugins](https://platform.openai.com/plugins):

1. The organisation (**Universal Wallet LTD**) must be verified under organisation settings.
2. **Upload new or existing plugin**, choose the ZIP. Fix any package errors and upload again. (`interface.screenshots` is refused; the manifest must be at `.codex-plugin/plugin.json`.)
3. **MCPs → Connect**: URL `https://findway.ai/api/mcp`, no authentication. **Domain verification:** Challenge Base URL `https://findway.ai`; the token is served at `https://findway.ai/.well-known/openai-apps-challenge` by `src/app/.well-known/openai-apps-challenge/route.ts` (the `OPENAI_APPS_CHALLENGE` environment variable, or the constant in that file). Then let the tool scan finish.
4. **Review information** should show the countries, test cases and video from the ZIP. **Submit for review**. The decision comes by email.
5. Once approved, **Publish plugin**.

After publishing, OpenAI rescans the server daily and takes tool changes without a new ZIP. Listing, countries, test cases or video changes need a new ZIP with a higher `version`. Going worldwide means making the tools cover the world directory first, then `countries: []`.

## Claude: the connector directory

Submitted through [claude.ai/directory/manage](https://claude.ai/directory/manage) → **Submit new → MCP connector** (any paid Claude plan). There is no package: the portal reads the tools from the live server, and the rest is typed in. What was entered:

| Step | Entered |
| --- | --- |
| Connection | `https://findway.ai/api/mcp` (no trailing slash: `/api/mcp/` answers 308), one URL for everyone |
| Tools | Three, read-only, each with a `title` and `readOnlyHint` (the directory requires both) |
| Listing | Name Findway; the one-liner and description as for ChatGPT; documentation `https://findway.ai/ai`; privacy `https://findway.ai/privacy`; support `https://findway.ai/support`; slug `findway` (permanent once published) |
| Use cases | Find a ward, clinic or department; everyday words ("blood test"); what a hospital's map lists; a hospital and directions there. Prerequisites: none. Read only |
| Authentication | None |
| Data handling | We own the API; no personal health data; no sponsored content |
| Test & launch | No account needed; the five positive test cases below and the demo video |
| Compliance | All seven acknowledgements |

Anthropic scans it automatically and normally lists it as a **Community** connector; some get a person's review too. Status and feedback are in the portal; escalations to `mcp-review@anthropic.com`.

## Gemini: the Connected Apps Platform

Google's way into the Gemini app and AI Mode in Search (preview since 28 October 2026). An MCP server is registered, tested and submitted in **Google Connected Console**, choosing Gemini, Search or both, and Google reviews it. Access opens in phases, US developers first by waitlist; apply now so Findway is queued for the UK.

What the console asks for, and Findway's answers:

- **Create app:** display name **Findway**, category Travel (or Health), type **MCP server**.
- **MCP server:** `https://findway.ai/api/mcp` (Streamable HTTP, one global endpoint). "Does your server require authorization?" **No**: no OAuth and no reviewer test account.
- **Domain check:** Google reads `https://findway.ai/.well-known/google-connected-apps`. Put the value Google shows in the Vercel setting `GOOGLE_CONNECTED_APPS_VERIFICATION` and redeploy; the route (`src/app/.well-known/google-connected-apps`) serves it as given, with no redirect. Then press Verify.
- **Description (under 30 words):** Step-by-step walking directions inside NHS hospitals: find any ward, clinic, department, entrance or facility and get guided there from the entrance.
- **Capabilities:** find where a ward, clinic or department is (`find_place`); find a hospital and directions to it (`find_hospital`); list what a hospital's map holds (`list_places`).
- **Example prompts:** "Where is Kangaroo Ward at Great Ormond Street Hospital?"; "Find Medway Maritime Hospital"; "What wards are at Great Ormond Street?"
- **Links:** privacy https://findway.ai/privacy, terms https://findway.ai/terms, documentation https://findway.ai/ai, demo video https://findway.ai/review/findway-demo.mp4.
- **Owner:** Universal Wallet Ltd (company 16695347).

Before submitting, Google suggests trying it in **Gemini Apps Developer Mode** (live tool calls inside Gemini). Custom-app testers must be 18+, in the US, in English and signed in to a personal Google Account with Keep Activity on, so a UK tester may have to wait for wider access.

The Android app can later join through AppFunctions, the platform's other route.

## Copilot

The consumer Copilot app (copilot.microsoft.com) has no way yet for outside developers to add apps or MCP servers. Microsoft 365 Copilot, the work version, does: Findway's package is in `copilot-agent/` (a declarative agent with Findway's MCP server as its action; how to validate, try and publish it through Partner Center is in `copilot-agent/README.md`). That reaches NHS and other organisations' staff, not the public. Copilot users otherwise reach Findway through the website, which counts their visits as Copilot.

## Grok

Grok (grok.com, paid plans) takes custom connectors: grok.com/connectors → New Connector → Custom → `https://findway.ai/api/mcp`, no sign-in. There is no directory to apply to; the steps are on findway.ai/ai. Its calls are counted as "Other AI apps" unless its User-Agent names Grok.

## Siri

The iPhone app has a Siri and Shortcuts action (`ios/App/App/FindwayIntents.swift`, iOS 16+): "Hey Siri, Findway find a ward" asks which place and hospital, calls `find_place` on the MCP server, says where it is and opens the directions in the app. Phrases lead with the app name: in 1.0.7 "Find a place with Findway" went to Siri's web results instead, and Siri can hear the name as "Find Way", which `INAlternativeAppNames` in `Info.plist` now covers (1.0.8).

## Test cases

Used for both directories. Each was run against the live server.

**Should work:**

| Ask | Expected |
| --- | --- |
| Where is Kangaroo Ward at Great Ormond Street Hospital? | `find_place`: Premier Inn Clinical Building, Level 2, with a directions link |
| Where can I get a blood test at St George's Hospital in Tooting? | `find_place`: Blood Testing, Ground Floor, Lanesborough Wing |
| What wards are there at Great Ormond Street Hospital? | `list_places` (wards): 29 wards, each with where it is |
| How do I get to Medway Maritime Hospital? | `find_hospital`: Windmill Road, Gillingham ME7 5NY, its Findway page and Apple or Google Maps directions |
| Where is the X-ray department at Royal Oldham Hospital? | `find_place`: no inside map yet; says so, offers directions to the hospital, invents no location |

**Should not use Findway:**

| Ask | Why |
| --- | --- |
| What should I take for a headache? | Medical advice; Findway gives directions only |
| Book me a GP appointment for tomorrow morning. | Findway cannot book anything |
| Which is the best hospital in London for heart surgery? | Findway does not rank or rate hospitals |

## Rules this follows
- **Read-only:** every tool is marked `readOnlyHint` and changes nothing.
- **Plain descriptions:** no advertising in tool descriptions or answers.
- **Directions only:** never advice about health, and nothing about why someone is going somewhere.
- **No logging of questions:** none are stored. The privacy page says so under "Findway in ChatGPT, Claude and other AI assistants".

## The official MCP Registry

[registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io) is the public list of MCP servers that AI clients and MCP directories (PulseMCP, Glama, mcp.so and others) read. Findway's entry is `server.json` at the repository root, named `io.github.uniwalletdev/findway`.

To publish or update it: *Actions → MCP Registry → Run workflow* on `main`. GitHub proves the workflow runs in this repository, so no secret or sign-up is needed. Before each later run, raise `version` in `server.json`; the registry refuses a version it already has.
