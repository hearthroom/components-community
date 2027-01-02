// 上去的路、過水的橋、沒人砌過的坎邊。都先問你怎麼走、走到哪裡，再照著長出來。
const dice = seed => () => ((seed = Math.imul(seed ^ seed >>> 15, seed | 1) + 0x6d2b79f5 | 0) >>> 0) / 4294967296
const inside = (ring, x, z) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > z !== d > z && x < (c - a) * (z - b) / (d - b) + a) on = !on } return on }

// 從這裡到那裡，人會怎麼走。先有人走，才有路：緩的地方直直過去，陡了就斜著切，切到頭再折回來，短短一道坎就直接跨上去。
// from、to 是 [x, z]，height 是還沒修路的地，blocked(x, z) 是過不去的：水、崖、大石頭、別人家。cart: true 是推車走的，它怕陡，會繞更遠。
// 已經有路了，又不想疊上去，就把那條也放進 blocked：(x, z) => 先修的.height(x, z) !== null。
// rest 是連著爬幾級就想歇（挑著重的會更早），歇腳的地方挑在附近最緩的一處。走出來的線交給 climb 鋪；不合你的故事，就改地、改 blocked，或自己動手改這條線。
//   const line = grow([-6, 5], [-2, -6], 地, {blocked}), way = climb(line, {width: 1.5})
export function grow(from, to, height, {blocked = () => false, cart = false, rest = 15, room = 8} = {}) {
  const q = .5, X = Math.min(from[0], to[0]) - room, Z = Math.min(from[1], to[1]) - room, w = Math.ceil((Math.max(from[0], to[0]) + room - X) / q) + 1, d = Math.ceil((Math.max(from[1], to[1]) + room - Z) / q) + 1, n = w * d, at = i => [X + (i % w) * q, Z + Math.floor(i / w) * q], cell = ([x, z]) => Math.round((x - X) / q) + w * Math.round((z - Z) / q)
  const H = Float64Array.from({length: n}, (_, i) => height(...at(i))), wall = Uint8Array.from({length: n}, (_, i) => blocked(...at(i)) ? 1 : 0), dirs = []; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if ((a || b) && !(a % 2 === 0 && b % 2 === 0)) dirs.push([a, b, Math.hypot(a, b) * q, Math.atan2(b, a)])
  if (cart) for (const k of [4, 7]) for (const a of [-1, 1]) for (const b of [-k, k]) dirs.push([a, b, Math.hypot(a, b) * q, Math.atan2(b, a)], [b, a, Math.hypot(a, b) * q, Math.atan2(a, b)]) // 又長又緩的斜線
  const turn = dirs.map(p => dirs.map(r => { const t = Math.abs(Math.atan2(Math.sin(p[3] - r[3]), Math.cos(p[3] - r[3]))); return .05 * t + (t > 1.2 ? (cart ? 5 : 1.2) * t : 0) })), m = dirs.length, cost = new Float64Array(n * m).fill(1e9), back = new Int32Array(n * m).fill(-1), heap = [], a = cell(from), b = cell(to), easy = cart ? .1 : .3
  const push = e => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
  const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c } } return top }
  dirs.forEach((_, k) => { cost[a * m + k] = 0; push([0, a * m + k]) }); let end = -1
  while (heap.length) { const [c, s] = pop(); if (c > cost[s]) continue; const i = Math.floor(s / m), k = s % m; if (i === b) { end = s; break } const x = i % w, z = Math.floor(i / w)
    dirs.forEach(([u, v, far], t) => { const e = x + u, f = z + v; if (e < 0 || f < 0 || e >= w || f >= d) return; const j = f * w + e, k2 = Math.max(Math.abs(u), Math.abs(v)); if (wall[j] && j !== b) return; for (let c = 1; c < k2; c++) if (wall[(z + Math.round(v * c / k2)) * w + x + Math.round(u * c / k2)]) return; const steep = Math.abs(H[j] - H[i]) / far; if (cart && steep > .2) return; const g = c + far * (1 + (steep / easy) ** 2) + (i === a ? 0 : turn[k][t]), o = j * m + t; if (g < cost[o]) { cost[o] = g; back[o] = s; push([g, o]) } }) }
  if (end < 0) throw Error(`${cart ? '車' : '人'}從 ${from} 走不到 ${to}：中間都是過不去的${cart ? '或太陡的' : ''}。他實際上怎麼過去，還是到這裡就卸下來用扛的？`)
  let way = []; for (let s = end; s >= 0; s = back[s]) way.unshift(at(Math.floor(s / m))); way[0] = from; way[way.length - 1] = to
  way = way.flatMap((p, i) => { if (!i) return [p]; const o = way[i - 1], m = Math.ceil(Math.hypot(p[0] - o[0], p[1] - o[1]) / .7); return Array.from({length: m}, (_, k) => [o[0] + (p[0] - o[0]) * (k + 1) / m, o[1] + (p[1] - o[1]) * (k + 1) / m]) })
  for (let k = 0; k < 2; k++) way = way.map((p, i) => i && i < way.length - 1 ? [(way[i - 1][0] + p[0] * 2 + way[i + 1][0]) / 4, (way[i - 1][1] + p[1] * 2 + way[i + 1][1]) / 4] : p)
  // 留下真的轉彎、真的變陡的點
  const pts = way.map(([x, z]) => [x, height(x, z), z])
  if (cart) for (let k = 0; k < 40; k++) pts.forEach((p, i) => { if (i && i < pts.length - 1) p[1] = (pts[i - 1][1] + p[1] * 2 + pts[i + 1][1]) / 4 }) // 車路會挖高填低，不讓任何一小段突然變陡
  const keep = new Set([0, pts.length - 1]), cut = (i, j) => { let far = 0, k = -1; for (let t = i + 1; t < j; t++) { const [p, r, o] = [pts[i], pts[j], pts[t]], l = Math.hypot(r[0] - p[0], r[2] - p[2]) || 1e-6, u = Math.max(0, Math.min(1, ((o[0] - p[0]) * (r[0] - p[0]) + (o[2] - p[2]) * (r[2] - p[2])) / l ** 2)), e = Math.max(Math.hypot(o[0] - p[0] - (r[0] - p[0]) * u, o[2] - p[2] - (r[2] - p[2]) * u) / .25, Math.abs(o[1] - p[1] - (r[1] - p[1]) * u) / .22); if (e > far) { far = e; k = t } } if (far > 1) { keep.add(k); cut(i, k); cut(k, j) } }; cut(0, pts.length - 1)
  // 歇腳：急轉的地方，還有連著爬太久時附近最緩的一處
  const grade = i => { const p = pts[Math.max(0, i - 1)], r = pts[Math.min(pts.length - 1, i + 1)]; return Math.abs(r[1] - p[1]) / (Math.hypot(r[0] - p[0], r[2] - p[2]) || 1) }, stop = new Set(), list = [...keep].sort((p, r) => p - r)
  list.slice(1, -1).forEach((k, i) => { const p = pts[list[i]], o = pts[k], r = pts[list[i + 2]], t = Math.abs(Math.atan2((o[0] - p[0]) * (r[2] - o[2]) - (o[2] - p[2]) * (r[0] - o[0]), (o[0] - p[0]) * (r[0] - o[0]) + (o[2] - p[2]) * (r[2] - o[2]))); if (t > 1 && !cart) stop.add(k) })
  for (let i = 1, climbed = 0, first = -1; i < pts.length; i++) { const g = grade(i); climbed = stop.has(i) || g < .1 ? 0 : climbed + Math.abs(pts[i][1] - pts[i - 1][1]); if (!climbed) { first = -1; continue } if (first < 0 && climbed > rest * .15 * .5) first = i; if (!cart && climbed > rest * .15 && i < pts.length - 2) { let best = i; for (let k = first; k <= i; k++) if (grade(k) < grade(best)) best = k; stop.add(best); keep.add(best); climbed = 0; first = -1; i = best } }
  const line = []; for (const k of [...keep].sort((p, r) => p - r)) { const o = pts[k]; if (!stop.has(k)) { line.push(o); continue } const p = pts[k - 1], r = pts[k + 1], f = (v, s) => { const l = Math.hypot(v[0] - o[0], v[2] - o[2]) || 1; return [o[0] + (v[0] - o[0]) / l * s, o[1], o[2] + (v[2] - o[2]) / l * s] }; line.push(f(p, .55), f(r, .55)) }
  if (cart) return line
  const out = [line[0]]; line.slice(1, -1).forEach((p, i) => { const o = out.at(-1), flat = p[1] === o[1]; if (flat || Math.min(Math.hypot(p[0] - o[0], p[2] - o[2]), Math.hypot(p[0] - line.at(-1)[0], p[2] - line.at(-1)[2])) > 1.1) out.push(p) }); return [...out, line.at(-1)] // 靠太近的點併掉
}

