// Draws the share card's lettering and the home page's preview: node test/lettering.mjs
import puppeteer from 'puppeteer-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { SHARP, session, VERDICTS } from '../public/engine.js'
import { drawCard, LETTERS } from '../worker/card.js'
import { decode } from '../worker/png.js'
const read = f => readFileSync('public/' + f), lines = VERDICTS.map(([, text]) => text)
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }), p = await b.newPage()
const [ink, drop] = await p.evaluate(async (font, ink, lines, { cardWidth, digit, tall, line, wide }, SHARP, art) => {
  const f = new FontFace('B', `url(data:font/woff2;base64,${font})`, {}); document.fonts.add(await f.load())
  document.body.innerHTML = ink
  const c = Object.assign(document.createElement('canvas'), { width: wide, height: tall + line * (lines.length + 2) }), g = c.getContext('2d')
  const put = (text, size, x, y) => { g.font = size + 'px B'; g.filter = 'url(#ink)'; g.fillText(text, x, y) }
  g.fillStyle = '#ff2a3c'; g.textAlign = 'center'
  for (let i = 0; i < 10; i++) put(i, 310, i * digit + digit / 2, tall - 14)
  g.textAlign = 'left'; g.fillStyle = '#f6e6df'
  lines.forEach((l, i) => put(l.toUpperCase(), 78, 4, tall + i * line + 78))
  const headline = 'HOW AERODYNAMIC IS YOUR PROFILE PICTURE?'
  g.textAlign = 'center'
  g.font = '70px B'
  const size = Math.floor(70 * (cardWidth - 144) / g.measureText(headline).width)
  put(headline, size, cardWidth / 2, tall + (lines.length + 1) * line + 74)
  g.textAlign = 'right'; put('OUT OF 100', 50, wide - 4, tall + lines.length * line + 60)
  const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const d = surface(SHARP, SHARP); d.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(new Function('surface', 'SHARP', art + '; return drop()')(surface, SHARP)), SHARP, SHARP), 0, 0)
  return [c.toDataURL(), d.toDataURL()]
}, read('fonts/anton.woff2').toString('base64'), /<svg[^]*?<\/svg>/.exec(read('index.html'))[0], lines, LETTERS, SHARP, /function drop\(\) \{[^]*?\n\}/.exec(read('page.js'))[0])
await b.close()
const bytes = url => new Uint8Array(Buffer.from(url.split(',')[1], 'base64'))
writeFileSync('public/lettering.png', bytes(ink))
const { rgba } = await decode(bytes(drop))
const engine = () => new WebAssembly.Instance(new WebAssembly.Module(read('tunnel.wasm'))), wind = session(engine(), 1800)
wind.load(rgba)
while (!wind.blow().result);
writeFileSync('public/og.png', await drawCard(engine(), rgba, bytes(ink), wind.snapshot()))
console.log('drew', lines.length, 'verdicts and the home preview')
