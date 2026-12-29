import { session, mask, SIDE, SHARP } from '/engine.js'

const $ = id => document.getElementById(id)
const canvas = $('smoke'), ctx = canvas.getContext('2d')
const phone = matchMedia('(pointer: coarse)').matches
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
// Wide screens need steady wind drawn in front of the tunnel (LEAD, in cells) for the picture to sit
// in the middle. Upright ones are zoomed in too far to see it.
const upright = () => innerWidth < innerHeight
let LEAD, WIDTH, HEIGHT
// Smoke pixels per cell. Sharp screens get finer smoke, and a slow device drops back to 2.5 (see tick).
let detail = devicePixelRatio * innerWidth > 1500 && !phone ? 3.5 : 2.5
const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
let video, stop, stuck, wind, engineModule, current, subject, spot, result, share, recording, ticket = 0

const say = (text = '', bad = false) => { $('status').textContent = text; $('status').className = bad ? 'bad' : '' }
class Problem extends Error {}

// Decodes a picture into side x side pixels, centred.
async function pixels(blob, side = SHARP) {
  const img = await createImageBitmap(blob).catch(() => { throw new Problem('That file is not a picture we can read.') })
  const c = surface(side, side), g = c.getContext('2d'), k = Math.min(side / img.width, side / img.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, (side - img.width * k) / 2, (side - img.height * k) / 2, img.width * k, img.height * k)
  return g.getImageData(0, 0, side, side).data
}

async function ask(url, options) {
  const r = await fetch(url, options).catch(() => { throw new Problem('No connection. Check your network and try again.') })
  if (!r.ok) throw new Problem((await r.json().catch(() => ({}))).error ?? 'Something broke in the tunnel. Try again.')
  return r.blob()
}

// The visitor's browser looks the username up, because the lookup allows 25 a day per address.
async function find(handle) {
  const r = await fetch(`https://unavatar.io/x/${handle}?json=true&fallback=false`).catch(() => { throw new Problem('The username lookup is down. Use a picture instead.') })
  if (r.status === 429) throw new Problem("You've used today's username lookups. Use a picture instead.")
  const { url } = await r.json().catch(() => ({}))
  const m = /^https:\/\/pbs\.twimg\.com\/profile_images\/(\d+)\/([\w-]+?)(?:_(?:400x400|normal|bigger))?\.(\w+)$/.exec(url ?? '')
  if (!m) throw new Problem(`Couldn't find a picture for @${handle}. Check the spelling, or use a picture.`)
  return `${m[1]}-${m[2]}.${m[3].toLowerCase()}`
}

// The picture drawn `size` pixels wide, with a thin red outline so dark hair doesn't sink into the
// black. `line` is how far the outline reaches.
function sticker(size, line) {
  const c = surface(Math.ceil(size + line * 2), Math.ceil(size + line * 2)), g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  const put = (x, y) => g.drawImage(subject, line + x, line + y, size, size)
  for (let k = 0; k < 24; k++) put(Math.cos(k * Math.PI / 12) * line, Math.sin(k * Math.PI / 12) * line)
  g.globalCompositeOperation = 'source-in'; g.fillStyle = '#e6121c'; g.fillRect(0, 0, c.width, c.height)
  g.globalCompositeOperation = 'source-over'; put(0, 0)
  return c
}

// Centres the picture between the headline and the score, as big as fits, and sizes the wind around
// it. The picture has its own layer at the screen's real resolution, so it is never stretched along
// with the smoke.
function place() {
  if (!subject) return
  const box = $('tunnel').getBoundingClientRect(), low = box.height < 521 // a phone on its side
  const top = $('ask').getBoundingClientRect().bottom - box.top, bottom = low ? box.height - 14 : $('result').getBoundingClientRect().top - box.top
  const middle = (top + bottom) / 2, ratio = WIDTH / HEIGHT, mid = spot.cx / WIDTH
  const fits = Math.min((bottom - top) * .92 / spot.h, box.width * (low ? .25 : .82) / spot.w) * WIDTH
  const wide = Math.max(fits, box.width / 2 / Math.min(mid, 1 - mid)), css = wide / WIDTH
  const left = box.width / 2 - spot.cx * css, up = middle - spot.cy * css
  Object.assign(canvas.style, { width: wide + 'px', left: left + 'px', top: up + 'px' })
  const line = Math.max(2, spot.h * css / 110), s = sticker(spot.size * css * devicePixelRatio, line * devicePixelRatio), layer = $('subject')
  layer.width = s.width; layer.height = s.height; layer.getContext('2d').drawImage(s, 0, 0)
  Object.assign(layer.style, { width: s.width / devicePixelRatio + 'px', left: left + spot.x * css - line + 'px', top: up + spot.y * css - line + 'px' })
}
let across = innerWidth
addEventListener('resize', () => {
  // A phone's keyboard changes only the height, which is not a turn.
  if (across !== innerWidth && current && upright() !== !LEAD) { open(); fly(...current) } else place()
  across = innerWidth
})
const watch = new ResizeObserver(place)
watch.observe($('ask')); watch.observe($('result'))

