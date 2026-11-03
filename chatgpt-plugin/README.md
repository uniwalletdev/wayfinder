# Findway plugin package for ChatGPT

What OpenAI's plugin directory takes as a ZIP (platform.openai.com → Plugins → Upload): `plugin.json` (identity and listing), `mcp.json` (the MCP server at https://findway.ai/api/mcp) and `assets/findway-icon.png` (512 × 512, under 10 KB). There are no skills: the server's three read-only tools are the whole plugin.

Build the ZIP with the files at its root, not inside a folder:

```bash
cd chatgpt-plugin && zip -r -X -D ../findway-plugin.zip plugin.json mcp.json assets
```

The listing text, test cases and reviewer notes are in `docs/chatgpt-app.md`. Raise `version` for each new upload.
