// Draws the 192×192 trophy PNG used for the manifest and push notifications (no dependencies).
// Usage: node scripts/make-icon.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const S = 192
const px = new Uint8Array(S * S * 4)
const BG = [13, 12, 18]
const GOLD = [245, 190, 40]
const SHADE = [200, 140, 20]

function inTrophy(x, y) {
  // Cup: a bowl (half ellipse) on top.
  const cx = 96
  if (y >= 40 && y <= 104) {
    const dy = (y - 40) / 64
    const half = 52 * Math.sqrt(Math.max(0, 1 - dy * dy * dy))
    if (Math.abs(x - cx) <= half) return y < 52 ? 'shade' : 'gold'
  }
  // Handles: rings on both sides.
  for (const hx of [40, 152]) {
    const d = Math.hypot(x - hx, y - 66)
    if (d >= 13 && d <= 21 && (hx < 96 ? x < hx + 4 : x > hx - 4)) return 'gold'
  }
  if (y > 104 && y <= 128 && Math.abs(x - cx) <= 8 + (y - 104) * 0.15) return 'gold' // stem
  if (y > 128 && y <= 140 && Math.abs(x - cx) <= 30) return 'gold' // plinth
  if (y > 140 && y <= 154 && Math.abs(x - cx) <= 42) return 'shade' // base
  return null
}

for (let y = 0; y < S; y += 1) {
  for (let x = 0; x < S; x += 1) {
    // Rounded-square background.
    const r = 36
    const qx = Math.max(r - x, x - (S - 1 - r), 0)
    const qy = Math.max(r - y, y - (S - 1 - r), 0)
    const inside = Math.hypot(qx, qy) <= r
    const part = inside ? inTrophy(x, y) : null
    const color = part === 'gold' ? GOLD : part === 'shade' ? SHADE : BG
    const i = (y * S + x) * 4
    px.set([...color, inside ? 255 : 0], i)
  }
}

function crc32(buf) {
  let c
  let crc = 0xffffffff
  for (let n = 0; n < buf.length; n += 1) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(S, 0)
ihdr.writeUInt32BE(S, 4)
ihdr.set([8, 6, 0, 0, 0], 8)
const raw = Buffer.alloc(S * (S * 4 + 1))
for (let y = 0; y < S; y += 1) {
  raw[y * (S * 4 + 1)] = 0
  Buffer.from(px.buffer, y * S * 4, S * 4).copy(raw, y * (S * 4 + 1) + 1)
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
])
writeFileSync(new URL('../public/icon-192.png', import.meta.url), png)
console.log('Wrote public/icon-192.png')
