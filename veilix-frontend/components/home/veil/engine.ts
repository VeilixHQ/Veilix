import { drawArt, type MailText } from './art'
import { SHADERS } from './shaders'

export type VeilStep = 'ready' | 'going' | 'crossing' | 'done' | 'pushing' | 'stopped'

export type VeilOptions = {
  text: MailText
  blocked: boolean
  signal: AbortSignal
  onStep: (step: VeilStep) => void
  onLive: (live: boolean) => void
  onPull: () => void
}

export type Veil = { replay: () => void; block: (next: boolean) => void; stop: () => void }

type State = 'idle' | 'leave' | 'go' | 'push' | 'drag'

const W = 1.3, H = 0.84, T = 0.03, EY = 1.12, TAN = Math.tan(0.2269)
const VZ = 2.7, VT = 3.05, VB = 0.09, NZ = 88, NY = 84, FINE = 3, STEP = 1 / 240
const RANGE = 1.3, DIST = 6.8, FOLLOW = 0.62, OFF_Y = 0.13, HALO_Y = 0.585

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
const fold = (z: number, t: number) => (0.018 + 0.05 * t) * Math.sin(z * 8.5 + 0.9 * Math.sin(z * 2.3 + 0.6) + t * 0.6) + (0.014 + 0.014 * t) * Math.sin(z * 21 + 1.3 * Math.sin(z * 3.7) - t * 0.9) + 0.006 * Math.sin(z * 47 + t * 1.6 + 2 * Math.sin(z * 5.1)) + 0.03 * t * Math.sin(z * 3.3 + 1.7)

