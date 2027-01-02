export const hex = s => s.match(/../g).map(v => parseInt(v, 16))
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v
export const pick = (rand, list) => list[Math.floor(rand() * list.length)]
// 固定種子的亂數：每次開都長一樣。
export function dice(seed) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 2 ** 32 }
}
// 平滑的雜訊，0 到 1，用來決定大片的深淺。
const spot = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 2 ** 32 }
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g)
  const a = spot(i, j), b = spot(i + 1, j), c = spot(i, j + 1), d = spot(i + 1, j + 1)
  return a + (b - a) * f + (c - a) * g + (a - b - c + d) * f * g
}
// 全鎮的色盤。每種材質一串色，從暗到亮：{stone: '六個色', wood: '六個色'}。用到沒定的名字會直接告訴你。
export function colours(list) {
  const set = Object.fromEntries(Object.entries(list).map(([k, s]) => [k, s.trim().split(/\s+/).map(hex)]))
  return new Proxy(set, {get(o, k) { if (typeof k === 'string' && !(k in o)) throw Error(`色盤裡沒有「${k}」，請在 colours() 補上，從暗到亮六個色`); return o[k] }})
}
// 一張圖。所有東西都畫在這上面，畫完交給 stand、house 或 spread。數字一律從 0 算，0 最暗。
export class Pic {
  constructor(w, h) { this.w = Math.round(w); this.h = Math.round(h); this.data = new Uint8Array(this.w * this.h * 4) }
  px(x, y, c, k = 1) { x = Math.floor(x); y = Math.floor(y); if (!c || x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = (y * this.w + x) * 4; for (let n = 0; n < 3; n++) this.data[i + n] = Math.min(255, c[n] * k); this.data[i + 3] = 255 }
  has(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.data[(y * this.w + x) * 4 + 3] > 0 }
  clear(x, y) { if (this.has(x, y)) this.data[(y * this.w + x) * 4 + 3] = 0 }
  rect(x, y, w, h, c, k) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, k); return this }
  line(x0, y0, x1, y1, c, wide = 1) { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1; for (let i = 0; i <= n; i++) for (let j = 0; j < wide; j++) this.px(Math.round(x0 + (x1 - x0) * i / n) + j, Math.round(y0 + (y1 - y0) * i / n), c); return this }
  // 蓋一個手寫的小單位：'.332. 32221 .111.'，一組一列。c 是一串色，add 整體加減幾階。
  stamp(rows, x, y, c, {add = 0, flip = false, k = 1} = {}) {
    for (const [j, row] of (typeof rows === 'string' ? rows.trim().split(/\s+/) : rows).entries()) for (let i = 0; i < row.length; i++) { const n = row[i]; if (n !== '.') this.px(x + (flip ? row.length - 1 - i : i), y + j, c[clamp(+n + add, 0, c.length - 1)], k) }
    return this
  }
  // 已經畫好的地方壓暗或提亮。cool 大於 0 會偏冷，屋簷下的影子用。
  tint(x, y, w, h, k, cool = 0) { for (let j = Math.floor(y); j < y + h; j++) for (let i = Math.floor(x); i < x + w; i++) if (this.has(i, j)) { const n = (j * this.w + i) * 4, d = this.data; d[n] = Math.min(255, d[n] * (k - cool)); d[n + 1] = Math.min(255, d[n + 1] * k); d[n + 2] = Math.min(255, d[n + 2] * (k + cool)) } return this }
  blit(p, x, y, flip = false) { for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) { const n = (j * p.w + i) * 4; if (p.data[n + 3]) this.px(x + (flip ? p.w - 1 - i : i), y + j, [p.data[n], p.data[n + 1], p.data[n + 2]]) } return this }
  // 挖一個洞，看得到後面。門面開口、窗洞用。
  hole(x, y, w, h) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.clear(Math.floor(x) + i, Math.floor(y) + j); return this }
  mask(keep) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!keep(x, y)) this.clear(x, y); return this }
  // 沿外形的右邊和下面描一圈暗邊。左邊和上面留給光。
  edge(c) { const add = []; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.has(x, y) && (this.has(x - 1, y) || this.has(x, y - 1))) add.push([x, y]); for (const [x, y] of add) this.px(x, y, c); return this }
}
