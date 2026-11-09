# Findway plugin package for ChatGPT

What OpenAI's plugin directory takes as a ZIP (platform.openai.com → Plugins → Upload), in OpenAI's plugin layout:

- `.codex-plugin/plugin.json`: identity and listing.
- `.mcp.json`: the MCP server, `https://findway.ai/api/mcp` over HTTP, no sign-in.
- `assets/findway-icon.png`: 512 × 512, under 10 KB.

There are no skills: the server's three read-only tools are the whole plugin. The manifest's paths are relative to this folder, so `.mcp.json` and `assets/` stay beside `.codex-plugin/`, not inside it.

Build the ZIP with these at its root, not inside a folder:

```bash
cd chatgpt-plugin && zip -r -X -D ../findway-plugin.zip .codex-plugin/plugin.json .mcp.json assets/findway-icon.png
```

The listing text, test cases and reviewer notes are in `docs/chatgpt-app.md`. Raise `version` for each new upload.