function fly(rgba, info) {
  spot = wind.load(rgba)
  if (!spot) throw new Problem('That picture is empty.')
  current = [rgba, info]
  subject = surface(SHARP, SHARP)
  subject.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), SHARP, SHARP), 0, 0)
  stuck = null
  place()
  stop?.(); recording = null; video = null; $('video').textContent = 'Save video'
  result = null; share = info
  $('share').hidden = true
  $('scale').className = 'pending'
  $('score').className = 'wait'
  $('verdict').textContent = '\u00a0' // keeps its line, so nothing moves when the score comes in
  $('about').textContent = info.demo ? '\u00a0' : 'Measuring…'
  if (calm) { while (!result) result = wind.blow().result; show(); render() }
}

// Only the newest request may change the page.
async function run(message, work) {
  const mine = ++ticket
  say(message)
  try {
    await ready
    const job = await work()
    if (mine !== ticket) return
    fly(...job); say()
  } catch (e) {
    if (mine !== ticket) return
    if (!(e instanceof Problem)) console.error(e)
    say(e instanceof Problem ? e.message : 'Something broke in the tunnel. Try again.', true)
  }
}

const byHandle = (handle, known) => run(`Finding @${handle}…`, async () => {
  const id = known ?? await find(handle)
  say('Cutting out and sharpening the picture…')
  const rgba = await pixels(await ask(`/api/avatar/${id}`))
  history.replaceState(null, '', `/u/${handle}?p=${id}`)
  return [rgba, { handle, link: `${location.origin}/u/${handle}?p=${id}`, card: `/card/${id}/` }]
})

const byFile = file => run('Cutting out the background…', async () => {
  const flat = wind.cut(await pixels(file, SIDE))
  // A busy background needs the server. A flat one never leaves the browser.
  const rgba = flat.how ? mask(await pixels(file), flat.rgba) : await pixels(await ask('/api/cutout', { method: 'POST', body: file }))
  history.replaceState(null, '', '/')
  return [rgba, { link: location.origin }]
})

function show() {
  $('score').className = ''
  $('number').textContent = result.score
  $('verdict').textContent = result.verdict
  $('about').textContent = `Drag coefficient ${result.drag.toFixed(2)}`
  $('scale').className = ''
  $('scale').style.setProperty('--mark', Math.max(0, Math.min(100, (result.score - 27) * 100 / (95 - 27))) + '%')
  $('scale').setAttribute('aria-label', `${result.score} out of 100. Parachute 27, blood drop 95.`)
  if (share.card) {
    // Have X's preview drawn now, so it is ready before X asks for it.
    const drag = result.drag.toFixed(2)
    share.link += `&d=${drag}&v=2`
    history.replaceState(null, '', share.link)
    fetch(`${share.card}${drag}.png`, { method: 'POST', body: wind.snapshot() }).catch(() => {})
    share.card = null
  }
  const who = share.handle ? `@${share.handle} scores` : 'My picture scores'
  $('post').href = 'https://x.com/intent/post?' + new URLSearchParams({ text: `${who} ${result.score}/100 in the wind tunnel. ${result.verdict} How aerodynamic is yours?`, url: share.link })
  $('share').hidden = !!share.demo
}

function render() { ctx.putImageData(new ImageData(new Uint8ClampedArray(wind.draw()), WIDTH, HEIGHT), 0, 0) }

