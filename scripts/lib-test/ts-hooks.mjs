// Module hooks that let the plain-node tests under scripts/ import the app's
// TypeScript modules in src/lib directly, so a test exercises the real shipped
// function instead of a transcribed copy that can silently drift from it.
//
// Two things are needed, and Node's built-in type stripping supplies neither:
//
//   * TypeScript's extensionless relative imports ("./types") are not valid
//     ESM specifiers, so `resolve` appends the extension.
//   * `import { Waypoint, FloorNaming } from "./types"` names types, not
//     values. Stripping alone leaves the import standing, and types.ts has no
//     runtime exports to satisfy it. `load` therefore transpiles through
//     TypeScript itself (already a devDependency), which elides imports left
//     unused in value positions.
import { existsSync, statSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { fileURLToPath, pathToFileURL } from "node:url"
import ts from "typescript"

// tsconfig's "@/..." alias for src/, so a module under src/lib that reaches a
// sibling through the alias loads the same way as one using a relative path.
const SRC = new URL("../../src/", import.meta.url)

const isDir = (url) => statSync(fileURLToPath(url)).isDirectory()

export async function resolve(specifier, context, nextResolve) {
  // import(fileURLToPath(...)) hands over a plain path. On Linux that resolves
  // as a file; on Windows "C:\\…" reads as a URL whose scheme is "c:", and the
  // load below then fails with ERR_INVALID_URL_SCHEME. Make it a file URL.
  if (/^[a-zA-Z]:[\\/]/.test(specifier)) specifier = pathToFileURL(specifier).href
  if (specifier.startsWith("@/")) {
    const target = new URL(specifier.slice(2), SRC)
    // A folder imports its index, as TypeScript and Next resolve it.
    for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx", ""]) {
      const candidate = new URL(target.href + ext)
      if (existsSync(fileURLToPath(candidate)) && !isDir(candidate)) return nextResolve(candidate.href, context)
    }
  }
  if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
    for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
      const candidate = new URL(specifier + ext, context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return nextResolve(specifier + ext, context)
    }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  // `import data from "./x.json"`, as TypeScript and Next allow it: plain Node
  // asks for `with { type: "json" }`.
  if (/\.json$/.test(url) && context.importAttributes?.type !== "json") {
    return { format: "module", source: `export default ${await readFile(fileURLToPath(url), "utf8")}`, shortCircuit: true }
  }
  if (!/\.tsx?$/.test(url)) return nextLoad(url, context)
  const path = fileURLToPath(url)
  const { outputText } = ts.transpileModule(await readFile(path, "utf8"), {
    fileName: path,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
    },
  })
  return { format: "module", source: outputText, shortCircuit: true }
}
