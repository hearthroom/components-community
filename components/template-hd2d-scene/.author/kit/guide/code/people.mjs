import {Pic, clamp, hex} from './pic.mjs'
const ramp = s => s.split(' ').map(hex), INK = ramp('2a1c26 3b2833'), SKIN = '6d3a33 a5614a d2906a efbd92 ffdfbd fff0d8', BOOT = '1e171c 3a2829 5c3e33 855c42 b0845a'
// 橢球：[色, x, y, 前後, 半寬, 半高, 半深, 歪幾弧度]。前面的蓋住後面的，兩塊交界時後面那塊壓暗，手和身體才分得開。
export function body(parts, {w = 34, h = 42} = {}) {
  const p = new Pic(w, h), near = new Float32Array(w * h).fill(-1e9), who = new Int16Array(w * h).fill(-1)
  parts.forEach(([c, cx, cy, cz, a, b, d, roll = 0], n) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + .5 - cx, dy = y + .5 - cy, u = (dx * Math.cos(roll) + dy * Math.sin(roll)) / a, v = (dy * Math.cos(roll) - dx * Math.sin(roll)) / b; if (u * u + v * v > 1) continue
    const q = Math.sqrt(1 - u * u - v * v), z = cz + d * q, k = y * w + x; if (z < near[k]) continue
    const X = dx / a / a, Y = dy / b / b, lit = (-.5 * X - .62 * Y + .6 * q / d) / (Math.hypot(X, Y, q / d) || 1)
    near[k] = z; who[k] = n; p.px(x, y, c[clamp(Math.round((lit * .6 + .44) * (c.length - 1)), 0, c.length - 1)])
  } })
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const k = y * w + x; if (who[k] >= 0 && [k - 1, k - w, k + 1].some(n => who[n] >= 0 && who[n] !== who[k] && near[n] > near[k] + 1.2)) p.tint(x, y, 1, 1, .74, .04) }
  return p
}
// 一個人。一格 36 點畫，腳底在 (15, 40)。face：'s' 正面、'n' 背面、'e' 側面朝右；朝左就把立起來的那片 scale.x = -1。
// 色都是一串五到六個色，從暗到亮。legs 褲子或 skirt 裙子選一個。left、right 是兩隻手：[手肘 x, y, 手掌 x, y]，身體中線是 15。
// hat：'straw'、'cap'、'scarf'。extra 再加幾顆橢球：背包、籃子、鬍子都這樣加，色直接寫字串。
export function human({face = 's', hair, top, legs, skirt, apron, skin = SKIN, hat, hatColour = '4a3524 755530 a37d3e c9a354 e5c877', long = 0, bald = false, sit = false, left = [8.3, 24, 7.6, 28.6], right = [21.7, 24, 22.4, 28.6], extra = []}) {
  const H = ramp(hair), S = ramp(skin), A = ramp(top), B = ramp(legs ?? skirt), O = ramp(BOOT), K = ramp(hatColour), F = apron && ramp(apron), X = 15, e = face === 'e', n = face === 'n', P = []
  const arm = ([ax, ay, hx, hy], z) => { const sx = ax < X ? X - 4.4 + (e ? 2.5 : 0) : X + 4.4 - (e ? 2.5 : 0), sy = 20.4, turn = (x0, y0, x1, y1) => Math.atan2(-(x1 - x0), y1 - y0); P.push([A, (sx + ax) / 2, (sy + ay) / 2, z, 2, Math.hypot(ax - sx, ay - sy) / 2 + 1.7, 2, turn(sx, sy, ax, ay)], [A, (ax + hx) / 2, (ay + hy) / 2, z + .4, 1.8, Math.hypot(hx - ax, hy - ay) / 2 + 1.2, 1.9, turn(ax, ay, hx, hy)], [S, hx, hy + .6, z + 1, 1.6, 1.6, 1.6]) }
  if (sit) P.push([O, 11.5, 38.6, 5, 2.5, 2, 2.4], [O, 18.5, 38.6, 5, 2.5, 2, 2.4], [B, 11.6, 34.6, 4, 2.6, 4, 2.6], [B, 18.4, 34.6, 4, 2.6, 4, 2.6], [B, X, 31, 2, 6.4, 3.2, 4])
  else if (legs) { const [l, r] = e ? [12.4, 17.6] : [12.1, 17.9]; P.push([O, l + (e ? .6 : -.2), 38.4, 1, 2.9, 2.1, 2.4], [O, r + (e ? 1 : .2), 38, e ? 2 : .6, 2.9, 2.1, 2.4], [B, l, 32.8, .8, 2.7, 5.2, 2.3, e ? .12 : .04], [B, r, 32.5, e ? 1.4 : .6, 2.7, 5.2, 2.3, e ? -.12 : -.04]) }
  else P.push([O, 12.4, 38.8, .6, 2.2, 1.7, 2], [O, 17.6, 38.8, .6, 2.2, 1.7, 2], [B, X, 33.4, .8, 6.8, 6, 4.2], [B, X, 28.4, .8, 5.2, 4.6, 3.4])
  P.push([A, X, 23, .8, e ? 4 : 5.1, 6.2, 3.2], [B, X, 28.4, .5, e ? 3.9 : 4.9, 2.6, 3])
  if (F && !n) P.push([F, X + (e ? 1.5 : 0), 27.6, 2.2, e ? 3 : 4.1, 6.2, 2.7], [F, X + (e ? 1.5 : 0), 22.4, 2.4, 2.9, 3.4, 2.2])
  arm(left, e ? -1.5 : 1.8); arm(right, e ? 3.4 : 1.8)
  const y = 11, x = X + (e ? .8 : 0), crown = bald ? S : H
  if (n) P.push([crown, x, y, 5, 7, 7.2, 4.6]); else {
    P.push([crown, x - (e ? 1 : 0), y - 1.2, 3, 7.2, 7, 4.6], [S, x + (e ? 1.9 : 0), y + 1.2, 5, e ? 4.9 : 5.5, 5.1, 4.1])
    if (!bald) P.push([H, x - 3.4, y - 4.2, 7, 4, 2.9, 2.6, -.35], [H, x + 3, y - 4.5, 6.8, 3.9, 2.7, 2.6, .35])
    if (e) P.push([H, x - 4.3, y + .6, 6.4, 3, 4.9, 2.8], [S, x - .8, y + 1.8, 7.4, 1.3, 1.6, 1.6])
  }
  if (long) P.push(...(n || e ? [[H, x - (e ? 5 : 0), y + 5, 4.6, e ? 2.7 : 5, 4 + long, 3]] : [[H, x - 6, y + 4, 4, 1.9, 3.6 + long, 2], [H, x + 6, y + 4, 4, 1.9, 3.6 + long, 2]]))
  if (hat === 'straw') P.push([K, x, y - 3.2, 7.4, 10.4, 2.5, 4.4], [K, x, y - 6, 8.4, 5.4, 3.9, 3.6])
  if (hat === 'cap') P.push([K, x - .6, y - 5.2, 7.4, 6.8, 3.9, 3.8], [K, x + (e ? 4.5 : 0), y - 2.8, 8.4, e ? 4 : 5.4, 1.5, 2.6])
  if (hat === 'scarf') P.push([K, x, y - 3.8, 7.2, 7.3, 4.9, 4.4], ...(n ? [[K, x, y + 2, 6.5, 6, 5, 3.6]] : []))
  const p = body([...P, ...extra.map(([c, ...r]) => [ramp(c), ...r])]), eye = a => { p.px(a, y + 1, INK[0]); p.px(a, y + 2, INK[1]) }
  if (e) { eye(x + 4); p.px(x + 4, y - 1, H[1]); p.px(x + 7, y + 3, S[3]); p.px(x + 3, y + 4, S[2]); p.px(x + 5, y + 5, S[1]) }
  else if (!n) { eye(x - 3); eye(x + 2); for (const a of [-3, 2]) p.px(x + a, y - 1, H[1]); for (const a of [-4, 3]) p.px(x + a, y + 4, S[2]); p.px(x - 1, y + 3, S[2]); p.rect(x - 1, y + 5, 2, 1, S[1]) }
  else if (hat && hat !== 'scarf' && !bald) for (let a = -4; a < 5; a += 2) p.rect(x + a, y + 4 - (a & 2 ? 1 : 0), 1, 3, H[a < 0 ? 2 : 1]) // 帽子底下露出的髮尾
  else if (!hat && !bald) { // 後腦杓一綹一綹，不要像顆球
    for (const [a, b, L, s] of [[-5, -2, 7, -1], [-2, -4, 8, -1], [1, -3, 9, 0], [4, -2, 7, 1]]) for (let j = 0; j < L; j++) p.px(x + a + Math.round(s * j / 4), y + b + j, H[j > L - 3 ? 0 : 1])
    for (const [a, b, L] of [[-4, -5, 4], [0, -6, 4], [3, -4, 3]]) p.rect(x + a, y + b, 1, L, H[4])
  }
  if (!n && !e && !apron) { p.rect(X - 1, 18, 2, 1, S[2]); p.px(X, 19, S[1]); p.line(X, 21, X, 27, A[1]) }
  if (legs && !sit) p.line(X - 5, 28, X + 4, 28, O[2])
  return p
}
