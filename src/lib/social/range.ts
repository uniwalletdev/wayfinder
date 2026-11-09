// The byte range a video player asks for. Pure, for the media route and its tests.

// "bytes=0-1023" against a file of `size` bytes, or null when absent or not
// one satisfiable range.
export function parseRange(header: string | null, size: number, maxChunk = 2 * 1024 * 1024): { start: number; end: number } | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2])) return null
  let start: number
  let end: number
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  }
  if (start > end || start >= size) return null
  return { start, end: Math.min(end, start + maxChunk - 1) }
}
