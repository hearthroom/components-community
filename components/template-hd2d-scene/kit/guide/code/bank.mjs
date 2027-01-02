import {dice, hex, Pic} from './pic.mjs'

// 石牆的圖用 wall.mjs 的 masonry 畫：masonry(new Pic(192, 48), C, 0, 0, 192, 48, {wet: 2})。
// 垂下來的草沿，鋪在坎的上緣。上半是草頂的延伸，下半長短不齊、有缺口。
export function lipPicture(leaf, {w = 192, h = 12, seed = 6} = {}) {
  const page = new Pic(w, h), rand = dice(seed), c = leaf.split(' ').map(hex); let deep = 6
  for (let x = 0; x < w; x++) { deep = Math.max(2, Math.min(h, deep + Math.floor(rand() * 5) - 2)); for (let y = 0; y < deep; y++) page.px(x, y, y === 0 ? c[3] : y < 3 ? c[rand() < .3 ? 3 : 2] : y > deep - 3 ? c[0] : c[1]) }
  return page
}
// 沒人砌過的坎：土裡露出幾塊石頭，草從上面垂下來，有的地方塌了一塊。和 masonry 一樣畫好交給 bank。
// 有人花力氣的地方才砌石牆，其他落差多半是這種。坎矮一點（.4 到 .9 格），上緣給函式讓它高高低低，隔一段就讓樹叢或小路打斷。
export function earthPicture({soil = '33291f 4d3e2d 69563d 866f50', rock = '4a463f 6b665b 8d8674 aca48d', grass = '3a4a30 50643a 6d8444 93a855'} = {}, {w = 240, h = 28, seed = 4} = {}) {
  const page = new Pic(w, h), rand = dice(seed), [S, R, G] = [soil, rock, grass].map(t => t.split(' ').map(hex)), wave = (x, a, b) => Math.sin(x / w * 6.283 * a + b)
  const fallen = x => Math.max(0, wave(x, 2, 1) + .6 * wave(x, 5, 4) - .75), hang = Float32Array.from({length: w}, (_, x) => h * (.26 + .07 * wave(x, 4, 0) + .06 * wave(x, 11, 2) - .2 * fallen(x)))
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const t = (y - hang[x]) / h + .07 * wave(x, 7, 1) + .1 * (rand() - .5); page.px(x, y, S[t < .12 ? 0 : t < .34 ? 1 : rand() < .14 ? 3 : 2]) }
  for (let x = 0; x < w; x += 3 + rand() * 6) for (let n = 0; n < 2; n++) { // 石頭擠在坎腳，大小差很多，越往上越少
    const big = rand() ** 2.2, rx = 2.4 + big * 7, ry = 1.8 + big * 4, cx = x + rand() * 4, cy = h - 1 - ry * .5 - rand() ** 2 * h * .42
    for (let v = Math.floor(-ry); v <= ry; v++) for (let u = Math.floor(-rx); u <= rx; u++) { const d = Math.abs(u / rx) ** 2.6 + Math.abs(v / ry) ** 2.6 + .2 * (rand() - .5); if (d < 1) page.px(((cx + u | 0) + w) % w, cy + v | 0, R[d > .74 && (v > 0 || u > 0) ? 0 : v < -ry * .3 ? 3 : u > rx * .35 ? 1 : 2]) }
  }
  for (let x = 0; x < w; x++) { const blade = rand(), deep = Math.max(2, hang[x] + (blade < .3 ? 2 + rand() * h * .16 : rand() * 2)) | 0; for (let y = 0; y < deep; y++) page.px(x, y, G[y < 2 ? 3 : y > deep - 2 || blade > .8 ? 0 : rand() < .2 && y < deep * .6 ? 2 : 1]) }
  return page
}
// 沿著一條折線立起陡的那一面。line 是 [[x, z], ...]，牆面朝向走的方向的右手邊。有人砌過的貼 masonry，沒人砌過的貼 earthPicture。
// 緩坡不用它，用 slope.mjs。陡的才用它：拿起伏的網格去切陡坎，會變成一片片三角形，貼圖也會被拉長。
export function bank(T, map, line, top, bottom, {dots = 24, out = 0, bounce = .5} = {}) {
  const v = [], uv = [], ix = [], {width, height} = map.image; let run = 0
  const level = (y, i) => typeof y === 'function' ? y(...line[i]) : y
  line.forEach(([x, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]], dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1
    if (i) run += Math.hypot(x - line[i - 1][0], z - line[i - 1][1])
    const X = x - dz / n * out, Z = z + dx / n * out, t = level(top, i), u = level(bottom, i)
    v.push(X, t, Z, X, u, Z); uv.push(run * dots / width, 1, run * dots / width, 1 - (t - u) * dots / height)
    if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k, k - 1, k + 1) }
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals()
  const m = new T.Mesh(g, new T.MeshLambertMaterial({map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: bounce, alphaTest: .5, side: T.DoubleSide})); m.castShadow = m.receiveShadow = true
  return m
}
