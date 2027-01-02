import {clamp, noise} from './pic.mjs'
import {plaster, beam} from './wall.mjs'
// 房子正面的零件。(圖, 色盤, x, y, 寬, 高, 選項)。會用到的色名：wood 木頭、frame 窗框、glass 玻璃、stone 窗台、metal 鐵件、lamp 燈光。

export function glass(p, C, x, y, w, h, {lit = false, curtain = null, drawn = .24} = {}) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const s = (i + j * .8) / (w + h), v = s < .2 ? 3 : s < .28 ? 4 : s < .5 ? 2 : s > .62 && s < .7 ? 2 : 1; p.px(x + i, y + j, lit ? C.lamp[clamp(v, 1, 4)] : C.glass[v]) }
  p.rect(x, y, w, 1, C.glass[0])
  if (curtain) for (let i = 0; i < w; i++) { const e = Math.min(i, w - 1 - i), d = e < w * drawn ? h - (i % 3 === 2 ? 1 : 0) : 2 + (i % 3 ? 0 : 1); for (let j = 1; j < d; j++) p.px(x + i, y + j, C[curtain][i % 3 ? 4 : 3]) }
  return p
}
// 窗：框、格、窗台和它的影子。bars 是橫幾欄、直幾列。shutter 給色名才有窗板，全鎮只挑一兩家給鮮的顏色。curtain 給色名才有窗簾，drawn 是每邊拉上多少，.5 是全關；每扇不一樣才像有人住。
export function win(p, C, x, y, w, h, {bars = [2, 2], shutter = null, curtain = null, drawn, lit = false} = {}) {
  const f = C.frame; p.rect(x - 2, y - 2, w + 4, h + 4, f[1]); glass(p, C, x, y, w, h, {lit, curtain, drawn})
  for (let i = 0; i < w + 4; i++) p.px(x - 2 + i, y - 2, f[i % 7 === 3 ? 3 : 4])
  for (let j = 0; j < h + 3; j++) { p.px(x - 2, y - 1 + j, f[3]); p.px(x - 1, y - 1 + j, f[2]); p.px(x + w, y - 1 + j, f[2]); p.px(x + w + 1, y - 1 + j, f[1]) }
  for (let i = 1; i < bars[0]; i++) p.rect(x + Math.round(w * i / bars[0]), y, 1, h, f[3])
  for (let i = 1; i < bars[1]; i++) p.rect(x, y + Math.round(h * i / bars[1]), w, 1, f[3])
  p.rect(x - 3, y + h + 1, w + 6, 1, C.stone[5]); p.rect(x - 3, y + h + 2, w + 6, 1, C.stone[3]); p.rect(x - 2, y + h + 3, w + 4, 1, C.stone[1])
  if (shutter) for (const side of [-1, 1]) { const n = Math.round(w / 2) + 1, a = side < 0 ? x - 3 - n : x + w + 3; for (let j = 0; j < h + 2; j++) for (let i = 0; i < n; i++) { const rim = i === 0 || i === n - 1 || j < 2 || j > h - 1 || Math.abs(j - h / 2) < 1; p.px(a + i, y - 1 + j, C[shutter][i === 0 || j === 0 ? 4 : i === n - 1 || j === h + 1 ? 1 : rim ? 3 : [1, 3, 2][j % 3]]) } }
  return p
}
// 門：石框、木板、鐵件、門檻。arch 圓頂；open 給色名就是敞開的，看得進去一點點。
export function door(p, C, x, y, w, h, {c = 'wood', frame = 'stone', arch = false, open = null} = {}) {
  const inside = (i, j) => { const m = (w - 1) / 2, q = Math.abs(i - m) / m; return !arch || j >= w * .32 * (1 - Math.sqrt(Math.max(0, 1 - q * q))) }
  for (let j = -3; j < h; j++) for (let i = -3; i < w + 3; i++) {
    if (!inside(clamp(i, 0, w - 1), j + 3.4)) continue
    const side = i < 0 || i >= w, k = Math.floor((side ? j + 60 : i + 15) / 5), seam = (side ? j + 60 : i + 15) % 5 === 4
    p.px(x + i, y + j, C[frame][seam ? 1 : clamp(3 + (k % 3 ? 0 : 1) + (i === -3 || j === -3 ? 1 : 0) - (i === w + 2 ? 1 : 0), 0, 5)])
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!inside(i, j)) continue
    if (open) { p.px(x + i, y + j, C[open][j > h * .82 ? 2 : j > h * .6 ? 1 : 0]); continue }
    const rim = j < 2 || i < 1 || !inside(i, j - 2), k = i % 5, b = 3 + (noise(j * .15, Math.floor(i / 5) * 4) > .6 ? 1 : 0) - (rim ? 2 : 0)
    p.px(x + i, y + j, C[c][clamp(k === 4 ? 1 : k === 0 && !rim ? b + 1 : b, 0, 5)])
  }
  if (!open) { for (const q of [.24, .76]) { p.rect(x + 1, y + Math.round(h * q), w - 5, 1, C.metal[3]); p.rect(x + 1, y + Math.round(h * q) + 1, w - 6, 1, C.metal[0]) } p.px(x + w - 4, y + (h >> 1) + 2, C.metal[5]); p.px(x + w - 4, y + (h >> 1) + 3, C.metal[2]) }
  p.rect(x - 3, y + h - 2, w + 6, 1, C.stone[5]); p.rect(x - 3, y + h - 1, w + 6, 1, C.stone[2])
  return p
}
// 一層樓的木架牆。bays 是柱子的位置，從 0 到 1：[0, .35, .7, 1] 是三格。brace 是 [第幾格, 1 或 -1]，斜撐。
// fill 不給就填灰泥；給 (圖, x, y, 寬, 高, 第幾格) => {} 就自己畫每一格。
export function timber(p, C, x, y, w, h, bays, {c = 'wall', wood = 'wood', seed = 1, brace = [], post = 4, fill = null} = {}) {
  const at = bays.map(b => x + Math.round(b * (w - post)))
  at.slice(0, -1).forEach((a, i) => { const box = [a + post, y + 4, at[i + 1] - a - post, h - 4]; fill ? fill(p, ...box, i) : plaster(p, C, ...box, {c, seed: seed * 10 + i, peel: i % 2 ? .6 : .2}) })
  for (const [i, dir] of brace) { const a = at[i] + post, n = at[i + 1] - 1 - a; for (let k = 0; k <= n; k++) for (let t = 0; t < 4; t++) p.px(a + k, y + 3 + t + Math.round((dir > 0 ? k : n - k) * (h - 8) / n), C[wood][t === 0 ? 4 : t === 3 ? 1 : 3 - (k % 5 ? 0 : 1)]) }
  at.forEach((a, i) => beam(p, C, a, y, post, h, {c: wood, seed: seed + i})); beam(p, C, x, y, w, 4, {c: wood, seed: seed + 9}); beam(p, C, x, y + h - 3, w, 3, {c: wood, seed: seed + 11})
  return p.tint(x + post, y + 4, w - post * 2, 2, .82, .03)
}