export async function startVeil(host: HTMLElement, options: VeilOptions): Promise<Veil> {
  const art = await drawArt(options.text, { x: 332, y: 1024 * (VT - EY) / VZ - 150, size: 360, stretch: VZ / (VT - VB) })
  if (options.signal.aborted) throw new Error('arrêt')
  const el = document.createElement('canvas')
  el.className = 'veil-stage__canvas'
  const context = el.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' })
  if (!context) throw new Error('webgl2')
  const gl: WebGL2RenderingContext = context
  const alive = new AbortController()
  const listen = { signal: alive.signal }
  const touch = matchMedia('(pointer: coarse)').matches

  const count = NZ * NY, MZ = (NZ - 1) * FINE + 1, total = MZ * NY
  const hz = VZ / (NZ - 1), hy = (VT - VB) / (NY - 1), hf = hz / FINE
  const rest = new Float32Array(count), d = new Float32Array(count), v = new Float32Array(count), sway = new Float32Array(count)
  const drape = new Float32Array(total), shape = new Float32Array(total), grid = new Float32Array(total * 2), data = new Float32Array(total * 3), index = new Uint16Array((MZ - 1) * (NY - 1) * 6)
  for (let j = 0, q = 0; j < NY; j++) {
    const t = j / (NY - 1), y = VT - j * hy
    for (let i = 0; i < NZ; i++) { rest[j * NZ + i] = fold(-VZ / 2 + i * hz, t); sway[j * NZ + i] = i * 0.07 + j * 0.02 }
    for (let i = 0; i < MZ; i++) {
      const n = j * MZ + i, z = -VZ / 2 + i * hf
      drape[n] = fold(z, t)
      grid[n * 2] = y
      grid[n * 2 + 1] = z
      if (i < MZ - 1 && j < NY - 1) { index[q++] = n; index[q++] = n + MZ; index[q++] = n + 1; index[q++] = n + 1; index[q++] = n + MZ; index[q++] = n + MZ + 1 }
    }
  }

  let kit: ReturnType<typeof build>
  function build() {
    const make = ([a, b]: string[], names: string[]) => {
      const p = gl.createProgram()
      for (const [t, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]] as [number, string][]) {
        const h = gl.createShader(t)
        if (!h) throw new Error('shader')
        gl.shaderSource(h, s)
        gl.compileShader(h)
        gl.attachShader(p, h)
      }
      names.forEach((n, i) => gl.bindAttribLocation(p, i, n))
      gl.linkProgram(p)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader')
      const u: Record<string, WebGLUniformLocation | null> = {}
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const k = gl.getActiveUniform(p, i)?.name
        if (k) u[k] = gl.getUniformLocation(p, k)
      }
      return { p, u }
    }
    const buffer = (kind: number, value: ArrayBufferView<ArrayBuffer>, use: number) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, value, use); return b }
    const room = make(SHADERS.room, ['aP']), mail = make(SHADERS.mail, ['aP']), veil = make(SHADERS.veil, ['aG', 'aD'])
    const flat = gl.createVertexArray()
    gl.bindVertexArray(flat)
    buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const cloth = gl.createVertexArray()
    gl.bindVertexArray(cloth)
    buffer(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const live = buffer(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0)
    buffer(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    art.forEach((k, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, k)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    })
    gl.depthFunc(gl.LEQUAL)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    return { room, mail, veil, flat, cloth, live }
  }

  let aspect = 1
  let state: State = 'idle', step: VeilStep = 'ready', clock = 0, from = 0, blocked = options.blocked, wall = false, begun = false
  let ex = -RANGE, ev = 0, goal = ex, ey = EY, side = -1, tilt = 0, az = 0, look = 0, size = 1, close = blocked ? 1 : 0, wind = 0, time = 0
  let grip: { id: number; x: number; y: number; from: number; on: boolean } | null = null
  let quiet = 0, debt = 0, last = 0, raf = 0, visible = false, lost = false, share = 1, spent = 0, seen = 0, crisp = false
  const mid = Math.round((VT - EY) / hy) * NZ + (NZ >> 1)
  const angle = (x: number) => mix(-0.6, 0.46, smooth((x / RANGE + 1) / 2) * 0.7 + clamp((x / RANGE + 1) / 2, 0, 1) * 0.3)
  const home = () => -RANGE * (wall ? 0.86 : 1)

  function contact() {
    const lead = ex + W / 2, trail = ex - W / 2
    if (wall) side = -1
    else if (side === -1 && lead > 0.2) side = trail > 0.12 ? 1 : 0
    else if (side === 1 && trail < -0.2) side = lead < -0.12 ? -1 : 0
    else if (side === 0 && trail > 0.12) side = 1
    else if (side === 0 && lead < -0.12) side = -1
    const edge = side === 1 ? trail : lead
    if (side === -1 && lead < -0.75 || side === 1 && trail > 0.75) return
    const cz = NZ >> 1, ri = Math.ceil(0.55 / hz), j0 = Math.max(1, Math.floor((VT - ey - H / 2 - 0.5) / hy)), j1 = Math.min(NY - 1, Math.ceil((VT - ey + H / 2 + 0.5) / hy))
    const push = clamp(ev, -6, 6)
    for (let j = j0; j <= j1; j++) for (let i = cz - ri; i <= cz + ri; i++) {
      const n = j * NZ + i, z = Math.abs(-VZ / 2 + i * hz), y = Math.abs(VT - j * hy - ey)
      if (side === 0) {
        if (z < 0.07 && y < H / 2) v[n] += push * 0.05
        continue
      }
      const fall = 1.5 * Math.max(0, z - 0.05) + 1.3 * Math.max(0, y - H / 2 - 0.05), u = rest[n] + d[n]
      if (side === -1 && u < edge + 0.055 - fall) { d[n] = edge + 0.055 - fall - rest[n]; v[n] = Math.max(v[n], push) }
      if (side === 1 && u > edge - 0.03 + fall) { d[n] = edge - 0.03 + fall - rest[n]; v[n] = Math.min(v[n], push) }
    }
  }

  const cz2 = 10 / (hz * hz), cy2 = 13 / (hy * hy)
  function advanceCloth() {
    time += STEP
    const auto = state === 'go' || state === 'push'
    const k = auto ? 260 : state === 'drag' ? 190 : 46, c = auto ? 30 : state === 'drag' ? 24 : wall ? 6.5 : 12
    if (state !== 'leave') {
      ev += ((goal - ex) * k - ev * c) * STEP
      ex += ev * STEP
    }
    for (let j = 1; j < NY; j++) {
      const a = j * NZ, down = j < NY - 1 ? NZ : 0, w = wind * j / NY
      for (let i = 0; i < NZ; i++) {
        const n = a + i, o = d[n], l = i ? d[n - 1] : o, r = i < NZ - 1 ? d[n + 1] : o
        v[n] += ((l + r - 2 * o) * cz2 + (d[n - NZ] + d[n + down] - 2 * o) * cy2 - o * 9 - v[n] * 2.1) * STEP
        if (w) v[n] += w * Math.sin(time * 1.7 + sway[n]) * STEP
      }
    }
    for (let n = NZ; n < count; n++) d[n] += v[n] * STEP
    if (state !== 'leave' && size > 0.98) contact()
  }

  function weave() {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NZ; i++) {
      const o = j * NZ, b = d[o + i], m = j * MZ + i * FINE
      shape[m] = drape[m] + b
      if (i === NZ - 1) continue
      const a = d[o + (i ? i - 1 : 0)], c = d[o + i + 1], e = d[o + (i < NZ - 2 ? i + 2 : NZ - 1)]
      for (let k = 1; k < FINE; k++) {
        const t = k / FINE
        shape[m + k] = drape[m + k] + 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - e) * t * t + (3 * b - a - 3 * c + e) * t * t * t)
      }
    }
    for (let j = 0, q = 0; j < NY; j++) {
      const up = j ? -MZ : 0, dn = j < NY - 1 ? MZ : 0, sy = -1 / (hy * ((j ? 1 : 0) + (j < NY - 1 ? 1 : 0)))
      for (let i = 0; i < MZ; i++) {
        const n = j * MZ + i, l = i ? 1 : 0, r = i < MZ - 1 ? 1 : 0
        data[q++] = shape[n]
        data[q++] = (shape[n + dn] - shape[n + up]) * sy
        data[q++] = (shape[n + r] - shape[n - l]) / (hf * (l + r))
      }
    }
  }

  function draw() {
    if (lost) return
    weave()
    ey = EY + Math.sin(time * 1.5) * 0.018
    const cut = rest[mid] + d[mid], seam = wall ? 50 : cut
    const cx = look + Math.sin(az) * DIST, cy = 1.62 + DIST * 0.045, cz = Math.cos(az) * DIST
    let fx = look - cx, fy = 1.2 - cy, fz = -cz
    const fl = Math.hypot(fx, fy, fz)
    fx /= fl; fy /= fl; fz /= fl
    const rl = Math.hypot(fz, fx), rx = -fz / rl, rz = fx / rl
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy
    const eye = (u: Record<string, WebGLUniformLocation | null>) => {
      gl.uniform3f(u.uC, cx, cy, cz)
      gl.uniform3f(u.uR, rx, 0, rz)
      gl.uniform3f(u.uU, ux, uy, uz)
      gl.uniform3f(u.uF, fx, fy, fz)
      gl.uniform4f(u.uLens, aspect * TAN, TAN, 0, OFF_Y)
    }
    const { room, mail, veil } = kit
    gl.viewport(0, 0, el.width, el.height)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.bindVertexArray(kit.flat)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.useProgram(room.p)
    eye(room.u)
    gl.uniform2f(room.u.uRes, el.width, el.height)
    gl.uniform2f(room.u.uHalo, 0.5, HALO_Y)
    gl.uniform4f(room.u.uMail, ex, ey, size, size)
    gl.uniform1f(room.u.uPush, clamp(d[mid], -0.6, 0.8))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    if (size > 0.01) {
      gl.useProgram(mail.p)
      eye(mail.u)
      gl.uniform4f(mail.u.uPose, 0, az * 0.5, tilt, size)
      gl.uniform1i(mail.u.uA, 0)
      gl.uniform1i(mail.u.uB, 1)
      gl.uniform1f(mail.u.uSeam, seam)
      for (let i = 0; i <= 5; i++) {
        gl.uniform1f(mail.u.uFace, i === 5 ? 1 : 0)
        gl.uniform3f(mail.u.uAt, ex, ey, -T / 2 + T * i / 5)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }
    gl.depthMask(false)
    gl.useProgram(veil.p)
    eye(veil.u)
    gl.uniform1i(veil.u.uA, 2)
    gl.uniform1f(veil.u.uClose, close)
    gl.uniform2f(veil.u.uFade, 0.79, 0.5)
    gl.bindVertexArray(kit.cloth)
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.live)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
    gl.depthMask(true)
    gl.colorMask(false, false, false, false)
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0)
    gl.colorMask(true, true, true, true)
    gl.depthMask(false)
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0)
    const settled = state === 'idle' && size === 1 && Math.abs(goal - ex) < 0.02
    const pose = !settled ? 'moving' : ex > 0 ? 'delivered' : wall ? 'blocked' : 'start'
    if (host.dataset.pose !== pose) host.dataset.pose = pose
  }

  const say = (next: VeilStep) => {
    if (next === step) return
    step = next
    options.onStep(next)
  }

  function launch() {
    wall = blocked
    state = wall ? 'push' : 'go'
    clock = 0
    from = ex
    goal = ex
    say(wall ? 'pushing' : 'going')
  }

  function run() {
    begun = true
    quiet = 0
    if (state === 'leave') { say(blocked ? 'pushing' : 'going'); return }
    grip = null
    delete host.dataset.held
    if (ex > -0.8) {
      state = 'leave'
      say(blocked ? 'pushing' : 'going')
    } else launch()
    wake()
  }

  function advance(dt: number) {
    if (state === 'leave') {
      size = Math.max(0, size - dt / 0.2)
      if (size === 0) {
        ex = -RANGE
        ev = 0
        tilt = 0
        side = -1
        launch()
      }
    } else size = Math.min(1, size + dt / 0.24)
    if (state === 'go') {
      clock += dt
      const q = smooth(clock / 3.3) * 2 - 1, e = 0.42 * q + 0.58 * q * q * q
      goal = e < 0 ? -from * e : RANGE * e
      if (ex > -0.6) say('crossing')
      if (clock > 3.3) { goal = RANGE; state = 'idle'; say('done') }
    } else if (state === 'push') {
      clock += dt
      goal = mix(from, -W / 2 + 0.62, smooth(clock / 1.3))
      if (clock > 1.6) { state = 'idle'; goal = home(); say('stopped') }
    }
    close += ((blocked ? 1 : 0) - close) * (1 - Math.exp(-dt * 5))
    const f = 1 - Math.exp(-dt * 3.4)
    az += (angle(ex) - az) * f
    look += (ex * FOLLOW - look) * f
    tilt += (clamp(-ev * 0.045, -0.16, 0.16) - tilt) * (1 - Math.exp(-dt * 7))
  }

  function heal() {
    if (Number.isFinite(ex + ev + d[mid] + v[mid] + size) && Math.abs(ex) < 4) return
    d.fill(0)
    v.fill(0)
    ex = goal = home()
    ev = tilt = debt = 0
    size = 1
    side = -1
    state = 'idle'
  }

  function frame(now: number) {
    raf = 0
    if (lost) return
    const real = last ? Math.max(0, now - last) / 1000 : 1 / 60
    last = now
    const dt = Math.min(real, 0.12)
    spent += real
    if (++seen === 24) {
      if (24 / spent < 27 && share > 0.6) { share = Math.max(0.6, share - 0.2); resize() }
      seen = spent = 0
    }
    advance(dt)
    debt += dt
    for (; debt >= STEP; debt -= STEP) advanceCloth()
    heal()
    const busy = state !== 'idle' || size < 1 || Math.abs(ev) > 0.01 || Math.abs(goal - ex) > 0.01
    quiet = busy ? 0 : quiet + Math.min(real, 0.5)
    wind = 0.9 * (1 - smooth((quiet - 1.2) / 1.8))
    if (quiet < 4) { draw(); wake(); return }
    last = seen = spent = 0
    if (share < 1) { const keep = share; share = 1; resize(); share = keep; crisp = true }
    draw()
  }

  function wake() {
    if (raf || !visible || lost || document.hidden || alive.signal.aborted) return
    if (crisp) { crisp = false; resize() }
    raf = requestAnimationFrame(frame)
  }

  function resize() {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight)
    aspect = w / h
    const scale = Math.min(devicePixelRatio || 1, 3, Math.sqrt((touch ? 2.6e6 : 5e6) / (w * h))) * share
    const cw = Math.round(w * scale), ch = Math.round(h * scale)
    if (el.width !== cw || el.height !== ch) { el.width = cw; el.height = ch }
  }

  const letGo = (e?: PointerEvent) => {
    if (!grip || (e && e.pointerId !== grip.id)) return
    const held = grip.on
    grip = null
    if (!held) return
    delete host.dataset.held
    state = 'idle'
    goal = !wall && ex > 0 ? RANGE : home()
    say(wall ? 'stopped' : goal > 0 ? 'done' : 'ready')
    quiet = 0
    wake()
  }
  el.addEventListener('pointerdown', e => {
    if (e.button || grip || state === 'leave') return
    grip = { id: e.pointerId, x: e.clientX, y: e.clientY, from: 0, on: false }
  }, listen)
  el.addEventListener('pointermove', e => {
    if (!grip || e.pointerId !== grip.id) return
    if (!grip.on) {
      if (Math.abs(e.clientX - grip.x) < 6 || Math.abs(e.clientX - grip.x) < Math.abs(e.clientY - grip.y)) return
      if (state === 'leave') { grip = null; return }
      begun = true
      grip.on = true
      grip.x = e.clientX
      grip.from = ex
      state = 'drag'
      try { el.setPointerCapture(e.pointerId) } catch {}
      host.dataset.held = 'true'
      options.onPull()
    }
    let g = clamp(grip.from + (e.clientX - grip.x) * 2 * DIST * TAN / host.clientHeight * 1.25, -RANGE, RANGE)
    const stop = -W / 2
    if (wall && g > stop) g = stop + 0.8 * (1 - Math.exp((stop - g) / 0.8))
    goal = g
    say(wall ? (g > stop ? 'pushing' : 'stopped') : g > 0.6 ? 'done' : g > -0.6 ? 'crossing' : 'ready')
    quiet = 0
    wake()
  }, listen)
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, letGo, listen)
  el.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    if (alive.signal.aborted) return
    lost = true
    options.onLive(false)
  }, listen)
  el.addEventListener('webglcontextrestored', () => {
    lost = false
    last = 0
    kit = build()
    draw()
    options.onLive(true)
    wake()
  }, listen)

  kit = build()
  resize()
  az = angle(ex)
  look = ex * FOLLOW
  draw()
  const pixel = new Uint8Array(4)
  gl.readPixels(el.width >> 1, el.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  if (pixel[3] === 0 || pixel[0] + pixel[1] + pixel[2] < 60) throw new Error('image')
  host.prepend(el)
  options.onLive(true)

  const sizes = new ResizeObserver(() => {
    resize()
    draw()
    wake()
  })
  sizes.observe(host)
  let opening = 0
  const sight = new IntersectionObserver(entries => {
    const { intersectionRatio: ratio } = entries[entries.length - 1]
    if (visible !== ratio > 0) last = seen = spent = 0
    visible = ratio > 0
    window.clearTimeout(opening)
    if (ratio >= 0.35 && !begun) opening = window.setTimeout(() => { if (!begun) run() }, 500)
    wake()
  }, { threshold: [0, 0.01, 0.35] })
  sight.observe(host)
  document.addEventListener('visibilitychange', () => {
    last = seen = spent = 0
    letGo()
    wake()
  }, listen)

  return {
    replay: run,
    block(next) {
      blocked = next
      run()
    },
    stop() {
      alive.abort()
      window.clearTimeout(opening)
      cancelAnimationFrame(raf)
      sizes.disconnect()
      sight.disconnect()
      el.remove()
      delete host.dataset.pose
      delete host.dataset.held
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
