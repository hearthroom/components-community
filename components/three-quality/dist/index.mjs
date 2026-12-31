// Headless helpers. The host owns its renderer, menu and persistent preferences.
export function createQuality(presets) {
  return (name, overrides = {}) => {
    if (!Object.hasOwn(presets, name)) throw new RangeError('Unknown quality preset')
    const result = {...presets[name]}
    if (overrides == null) return result
    for (const key of Object.keys(result)) {
      if (Object.hasOwn(overrides,key) && overrides[key] !== undefined) result[key] = overrides[key]
    }
    return result
  }
}

// A lower step is sticky until reset. Discard hidden tabs and initial scene uploads.
export function createPace({steps = 3, warmup = 45, frames = 60, slow = 42, gap = 250} = {}) {
  if (![steps,warmup,frames].every(Number.isSafeInteger) || steps < 1 || warmup < 0 || frames < 1 ||
      !Number.isFinite(gap) || !Number.isFinite(slow) || slow <= 0 || gap <= slow)
    throw new RangeError('Invalid frame window')
  let level = 0, times = [], warm = warmup
  function rest() { times = []; warm = warmup }
  return {
    get level() { return level },
    rest,
    reset() { level = 0; rest() },
    frame(ms) {
      if (!Number.isFinite(ms) || ms <= 0 || ms > gap) { rest(); return false }
      if (level === steps - 1) return false
      if (warm > 0) { warm--; return false }
      times.push(ms)
      if (times.length < frames) return false
      const middle = times.sort((a,b) => a-b)[Math.floor(frames/2)]
      times = []
      if (middle <= slow) return false
      level++
      rest()
      return true
    },
  }
}

// RGBA8 and DEPTH_COMPONENT24, counting depth as four bytes per sample.
// Never ask WebGL for a count it would round up behind the application's back.
export function createSampling({budget = 32 * 1024 * 1024} = {}) {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid MSAA byte budget')
  const cache = new WeakMap()
  return (gl, width, height, requested = 2, allowHigher = false) => {
    if (gl?.isContextLost?.()) {
      cache.delete(gl)
      return 0
    }
    if (![2,4].includes(requested) || !gl?.getInternalformatParameter ||
        ![width,height].every(n => Number.isSafeInteger(n) && n > 0)) return 0
    let supported = cache.get(gl)
    if (!supported) {
      const counts = fmt => gl.getInternalformatParameter(gl.RENDERBUFFER,fmt,gl.SAMPLES)
      const depth = counts(gl.DEPTH_COMPONENT24)
      const color = counts(gl.RGBA8)
      // Loss can occur between the two queries, even on a previously valid context.
      if (!depth || !color || gl.isContextLost?.()) return 0
      supported = Array.from(color).filter(n => depth.includes(n))
      cache.set(gl,supported)
    }
    const fits = n => supported.includes(n) && width * height * n * 8 <= budget
    if (requested === 4 && fits(4)) return 4
    if (fits(2)) return 2
    return allowHigher && fits(4) ? 4 : 0
  }
}

// Inject the addon from the game's own Three revision. EffectComposer owns sizing afterwards.
export function createFXAA(FXAAPass, width, height) {
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0))
    throw new RangeError('Expected drawing buffer dimensions')
  const pass = new FXAAPass()
  pass.setSize(width,height)
  return pass
}