// Draws a square poster with the score, for saving: a square fills the most of a phone's feed.
// Call render() first.
function poster(g) {
  const S = g.canvas.width, u = S / 1080, k = S / HEIGHT * 1.35, line = S / 200
  const left = spot.cx * k - S / 2, top = spot.cy * k - S * .45
  g.imageSmoothingQuality = 'high'
  g.fillStyle = '#080203'; g.fillRect(0, 0, S, S)
  g.drawImage(canvas, left / k, top / k, S / k, S / k, 0, 0, S, S)
  if (stuck?.wide !== S || stuck.score !== result.score) stuck = { wide: S, score: result.score, art: sticker(spot.size * k, line), words: words(S, u) }
  g.drawImage(stuck.art, spot.x * k - left - line, spot.y * k - top - line)
  for (const [from, to] of [[S * .3, 0], [S * .62, S]]) {
    const shade = g.createLinearGradient(0, from, 0, to)
    shade.addColorStop(0, '#08020300'); shade.addColorStop(1, '#080203f0'); g.fillStyle = shade; g.fillRect(0, Math.min(from, to), S, Math.abs(to - from))
  }
  g.drawImage(stuck.words, 0, 0)
}

// The poster's words, drawn once because the inked edges are slow. Safari draws them without.
function words(S, u) {
  const c = surface(S, S), g = c.getContext('2d')
  g.textAlign = 'center'; g.filter = 'url(#ink)'
  g.fillStyle = '#f6e6df'; g.font = `${92 * u}px Anton`; g.fillText(result.verdict.toUpperCase(), S / 2, 138 * u, S - 100 * u)
  g.fillStyle = '#ff2a3c'; g.font = `${300 * u}px Anton`; g.fillText(result.score, S / 2, S - 104 * u)
  g.filter = 'none'; g.fillStyle = '#f6e6df'; g.font = `${32 * u}px Mono`
  g.fillText([share.handle && '@' + share.handle, location.host].filter(Boolean).join('  /  '), S / 2, S - 40 * u, S - 100 * u)
  return c
}

// X's web composer accepts text and a URL. Hand off the square as a file or clipboard image.
$('close').onclick = () => $('compose').close()
$('compose').onclose = () => URL.revokeObjectURL($('preview').src)
$('post').onclick = async event => {
  event.preventDefault()
  const draft = $('post').href, c = surface(1600, 1600)
  poster(c.getContext('2d'))
  const png = new Promise(resolve => c.toBlob(resolve))
  if (phone && navigator.canShare) {
    const file = new File([await png], 'aerodynamic.png', { type: 'image/png' })
    const data = { files: [file], text: new URL(draft).searchParams.get('text') + ' ' + share.link }
    if (navigator.canShare(data)) {
      try { return await navigator.share(data) }
      catch (e) { if (e.name === 'AbortError') return }
    }
  }
  let copied = false
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    copied = true
  } catch {}
  const blob = await png
  $('preview').src = URL.createObjectURL(blob)
  $('draft').href = draft
  $('hint').textContent = copied ? 'Square image copied. Open X and paste it into your post.' : 'Save this square image and attach it to your post on X.'
  $('compose').showModal()
}

// Phones get their own share menu, which can post straight to X or save to Photos.
async function save(blob, name) {
  const file = new File([blob], name, { type: blob.type.split(';')[0] })
  if (phone && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }) } catch (e) { if (e.name === 'AbortError') return }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4)
}

function open() {
  LEAD = upright() ? 0 : 220
  WIDTH = canvas.width = (480 + LEAD) * detail; HEIGHT = canvas.height = 240 * detail
  wind = session(new WebAssembly.Instance(engineModule, {}), WIDTH, LEAD)
}

let last = 0, busy = 0, frames = 0
function tick(now) {
  requestAnimationFrame(tick)
  if (calm || now - last < 15) return // same wind speed on 120 Hz screens
  last = now
  const r = wind.blow()
  if (r.result && !result) { result = r.result; show() }
  else if (!result) $('number').textContent = Math.round(r.progress * 100) + '%'
  render()
  if (recording) return poster(recording)
  busy += performance.now() - now
  if (++frames % 90 === 0) {
    if (detail > 2.5 && busy / 90 > 17) { detail = 2.5; open(); fly(...current) }
    busy = 0
  }
}

