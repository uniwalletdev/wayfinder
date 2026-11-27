// Checks the app's screen text in other languages (src/lib/i18n/strings.ts):
// every tr("…") written in a component has a translation in all six
// languages, each keeping the English's {placeholders}, and none is empty.
//
// Run: node scripts/lib-test/screen-text.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"
import { readFileSync, readdirSync } from "node:fs"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)

const { SCREEN_TEXT, translate } = await import("../../src/lib/i18n/strings.ts")
const LANGS = ["pl", "ro", "pa", "ur", "bn", "ar"]
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",")

const dir = new URL("../../src/components/", import.meta.url)
const used = new Map()
for (const f of readdirSync(dir, { recursive: true })) {
  if (!/\.tsx?$/.test(f)) continue
  const src = readFileSync(new URL(f, dir), "utf8")
  for (const m of src.matchAll(/\btr\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`$]*`)/g)) used.set(JSON.parse(m[1][0] === '"' ? m[1] : `"${m[1].slice(1, -1).replace(/"/g, '\\"')}"`), f)
}
for (const f of ["../lib/send-feedback.ts"]) {
  const src = readFileSync(new URL(f, dir), "utf8")
  for (const m of src.matchAll(/\btr\(\s*("(?:[^"\\]|\\.)*")/g)) used.set(JSON.parse(m[1]), f)
}

test("every text on screen has every language", () => {
  assert.ok(used.size > 0)
  const missing = [...used].filter(([en]) => !SCREEN_TEXT[en]).map(([en, f]) => `${f}: ${en}`)
  assert.deepEqual(missing, [])
})

test("translations are complete and keep their placeholders", () => {
  for (const [en, t] of Object.entries(SCREEN_TEXT)) {
    for (const l of LANGS) {
      assert.ok(t[l]?.trim(), `${en} [${l}] empty`)
      assert.equal(holes(t[l]), holes(en), `${en} [${l}] placeholders`)
    }
  }
})

test("English and unknown text show as written", () => {
  assert.equal(translate("Hello {n}", "en", { n: 2 }), "Hello 2")
  assert.equal(translate("Not in the dictionary", "pl"), "Not in the dictionary")
})
