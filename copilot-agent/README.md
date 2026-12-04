# Findway in Microsoft 365 Copilot

A declarative agent for Microsoft 365 Copilot (the work Copilot, in Teams,
Outlook and Copilot chat) whose one action is Findway's public MCP server,
`https://findway.ai/api/mcp`. No sign-in. It reaches staff at organisations
that turn it on (NHS trusts among them), not the public: the consumer Copilot
app takes no outside apps yet.

`appPackage/` is generated: run `node scripts/copilot-package.mjs` after the
MCP tools change (`src/lib/mcp/server.ts`), and
`node scripts/copilot-package.mjs --zip findway-copilot.zip` for the upload.

| File | What |
| --- | --- |
| `manifest.json` | Microsoft 365 app manifest v1.19 (id `5b0f3c2e-…`, never change it) |
| `declarativeAgent.json` | The agent, schema v1.6: instructions and four conversation starters |
| `findway-plugin.json` | Plugin manifest v2.4: a `RemoteMCPServer` runtime, auth `None`, the three tools |
| `color.png`, `outline.png` | 192 × 192 colour icon; 32 × 32 white-on-transparent outline |

## Try it, then publish

1. **Validate:** Teams Developer Portal (dev.teams.microsoft.com) → Apps →
   Import app → the zip → *Validate*; or open `copilot-agent/` in VS Code with
   the Microsoft 365 Agents Toolkit. Fix anything it flags (the schemas move
   often).
2. **Try it** in a Microsoft 365 tenant where you may upload custom apps
   (a Microsoft 365 developer tenant works): Teams → Apps → Manage your apps →
   Upload an app. In Copilot chat, pick Findway and ask "Where is Kangaroo Ward
   at Great Ormond Street Hospital?".
3. **Publish to the Agent Store:** Partner Center (partner.microsoft.com) →
   Marketplace offers → Microsoft 365 and Copilot → New offer, as Universal
   Wallet Ltd. Upload the zip, the privacy and terms links, screenshots, and
   test notes (no sign-in needed). Microsoft validates it; then IT admins can
   enable it for their organisations.
