// Checks how Findway tells which AI assistant sent a visitor or asked a
// question (src/lib/ai-visits.ts), tags its MCP answers' links, and which
// links the apps open (src/lib/app-links.ts).
//
// Run: node scripts/lib-test/ai-links.test.mjs
import { register } from "node:module"
import { fileURLToPath } from "node:url"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const ai = await import(fileURLToPath(new URL("../../src/lib/ai-visits.ts", import.meta.url)))
const links = await import(fileURLToPath(new URL("../../src/lib/app-links.ts", import.meta.url)))
const { group, check, report } = await import("../nhs/test/harness.mjs")

group("which assistant sent a visit")
{
  check("via=claude from Findway's own links", ai.assistantOfVisit({ via: "claude" }) === "claude")
  check("ChatGPT's utm_source=chatgpt.com", ai.assistantOfVisit({ utmSource: "chatgpt.com" }) === "chatgpt")
  check("opened from claude.ai", ai.assistantOfVisit({ referrer: "https://claude.ai/chat/abc" }) === "claude")
  check("opened from perplexity", ai.assistantOfVisit({ referrer: "https://www.perplexity.ai/search?q=x" }) === "perplexity")
  check("an unknown via= is still an AI visit", ai.assistantOfVisit({ via: "someassistant" }) === "other")
  check("via wins over the referrer", ai.assistantOfVisit({ via: "chatgpt", referrer: "https://claude.ai/" }) === "chatgpt")
  check("an ordinary visit is none", ai.assistantOfVisit({ referrer: "https://www.google.com/" }) === null)
  check("a social post is none", ai.assistantOfVisit({ utmSource: "instagram" }) === null)
  check("no clues is none", ai.assistantOfVisit({}) === null)
  check("a broken referrer is none", ai.assistantOfVisit({ referrer: "not a url" }) === null)
}

group("which assistant is calling the MCP server")
{
  check("OpenAI's MCP client", ai.assistantOfUserAgent("openai-mcp/1.0.0") === "chatgpt")
  check("Claude", ai.assistantOfUserAgent("Claude-User (claude-code/1.0; +https://www.anthropic.com)") === "claude")
  check("no user agent", ai.assistantOfUserAgent(null) === "other")
  check("anything else", ai.assistantOfUserAgent("python-httpx/0.27") === "other")
}

group("tagging an answer's links")
{
  const answer = {
    content: [{ type: "text", text: "Kangaroo Ward (https://findway.ai/navigate?venue=gosh&to=kangaroo-ward) directions. Maps: https://maps.apple.com/?daddr=x" }],
    structuredContent: { places: [{ directionsUrl: "https://findway.ai/navigate?venue=gosh&to=kangaroo-ward" }], page: "https://findway.ai/hospitals/gosh" },
  }
  const t = ai.tagLinks(answer, "https://findway.ai", "claude")
  check("structured links get via=", t.structuredContent.places[0].directionsUrl === "https://findway.ai/navigate?venue=gosh&to=kangaroo-ward&via=claude")
  check("pages get via= too", t.structuredContent.page === "https://findway.ai/hospitals/gosh?via=claude")
  check("links in the text get via=, and the closing bracket stays outside", t.content[0].text.includes("to=kangaroo-ward&via=claude) directions"))
  check("other sites' links are left alone", t.content[0].text.includes("https://maps.apple.com/?daddr=x") && !t.content[0].text.includes("daddr=x&via"))
  check("the original is not changed", !answer.structuredContent.page.includes("via="))
  check("an existing via= is kept", ai.tagLinks("https://findway.ai/navigate?via=chatgpt", "https://findway.ai", "claude") === "https://findway.ai/navigate?via=chatgpt")
}

group("which links the apps open")
{
  check("a directions link", links.appPathOfLink("https://findway.ai/navigate?venue=gosh&to=kangaroo-ward&via=chatgpt") === "/navigate?venue=gosh&to=kangaroo-ward&via=chatgpt")
  check("www and a trailing slash", links.appPathOfLink("https://www.findway.ai/navigate/?venue=gosh") === "/navigate?venue=gosh")
  check("the hospital pages stay on the website", links.appPathOfLink("https://findway.ai/hospitals/gosh") === null)
  check("another site", links.appPathOfLink("https://example.com/navigate?venue=gosh") === null)
  check("a look-alike host", links.appPathOfLink("https://findway.ai.example.com/navigate") === null)
  check("not https", links.appPathOfLink("http://findway.ai/navigate") === null)
  check("/navigation is not /navigate", links.appPathOfLink("https://findway.ai/navigation") === null)
  check("rubbish", links.appPathOfLink("not a url") === null && links.appPathOfLink(null) === null)
}

group("the association files' inputs")
{
  check("a team id makes the iOS app id", links.appleAppIds("AB12CD34EF").join() === "AB12CD34EF.ai.findway.app")
  check("no team id, no app id", links.appleAppIds("").length === 0 && links.appleAppIds("nope").length === 0)
  const fp = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99"
  check("fingerprints, comma-separated, any case", links.androidFingerprints(`${fp.toLowerCase()}, ${fp}`).length === 2)
  check("a wrong-length fingerprint is dropped", links.androidFingerprints("AA:BB").length === 0)
}

report()
