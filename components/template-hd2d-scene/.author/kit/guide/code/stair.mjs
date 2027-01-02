import {dice, hex, Pic} from './pic.mjs'

const tone = ['6b5f4d 8f8269 a89a7e c6b898', '655b4b 84785f 9c8f74 b8ab8d', '635d52 7f786b 958e80 b0a999'].map(c => c.split(' ').map(hex))
// 每一級兩段：踏面平平一個色，前緣一條斷掉的亮邊；立面暗，縫接著踏面的縫。
export function stairPicture(w, n, {dots = 48, rise = .15, run = .25, seed = 3} = {}) {
  const W = Math.round(w * dots), T = Math.round(run * dots), R = Math.round(rise * dots), page = new Pic(W, n * (T + R)), rand = dice(seed)
  for (let s = 0; s < n; s++) for (let x = 0; x < W;) {
    const len = 14 + Math.floor(rand() * 14), c = tone[Math.floor(rand() ** 1.3 * 3)], top = s * (T + R), worn = 1 - .1 * Math.abs(x / W - .5), k = worn * (.95 + .1 * rand())
    let gap = Math.floor(rand() * 6), edge = true // 亮邊斷成長短不一的幾段
    for (let i = 0; i < len; i++) { if (gap-- <= 0) { edge = !edge; gap = edge ? 3 + Math.floor(rand() * 8) : 1 + Math.floor(rand() * 4) } for (let y = 0; y < T + R; y++) {
      const joint = i === 0, lip = y === T - 1 && edge
      page.px(x + i, top + y, y < T ? (joint ? c[0] : lip ? c[3] : y === 0 ? c[1] : c[2]) : (joint || y === T + R - 1 ? c[0] : c[1]), y < T ? k : k * .86)
    } }
    x += len
  }
  return page
}

// 從下往上 n 級，正面朝鏡頭。回傳一個網格，原點在最下一級的前緣中間。
export function stair(T, map, w, n, {rise = .15, run = .25, bounce = .5} = {}) {
  const v = [], uv = [], ix = [], part = run / (run + rise)
  const quad = (p, t0, t1) => { const i = v.length / 3; p.forEach(q => v.push(...q)); uv.push(0, t1, 1, t1, 1, t0, 0, t0); ix.push(i, i + 1, i + 2, i, i + 2, i + 3) }
  for (let s = 0; s < n; s++) {
    const y = s * rise, z = -s * run, a = 1 - s / n, b = 1 - (s + part) / n, c = 1 - (s + 1) / n
    quad([[-w / 2, y, z], [w / 2, y, z], [w / 2, y + rise, z], [-w / 2, y + rise, z]], b, c)
    quad([[-w / 2, y + rise, z], [w / 2, y + rise, z], [w / 2, y + rise, z - run], [-w / 2, y + rise, z - run]], a, b)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals()
  const m = new T.Mesh(g, new T.MeshLambertMaterial({map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: bounce}))
  m.castShadow = m.receiveShadow = true
  return m
}
