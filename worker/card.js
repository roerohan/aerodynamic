// The preview X shows for a shared link. X crops to 1.91:1 and puts its own label over the bottom-left
// corner, so the words are at the top and right and that corner stays empty.
import { session, judge, SHARP, VERDICTS } from '../public/engine.js'
import { decode, encode } from './png.js'

const W = 1200, H = 628
const TUNNEL = 1800, LEFT = 130, TOP = (TUNNEL / 2 - H) / 2 // the part of the tunnel that shows
// lettering.png, made by test/lettering.mjs: a row of digits, then one line for each verdict,
// then "out of 100" and the headline.
export const LETTERS = { cardWidth: W, digit: 150, tall: 300, line: 92, wide: 1800 }

// The visitor's browser has already run the simulation, which would take the Worker half a minute, so
// this only draws its snapshot. `lettering` is the bytes of lettering.png. Without `drag`, the card
// shows the headline instead of a score.
export async function drawCard(instance, rgba, lettering, snapshot, drag) {
  const wind = session(instance, TUNNEL), spot = wind.load(rgba)
  if (!spot) return null
  wind.replay(snapshot)
  const all = wind.draw(), canvas = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    const from = ((y + TOP) * TUNNEL + LEFT) * 4, fade = Math.max(0, 1 - y / 190) * .8
    canvas.set(all.subarray(from, from + W * 4), y * W * 4)
    if (fade) for (let i = y * W * 4; i < (y + 1) * W * 4; i++) if (i % 4 < 3) canvas[i] *= 1 - fade
  }
  const put = (x, y, red) => stamp(canvas, rgba, SHARP, 0, 0, SHARP, SHARP, spot.x - LEFT + x, spot.y - TOP + y, spot.size / SHARP, red, red ? 2 : 5)
  for (let k = 0; k < 12; k++) put(Math.cos(k * Math.PI / 6) * 4, Math.sin(k * Math.PI / 6) * 4, true)
  put(0, 0)

  const { rgba: ink } = await decode(lettering), { digit, tall, line, wide } = LETTERS
  const row = (n, x, y) => stamp(canvas, ink, wide, 0, tall + n * line, wide, line, x, y, 1)
  if (drag === undefined) row(VERDICTS.length + 1, 0, 30)
  else {
    const result = judge(drag), digits = String(result.score)
    row(result.level, 44, 30)
    ;[...digits].forEach((d, i) => stamp(canvas, ink, wide, d * digit, 0, digit, tall, W - 44 - (digits.length - i) * digit, 160, 1))
    row(VERDICTS.length, W - 48 - wide, 462) // right-aligned in the lettering
  }
  return encode(canvas, W, H)
}

// Draws part of a picture onto the canvas, averaging n x n samples. `red` draws its outline colour.
function stamp(to, from, stride, sx, sy, sw, sh, dx, dy, scale, red, n = 1) {
  const all = 255 * n * n
  for (let y = Math.max(0, Math.floor(dy)); y < Math.min(H, dy + sh * scale); y++) for (let x = Math.max(0, Math.floor(dx)); x < Math.min(W, dx + sw * scale); x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let k = 0; k < n * n; k++) {
      const u = Math.floor((x + (k % n + .5) / n - dx) / scale), v = Math.floor((y + ((k / n | 0) + .5) / n - dy) / scale)
      if (u < 0 || v < 0 || u >= sw || v >= sh) continue
      const i = ((sy + v) * stride + sx + u) * 4, o = from[i + 3]
      r += from[i] * o; g += from[i + 1] * o; b += from[i + 2] * o; a += o
    }
    if (!a) continue
    if (red) { r = a * 230; g = a * 18; b = a * 40 }
    const i = (y * W + x) * 4, k = a / all
    to[i] = to[i] * (1 - k) + r / all; to[i + 1] = to[i + 1] * (1 - k) + g / all; to[i + 2] = to[i + 2] * (1 - k) + b / all
  }
}
