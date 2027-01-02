import {dice, clamp, noise, pick} from './pic.mjs'
// 每個函式都是 (圖, 色盤, x, y, 寬, 高, 選項)，單位是點。光從左上來。選項裡的 c 是色盤裡的名字。

// 石牆：一顆顆錯縫砌，每顆自己的深淺、缺角、斷掉的亮邊。c 可以給好幾種石頭混著砌。
// dark 整面暗幾階；wet 最下面幾排泡過水；moss 0 到 1，長苔的比例，顏色取 leaf。
export function masonry(p, C, x0, y0, w, h, {c = ['stone'], seed = 1, tall = 5, long = [5, 11], dark = 0, wet = 0, moss = 0} = {}) {
  const r = dice(seed * 77 + 3), kinds = [c].flat().map(k => C[k]); let y = y0 + h, row = 0
  while (y > y0) {
    const t = Math.min(tall + (r() < .3 ? 1 : 0) - (r() < .2 ? 1 : 0), y - y0); y -= t
    for (let x = x0 - Math.floor(r() * 6); x < x0 + w;) {
      const n = long[0] + Math.floor(r() * (long[1] - long[0] + 1)), tone = pick(r, kinds), soaked = row < wet
      const b = clamp(3 + (r() < .25 ? 1 : 0) - (r() < .3 ? 1 : 0) - dark - (soaked ? 2 : 0), 1, 4), chip = Math.floor(r() * 4), gap = Math.floor(r() * n), green = !soaked && r() < moss * (.3 + (y - y0) / h)
      for (let j = 0; j < t; j++) for (let i = 0; i < n; i++) {
        const X = x + i; if (X < x0 || X >= x0 + w) continue
        let v = b
        if (i === n - 1 || j === t - 1) v = b > 2 ? 1 : 0
        else if (j === 0) v = i === gap || i === gap + 1 ? b : b + 1
        else if (i === 0 && j < t - 2) v = b + 1
        else if (j === t - 2 || i === n - 2) v = b - 1
        if (j === 0 && (i === 0 && chip & 1 || i === n - 2 && chip & 2)) v = b - 2
        p.px(X, y + j, tone[clamp(v, 0, 5)])
        if (green && j < 2 && i < n - 1 && r() < .7) p.px(X, y + j, C.leaf[j ? 2 : 3])
      }
      x += n
    }
    row++
  }
  return p
}
// 灰泥：這一格自己算明暗。梁下暗、牆腳有泥痕、幾塊剝落處露出 under 的顏色。
export function plaster(p, C, x0, y0, w, h, {c = 'wall', under = 'stone', seed = 1, stain = 1, shade = 5, peel = .5} = {}) {
  const r = dice(seed * 131 + 7), tone = C[c]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = noise((x + x0 + seed * 31) * .16, (y + y0) * .2) + .5 * noise((x + seed * 9) * .45, y * .5)
    let v = n > 1.02 ? 5 : n < .44 ? 3 : 4
    if (y < shade * (.55 + .2 * noise(x * .3, seed))) v--
    if (y < 2) v--
    if (x < 1 || x > w - 2) v--
    if (stain && h - y < 3 + 4 * noise(x * .25 + seed, 3)) v--
    p.px(x0 + x, y0 + y, tone[clamp(v, 1, 5)])
  }
  if (w > 14 && h > 14) for (let k = 0; k < w * h / 900 * peel - .3; k++) p.stamp(pick(r, ['..333333.. .344443.. 33444433. .33333333 ..344433. ...3333..', '.33333. 3444443 .344433 ..333..', '..3333... .344443.. 344434433 .33333333 ...33333.']), x0 + 2 + Math.floor(r() * (w - 12)), y0 + 4 + Math.floor(r() * (h - 11)), C[under])
  for (let k = 0; k < w / 16; k++) { let a = x0 + Math.floor(r() * w); const y = y0 + Math.floor(r() * h * .5); for (let i = 0; i < 5 + r() * 6 && y + i < y0 + h && a >= x0 && a < x0 + w; i++) { p.px(a, y + i, tone[2]); if (r() < .4) a += r() < .5 ? 1 : -1 } }
  return p
}
// 木料：順著長度走的直紋，一條斷續的亮線。直的橫的都用它。
export function beam(p, C, x, y, w, h, {c = 'wood', seed = 1} = {}) {
  const r = dice(seed * 17 + x * 3 + y), up = h > w, L = up ? h : w, t = up ? w : h, put = (a, b, v) => p.px(x + (up ? b : a), y + (up ? a : b), C[c][v])
  for (let a = 0; a < L; a++) for (let b = 0; b < t; b++) put(a, b, b === 0 ? (noise(a * .35 + seed * 7, x + y) > .35 ? 4 : 3) : b === t - 1 ? 1 : 2 + (noise(a * .12, b * 1.7 + seed + x) > .55 ? 1 : 0))
  for (let i = 0; i < L / 20; i++) { const a = Math.floor(r() * (L - 4)), b = 1 + Math.floor(r() * Math.max(1, t - 2)); for (let j = 0; j < 3; j++) put(a + j, b, 1) }
  return p
}
// 木板：dir 是 'v' 直的或 'h' 橫的，size 是一片幾點寬。
export function planks(p, C, x0, y0, w, h, {c = 'wood', size = 5, dir = 'v', seed = 1} = {}) {
  const r = dice(seed * 91 + 5), up = dir === 'v', L = up ? w : h, D = up ? h : w, put = (a, d, v) => p.px(x0 + (up ? a : d), y0 + (up ? d : a), C[c][clamp(v, 0, 5)])
  for (let a = 0, k = 0; a < L; k++) {
    const t = size + (r() < .3 ? 1 : 0), b = 3 + (r() < .3 ? 1 : 0) - (r() < .3 ? 1 : 0), cut = r() < .5 ? Math.floor(r() * D) : -9
    for (let i = 0; i < t && a + i < L; i++) for (let j = 0; j < D; j++) put(a + i, j, j === cut ? 1 : i === t - 1 ? 0 : i === 0 ? (noise(j * .3, k * 3.3 + seed) > .4 ? b + 1 : b) : b - (noise(j * .09 + k * 5, i * 2.1 + seed) > .66 ? 1 : 0))
    if (D > 20 && a + (t >> 1) < L) for (const q of [3, D - 4]) put(a + (t >> 1), q, 1)
    a += t
  }
  return p
}
// 瓦、石片、木瓦：每排錯開，暗縫、中間色、斷的亮邊。patch 是 [x, y, 寬, 高, 色名]，補過的一塊。
export function shingles(p, C, x0, y0, w, h, {c = 'roof', wide = 5, tall = 5, seed = 1, moss = 0, patch = null} = {}) {
  const r = dice(seed * 57 + 11); p.rect(x0, y0, w, h, C[c][1])
  for (let row = 0, y = y0 + h; y > y0 - tall; row++) {
    y -= tall
    for (let x = x0 - (row % 2 ? wide >> 1 : 0) - 1; x < x0 + w;) {
      const n = wide + (r() < .15 ? 1 : 0), big = noise(x * .05 + seed * 3, row * .22), b = 3 + (big > .66 ? 1 : 0) - (big < .32 ? 1 : 0) + (r() < .14 ? 1 : 0) - (r() < .17 ? 1 : 0), green = r() < moss * (1.6 - big), slip = r() < .06 ? 1 : 0, whole = r() < .35
      const tone = patch && x > patch[0] && x < patch[0] + patch[2] && y > patch[1] && y < patch[1] + patch[3] ? C[patch[4]] : C[c]
      for (let j = 0; j < tall; j++) for (let i = 0; i < n; i++) {
        const X = x + i, Y = y + j + slip; if (X < x0 || X >= x0 + w || Y < y0 || Y >= y0 + h) continue
        const v = j === 0 || i === n - 1 ? b - 2 : j === tall - 1 ? (whole && i > 1 ? b : b + 1) : j === 1 ? b - 1 : b
        p.px(X, Y, green && j > 1 && (i + j) % 4 ? C.leaf[clamp(v - 2, 1, 3)] : tone[clamp(v, 0, 5)])
      }
      x += n
    }
  }
  return p
}
// 草頂：一束束直的草莖，一層壓一層，層邊參差。
export function thatch(p, C, x0, y0, w, h, {c = 'roof', seed = 1, band = 15} = {}) {
  const r = dice(seed * 37 + 1)
  for (let x = 0; x < w; x++) for (let y = 0, v = 3, run = 0; y < h; y++) {
    if (run-- <= 0) { run = 2 + Math.floor(r() * 7); v = 2 + Math.floor(r() * 2.6) }
    const e = h - y + 3 * noise(x * .33, seed) + x % 3, q = e % band, big = noise(x * .045 + seed, y * .07)
    p.px(x0 + x, y0 + y, C[c][clamp(v + (e < band && q < 3 ? 0 : q < 1.3 ? (x % 5 < 2 ? -1 : -2) : q > band - 3 && x % 4 ? 1 : 0) + (big > .68 ? 1 : big < .3 ? -1 : 0), 0, 5)])
  }
  return p
}