function type(text) {
  $('handle').value = text; $('handle').parentNode.dataset.text = text || 'you'
  const g = surface(1, 1).getContext('2d'); g.font = '100px Anton, Impact, sans-serif'
  document.querySelector('.who').style.setProperty('--em', g.measureText(`@${text || 'you'}?`).width / 100 + .1)
}
document.fonts.load('100px Mono')
document.fonts.load('100px Anton').then(() => { type($('handle').value); place() })
$('handle').addEventListener('input', e => type(e.target.value))
$('ask').addEventListener('submit', e => {
  e.preventDefault()
  const handle = $('handle').value.trim().replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//, '').replace(/^@/, '').replace(/[/?].*$/, '')
  if (!/^\w{1,15}$/.test(handle)) return say('An X username has up to 15 letters, numbers and underscores.', true)
  type(handle)
  $('handle').blur() // puts the phone's keyboard away
  byHandle(handle)
})
$('file').addEventListener('change', e => { if (e.target.files[0]) byFile(e.target.files[0]); e.target.value = '' })
addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) byFile(f) })
addEventListener('dragover', e => { e.preventDefault(); $('tunnel').className = 'over' })
addEventListener('dragleave', e => { if (!e.relatedTarget) $('tunnel').className = '' })
addEventListener('drop', e => { e.preventDefault(); $('tunnel').className = ''; const f = e.dataTransfer.files[0]; if (f) byFile(f) })

$('still').addEventListener('click', () => { const c = surface(1600, 1600); poster(c.getContext('2d')); c.toBlob(b => save(b, 'aerodynamic.png')) })
const kind = ['video/mp4;codecs=avc1.64002a', 'video/mp4', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t))
$('video').hidden = !kind || calm
video = null // a finished recording waiting for a tap, because phones only open the share menu on a tap
$('video').addEventListener('click', () => {
  const button = $('video')
  if (video) return save(...video)
  const mine = ticket, c = surface(1080, 1080), parts = []
  recording = c.getContext('2d'); poster(recording)
  const rec = new MediaRecorder(c.captureStream(60), { mimeType: kind, videoBitsPerSecond: 12e6 })
  rec.ondataavailable = e => parts.push(e.data)
  rec.onstop = () => {
    recording = null; button.disabled = false; button.textContent = 'Save video'
    if (mine !== ticket) return
    const done = [new Blob(parts, { type: kind }), `aerodynamic.${kind.includes('mp4') ? 'mp4' : 'webm'}`]
    if (phone) { video = done; button.textContent = 'Share your video' } else save(...done)
  }
  button.disabled = true; button.textContent = 'Recording 8 s…'
  rec.start(); setTimeout(() => rec.stop(), 8000)
  stop = () => rec.state === 'recording' && rec.stop()
})

// The picture before anyone picks one: a drop of blood, flying backwards.
function drop() {
  const c = surface(SHARP, SHARP), g = c.getContext('2d')
  // A streamlined body: thickest a third of the way back, then a long taper.
  const half = t => 122 * Math.sqrt(t) * (1 - t)
  g.scale(SHARP / 256, SHARP / 256); g.fillStyle = '#b30712'; g.beginPath()
  for (let i = 0; i <= 200; i++) g.lineTo(3 + i * 1.25, 128 - half(i / 200))
  for (let i = 200; i >= 0; i--) g.lineTo(3 + i * 1.25, 128 + half(i / 200))
  g.fill()
  g.strokeStyle = '#ffffffa0'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(68, 128, 38, Math.PI * 1.02, Math.PI * 1.4); g.stroke()
  return g.getImageData(0, 0, SHARP, SHARP).data
}

// Requests made before the engine has loaded wait for it (see run).
const ready = (async () => {
  const file = await fetch('/tunnel.wasm')
  engineModule = await WebAssembly.compile(await file.arrayBuffer())
  open()
  fly(drop(), { demo: true })
})()
ready.then(() => {
  requestAnimationFrame(tick)
  const [, handle] = /^\/u\/(\w{1,15})$/.exec(location.pathname) ?? [], id = new URLSearchParams(location.search).get('p')
  if (handle && !ticket) { type(handle); byHandle(handle, /^\d+-[\w-]+\.\w+$/.test(id ?? '') ? id : undefined) }
}).catch(e => {
  console.error(e); ticket++; say("Your browser can't run the wind tunnel. Try the latest Chrome, Safari or Firefox.", true)
})
