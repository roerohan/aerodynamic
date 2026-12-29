// Time per frame, and the score of a drawn picture.
import { readFileSync } from 'node:fs'
import { session, judge, mask, SIDE, SHARP } from '../public/engine.js'
const make = (width, lead) => session(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../public/tunnel.wasm', import.meta.url))), {}), width, lead)
let s = make()
const art = (bg, inside) => { const p = new Uint8Array(SIDE * SIDE * 4); for (let i = 0; i < SIDE * SIDE; i++) p.set(inside(i % SIDE, i / SIDE | 0) ? [200, 40, 40, 255] : bg(i), i * 4); return p }
const round = (x, y) => Math.hypot(x - 384, y - 384) < 270
const check = (name, ok) => { console.log(ok ? 'ok  ' : 'FAIL', name); if (!ok) process.exitCode = 1 }
check('flat background is cut', s.cut(art(() => [250, 250, 250, 255], round)).how === 2)
check('busy background is refused', s.cut(art(i => [i * 7 % 255, i * 31 % 255, i % 255, 255], round)).how === 0)
check('one flat colour is refused', s.cut(art(() => [9, 9, 9, 255], () => false)).how === 0)
check('transparent picture is kept', s.cut(art(() => [0, 0, 0, 0], round)).how === 1)
check('empty picture is refused', s.load(new Uint8Array(SHARP * SHARP * 4)) === null)
const cut = mask(new Uint8Array(SHARP * SHARP * 4), s.cut(art(() => [250, 250, 250, 255], round)).rgba)
const play = () => { console.log('   placed', s.load(cut)); let r, n = 0; const t = performance.now(); while (!r) { r = s.blow().result; n++ } console.log(`   ${n} frames, ${((performance.now() - t) / n).toFixed(1)} ms each`, r); return r }
const one = play(), two = play()
check('the same picture scores the same', one.drag === two.drag)
const paint = () => { const t = performance.now(); for (let i = 0; i < 20; i++) s.draw(); console.log(`   paint ${((performance.now() - t) / 20).toFixed(1)} ms`) }
paint()
for (const [width, lead] of [[1750, 220], [2000, 0], [2800, 220]]) { s = make(width, lead); console.log('width', width); check('sharper smoke keeps the score', play().drag === one.drag); paint() }

check('reference scores stay anchored', judge(1.30).score === 95 && judge(3.80).score === 27)
const scores = Array.from({ length: 601 }, (_, i) => judge(i / 100).score)
check('less drag never scores worse', scores.every((n, i) => n >= 0 && n <= 100 && (!i || n <= scores[i - 1])))
const sample = [1.69, 1.91, 2.37, 2.64, 2.84, 2.94, 3.29, 3.44, 3.46, 3.50].map(judge)
check('portrait sample has varied verdicts', new Set(sample.map(r => r.level)).size >= 7)
check('parachute reserved for cup-like drag', !judge(3.5).verdict.includes('parachute') && judge(3.8).verdict === 'You are a parachute.')
