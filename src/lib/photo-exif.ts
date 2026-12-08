import type { Coordinates } from "./types"

// Where a photo was taken, from the GPS tags a phone camera writes into a JPEG
// (EXIF). Read on the phone before the photo is shrunk, which drops them.
// Null when the photo has none: many phones leave the location out of a photo
// shared to a web page or app unless the person chooses to include it.
export function gpsFromJpeg(bytes: Uint8Array): Coordinates | null {
  try {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let at = 2
    while (at + 4 <= bytes.length) {
      if (bytes[at] !== 0xff) return null
      const marker = bytes[at + 1]
      // Start of the picture itself: no EXIF before it.
      if (marker === 0xda || marker === 0xd9) return null
      const size = view.getUint16(at + 2)
      if (marker === 0xe1 && size >= 8 && String.fromCharCode(...bytes.subarray(at + 4, at + 10)) === "Exif\0\0") {
        return gpsFromTiff(view, at + 10, Math.min(bytes.length, at + 2 + size))
      }
      at += 2 + size
    }
    return null
  } catch {
    return null
  }
}

function gpsFromTiff(view: DataView, start: number, end: number): Coordinates | null {
  const order = view.getUint16(start)
  if (order !== 0x4949 && order !== 0x4d4d) return null
  const le = order === 0x4949
  const u16 = (o: number) => view.getUint16(start + o, le)
  const u32 = (o: number) => view.getUint32(start + o, le)
  const inside = (o: number, n: number) => start + o >= start && start + o + n <= end
  if (!inside(0, 8) || u16(2) !== 42) return null

  // The tags of one directory, by number: where each value is (from the
  // start of the TIFF block, like every offset in it).
  const entries = (dir: number) => {
    const out = new Map<number, { type: number; count: number; value: number }>()
    if (!inside(dir, 2)) return out
    const n = u16(dir)
    for (let i = 0; i < n && inside(dir + 2 + i * 12, 12); i++) {
      const e = dir + 2 + i * 12
      out.set(u16(e), { type: u16(e + 2), count: u32(e + 4), value: e + 8 })
    }
    return out
  }
  const gpsPointer = entries(u32(4)).get(0x8825)
  if (!gpsPointer) return null
  const gps = entries(u32(gpsPointer.value))

  // N/S, E/W: ASCII, short enough to sit in the entry itself.
  const ref = (tag: number) => {
    const e = gps.get(tag)
    return e && e.type === 2 ? String.fromCharCode(view.getUint8(start + e.value)) : null
  }
  // Degrees, minutes, seconds: three fractions, kept elsewhere in the file.
  const dms = (tag: number) => {
    const e = gps.get(tag)
    if (!e || e.type !== 5 || e.count < 3) return null
    const off = u32(e.value)
    if (!inside(off, 24)) return null
    const part = (i: number) => {
      const den = u32(off + i * 8 + 4)
      return den ? u32(off + i * 8) / den : 0
    }
    return part(0) + part(1) / 60 + part(2) / 3600
  }
  const lat = dms(2)
  const lng = dms(4)
  if (lat == null || lng == null) return null
  const latRef = ref(1)
  const lngRef = ref(3)
  const out = { lat: latRef === "S" ? -lat : lat, lng: lngRef === "W" ? -lng : lng }
  // 0,0 is what an empty GPS block reads as.
  if (!Number.isFinite(out.lat) || !Number.isFinite(out.lng) || Math.abs(out.lat) > 90 || Math.abs(out.lng) > 180 || (out.lat === 0 && out.lng === 0)) return null
  return { lat: Math.round(out.lat * 1e6) / 1e6, lng: Math.round(out.lng * 1e6) / 1e6 }
}
