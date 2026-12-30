import module from '../public/tunnel.wasm'
import { session, mask, SIDE, SHARP, SNAPSHOT } from '../public/engine.js'
import { drawCard } from './card.js'
import { decode, encode } from './png.js'

// An X picture is pbs.twimg.com/profile_images/<number>/<name>_400x400.<type>. Only those three parts
// come from the visitor, so this can't be used to fetch anything else.
const PICTURE = /^(\d{1,20})-([\w-]{1,40})\.(jpg|jpeg|png|webp)$/
const HANDLE = /^\w{1,15}$/
const FOREVER = { 'Cache-Control': 'public, max-age=31536000, immutable' }
const png = (body, headers) => new Response(body, { headers: { 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', ...headers } })
const picture = ({ png: body, keep }) => png(body, keep ? FOREVER : { 'Cache-Control': 'no-store' })
const fail = (status, message) => Response.json({ error: message }, { status })

class Problem extends Error { constructor(status, message) { super(message); this.status = status } }

// The AI upscaler matters: X only keeps 400-pixel pictures.
const resize = (env, bytes, size, cut) => {
  let job = env.IMAGES.input(new Blob([bytes]).stream()).transform({ width: size, height: size, fit: size === SHARP ? { mode: 'contain', upscale: 'generate' } : 'contain' })
  if (cut) job = job.transform({ segment: 'foreground' }) // on its own, or the result has no transparency
  return job.output({ format: 'image/png' }).then(r => r.response().arrayBuffer()).then(b => new Uint8Array(b))
}
const sharp = async png => { const { rgba, w, h } = await decode(png); return square(rgba, w, h, SHARP) }

// Returns a SHARP x SHARP PNG without its background. `keep` is false when the picture didn't come out
// as well as it should this time, so a bad cut is never cached.
async function cutout(env, bytes) {
  let small
  try { small = await decode(await resize(env, bytes, SIDE)) } catch { throw new Problem(415, 'That file is not a picture we can read.') }
  small = square(small.rgba, small.w, small.h, SIDE)
  const flat = session(new WebAssembly.Instance(module, {})).cut(small)
  let keep = true
  if (!flat.how) try {
    const png = await resize(env, bytes, SHARP, true), { rgba, w, h } = await decode(png), full = square(rgba, w, h, SHARP)
    let gone = 0
    for (let i = 3; i < full.length; i += 4) if (full[i] < 128) gone++
    if (gone > 0 && gone < full.length / 4) return { png: full === rgba ? png : await encode(full, SHARP, SHARP), keep }
  } catch (e) { console.error('segment failed', e) }
  if (!flat.how) keep = false
  let full
  try { full = await sharp(await resize(env, bytes, SHARP)) } catch (e) {
    console.error('upscale failed', e); keep = false
    full = new Uint8Array(SHARP * SHARP * 4)
    for (let y = 0; y < SHARP; y++) for (let x = 0; x < SHARP; x++) { const i = ((y >> 1) * SIDE + (x >> 1)) * 4; full.set(small.subarray(i, i + 4), (y * SHARP + x) * 4) }
  }
  return { png: await encode(mask(full, flat.how ? flat.rgba : disc(small)), SHARP, SHARP), keep }
}

function square(rgba, w, h, side) {
  if (w === side && h === side) return rgba
  const out = new Uint8Array(side * side * 4), x = (side - w) >> 1, y = (side - h) >> 1
  for (let r = 0; r < h; r++) out.set(rgba.subarray(r * w * 4, (r + 1) * w * 4), ((r + y) * side + x) * 4)
  return out
}

// If the background can't be removed, use the round crop that X shows.
function disc(rgba) {
  for (let i = 0; i < SIDE * SIDE; i++) if (Math.hypot(i % SIDE - SIDE / 2 + .5, (i / SIDE | 0) - SIDE / 2 + .5) > SIDE / 2 - 1) rgba[i * 4 + 3] = 0
  return rgba
}

async function limit(env, request) {
  const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' })
  if (!success) throw new Problem(429, 'Too many pictures at once. Try again in a minute.')
}

async function avatar(env, request, id) {
  const [, number, name, type] = PICTURE.exec(id) ?? []
  if (!number) throw new Problem(400, 'That is not an X picture.')
  const key = `4/cut/${id}.png`, kept = await env.STORE.get(key)
  if (kept) return { png: new Uint8Array(await kept.arrayBuffer()), keep: true }
  await limit(env, request)
  // The original is less compressed than the 400-pixel copy, but X doesn't always keep it.
  const from = size => fetch(`https://pbs.twimg.com/profile_images/${number}/${name}${size}.${type}`)
  let source = await from('')
  if (!source.ok) source = await from('_400x400')
  if (!source.ok) throw new Problem(404, 'X no longer has that picture.')
  const cut = await cutout(env, await source.arrayBuffer())
  if (cut.keep) await env.STORE.put(key, cut.png)
  return cut
}

// Share cards live at /card/<picture>/<drag>.png. The page sends the wind (see snapshot in engine.js)
// as soon as it has a score, and the card is drawn and kept. The drag is part of the address, so
// someone who makes one up only changes their own link.
const CARD = /^\/card\/([\w.-]+)\/(\d{1,2}\.\d\d)\.png$/
async function makeCard(env, request, id, drag) {
  const key = `10/card/${id}/${drag}.png`
  if (await env.STORE.head(key)) return
  const wind = new Uint8Array(await request.arrayBuffer())
  if (wind.length !== SNAPSHOT) throw new Problem(400, 'That is not a wind tunnel run.')
  await limit(env, request)
  const cut = await avatar(env, request, id), { rgba } = await decode(cut.png)
  const lettering = await env.ASSETS.fetch(new URL('/lettering.png', request.url))
  const out = await drawCard(new WebAssembly.Instance(module, {}), rgba, new Uint8Array(await lettering.arrayBuffer()), wind, Number(drag))
  if (!out) throw new Problem(422, 'That picture is empty.')
  await env.STORE.put(key, out)
}

async function page(env, request, url) {
  const response = await env.ASSETS.fetch(new URL('/', url))
  const handle = url.pathname.slice(3), id = url.searchParams.get('p') ?? '', drag = url.searchParams.get('d') ?? '', known = HANDLE.test(handle) && PICTURE.test(id)
  const title = `How aerodynamic is ${known ? '@' + handle : 'your profile picture'}?`, set = value => ({ element: el => el.setAttribute('content', value) })
  const image = known && /^\d{1,2}\.\d\d$/.test(drag) ? `${url.origin}/card/${id}/${drag}.png` : `${url.origin}/og.png`
  return new HTMLRewriter()
    .on('title', { element: el => el.setInnerContent(title) })
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:url"]', set(known ? url.href : url.origin))
    .on('meta[property="og:image"]', set(image))
    .on('meta[name="twitter:image"]', set(image))
    .on('meta[name="twitter:title"]', set(title))
    .transform(response)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname
    try {
      // Keep links from older posts working without publishing versioned URLs.
      if (['GET', 'HEAD'].includes(request.method) && url.searchParams.has('v') &&
          (path === '/' || path === '/og.png' || path.startsWith('/u/') || CARD.test(path))) {
        url.searchParams.delete('v')
        return Response.redirect(url.href, 308)
      }
      if (path === '/api/cutout' && request.method === 'POST') {
        if (Number(request.headers.get('Content-Length') ?? Infinity) > 8e6) throw new Problem(413, 'Use a picture under 8 MB.')
        await limit(env, request)
        // Uploads are cut out and returned, never stored.
        return png((await cutout(env, await request.arrayBuffer())).png, { 'Cache-Control': 'no-store' })
      }
      const wanted = CARD.exec(path)
      if (wanted && request.method === 'POST') {
        // Finish even if the visitor has already switched to X.
        const work = makeCard(env, request, wanted[1], wanted[2])
        ctx.waitUntil(work.catch(() => {}))
        await work
        return new Response(null, { status: 204 })
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'Not allowed.')
      if (path.startsWith('/api/avatar/')) return picture(await avatar(env, request, path.slice(12)))
      if (wanted) {
        const key = `card/${wanted[1]}/${wanted[2]}.png`
        const kept = await env.STORE.get('10/' + key)
        return kept ? png(kept.body, FOREVER) : new Response(null, { status: 302, headers: { Location: '/og.png', 'Cache-Control': 'no-store' } })
      }
      if (path === '/' || path.startsWith('/u/')) return await page(env, request, url)
      return env.ASSETS.fetch(request)
    } catch (e) {
      if (e instanceof Problem) return fail(e.status, e.message)
      console.error(e)
      return fail(500, 'Something broke in the tunnel. Try again.')
    }
  },
}
