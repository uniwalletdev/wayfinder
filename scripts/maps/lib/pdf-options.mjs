// Options every pdfjs getDocument() call here passes.
//
// Some PDFs keep their map picture in JBIG2 or JPEG 2000, which pdfjs decodes
// with small WebAssembly modules shipped in pdfjs-dist/wasm/. In Node it only
// finds them when told where they are; without it those pictures come out
// blank ("JBig2 failed to initialize", "OpenJPEG failed to initialize").
import { createRequire } from "module"
import { dirname, join } from "path"

let wasmUrl = null
try {
  wasmUrl = join(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "wasm").replace(/\\/g, "/") + "/"
} catch {
  // pdfjs-dist not installed: the import of pdfjs itself will say so.
}

export const PDF_OPTIONS = { useSystemFonts: true, ...(wasmUrl ? { wasmUrl } : {}) }