// 一條上坡的路。line 是人走出來的那條線：[[x, 高, z], ...]，從下面走到上面。
// 可以先用 grow 走出來，也可以自己寫。哪裡斜著走、哪裡轉彎、繞過什麼，都在這條線裡。兩點一樣高，就是歇腳的平地，會寬一點。
// 推車的路寫 cart: true，從頭到尾都不會有階。緩的段是土坡，陡的段鋪成階；一級一級的高矮、深淺、寬窄都不太一樣。
// width 可以是一個數，也可以是函式：走到幾成（0 到 1）有多寬。mended 是後來補過的幾段，例如 [[.4, .55]]，石頭比較齊、比較新。
//   const way = climb([[-6, 0, 5], [-5, .9, 3.2], [-2.6, 1.9, 2.4], [-1.4, 1.9, 2], [-1.9, 3.1, -.4]], {width: 1.5})
//   scene.add(way.mesh(T, [地, 街道圖]))
//   把畫地的網格都交給它，從最底下那張排到最上面，它會讓地退到踏面下面、從兩旁接回去。路兩旁一格多的地會跟著動，種樹和擺東西放在這之後。
//   腳踩的高度：way.height(x, z) ?? way.land(x, z, 地(x, z))
export function climb(line, {width = 1.5, cart = false, mended = [], seed = 7, deep = 1, stone = 0xb9ac92, fresh = 0xd3cab6, soil = 0xa89870} = {}) {
  // 坎太短，踩不下那麼多級，就往前後緩的路上借一點，從坎前就開始墊。
  for (let i = 1; i < line.length && !cart; i++) {
    const a = line[i - 1], b = line[i], far = (p, q) => Math.hypot(q[0] - p[0], q[2] - p[2]), long = far(a, b), up = Math.abs(b[1] - a[1]), need = up / .15 * .25 + .5 - long; if (up / long < .45 || need < .1) continue
    const lend = (p, q) => p && q && Math.abs(p[1] - q[1]) / far(p, q) < .2 ? far(p, q) * .6 : 0, before = lend(line[i - 2], a), after = lend(b, line[i + 1]), share = Math.min(1, need / (before + after || 1)), on = (p, q, d, y) => { const l = far(p, q); return [p[0] + (q[0] - p[0]) / l * d, y, p[2] + (q[2] - p[2]) / l * d] }, x = before * share, y = after * share, all = long + x + y, mid = s => a[1] + (b[1] - a[1]) * s / all
    const low = x > .15 ? [on(a, line[i - 2], x, a[1]), [a[0], mid(x), a[2]]] : [a], high = y > .15 ? [[b[0], mid(x + long), b[2]], on(b, line[i + 1], y, b[1])] : [b]; line = [...line.slice(0, i - 1), ...low, ...high, ...line.slice(i + 1)]; i += low.length + high.length - 2
  }
  const rand = dice(seed), parts = [], legs = line.slice(1).map((b, i) => { const a = line[i]; return {a, b, long: Math.hypot(b[0] - a[0], b[2] - a[2]), up: b[1] - a[1]} }), total = legs.reduce((s, l) => s + l.long, 0)
  const wide = t => typeof width === 'function' ? width(t) : width; let gone = 0
  // 每一段在平台邊就收好，不讓平台蓋掉前後幾級；頭尾也先平一小段。
  const bend = i => { const l = legs[i], r = legs[i + 1]; return Math.abs(Math.atan2((l.b[0] - l.a[0]) * (r.b[2] - r.a[2]) - (l.b[2] - l.a[2]) * (r.b[0] - r.a[0]), (l.b[0] - l.a[0]) * (r.b[0] - r.a[0]) + (l.b[2] - l.a[2]) * (r.b[2] - r.a[2]))) }, turn = legs.slice(0, -1).map((l, i) => { gone += l.long; return cart || bend(i) < .5 ? 0 : Math.min(wide(gone / total) * .56, l.long * .35, legs[i + 1].long * .35) }); gone = 0
  legs.forEach((l, i) => { l.in = turn[i - 1] ?? (cart ? 0 : Math.min(.3, l.long * .3)); l.out = turn[i] ?? (cart ? 0 : Math.min(.3, l.long * .3)); l.run = l.long - l.in - l.out; l.part = s => Math.max(0, Math.min(1, (s - l.in) / l.run)) }); gone = 0
  // 人走出來的線是彎的：把折線磨圓，每一級都順著那裡的方向擺。
  const raw = s => { for (const l of legs) { if (s <= l.long || l === legs.at(-1)) { const u = s / l.long; return [l.a[0] + (l.b[0] - l.a[0]) * u, l.a[2] + (l.b[2] - l.a[2]) * u] } s -= l.long } }
  const curve = s => { let x = 0, z = 0, m = 0; const wide = Math.min(.7, s, total - s); for (let k = -4; k <= 4; k++) { const e = 1 - Math.abs(k) / 5, q = raw(Math.max(0, Math.min(total, s + wide * k / 4))); x += q[0] * e; z += q[1] * e; m += e } return [x / m, z / m] }
  const spot = (s, side) => { const p = curve(Math.max(0, s - .12)), q = curve(Math.min(total, s + .12)), c = curve(Math.max(0, Math.min(total, s))), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6; return [c[0] - (q[1] - p[1]) / l * side, c[1] + (q[0] - p[0]) / l * side] }
  for (const {a, b, long, up, in: lead, out: tail, run} of legs) {
    const from = gone, at = (s, side) => spot(from + s, side), flat = Math.abs(up) < .05, steps = !cart && Math.abs(up) / run > .3, paved = steps || flat && legs.some(l => (l.a === b || l.b === a) && !cart && Math.abs(l.up) / l.run > .3)
    const n = steps ? Math.max(1, Math.ceil(Math.abs(up) / .165)) : Math.max(1, Math.ceil(run / .4)), share = (lo, hi) => { const v = Array.from({length: n}, () => lo + rand() * (hi - lo)), sum = v.reduce((x, y) => x + y); let s = 0; return [0, ...v.map(q => (s += q) / sum)] }
    const high = share(.85, 1.15), far = share(.72, 1.28); let l = wide(gone / total) / 2, r = l
    for (let i = 0; i < n; i++) {
      const t = (gone + lead + run * far[i]) / total, half = wide(t) / 2 * (flat ? 1.35 : 1), neat = mended.some(([p, q]) => t >= p && t < q), loose = neat ? .02 : .12
      l += (half * (1 + (rand() - .5) * loose * 2) - l) * (neat ? 1 : .6); r += (half * (1 + (rand() - .5) * loose * 2) - r) * (neat ? 1 : .6)
      const tilt = steps && !neat ? (rand() - .5) * .12 : 0, s0 = lead + run * far[i], s1 = lead + run * far[i + 1] + .06
      parts.push({ring: [at(s0 - tilt, -l), at(s0 + tilt, r), at(s1, r), at(s1, -l)], y0: a[1] + up * (steps ? high[i + (up > 0 ? 1 : 0)] : far[i]), y1: a[1] + up * (steps ? high[i + (up > 0 ? 1 : 0)] : far[i + 1]), ramp: true, dirt: !paved, colour: steps ? neat ? fresh : stone : paved ? stone : soil, tone: steps ? .9 + rand() * .2 : .97 + rand() * .05})
    }
    if (!cart) for (const [s0, s1, y, t] of [[0, lead + .03, a[1], gone / total], [long - tail - .03, long, b[1], (gone + long) / total]]) { const half = wide(t) / 2; parts.push({ring: [at(s0, -half), at(s0, half), at(s1, half), at(s1, -half)], y0: y, y1: y, dirt: !paved, colour: paved ? stone : soil, tone: 1}) }
    gone += long
  }
  // 轉彎的地方要站得平，才轉得過去。
  line.slice(1, -1).forEach((p, i) => { const k = 9, near = [legs[i], legs[i + 1]].some(l => Math.abs(l.up) / l.run > .3); if (bend(i) < (cart ? 1 : .5)) return; if (cart) turn[i] = wide(0) * .6; parts.push({ring: Array.from({length: k}, (_, j) => { const q = j / k * 6.283, far = turn[i] * (.88 + rand() * .12); return [p[0] + Math.cos(q) * far, p[2] + Math.sin(q) * far] }), y0: p[1], y1: p[1], dirt: cart || !near, colour: cart || !near ? soil : stone, tone: 1}) })
  for (const p of parts) if (p.ring.length < 9) { const [x, z] = p.ring.reduce((m, q) => [m[0] + q[0] / 4, m[1] + q[1] / 4], [0, 0]); p.ring = p.ring.map(([a, b]) => [x + (a - x) * 1.001, z + (b - z) * 1.001]) } // 貼著邊踩也算踩到
  for (const p of parts) { const xs = p.ring.map(q => q[0]), zs = p.ring.map(q => q[1]); p.box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] }
  const level = (p, x, z) => { if (!p.ramp || p.y0 === p.y1) return p.y0; const [a, b, c, d] = p.ring, ox = (a[0] + b[0]) / 2, oz = (a[1] + b[1]) / 2, ux = (c[0] + d[0]) / 2 - ox, uz = (c[1] + d[1]) / 2 - oz; return p.y0 + (p.y1 - p.y0) * Math.max(0, Math.min(1, ((x - ox) * ux + (z - oz) * uz) / (ux * ux + uz * uz))) }
  const height = (x, z) => { let y = null; if (cart) { if (!parts.some(p => x >= p.box[0] && x <= p.box[1] && z >= p.box[2] && z <= p.box[3] && inside(p.ring, x, z))) return null; let best = 1e9; for (const p of trace) { const d = (x - p[0]) ** 2 + (z - p[1]) ** 2; if (d < best) { best = d; y = p[2] } } return y } for (const p of parts) if (x >= p.box[0] && x <= p.box[1] && z >= p.box[2] && z <= p.box[3] && inside(p.ring, x, z)) y = Math.max(y ?? -1e9, level(p, x, z)); return y }
  const trace = []; gone = 0; for (const l of legs) { for (let t = 0; t < l.long; t += .12) { const s = gone + t; const c = curve(s), y = l.a[1] + l.up * l.part(t); trace.push([...c, cart ? y : height(...c) ?? y, wide(s / total) / 2 * (Math.abs(l.up) < .05 ? 1.35 : 1), !cart && Math.abs(l.up) / l.run > .3 ? .16 : .04]) } gone += l.long }
  // 修路時挖掉高的、填起低的。只動緊貼踏面的一圈，離路越遠准許差得越多，旁邊的房子和水池才不會被挖掉或埋掉。
  const ROOM = .65, land = (x, z, ground) => { let best = 1e9, n = null; for (const p of trace) { const d = (x - p[0]) ** 2 + (z - p[1]) ** 2; if (d < best) { best = d; n = p } } const out = Math.max(0, Math.sqrt(best) - n[3] * 1.15 - ROOM), may = 1.2 * out + 3 * out ** 3
    if (Math.abs(ground - n[2]) < may - .5) return ground; let low = n[2]; for (const p of trace) if (p[2] < low && (n[0] - p[0]) ** 2 + (n[1] - p[1]) ** 2 < .2) low = p[2] // 轉角那裡，旁邊還有更低的一級
    const bed = low - n[4]; return bed + Math.max(-may, Math.min(may, ground - bed)) }
  // 疊了幾層地，底下的格子和上面的粗細不同，照同一個形狀退也會互相穿插。底下的每一點改用附近退得最多的量，就一直待在下面。
  const settle = (T, grounds) => grounds.forEach((mesh, layer) => {
    if (!mesh?.isMesh) throw Error('way.mesh(T, [地, 街道圖])：要給網格，不是它的形狀（geometry）或整組東西')
    const p = mesh.geometry.attributes.position, ix = mesh.geometry.index, v = new T.Vector3(); mesh.updateMatrixWorld(true); const back = mesh.matrixWorld.clone().invert(), at = i => v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
    const near = (x, z) => x > box[0] && x < box[1] && z > box[2] && z < box[3]
    for (let i = 0, n = ix ? ix.count : p.count; i < n; i += 3) { const q = [0, 1, 2].map(k => { const o = at(ix ? ix.getX(i + k) : i + k); return [o.x, o.z] }); if (!q.some(o => near(...o))) continue; const wide = Math.max(...[0, 1].map(a => Math.max(...q.map(o => o[a])) - Math.min(...q.map(o => o[a])))); if (wide > ROOM) throw Error(`這塊地的格子太粗（${wide.toFixed(2)} 格），會從踏面中間穿出來。路經過的地方，畫地的網格切到 .6 格以內`) }
    const laid = mesh.userData.laid ??= [] // 先鋪的路：後來的填土不能蓋回去
    const R = 1.3, moved = [], cells = new Map(), cell = (x, z) => Math.floor(x / R) * 1e5 + Math.floor(z / R), under = grounds.length - 1 - layer
    for (let i = 0; i < p.count; i++) { const o = at(i); if (!near(o.x, o.z)) continue; let y = land(o.x, o.z, o.y); if (y > o.y) for (const before of laid) y = Math.min(y, before(o.x, o.z, y)); const m = [i, o.x, o.y, o.z, y - o.y]; moved.push(m); if (under) { const c = cell(o.x, o.z); cells.get(c)?.push(m) ?? cells.set(c, [m]) } }
    for (const [i, x, y, z, by] of moved) { let most = by, hit = by !== 0; if (under) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const m of cells.get(cell(x + a * R, z + b * R)) ?? []) if ((m[1] - x) ** 2 + (m[3] - z) ** 2 < R * R) { if (m[4]) hit = true; if (m[4] < most) most = m[4] } if (!hit) continue; v.set(x, y + most - under * .1, z).applyMatrix4(back); p.setXYZ(i, v.x, v.y, v.z) }
    laid.push(land); p.needsUpdate = true; mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingSphere(); mesh.geometry.boundingBox = null
  })
  const box = [0, 1].flatMap(a => [Math.min(...trace.map(p => p[a])) - 12, Math.max(...trace.map(p => p[a])) + 12])
  return {height, land, line, mesh(T, grounds) {
    if (!grounds || grounds.length === 0) throw Error('way.mesh(T, [地, 街道圖])：把畫地的網格交給我，我讓地退開，踏面才不會埋在坡裡')
    settle(T, [grounds].flat()); const m = solid(T, parts.map(p => ({...p, top: ([x, z]) => level(p, x, z), low: Math.min(p.y0, p.y1) - deep}))); m.userData.way = {height, trace}; return m
  }}
}

