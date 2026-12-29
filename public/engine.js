// Runs the Blood engine. The page, the Worker and the tests all use this file, so the same picture
// gets the same score everywhere.
export const NX = 482, NY = 240, CELLS = NX * NY, WIND = 0.08, SIDE = 768
export const SHARP = SIDE * 2 // pictures are shown at this size and measured at SIDE
export const STEPS = 16 // time steps per frame
// A snapshot of the wind, sent to the Worker to draw a share card from: the speed of the air in each
// cell (one byte each way), then where SENT dots of smoke are.
const SENT = 24000, FAST = 0.35
export const SNAPSHOT = CELLS * 2 + SENT * 4
const LEFT = 92 // the cell where every picture starts (engine/picture.blood)
const FROM = 150, TO = 438 // frames that count towards the score

export function engine(instance) {
  const e = instance.exports
  e.__wasm_call_ctors?.()
  const alloc = (Type, n) => {
    const ptr = e.blood_alloc(n * Type.BYTES_PER_ELEMENT, 16) >>> 0
    if (!ptr) throw new Error('Out of memory')
    // Memory can grow and detach old views, so look the array up each time.
    return { get data() { return new Type(e.memory.buffer, ptr, n) }, args: [ptr, n] }
  }
  return { e, alloc }
}

export function tunnel({ e, alloc }) {
  const a = alloc(Float32Array, CELLS * 9), b = alloc(Float32Array, CELLS * 9)
  const solid = alloc(Float32Array, CELLS), vel = alloc(Float32Array, CELLS * 2), force = alloc(Float32Array, 2)
  solid.data.fill(0)
  return {
    solid, vel,
    start() { e.wt_fill(...a.args, ...solid.args); b.data.set(a.data) },
    // Runs an even number of steps and returns the mean drag and lift forces.
    run(steps) { e.wt_run(...a.args, ...b.args, ...solid.args, ...force.args, steps >> 1); return [...force.data] },
    velocity() { e.wt_velocity(...a.args, ...solid.args, ...vel.args) },
  }
}

// Narrower bands around typical portrait drag. The card uses the same ordering.
export const VERDICTS = [
  [1.43, 'Slippery as a drop of blood.'],
  [1.95, 'Flies like a football.'],
  [2.45, 'Basically a brick.'],
  [2.8, 'A fridge on wheels.'],
  [3.1, 'You are a barn door.'],
  [3.35, 'Built like a billboard.'],
  [3.49, 'A sail with Wi-Fi.'],
  [3.7, 'An open umbrella.'],
  [4.0, 'You are a parachute.'],
  [Infinity, 'Worse than a parachute.'],
]
// Piecewise linear so six tenths of drag near a portrait matter more than near a drop.
// The simulated drop (1.30) and cup (3.80) still mark the two ends of the comparison bar.
const SCALE = [[0, 100], [1.30, 95], [2.35, 76], [2.95, 63], [3.30, 54], [3.50, 44], [3.80, 27], [4.7, 0]]
export function judge(raw) {
  const drag = Math.max(0, Math.round(raw * 100) / 100)
  let score = 0
  for (let i = 1; i < SCALE.length; i++) {
    const [end, low] = SCALE[i]
    if (drag > end) continue
    const [start, high] = SCALE[i - 1]
    score = Math.round(high + (low - high) * (drag - start) / (end - start))
    break
  }
  const level = VERDICTS.findIndex(([max]) => drag < max)
  return { score, level, verdict: VERDICTS[level][1], drag }
}

// Gives a SHARP picture the see-through parts of its SIDE copy, with smooth edges.
export function mask(sharp, small) {
  const at = (x, y) => small[(Math.min(SIDE - 1, Math.max(0, y)) * SIDE + Math.min(SIDE - 1, Math.max(0, x))) * 4 + 3]
  for (let y = 0; y < SHARP; y++) for (let x = 0; x < SHARP; x++) {
    const u = x >> 1, v = y >> 1, i = x & 1 ? 1 : -1, j = y & 1 ? 1 : -1
    sharp[(y * SHARP + x) * 4 + 3] = (9 * at(u, v) + 3 * at(u + i, v) + 3 * at(u, v + j) + at(u + i, v + j)) >> 4
  }
  return sharp
}

