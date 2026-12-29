// Just enough PNG to read what Cloudflare Images writes and to write a share card.
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n })
const crc = b => { let c = -1; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }

export async function encode(rgba, w, h) {
  const raw = new Uint8Array((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  const chunk = (type, data) => {
    const out = new Uint8Array(data.length + 12), v = new DataView(out.buffer)
    v.setUint32(0, data.length); out.set(new TextEncoder().encode(type), 4); out.set(data, 8)
    v.setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)))
    return out
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer)
  v.setUint32(0, w); v.setUint32(4, h); head.set([8, 6, 0, 0, 0], 8)
  return new Uint8Array(await new Blob([
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', head), chunk('IDAT', await pipe(raw, new CompressionStream('deflate'))), chunk('IEND', new Uint8Array()),
  ]).arrayBuffer())
}

export async function decode(png) {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength)
  if (v.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG')
  let w, h, depth, kind, lace, palette, alphas, at = 8
  const parts = []
  while (at < png.length) {
    const size = v.getUint32(at), type = String.fromCharCode(...png.subarray(at + 4, at + 8)), data = png.subarray(at + 8, at + 8 + size)
    if (type === 'IHDR') { w = v.getUint32(at + 8); h = v.getUint32(at + 12); [depth, kind, , , lace] = data.subarray(8) }
    if (type === 'PLTE') palette = data
    if (type === 'tRNS') alphas = data
    if (type === 'IDAT') parts.push(data)
    at += size + 12
  }
  const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind]
  if (!n || lace || depth > 8 || (depth < 8 && n > 1) || w * h > 4e6) throw new Error('Unsupported PNG')
  const raw = await pipe(await new Blob(parts).arrayBuffer(), new DecompressionStream('deflate'))
  const line = Math.ceil(w * n * depth / 8), px = new Uint8Array(line * h), out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (line + 1)]
    for (let x = 0; x < line; x++) {
      const i = y * line + x, l = x >= n ? px[i - n] : 0, u = y ? px[i - line] : 0, c = x >= n && y ? px[i - line - n] : 0
      let guess = 0
      if (f === 1) guess = l
      else if (f === 2) guess = u
      else if (f === 3) guess = (l + u) >> 1
      else if (f === 4) { const p = l + u - c, pl = Math.abs(p - l), pu = Math.abs(p - u), pc = Math.abs(p - c); guess = pl <= pu && pl <= pc ? l : pu <= pc ? u : c }
      px[i] = raw[y * (line + 1) + x + 1] + guess
    }
    if (kind !== 6) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      const g = k => depth === 8 ? px[y * line + x * n + k] : (px[y * line + (x * depth >> 3)] >> (8 - depth - (x * depth & 7))) & ((1 << depth) - 1)
      if (kind === 3) { const c = g(0); out.set([palette[c * 3], palette[c * 3 + 1], palette[c * 3 + 2], alphas?.[c] ?? 255], o) }
      else if (n < 3) { const c = depth === 8 ? g(0) : g(0) * 255 / ((1 << depth) - 1); out.set([c, c, c, n === 2 ? g(1) : 255], o) }
      else out.set([g(0), g(1), g(2), n === 4 ? g(3) : 255], o)
    }
  }
  return { rgba: kind === 6 ? px : out, w, h }
}