// 一座橋，從這一頭 [x, 高, z] 到那一頭；兩頭可以不一樣高。arch 是中間拱起多少。板子寬窄不一，邊緣不齊。
//   過得去的地方：b.height(x, z) 不是 null。水面不能走，橋面蓋過它。
export function bridge(a, b, {width = 1.5, arch = .3, seed = 5, wood = 0xa07a4c} = {}) {
  const rand = dice(seed), long = Math.hypot(b[0] - a[0], b[2] - a[2]), dx = (b[0] - a[0]) / long, dz = (b[2] - a[2]) / long, y = u => a[1] + (b[1] - a[1]) * u + arch * (1 - (2 * u - 1) ** 2), boards = []
  for (let s = 0; s < long - .01;) { const e = Math.min(long, s + .2 + rand() * .16), l = width / 2 * (.94 + rand() * .12), r = width / 2 * (.94 + rand() * .12), at = (q, k) => [a[0] + dx * q - dz * k, a[2] + dz * q + dx * k]; boards.push({ring: [at(s, -l), at(s, r), at(e, r), at(e, -l)], colour: wood, tone: .85 + rand() * .3, top: ([x, z]) => y(((x - a[0]) * dx + (z - a[2]) * dz) / long), low: null}); s = e }
  const height = (x, z) => { const s = (x - a[0]) * dx + (z - a[2]) * dz, k = Math.abs(-(x - a[0]) * dz + (z - a[2]) * dx); return s >= -.05 && s <= long + .05 && k <= width / 2 ? y(Math.max(0, Math.min(1, s / long))) : null }
  return {height, mesh: T => solid(T, boards)}
}

