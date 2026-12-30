// Drives the page in Chrome against `npm run dev`: node test/browser.mjs [output folder]
import puppeteer from 'puppeteer-core'
import { writeFileSync, readFileSync, existsSync, mkdtempSync } from 'node:fs'
const out = process.argv[2] ?? '.', site = process.env.SITE ?? 'http://localhost:8799', who = process.env.WHO ?? 'jack', id = process.env.ID ?? '1661201415899951105-azNjKOSH.jpg'
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
let bad = 0
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) bad++ }
const open = async (path, w, h, mobile, slow) => {
  const p = await (await b.createBrowserContext()).newPage()
  p.on('pageerror', e => check('no page error', false, e.message)); p.on('console', m => m.type() === 'error' && console.log('   console:', m.text()))
  await p.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
  if (slow) { await p.setRequestInterception(true); p.on('request', r => setTimeout(() => r.continue(), r.url().endsWith('.wasm') ? 3000 : 0)) } // picks a file before the engine is there
  await p.goto(site + path); return p
}
// `wrangler dev` writes the live address into the page's tags, so cards are looked up on `site`.
const scored = p => p.waitForFunction(() => !document.getElementById('share').hidden, { timeout: 45000 })
const fps = p => p.evaluate(() => new Promise(r => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t < 2000 ? requestAnimationFrame(f) : r(n / 2) }; f() }))
const text = (p, id) => p.$eval('#' + id, e => e.textContent)
await Promise.all([
  (async () => {
    const p = await open(`/u/${who}?p=${id}`, 1360, 900); await scored(p)
    check('shared link scores', (await text(p, 'about')).startsWith('Drag coefficient'), `${await text(p, 'number')} ${await text(p, 'verdict')}`)
    check('post link', (await p.$eval('#post', a => a.href)).includes(who))
    await p.click('#info')
    check('privacy opens', await p.$eval('#privacy', e => e.matches(':popover-open')))
    await p.keyboard.press('Escape')
    await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { write: async ([item]) => { window.size = (await createImageBitmap(await item.getType('image/png'))).width } } }))
    await p.click('#post'); await p.waitForSelector('#compose[open]')
    check('square post', await p.evaluate(async () => {
      const img = document.querySelector('#preview'); await img.decode()
      return window.size === 1600 && img.naturalWidth === img.naturalHeight && document.querySelector('#draft').href === document.querySelector('#post').href
    }))
    await p.click('#close')
    console.log('   fps', await fps(p))
    await p.screenshot({ path: `${out}/desktop.png` })
    const dir = mkdtempSync(out + '/saved-'), cdp = await p.createCDPSession(), file = n => ['png', 'mp4', 'webm'].map(x => `${dir}/aerodynamic.${x}`).find(f => f.endsWith(n) && existsSync(f))
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, browserContextId: p.browserContext().id })
    await p.click('#still'); await p.click('#video'); await new Promise(r => setTimeout(r, 11000))
    check('picture saved', !!file('png'), file('png')); check('video saved', !!(file('mp4') ?? file('webm')), `${file('mp4') ?? file('webm')} ${readFileSync(file('mp4') ?? file('webm')).length >> 10} KB`)
    const link = await p.$eval('#post', a => new URL(a.href).searchParams.get('url')), card = /twitter:image" content="([^"]+)/.exec(await (await fetch(link, { headers: { 'User-Agent': 'Twitterbot/1.0' } })).text())[1].replace(/^https?:\/\/[^/]+/, site), r = await fetch(card, { headers: { 'User-Agent': 'Twitterbot/1.0' } })
    writeFileSync(`${out}/card.png`, Buffer.from(await r.arrayBuffer())); check('the posted link has its card', r.ok && r.url === card && card.includes('/card/'), card)
  })(),
  ...[['phone', 390, 844], ['small', 360, 640], ['side', 844, 390], ['tablet', 820, 1180]].map(async ([name, w, h]) => {
    const p = await open(`/u/${who}?p=${id}`, w, h, true); await scored(p)
    if (name === 'phone') { const cpu = await p.createCDPSession(); await cpu.send('Emulation.setCPUThrottlingRate', { rate: 4 }); console.log('   phone fps at a quarter of this speed, with the other tests running', await fps(p)); await cpu.send('Emulation.setCPUThrottlingRate', { rate: 1 }) }
    await p.screenshot({ path: `${out}/${name}.png` })
    if (name === 'phone') {
      await p.evaluate(() => {
        navigator.canShare = () => true
        navigator.share = async data => { const img = await createImageBitmap(data.files[0]); window.square = img.width === 1600 && img.height === 1600 && data.text.includes('/u/') }
      })
      await p.click('#post'); await p.waitForFunction(() => window.square)
      check('phone shares square file and link', true)
    }
    const m = await p.evaluate(() => {
      // Where the picture really is, without the see-through part of its square.
      const seen = c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, r = c.getBoundingClientRect(), k = r.width / c.width; let l = 1e9, t = 1e9, x = 0, y = 0
        for (let i = 3; i < d.length; i += 4) if (d[i] > 127) { const u = (i >> 2) % c.width, v = (i >> 2) / c.width | 0; l = Math.min(l, u); x = Math.max(x, u); t = Math.min(t, v); y = Math.max(y, v) }
        return { left: r.left + l * k, right: r.left + x * k, top: r.top + t * k, bottom: r.top + y * k }
      }
      const box = q => document.querySelector(q).getBoundingClientRect(), pic = seen(document.querySelector('#subject')), hits = q => { const r = document.createRange(); r.selectNodeContents(document.querySelector(q)); return [...r.getClientRects()].some(t => t.right > pic.left && t.left < pic.right && t.bottom - t.height * .18 > pic.top && t.top + t.height * .18 < pic.bottom) }
      return { top: box("main").top, middle: Math.abs((pic.left + pic.right) / 2 - innerWidth / 2) < 3, clear: !hits('h2') && !hits('h1') && !hits('#number'), wide: document.documentElement.scrollWidth <= innerWidth, seen: pic.left > -9 && pic.right < innerWidth + 9, tall: Math.round(box('main').height), small: [...document.querySelectorAll('main button, main a, main .link')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43).length }
    })
    check(`${name}: fits, picture in view, easy to tap`, m.wide && m.middle && m.clear && m.seen && !m.small && m.tall <= h + 1 && m.top === 0, JSON.stringify(m))
    await p.$eval('#handle', e => { e.value = 'wwwwwwwwwwwwwww'; e.dispatchEvent(new Event('input')) })
    check(`${name}: longest name fits`, await p.evaluate(() => document.querySelector('.who').getBoundingClientRect().right <= innerWidth))
  }),
  (async () => {
    const p = await open('/', 900, 800)
    await p.type('#handle', 'not a name!'); await p.click('#ask button'); check('bad username explained', /up to 15/.test(await text(p, 'status')))
    await p.$eval('#handle', e => e.value = ''); await p.type('#handle', 'https://x.com/cloudflare'); await p.click('#ask button'); await scored(p)
    check('username lookup', p.url().includes('/u/cloudflare?p='), `${await text(p, 'number')} ${await text(p, 'verdict')}`); await p.screenshot({ path: `${out}/lookup.png` })
  })(),
  (async () => {
    const p = await open('/', 900, 800, false, true)
    const art = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 500; const g = c.getContext('2d'); for (let i = 0; i < 9000; i++) { g.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`; g.fillRect(Math.random() * 300, Math.random() * 500, 9, 9) } return c.toDataURL().split(',')[1] })
    writeFileSync(`${out}/busy.png`, Buffer.from(art, 'base64')); writeFileSync(`${out}/fake.png`, 'hello')
    await (await p.$('#file')).uploadFile(`${out}/busy.png`); await scored(p); check('busy upload scores', true, `${await text(p, 'number')} ${await text(p, 'verdict')}`)
    await (await p.$('#file')).uploadFile(`${out}/fake.png`); await p.waitForSelector('#status.bad'); check('broken file explained', true, await text(p, 'status'))
  })(),
])
const get = (path, o) => fetch(site + path, o)
check('card needs a real run', (await get(`/card/${id}/1.00.png`, { method: 'POST', body: 'hello' })).status === 400 && (await get(`/card/${id}/1.00.png`)).url.endsWith('/og.png'))
check('hostile path refused', (await get('/api/avatar/..%2f..%2fetc-x.jpg')).status === 400 && (await get('/card/1-a@evil.com.jpg/3.50.png')).status === 404)
check('not a picture refused', (await get('/api/cutout', { method: 'POST', body: 'hello' })).status === 415)
const html = await (await get(`/u/${who}?p=${id}`)).text(); check('preview tags', /twitter:image" content="https?:\/\/[^/"]+\/og\.png"/.test(html) && html.includes(`How aerodynamic is @${who}?`))
check('name in the link is not trusted', !(await (await get(`/u/%3Cscript%3E?p=${id}`)).text()).includes('/card/'))
for (const path of ['/', '/og.png', `/u/${who}?p=${id}&d=3.50`, `/card/${id}/3.50.png`]) {
  const old = await get(path + (path.includes('?') ? '&' : '?') + 'v=2', { redirect: 'manual' })
  check('legacy link redirects to ' + path, old.status === 308 && old.headers.get('location') === site + path)
}
await b.close(); process.exit(bad ? 1 : 0)
