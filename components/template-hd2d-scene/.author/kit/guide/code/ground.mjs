import {dice} from './pic.mjs'

// 說誰常去哪裡，路自己走出來。人會挑省力的走：繞過陡坡和水，跟著別人踩過的走，所以路會彎、會併、會抄近道。沒人走的地方，草自己長回去。
// from、size 和 street、lay 用同一塊範圍，x、z 是場景裡的位置。height(x, z) 是地的高度；water(x, z) 有水就回 true；blocked(x, z) 是房子、牆這種過不去的。
// trips 是每天的事：{from: [x, z], to: [x, z], often: 幾個人常走（1 是偶爾，5 是天天好幾趟）, cart: 有車嗎}。走出畫面的路，終點就放在範圍邊上。
// 回傳的 walk、wild、wet 都是 (x, z) => 0 到 1，用場景的位置問。street 的座標從圖的左上角算起，用 forStreet 接：street(w, d, g.forStreet.walk, {wild: g.forStreet.wild, wet: g.forStreet.wet, pave})。
// 路不對，先改原因：坡太陡、少了一家人、橋在別的地方。真的改不動，再用 slope.mjs 的 trail 自己補一條。
export function ground({from: [X, Z], size: [W, D], height, water = () => false, blocked = () => false, trips, seed = 3}) {
  const q = 2, w = Math.ceil(W * q) + 1, d = Math.ceil(D * q) + 1, n = w * d, rand = dice(seed), at = i => [X + (i % w) / q, Z + Math.floor(i / w) / q]
  const H = new Float32Array(n), wall = new Uint8Array(n), sea = new Uint8Array(n), trod = new Float32Array(n)
  for (let i = 0; i < n; i++) { const [x, z] = at(i); H[i] = height(x, z); sea[i] = water(x, z) ? 1 : 0; wall[i] = sea[i] || blocked(x, z) ? 1 : 0 }
  const steps = []; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if ((a || b) && Math.abs(a) + Math.abs(b) !== 4 && !(a % 2 === 0 && b % 2 === 0)) steps.push([a, b, Math.hypot(a, b) / q])
  const cell = ([x, z]) => Math.max(0, Math.min(d - 1, Math.round((z - Z) * q))) * w + Math.max(0, Math.min(w - 1, Math.round((x - X) * q)))
  const go = (a, b, cart, mood) => { // 最省力的走法
    const cost = new Float64Array(n).fill(1e9), back = new Int32Array(n).fill(-1), heap = [[0, a]]; cost[a] = 0
    const push = e => { let i = heap.push(e) - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { const j = (i - 1) >> 1; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j } }
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { let k = i, l = i * 2 + 1; for (const j of [l, l + 1]) if (j < heap.length && heap[j][0] < heap[k][0]) k = j; if (k === i) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k } } return top }
    while (heap.length) { const [c, i] = pop(); if (c > cost[i]) continue; if (i === b) break; const x = i % w, y = Math.floor(i / w)
      for (const [s, t, far] of steps) { const u = x + s, v = y + t; if (u < 0 || v < 0 || u >= w || v >= d) continue; const j = v * w + u; if (wall[j] && j !== b) continue
        const steep = Math.abs(H[j] - H[i]) / far, e = c + far * (1 + (steep / (cart ? .16 : .3)) ** 2) * (1 - .62 * Math.min(1, trod[j])) * (1 + mood[j]); if (e < cost[j]) { cost[j] = e; back[j] = i; push([e, j]) } } }
    if (back[b] < 0) return null; const line = []; for (let i = b; i >= 0; i = back[i]) line.push(at(i)); return line.reverse()
  }
  const soften = (line, times) => { for (let k = 0; k < times; k++) line = line.map((p, i) => i && i < line.length - 1 ? [(line[i - 1][0] + p[0] * 2 + line[i + 1][0]) / 4, (line[i - 1][1] + p[1] * 2 + line[i + 1][1]) / 4] : p); return line }
  // 腳印記在細一點的格子上，邊走邊累積
  const f = 8, fw = W * f | 0, fd = D * f | 0, mark = new Float32Array(fw * fd), lines = []
  const press = (x, z, r, k) => { const cx = (x - X) * f, cz = (z - Z) * f, R = r * f * 2.4; for (let b = Math.max(0, cz - R | 0); b <= Math.min(fd - 1, cz + R); b++) for (let a = Math.max(0, cx - R | 0); a <= Math.min(fw - 1, cx + R); a++) mark[b * fw + a] += k * Math.exp(-((a - cx) ** 2 + (b - cz) ** 2) / (r * f) ** 2) }
  const walkOn = (line, r, k, side) => { for (let i = 1; i < line.length; i++) { const [a, b] = line[i - 1], [c, e] = line[i], far = Math.hypot(c - a, e - b) || 1e-6, m = Math.max(1, Math.ceil(far * 5)); for (let j = 0; j < m; j++) { const u = j / m; press(a + (c - a) * u - (e - b) / far * side, b + (e - b) * u + (c - a) / far * side, r, k * far / m) } } }
  // 一輪一輪走：後來的人跟著舊路走，沒人再走的舊痕會長回草
  for (let round = 0; round < 12; round++) { for (let i = 0; i < mark.length; i++) mark[i] *= .8; for (let i = 0; i < n; i++) trod[i] *= .85; for (const [k, t] of trips.entries()) {
    const bumps = [rand() * 9, rand() * 9, .5 + rand() * .5], mood = new Float32Array(n); for (let i = 0; i < n; i++) { const [x, z] = at(i); mood[i] = Math.max(0, Math.sin(x * bumps[2] + bumps[0]) * Math.sin(z * bumps[2] * 1.3 + bumps[1])) * .5 / (1 + round * .5) }
    const raw = go(cell(t.from), cell(t.to), t.cart, mood); if (!raw) throw Error(`第 ${k + 1} 趟走不到：${t.from} 到 ${t.to}。中間被水、牆或陡坡擋住了，想想他實際上怎麼過去`)
    const line = soften(raw, 7), busy = t.often ?? 2, sway = (rand() - .5) * .36; for (const [x, z] of line) for (const [a, b, e] of [[0, 0, .12], [.5, 0, .07], [-.5, 0, .07], [0, .5, .07], [0, -.5, .07]]) { const i = cell([x + a, z + b]); trod[i] = Math.min(1, trod[i] + e * busy) }
    if (t.cart) { walkOn(line, .15, busy * .8, .42 + sway * .1); walkOn(line, .15, busy * .8, -.42 + sway * .1); walkOn(line, .5, busy * .05, 0) } else walkOn(line, .3, busy * .3, sway)
    lines[k] = line
  } }
  const peak = new Float32Array(fw * fd); for (let i = 0; i < peak.length; i++) peak[i] = Math.max(0, .9 * (1 - Math.exp(-mark[i] * .5)) - .03)
  // 離人多遠、離水多近：從有人走、有水的地方往外量
  const reach = hit => { const o = new Float32Array(n).fill(99); for (let i = 0; i < n; i++) if (hit(i)) o[i] = 0; for (const s of [1, -1]) for (let i = s > 0 ? 0 : n - 1; i >= 0 && i < n; i += s) { const x = i % w; if (x - s >= 0 && x - s < w) o[i] = Math.min(o[i], o[i - s] + 1 / q); for (const [a, c] of [[0, 1], [-1, 1.41], [1, 1.41]]) { const j = i - s * w + a; if (j >= 0 && j < n && x + a >= 0 && x + a < w) o[i] = Math.min(o[i], o[j] + c / q) } } return o }
  const people = reach(i => trod[i] > .2), shore = reach(i => sea[i]), inland = reach(i => !sea[i])
  const read = (a, aw, ad, k) => (x, z) => { const u = Math.max(0, Math.min(aw - 1.01, (x - X) * k)), v = Math.max(0, Math.min(ad - 1.01, (z - Z) * k)), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, m = j * aw + i; return (a[m] * (1 - s) + a[m + 1] * s) * (1 - t) + (a[m + aw] * (1 - s) + a[m + aw + 1] * s) * t }
  const walk = read(peak, fw, fd, f), away = read(people, w, d, q), near = read(shore, w, d, q), afloat = read(inland, w, d, q), g = {lines, walk, wild: (x, z) => Math.max(0, Math.min(1, (away(x, z) - .8) / 6)), wet: (x, z) => Math.max(0, Math.min(1, 1.45 - near(x, z) / (1.15 + .35 * Math.sin(x * .9 + z * .6))))}
  g.forStreet = Object.fromEntries(['walk', 'wild', 'wet'].map(k => [k, (x, z) => g[k](x + X, z + Z)]))
  // 東西長在有理由的地方：spots(12, p => p.wet > .5 && p.walk < .1) 給十二個位置。p 有 x、z、y、walk、wild、wet、shore（離水邊幾格，水裡是負的）。
  // together 是幾個長成一叢，1 就是各自散開。長在水裡的要加 water: true，例如香蒲：spots(20, p => p.shore > -1 && p.shore < .3, {water: true})。
  g.spots = (count, fits, {together = 3, apart = 1.6, seed = 5, water: wade = false} = {}) => { const dice2 = dice(seed), out = [], look = (x, z) => ({x, z, y: height(x, z), walk: walk(x, z), wild: g.wild(x, z), wet: g.wet(x, z), shore: near(x, z) - afloat(x, z)})
    const ok = p => p.x > X && p.x < X + W && p.z > Z && p.z < Z + D && (wade || p.shore > 0) && !blocked(p.x, p.z) && fits(p); for (let i = 0; i < 4000 && out.length < count; i++) { const p = look(X + dice2() * W, Z + dice2() * D); if (!ok(p) || out.some(o => Math.hypot(o.x - p.x, o.z - p.z) < apart * 1.8)) continue; out.push(p); for (let k = 1; k < together && out.length < count; k++) { const a = dice2() * 6.28, r = apart * (.35 + .5 * dice2()), m = look(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r * .7); if (ok(m)) out.push(m) } } return out }
  return g
}
