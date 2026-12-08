// Checks reading where a photo was taken from the GPS tags a phone camera
// writes into a JPEG (src/lib/photo-exif.ts), sent with a wall-map photo.
//
// Run: node scripts/lib-test/photo-exif.test.mjs
import { register } from "node:module"
import assert from "node:assert/strict"
import test from "node:test"

register(new URL("./ts-hooks.mjs", import.meta.url), import.meta.url)
const { gpsFromJpeg } = await import("../../src/lib/photo-exif.ts")

// A JPEG's start: a JFIF block, then EXIF with a GPS block, then the picture.
function jpeg({ le = true, lat, lng, latRef = "N", lngRef = "W", gps = true } = {}) {
  const t = new DataView(new ArrayBuffer(128))
  const w16 = (o, v) => t.setUint16(o, v, le)
  const w32 = (o, v) => t.setUint32(o, v, le)
  t.setUint8(0, le ? 0x49 : 0x4d)
  t.setUint8(1, le ? 0x49 : 0x4d)
  w16(2, 42)
  w32(4, 8)
  // IFD0: one entry, the GPS pointer (or another tag).
  w16(8, 1)
  w16(10, gps ? 0x8825 : 0x010f)
  w16(12, 4)
  w32(14, 1)
  w32(18, 26)
  w32(22, 0)
  // GPS IFD at 26: refs inline, the fractions at 80 and 104.
  w16(26, 4)
  const entry = (i, tag, type, count, put) => {
    const o = 28 + i * 12
    w16(o, tag)
    w16(o + 2, type)
    w32(o + 4, count)
    put(o + 8)
  }
  entry(0, 1, 2, 2, (o) => t.setUint8(o, latRef.charCodeAt(0)))
  entry(1, 2, 5, 3, (o) => w32(o, 80))
  entry(2, 3, 2, 2, (o) => t.setUint8(o, lngRef.charCodeAt(0)))
  entry(3, 4, 5, 3, (o) => w32(o, 104))
  w32(76, 0)
  const dms = (o, d) => {
    const deg = Math.floor(d)
    const minF = (d - deg) * 60
    const min = Math.floor(minF)
    w32(o, deg), w32(o + 4, 1), w32(o + 8, min), w32(o + 12, 1), w32(o + 16, Math.round((minF - min) * 60 * 10000)), w32(o + 20, 10000)
  }
  dms(80, lat)
  dms(104, lng)
  const tiff = new Uint8Array(t.buffer)
  const exif = [..."Exif\0\0"].map((c) => c.charCodeAt(0))
  const app1 = [0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 0xff, ...exif, ...tiff]
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...Array(14).fill(0)]
  return new Uint8Array([0xff, 0xd8, ...app0, ...app1, 0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9])
}

test("a photo's location is read, either byte order", () => {
  for (const le of [true, false]) {
    const at = gpsFromJpeg(jpeg({ le, lat: 53.896094, lng: 1.956369 }))
    assert.ok(Math.abs(at.lat - 53.896094) < 1e-5 && Math.abs(at.lng + 1.956369) < 1e-5, JSON.stringify(at))
  }
})

test("south and east are signed", () => {
  const at = gpsFromJpeg(jpeg({ lat: 33.8688, lng: 151.2093, latRef: "S", lngRef: "E" }))
  assert.ok(at.lat < -33.86 && at.lng > 151.2)
})

test("no location, or not a JPEG, reads as none", () => {
  assert.equal(gpsFromJpeg(jpeg({ lat: 51.5, lng: 0.1, gps: false })), null)
  assert.equal(gpsFromJpeg(jpeg({ lat: 0, lng: 0 })), null)
  assert.equal(gpsFromJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null)
  assert.equal(gpsFromJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00])), null)
  // Cut short inside the EXIF block.
  assert.equal(gpsFromJpeg(jpeg({ lat: 51.5, lng: 0.1 }).slice(0, 60)), null)
})
