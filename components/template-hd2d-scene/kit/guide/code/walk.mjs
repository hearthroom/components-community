import {gameCamera} from './stage.mjs'
// 走一趟：照你給的高度和擋路的東西，從一個地方走到下一個，再走回來，沿路拍下來。
//   const trip = walk(T, {from: [-24, -16], size: [48, 30], height, solid, stops: [['水邊', 3, 8], ['最高的地方', -4, -10]]})
//   scene.add(trip.hero)；trip.hero 也放進 finish 的 people；build 最後多回傳 trip
// height(x, z) 是腳踩的高度：石階照一級一級的高度，橋面也算。solid(x, z) 是過不去的：房子、牆、水。
// roads 是你修的路：[['坡上那條', [[x, 高, z], ...]], ['車路', line, {cart: true}], ...]。它會讓人照省力的走一次，看大家是真的走這條，還是從旁邊踩出一條。
// stops 不給，就自己從走得到的最低處走到最高處。拍：node shot.mjs walk walk.png
const CELL = .5, STEP = .21, GRADE = .85, BODY = .2 // 一格多細；一腳抬多高；多陡就走不上去；身體半寬

export function walk(T, {from: [X, Z], size: [W, D], height, solid = () => false, stops = [], roads = [], hero = body(T)}) {
  const w = Math.round(W / CELL) + 1, d = Math.round(D / CELL) + 1, n = w * d, at = i => [X + (i % w) * CELL, Z + Math.floor(i / w) * CELL], y = i => height(...at(i))
  const cell = (x, z) => Math.max(0, Math.min(w - 1, Math.round((x - X) / CELL))) + w * Math.max(0, Math.min(d - 1, Math.round((z - Z) / CELL)))
  const shut = Uint8Array.from({length: n}, (_, i) => { const [x, z] = at(i); return [[0, 0], [BODY, 0], [-BODY, 0], [0, BODY], [0, -BODY]].some(([a, b]) => solid(x + a, z + b)) ? 1 : 0 })
  const clear = ([ax, az], [bx, bz]) => { const far = Math.hypot(bx - ax, bz - az), k = Math.ceil(far / .05); let last = height(ax, az); if (Math.abs(height(bx, bz) - last) > Math.max(STEP, GRADE * far)) return false
    for (let s = 1; s <= k; s++) { const u = s / k, x = ax + (bx - ax) * u, z = az + (bz - az) * u, h = height(x, z); if (Math.abs(h - last) > STEP || solid(x, z)) return false; last = h } return true }
  const memo = new Map(), pass = (i, j) => { // 兩格之間每 5 公分踩一下，哪一下抬太高就過不去
    const key = i < j ? i * n + j : j * n + i; if (memo.has(key)) return memo.get(key)
    const ok = clear(at(i), at(j))
    memo.set(key, ok); return ok }
  // 走這一小段有多累：土坡越陡越累，累得很快，所以陡的地方斜著走才省力；階的踏面是平的，累的是抬腿。
  const tired = new Map(), toil = (i, j) => { const key = i < j ? i * n + j : j * n + i; if (tired.has(key)) return tired.get(key); const [ax, az] = at(i), [bx, bz] = at(j), far = Math.hypot(bx - ax, bz - az), k = Math.ceil(far / .05); let last = height(ax, az), slide = 0, lift = 0; for (let s = 1; s <= k; s++) { const h = height(ax + (bx - ax) * s / k, az + (bz - az) * s / k), up = Math.abs(h - last); up > .06 ? lift += up : slide += up; last = h } const e = far * (1 + (slide / far / .3) ** 2) + lift * 4; tired.set(key, e); return e }
  const near = i => { const x = i % w, z = Math.floor(i / w), out = []; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const u = x + a, v = z + b, j = v * w + u; if ((a || b) && u >= 0 && v >= 0 && u < w && v < d && !shut[j] && (!(a && b) || (!shut[z * w + u] && !shut[v * w + x])) && pass(i, j)) out.push(j) } return out }
  const flood = i => { const seen = new Uint8Array(n), q = [i]; seen[i] = 1; for (const c of q) for (const j of near(c)) if (!seen[j]) { seen[j] = 1; q.push(j) } return {seen, list: q} }
  const open = i => { if (!shut[i]) return i; const [x, z] = at(i); let best = -1, far = 1.6; for (let j = 0; j < n; j++) if (!shut[j]) { const [a, b] = at(j), r = Math.hypot(a - x, b - z); if (r < far) { far = r; best = j } } return best } // 站到牆裡了，就挪到旁邊
  function route(a, b, worn, only) { // worn 是去程踩過的地方，回程會想避開
    const cost = new Float64Array(n).fill(1e9), back = new Int32Array(n).fill(-1), heap = [[0, a]]; cost[a] = 0
    const push = e => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
    const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c } } return top }
    while (heap.length) { const [c, i] = pop(); if (c > cost[i]) continue; if (i === b) break; for (const j of near(i)) { if (only && !only[j]) continue; const e = c + toil(i, j) * (worn?.[j] ? 5 : 1) * (near(j).length < 8 ? 1.15 : 1); if (e < cost[j]) { cost[j] = e; back[j] = i; push([e, j]) } } }
    if (cost[b] > 1e8) return null; const path = [b]; while (path[0] !== a) path.unshift(back[path[0]]); return path }

  // 站得住的地方：一整片差不多平、走得到的地，六平方格以上才算。
  const say = [], r1 = v => Math.round(v * 10) / 10, first = stops.length ? open(cell(stops[0][1], stops[0][2])) : (() => { let best = -1, most = 0; const done = new Uint8Array(n); for (let i = 0; i < n; i++) if (!shut[i] && !done[i]) { const f = flood(i); f.list.forEach(j => done[j] = 1); if (f.list.length > most) { most = f.list.length; best = i } } return best })()
  if (first < 0) throw Error('起點站不進去：' + (stops[0]?.[0] ?? '找不到走得到的地'))
  const all = flood(first), low = all.list.reduce((a, b) => y(b) < y(a) ? b : a), high = all.list.reduce((a, b) => y(b) > y(a) ? b : a), level = i => near(i).every(j => Math.abs(y(j) - y(i)) < .1)
  const spots = [], taken = new Uint8Array(n); for (const i of all.list) { if (taken[i] || !level(i)) continue; const q = [i]; taken[i] = 1; for (const c of q) for (const j of near(c)) if (!taken[j] && level(j) && Math.abs(y(j) - y(i)) < .4) { taken[j] = 1; q.push(j) } if (q.length * CELL * CELL >= 6) { const m = q.reduce((a, j) => [a[0] + at(j)[0], a[1] + at(j)[1], a[2] + y(j)], [0, 0, 0]).map(v => v / q.length); spots.push({at: m, big: q.length * CELL * CELL}) } }
  spots.sort((a, b) => a.at[2] - b.at[2])
  // 差不到 .7 格的算同一個高度
  const floors = []; for (const s of spots) { const f = floors.at(-1); f && s.at[2] - f[0].at[2] < .7 ? f.push(s) : floors.push([s]) }
  say.push(`站得住的高度：${floors.length} 個`, ...floors.map(f => `  高 ${r1(f[0].at[2])}：${f.map(s => `${Math.round(s.big)} 平方格，在 (${r1(s.at[0])}, ${r1(s.at[1])})`).join('；')}`))
  const end = (i, name) => { const [x, z] = at(i), v = y(i), on = floors.some(f => f.some(s => Math.abs(s.at[2] - v) < .7)); return `${name} ${r1(v)}，在 (${r1(x)}, ${r1(z)})${on ? '' : '，是斜坡或窄處，站不住一群人'}` }
  say.push(`走得到的最低處：${end(low, '高')}`, `走得到的最高處：${end(high, '高')}`)

  // 照 stops 走一趟，再走回起點。
  const names = stops.length ? stops.map(([name, x, z]) => [name, open(cell(x, z))]) : [['最低的地方', low], ['最高的地方', high]], legs = [], worn = new Uint8Array(n); let here = names[0][1], whole = true
  for (const [name, goal] of names.slice(1)) { const p = goal < 0 ? null : route(here, goal); if (!p) { whole = false; const c = goal < 0 ? here : all.list.reduce((a, b) => { const [gx, gz] = at(goal), f = i => Math.hypot(at(i)[0] - gx, at(i)[1] - gz) + Math.abs(y(i) - y(goal)); return f(b) < f(a) ? b : a }), [x, z] = at(c); say.push(`走不到「${name}」：最近只能走到 (${r1(x)}, ${r1(z)})，那裡高 ${r1(y(c))}` + (goal < 0 ? '' : `，要去的地方高 ${r1(y(goal))}`)); continue } legs.push({name, p}); here = goal; for (const i of p) for (const j of near(i)) worn[j] = worn[i] = 1 }
  const out = legs.flatMap(l => l.p), home = legs.length ? route(here, names[0][1]) : null, other = home && route(here, names[0][1], worn), same = other ? other.filter(i => worn[i]).length / other.length : 0
  if (home) say.push(same > .9 ? '回程：只有原路' : `回程：不想走原路的話，有 ${Math.round((1 - same) * 100)}% 可以走別的`)
  const cells = [...out, ...home ?? []].filter((c, i, a) => c !== a[i - 1]), raw = cells.map(at), line = []; raw.forEach((p, i) => { const q = raw.slice(Math.max(0, i - 2), i + 3), m = [0, 1].map(k => q.reduce((a, v) => a + v[k], 0) / q.length), ok = (!i || clear(line[i - 1], m)) && (i === raw.length - 1 || clear(m, raw[i + 1])); line.push(ok ? m : p) }) // 走得圓一點
  const run = [0]; line.forEach(([x, z], i) => { if (i) run.push(run[i - 1] + Math.hypot(x - line[i - 1][0], z - line[i - 1][1])) })
  const long = run.at(-1) ?? 0, on = s => { let i = run.findIndex(v => v >= s); if (i < 1) i = i < 0 ? line.length - 1 : 1; if (line.length < 2) return line[0] ?? at(first); const u = Math.min(1, (s - run[i - 1]) / (run[i] - run[i - 1] || 1)), a = line[i - 1], b = line[i]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] }
  const step = s => { let t = 0; for (let k = -3; k < 4; k++) t += height(...on(Math.max(0, Math.min(long, s + k * .08)))); return t / 7 } // 上階時腳不要一跳一跳
  // 只是提醒：太整齊的地方，多半是擺出來的。
  const gap = floors.slice(1).map((f, i) => f[0].at[2] - floors[i][0].at[2]); if (gap.length > 1 && Math.max(...gap) - Math.min(...gap) < .15 * Math.max(...gap)) say.push(`想一下：每一層都剛好差 ${r1(gap[0])} 格。這裡的高低是水和石頭決定的，怎麼會剛好一樣？`)
  const rises = []; for (let s = 0, from = null; s <= long + .3; s += .3) { const u = s <= long && Math.abs(step(Math.min(long, s + .3)) - step(s)) > .09; if (u && from === null) from = s; if (!u && from !== null) { rises.push([from, s]); from = null } }
  const ruler = rises.filter(([a, b]) => { if (Math.abs(step(b) - step(a)) < 2.3) return false; const p = on(a + .3), q = on(b - .3), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; for (let s = a + .3; s < b - .3; s += .3) { const [x, z] = on(s); if (Math.abs((x - p[0]) * (q[1] - p[1]) - (z - p[1]) * (q[0] - p[0])) / l > .25) return false } return true })
  if (ruler.length) say.push(`想一下：有 ${ruler.length} 段路一口氣直直上下，例如 (${on(ruler[0][0]).map(r1).join(', ')}) 到 (${on(ruler[0][1]).map(r1).join(', ')})。挑著東西的人會在哪裡歇，會不會斜著走？`)
  // 修的路和人走的路合不合：同樣的兩頭，只走這條路，和想怎麼走就怎麼走，哪個省力。
  const effort = p => p.slice(1).reduce((e, j, i) => e + toil(p[i], j), 0)
  for (const [name, points, {cart = false} = {}] of roads) {
    if (cart) { let bump = null, steep = null, last = null; const past = []; points.slice(1).forEach((b, k) => { const a = points[k], l = Math.hypot(b[0] - a[0], b.at(-1) - a.at(-1)); for (let s = 0; s < l; s += .05) { const x = a[0] + (b[0] - a[0]) * s / l, z = a.at(-1) + (b.at(-1) - a.at(-1)) * s / l, h = height(x, z); if (last !== null && Math.abs(h - last) > .07) bump ??= [x, z]; past.push(h); if (past.length > 20 && Math.abs(h - past.at(-21)) > .22) steep ??= [x, z]; last = h } }); say.push(bump ? `「${name}」車上不去：(${bump.map(r1).join(', ')}) 有階` : steep ? `想一下：「${name}」在 (${steep.map(r1).join(', ')}) 很陡，載滿的車上得去、煞得住嗎？` : `「${name}」：車走得過`); continue }
    const flat = points.map(q => q.length > 2 ? [q[0], q[2]] : q), by = new Uint8Array(n); for (let i = 0; i < n; i++) { const [x, z] = at(i); by[i] = flat.slice(1).some(([bx, bz], k) => { const [ax, az] = flat[k], l = (bx - ax) ** 2 + (bz - az) ** 2 || 1, u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)); return Math.hypot(x - ax - (bx - ax) * u, z - az - (bz - az) * u) < .8 }) ? 1 : 0 }
    const a = open(cell(...flat[0])), b = open(cell(...flat.at(-1))), made = a < 0 || b < 0 ? null : (by[a] = by[b] = 1, route(a, b, null, by)), free = a < 0 || b < 0 ? null : route(a, b); if (!made) { say.push(`「${name}」走不通：照著這條路，走不到另一頭`); continue }
    // 這一趟有沒有人真的踩上去：沿著路每半格看一次，人是走在上面，還是就走在旁邊
    const feet = [...out, ...home ?? []].map(at); let on = 0, beside = [], all = 0; flat.slice(1).forEach(([bx, bz], k) => { const [ax, az] = flat[k], m = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) * 2)); for (let t = 0; t < m; t++) { const x = ax + (bx - ax) * t / m, z = az + (bz - az) * t / m; let far = 1e9, f = null; for (const q of feet) { const r = Math.hypot(q[0] - x, q[1] - z); if (r < far) { far = r; f = q } } all++; if (far < 1.3) on++; else if (far < 4) beside.push(f) } })
    if (legs.length && on / all < .7 && beside.length / all > .25) { const where = beside[beside.length >> 1]; say.push(`想一下：「${name}」有 ${Math.round(beside.length / all * 100)}% 這一趟沒有人踩，大家走的是旁邊 (${where.map(r1).join(', ')})。大家真的會走這條嗎？是路該移到那裡，還是這條其實通往別的地方？`); continue }
    const off = free.filter(i => !by[i]), save = 1 - effort(free) / effort(made); if (save > .12 && off.length / free.length > .25) { const [x, z] = at(off[off.length >> 1]); say.push(`想一下：「${name}」大家真的會走這條嗎？從旁邊 (${r1(x)}, ${r1(z)}) 走，省力 ${Math.round(save * 100)}%，久了那裡會踩出一條。是路該移過去，還是旁邊本來就有什麼讓人不想走？`) } else say.push(`「${name}」：人自己走，也會走這條`) }
  if (legs.length) say.push(`走了 ${Math.round(long)} 格：${names[0][0]} → ${legs.map(l => l.name).join(' → ')} → ${home ? '走回來' : '回不來'}`)

  async function film({renderer, scene, camera, draw, frames = false}) {
    const cv = renderer.domElement, aspect = cv.width / cv.height, put = (s, pos = on(s), h = step(s)) => { hero.position.set(pos[0], h, pos[1]); hero.updateMatrixWorld(true); const c = gameCamera(T, [pos[0], h, pos[1]], aspect); camera.position.copy(c.position); camera.quaternion.copy(c.quaternion); camera.fov = c.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); draw ? draw() : renderer.render(scene, camera) }
    put(0);
    // 腳底：從膝蓋往下看，畫出來的地在不在腳下。
    const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0), hidden = new Set(); hero.traverse(o => hidden.add(o)); const solidThings = []; scene.traverse(o => { if (o.isMesh && o.visible && !hidden.has(o)) solidThings.push(o) })
    const wrong = []; for (let s = 0; s <= long; s += .5) { const [x, z] = on(s), h = height(x, z); ray.set(new T.Vector3(x, h + .6, z), down); const hit = ray.intersectObjects(solidThings, false)[0]; const gap = hit ? h - hit.point.y : 9; if (Math.abs(gap) > .15) wrong.push([x, z, gap]) }
    if (legs.length) say.push(wrong.length ? `腳和地對不上：${wrong.length} 處，例如 ${wrong.filter((_, i) => i % Math.ceil(wrong.length / 3) === 0).map(([x, z, g]) => `(${r1(x)}, ${r1(z)}) ${g > 8 ? '腳下沒有地' : g > 0 ? `懸空 ${r1(g)}` : `陷進去 ${r1(-g)}`}`).join('、')}` : '腳都踩在畫出來的地上')
    // climb 鋪的路：從上面看，踏面是不是被地蓋住了。腳取高的那個，所以埋住了也走得過去，只有這樣看得出來。
    const laid = []; scene.traverse(o => { if (o.userData.way) laid.push(o) })
    for (const m of laid) { const others = solidThings.filter(o => o !== m), {height: tread, trace} = m.userData.way; let all = 0, under = [], over = new Map(); for (let i = 0; i < trace.length; i += 4) { const [x, z] = trace[i], v = tread(x, z); if (v === null) continue; all++; ray.set(new T.Vector3(x, v + 1.2, z), down); const hit = ray.intersectObjects(others, false)[0]; if (hit && hit.point.y > v + .01 && !hit.object.userData.way) { under.push([x, z]); const name = hit.object.name || '沒有名字的網格'; over.set(name, (over.get(name) ?? 0) + 1) } } if (all && under.length / all > .15) { const most = [...over].sort((a, b) => b[1] - a[1])[0][0], [x, z] = under[under.length >> 1]; say.push(`踏面埋在地底下：有一條路 ${Math.round(under.length / all * 100)}% 看不到踏面，例如 (${r1(x)}, ${r1(z)})，蓋住它的多半是「${most}」。是畫地的，就一起交給 way.mesh；是後來才鋪的，就讓它繞開路`) } }
    // 從最低處抬頭、從最高處往下，看不看得到對方。
    const [lo, hi] = [low, high].map(i => [...at(i), y(i)]), sees = (a, b) => { put(0, [a[0], a[1]], a[2]); const p = new T.Vector3(b[0], b[2] + .5, b[1]), q = p.clone().project(camera); if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) return '在畫面外'; ray.set(camera.position, p.clone().sub(camera.position).normalize()); const hit = ray.intersectObjects(solidThings, false)[0]; return hit && hit.distance < p.distanceTo(camera.position) - .6 ? '被擋住' : '看得到' }
    if (y(high) - y(low) > .5) say.push(`站在最低處，最高處${sees(lo, hi)}；站在最高處，最低處${sees(hi, lo)}`)
    // 一張圖：俯視的路線、走過的高低、沿路十二格。
    const many = 12, P = 4, pw = 480, ph = Math.round(pw / aspect), top = 420, sheet = document.createElement('canvas'); sheet.width = P * pw; sheet.height = top + Math.ceil(many / P) * ph; const g = sheet.getContext('2d'); g.fillStyle = '#1b1e22'; g.fillRect(0, 0, sheet.width, sheet.height)
    const k = Math.min(900 / W, (top - 40) / D), ox = 20, oy = 30, ys = all.list.map(y), y0 = ys.reduce((a, b) => Math.min(a, b)), y1 = Math.max(y0 + .1, ys.reduce((a, b) => Math.max(a, b)))
    for (let i = 0; i < n; i++) { const [x, z] = at(i), t = (y(i) - y0) / (y1 - y0); g.fillStyle = all.seen[i] ? `hsl(${200 - 160 * t} 45% ${28 + 34 * t}%)` : '#2c3036'; g.fillRect(ox + (x - X) * k, oy + (z - Z) * k, CELL * k + 1, CELL * k + 1) }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([5, 4]); for (const [, points] of roads) { g.beginPath(); for (const q of points) g.lineTo(ox + (q[0] - X) * k, oy + (q[q.length - 1] - Z) * k); g.stroke() } g.setLineDash([])
    const px = 60 + Math.ceil(W * k), pw2 = sheet.width - px - 30, sx = s => px + s / (long || 1) * pw2, sy = v => top - 50 - (v - y0) / (y1 - y0) * (top - 120), outLong = run[Math.max(0, out.filter((c, i, a) => c !== a[i - 1]).length - 1)] ?? 0
    for (const [a, b, colour] of [[0, outLong, '#ffd166'], [outLong, long, '#ff6fae']]) { g.strokeStyle = colour; g.lineWidth = 3; for (const f of [s => { const [x, z] = on(s); return [ox + (x - X) * k, oy + (z - Z) * k] }, s => [sx(s), sy(step(s))]]) { g.beginPath(); for (let s = a; s <= b; s += .2) g.lineTo(...f(s)); g.stroke() } }
    g.fillStyle = '#fff'; g.font = '18px sans-serif'; g.fillText('越黃越高，灰的走不到；黃去、粉紅回、白虛線是路', ox, 20); g.fillText(`沿路的高低：${r1(y0)} 到 ${r1(y1)} 格`, px, 20)
    const shots = Array.from({length: many}, (_, i) => long * i / (many - 1))
    shots.forEach((s, i) => { put(s); const a = (i % P) * pw, b = top + Math.floor(i / P) * ph; g.drawImage(cv, a, b, pw, ph); const [x, z] = on(s); for (const [u, v] of [[a + 16, b + 20], [ox + (x - X) * k, oy + (z - Z) * k], [sx(s), sy(step(s))]]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(u, v, 10, 0, 7); g.fill(); g.fillStyle = '#000'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText(i + 1, u, v + 5); g.textAlign = 'left' } })
    const saves = {png: sheet.toDataURL('image/png')}
    if (long && frames) { const time = Math.min(30, long / 3); window.trip = {many: Math.round(time * 30), at(i) { put(long * i / (this.many - 1)); return cv.toDataURL('image/jpeg', .92) }} } // 要錄成影片時，一格一格交出去
    console.log(say.join('\n')); return saves
  }
  return {hero, film, whole, say, floors}
}
// 沒給人，就用一個一格高的素色身體。
function body(T) { const g = new T.Group(), skin = c => new T.MeshLambertMaterial({color: c, emissive: c, emissiveIntensity: .35}), b = new T.Mesh(new T.CapsuleGeometry(.17, .42, 4, 12), skin(0xd1462f)), h = new T.Mesh(new T.SphereGeometry(.15, 16, 12), skin(0xf0c9a0)); b.position.y = .38; h.position.y = .86; b.castShadow = h.castShadow = true; g.add(b, h); return g }