// `width` is how finely the smoke is drawn, and `lead` is how many cells of steady wind are drawn in
// front of the tunnel. Neither changes the score.
export function session(instance, width = 1200, lead = 0) {
  const zoom = width / (NX - 2 + lead), height = Math.round(NY * zoom), DOTS = width * 20
  const eng = engine(instance), { e, alloc } = eng, t = tunnel(eng)
  const picture = alloc(Uint8Array, SIDE * SIDE * 4), spot = alloc(Float32Array, 5)
  const dots = alloc(Float32Array, DOTS * 2)
  const glow = alloc(Float32Array, width * height * 2), pixels = alloc(Uint8Array, width * height * 4)
  let rows = 0, frame = 0, sum = 0, result = null
  const begin = () => { frame = 0; sum = 0; result = null; t.start(); glow.data.fill(0); e.wt_light(...dots.args, lead); t.velocity() }
  begin()
  return {
    // Removes a flat background: 0 means it is too busy, otherwise returns the cut-out pixels.
    cut(rgba) { picture.data.set(rgba); const how = e.wt_cut(...picture.args); return { how, rgba: picture.data.slice() } },
    // Puts a cut-out SHARP picture in the wind. Returns where to draw it, in pixels:
    // the corner and size of the square, then the middle and size of the part you can see.
    load(rgba) {
      const small = picture.data
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        const i = (y * SHARP + x) * 8 + 3, j = i + SHARP * 4
        small[(y * SIDE + x) * 4 + 3] = (rgba[i] + rgba[i + 4] + rgba[j] + rgba[j + 4]) >> 2
      }
      rows = e.wt_place(...picture.args, ...t.solid.args, ...spot.args)
      begin()
      if (!rows) return null
      const [x, y, size, w, h] = spot.data
      return { x: (x - 1 + lead) * zoom, y: y * zoom, size: size * zoom, cx: (LEFT - 1 + w / 2 + lead) * zoom, cy: height / 2, w: w * zoom, h: h * zoom }
    },
    // One frame of wind. Returns the score once enough air has gone by.
    blow() {
      const [push] = t.run(STEPS)
      frame++
      if (rows && frame > FROM && frame <= TO) sum += push
      if (rows && frame === TO) result = judge(2 * sum / (TO - FROM) / (WIND * WIND * rows))
      t.velocity()
      e.wt_drift(...dots.args, ...t.vel.args, ...t.solid.args, ...glow.args, width, height, STEPS, frame, lead)
      return { result, progress: rows ? Math.min(1, frame / TO) : 0 }
    },
    snapshot() {
      const out = new Uint8Array(SNAPSHOT), view = new DataView(out.buffer), v = t.vel.data, d = dots.data
      for (let i = 0; i < CELLS * 2; i++) view.setInt8(i, Math.max(-127, Math.min(127, Math.round(v[i] / FAST * 127))))
      let n = 0
      for (let i = 0; i < d.length && n < SENT; i += 2) if (d[i] >= 1) { view.setUint16(CELLS * 2 + n * 4, d[i] * 128, true); view.setUint16(CELLS * 2 + n * 4 + 2, d[i + 1] * 128, true); n++ }
      return out
    },
    // Draws the smoke of a snapshot, long enough for full streaks. Snapshots come from strangers, so
    // every dot is put inside the tunnel. Needs a width of at least 1200.
    replay(bytes) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, SNAPSHOT), v = t.vel.data, d = dots.data, inside = (n, max) => Math.min(max, Math.max(1, n / 128))
      for (let i = 0; i < CELLS * 2; i++) v[i] = view.getInt8(i) / 127 * FAST
      for (let i = 0; i < SENT; i++) { d[i * 2] = inside(view.getUint16(CELLS * 2 + i * 4, true), NX - 3); d[i * 2 + 1] = inside(view.getUint16(CELLS * 2 + i * 4 + 2, true), NY - 2) }
      for (let k = 1; k <= 26; k++) e.wt_drift(dots.args[0], SENT * 2, ...t.vel.args, ...t.solid.args, ...glow.args, width, height, STEPS, k, lead)
    },
    draw() { e.wt_paint(...glow.args, ...pixels.args, width * height); return pixels.data },
  }
}
