// Drag on known shapes, and a stress run on awkward ones: node test/physics.mjs [shapes|fuzz N OFFSET]
import { readFileSync } from 'node:fs'
import { engine, tunnel, NX, NY, CELLS, WIND } from '../public/engine.js'
const mod = new WebAssembly.Module(readFileSync(new URL('../public/tunnel.wasm', import.meta.url)))
if (WebAssembly.Module.imports(mod).length) throw Error('The engine must not import anything')
const cx = 135, cy = 120, R = 36
const [mode = 'shapes', count = 6, offset = 0] = process.argv.slice(2)
const known = {
  teardrop: (x, y) => { const t = (x + 54) / 180; return t > 0 && t < 1 && Math.abs(y) < R * 2.6 * Math.sqrt(t) * (1 - t) },
  cylinder: (x, y) => x * x + y * y < R * R,
  square: (x, y) => Math.abs(x) < R && Math.abs(y) < R,
  plate: (x, y) => Math.abs(x) < 3 && Math.abs(y) < R,
  cup: (x, y) => { const r = Math.hypot(x, y); return r < R && r > R - 5 && x > -4 },
}
function random(seed) {
  let s = seed * 7919 + 1; const r = () => (s = (s * 48271) % 2147483647) / 2147483647
  const parts = Array.from({ length: 3 + r() * 9 | 0 }, () => [r() * 60 - 30, r() * 60 - 30, 1 + r() * 16, 1 + r() * 30, r() * 3.14])
  return (x, y) => Math.abs(x) < R && Math.abs(y) < R && parts.some(([px, py, a, b, t]) => { const dx = x - px, dy = y - py, u = dx * Math.cos(t) + dy * Math.sin(t), v = dy * Math.cos(t) - dx * Math.sin(t); return Math.abs(u) < a && Math.abs(v) < b })
}
const shapes = mode === 'fuzz' ? Object.fromEntries(Array.from({ length: +count }, (_, i) => ['random' + (+offset + i), random(+offset + i + 1)])) : known
let failed = 0
for (const [name, inside] of Object.entries(shapes)) {
  const t = tunnel(engine(new WebAssembly.Instance(mod, {})))
  const s = t.solid.data; let top = NY, bot = 0
  for (let y = 0; y < NY; y++) for (let x = 2; x < NX - 2; x++) if (inside(x - cx + .5, y - cy + .5)) { s[y * NX + x] = 1; top = Math.min(top, y); bot = Math.max(bot, y) }
  const H = bot - top + 1; t.start()
  const t0 = performance.now(), hist = []; let peak = 0
  for (let i = 0; i < 60; i++) { hist.push(t.run(200)[0]); t.velocity(); for (const q of t.vel.data) if (!(Math.abs(q) <= peak)) peak = Math.abs(q) }
  const ms = performance.now() - t0, cd = h => 2 * h.reduce((q, v) => q + v, 0) / h.length / (WIND * WIND * H)
  const ok = peak < 0.45 && cd(hist.slice(12)) > 0; if (!ok) failed++
  console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(9), 'H', H, 'drag over time', [12, 24, 36, 48].map(i => cd(hist.slice(i, i + 12)).toFixed(2)).join(' '), '| score window', cd(hist.slice(12, 35)).toFixed(2), '| peak', (peak / WIND).toFixed(1) + 'x wind', (12000 * CELLS / ms / 1000).toFixed(0), 'MLUPS')
}
process.exit(failed ? 1 : 0)