// 水和石頭啃出來的邊：把幾個轉折點之間的直線變成凹凹凸凸的線，交給 bank。bite 是啃進去幾格，大的彎和小的缺口都有。
export function rough(line, {bite = .5, step = .4, seed = 3} = {}) {
  const rand = dice(seed), wave = Array.from({length: 4}, (_, i) => [(.35 + rand() * .5) * 1.9 ** i, rand() * 6.28, 1 / 1.6 ** i]), out = []; let run = 0
  line.slice(1).forEach((b, i) => { const a = line[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(long / step)); for (let k = i ? 1 : 0; k <= n; k++) { const u = k / n, s = run + long * u, off = bite * wave.reduce((t, [f, p, h]) => t + Math.sin(s * f + p) * h, 0) / 1.9; out.push([a[0] + (b[0] - a[0]) * u - (b[1] - a[1]) / long * off, a[1] + (b[1] - a[1]) * u + (b[0] - a[0]) / long * off]) } run += long }); return out
}

function solid(T, parts) {
  const v = [], c = [], ix = []
  for (const p of parts) { const k = new T.Color(p.colour).multiplyScalar(p.tone), put = (q, shade = 1) => { v.push(...q); c.push(k.r * shade, k.g * shade, k.b * shade); return v.length / 3 - 1 }, n = p.ring.length, area = p.ring.reduce((s, [x, z], i) => { const [u, w] = p.ring[(i + 1) % n]; return s + x * w - u * z }, 0), ring = area > 0 ? [...p.ring].reverse() : p.ring, top = ring.map(q => put([q[0], p.top(q), q[1]]))
    for (let i = 1; i < n - 1; i++) ix.push(top[0], top[i], top[i + 1])
    if (!p.dirt) ring.forEach((q, i) => { const r = ring[(i + 1) % n], a = put([q[0], p.top(q), q[1]], .72), b = put([r[0], p.top(r), r[1]], .72), e = put([r[0], p.low ?? p.top(r) - .14, r[1]], .72), d = put([q[0], p.low ?? p.top(q) - .14, q[1]], .72); ix.push(a, d, e, a, e, b) }) }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix)
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); const m = new T.Mesh(flat, new T.MeshLambertMaterial({vertexColors: true, side: T.DoubleSide})); m.castShadow = m.receiveShadow = true; return m
}
