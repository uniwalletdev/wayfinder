// The review sheet: one page with every draft of the week, its images or
// video, its caption per platform, its facts and where each came from, and
// what the checks found. Open it in a browser, approve or reject each post,
// and the page saves the decisions as a file to keep with the week.
import { relative } from "node:path"

const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const day = (iso) => DAYS[(new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7]

function source(s) {
  if (s.waypoint) return `map: ${s.venue} / ${s.waypoint}`
  if (s.field) return `map: ${s.venue} · ${s.field}`
  if (s.page) return `page: ${s.page}`
  if (s.feature) return `app feature: ${s.feature}`
  if (s.computed) return `computed: ${s.computed}`
  return JSON.stringify(s)
}

function card(b, dir) {
  const rel = (p) => esc(relative(dir, p))
  const media = b.media?.video
    ? `<video src="${rel(b.media.video)}" controls playsinline preload="metadata"></video>`
    : (b.media?.slides ?? []).map((s) => `<img src="${rel(s)}" alt="" loading="lazy">`).join("")
  const checks = b.checks.length
    ? b.checks.map((c) => `<li class="${c.level}"><b>${c.level}</b> ${esc(c.why)}${c.match ? ` (“${esc(c.match)}” in ${esc(c.where)})` : ""}</li>`).join("")
    : `<li class="ok">No issues found</li>`
  const captions = b.platforms
    .map((p) => `<details${p === b.platforms[0] ? " open" : ""}><summary>${p}</summary><pre>${esc(b.captions[p])}</pre></details>`)
    .join("")
  return `<article id="${esc(b.id)}" data-status="${b.status}">
    <header>
      <div><span class="when">${day(b.when.date)} ${esc(b.when.date)} · ${esc(b.when.time)}</span>
      <h2>${esc(b.format)}${b.hospital ? ` · ${esc(b.hospital.name)}` : ""}</h2>
      <span class="meta">${esc(b.audience)} · ${b.platforms.join(", ")}${b.hospital ? ` · map: ${esc(b.hospital.tier)}` : ""}${b.copy ? ` · copy: ${esc(b.copy)}` : ""}</span></div>
      <div class="decide">
        <button data-d="approved" ${b.status === "blocked" ? "disabled title='Fix the blocking issues first'" : ""}>Approve</button>
        <button data-d="rejected">Reject</button>
      </div>
    </header>
    <div class="media${b.media?.video ? " video" : ""}">${media || "<p class='empty'>No media rendered</p>"}</div>
    <div class="cols">
      <section><h3>Captions</h3>${captions}</section>
      <section><h3>Checks</h3><ul class="checks">${checks}</ul>
        <h3>Facts and sources</h3><ul class="facts">${b.facts.map((f) => `<li>${esc(f.text)}<small>${esc(source(f.source))}</small></li>`).join("")}</ul>
        ${b.script ? `<h3>Video script</h3><ol>${b.script.map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` : ""}
        ${b.copyNote ? `<p class="note">${esc(b.copyNote)}</p>` : ""}
        <textarea placeholder="Notes for this post"></textarea>
      </section>
    </div>
  </article>`
}

export function reviewHtml(briefs, { week, dir }) {
  const counts = briefs.reduce((c, b) => ((c[b.status] = (c[b.status] ?? 0) + 1), c), {})
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Findway social: week of ${esc(week)}</title>
<style>
  :root { --ink:#0B1B2E; --body:#3D4E66; --muted:#51627A; --surface:#F2F6FB; --border:#E4EAF2; --primary:#0A5DC2; --teal:#0B7A75;
          --warn:#8A5A00; --warn-bg:#FFF6E0; --block:#B42318; --block-bg:#FDECEA; --ok:#0A7C36; --ok-bg:#E9F8EE; --card:#fff; }
  @media (prefers-color-scheme: dark) { :root { --ink:#E8EEF6; --body:#C2CEDD; --muted:#93A3B8; --surface:#0A1626; --border:#22344D; --card:#101F33;
          --warn:#F5C451; --warn-bg:#2E2410; --block:#FF8A80; --block-bg:#3A1513; --ok:#6FD39A; --ok-bg:#0F2A1C; --primary:#5AA2FF; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--surface); color: var(--ink); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1180px; margin: 0 auto; padding: 32px 16px 80px; }
  h1 { font-size: 28px; margin: 0 0 4px; } .lead { color: var(--muted); margin: 0 0 24px; }
  .bar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 24px; }
  .bar button { font: inherit; padding: 8px 16px; border-radius: 999px; border: 1px solid var(--border); background: var(--card); color: var(--ink); cursor: pointer; }
  .bar .primary { background: var(--primary); color: #fff; border-color: var(--primary); }
  article { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 20px; margin-bottom: 24px; }
  article[data-decision="approved"] { border-color: var(--ok); box-shadow: 0 0 0 2px var(--ok-bg); }
  article[data-decision="rejected"] { opacity: .55; }
  article > header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
  h2 { font-size: 20px; margin: 2px 0; } .when { font-weight: 600; color: var(--teal); font-size: 14px; } .meta { color: var(--muted); font-size: 14px; }
  .decide { display: flex; gap: 8px; } .decide button { font: inherit; padding: 8px 18px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--ink); cursor: pointer; }
  .decide button[disabled] { opacity: .4; cursor: not-allowed; }
  article[data-decision="approved"] [data-d="approved"] { background: var(--ok); color: #fff; border-color: var(--ok); }
  article[data-decision="rejected"] [data-d="rejected"] { background: var(--block); color: #fff; border-color: var(--block); }
  .media { display: flex; gap: 10px; overflow-x: auto; margin: 16px 0; padding-bottom: 6px; }
  .media img { height: 300px; border-radius: 8px; border: 1px solid var(--border); flex: none; }
  .media video { height: 420px; border-radius: 12px; background: #000; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; } @media (max-width: 760px) { .cols { grid-template-columns: 1fr; } .media img { height: 220px; } }
  h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 8px 0; }
  details { border: 1px solid var(--border); border-radius: 10px; margin-bottom: 8px; } summary { padding: 8px 12px; cursor: pointer; font-weight: 600; }
  .cols > section { min-width: 0; } pre, li, .meta { overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; font: 14px/1.5 system-ui, sans-serif; margin: 0; padding: 0 12px 12px; color: var(--body); }
  ul { padding-left: 0; list-style: none; margin: 0 0 12px; } li { margin-bottom: 6px; font-size: 14px; }
  .checks li { padding: 8px 10px; border-radius: 8px; } .checks .warn { background: var(--warn-bg); color: var(--warn); } .checks .block { background: var(--block-bg); color: var(--block); } .checks .ok { background: var(--ok-bg); color: var(--ok); }
  .facts small { display: block; color: var(--muted); font-size: 12px; } ol { padding-left: 20px; font-size: 14px; }
  .note { font-size: 13px; color: var(--muted); } .empty { color: var(--muted); }
  textarea { width: 100%; min-height: 60px; font: inherit; font-size: 14px; border: 1px solid var(--border); border-radius: 10px; padding: 8px; background: var(--surface); color: var(--ink); }
</style></head><body><main>
  <h1>Social drafts: week of ${esc(week)}</h1>
  <p class="lead">${briefs.length} posts · ${counts["needs-review"] ?? 0} to review · ${counts.blocked ?? 0} blocked. Nothing is published until it is approved here and imported into the scheduler.</p>
  <div class="bar"><button class="primary" id="save">Save decisions</button><span class="meta" id="tally"></span></div>
  ${briefs.map((b) => card(b, dir)).join("\n")}
</main>
<script>
  const KEY = "findway-social-${esc(week)}";
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch {}
  const posts = [...document.querySelectorAll("article")];
  function tally() {
    const a = posts.filter(p => p.dataset.decision === "approved").length, r = posts.filter(p => p.dataset.decision === "rejected").length;
    document.getElementById("tally").textContent = a + " approved, " + r + " rejected, " + (posts.length - a - r) + " undecided";
  }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} }
  for (const p of posts) {
    const s = saved[p.id] || {};
    if (s.decision) p.dataset.decision = s.decision;
    const notes = p.querySelector("textarea"); notes.value = s.notes || "";
    notes.addEventListener("input", () => { saved[p.id] = { ...saved[p.id], notes: notes.value }; store(); });
    p.querySelectorAll(".decide button").forEach(btn => btn.addEventListener("click", () => {
      const d = p.dataset.decision === btn.dataset.d ? "" : btn.dataset.d;
      p.dataset.decision = d; saved[p.id] = { ...saved[p.id], decision: d }; store(); tally();
    }));
  }
  document.getElementById("save").addEventListener("click", () => {
    const out = posts.map(p => ({ id: p.id, decision: p.dataset.decision || "undecided", notes: (saved[p.id] || {}).notes || "" }));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ week: "${esc(week)}", decisions: out }, null, 2)], { type: "application/json" }));
    a.download = "decisions.json"; a.click();
  });
  tally();
</script></body></html>`
}
