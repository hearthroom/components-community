import {Pic, clamp} from './pic.mjs'
import {texture} from './stand.mjs'
// 把一張正面圖立成有屋頂、有側牆的房子。原點在正面的牆腳中間，正面朝鏡頭。
// front 正面圖，寬 w × dots 點。屋頂朝前（roof: 'front'）時高 h × dots；山牆朝前（'gable'）時高 (h + rise) × dots，上面的三角形以外會自動裁掉。
// side(圖) 畫側牆；cover(圖) 鋪一片屋頂。兩個都會拿到一張空白的圖，寬高讀 p.w、p.h，填滿就好。
// 屋頂前後會被壓扁，所以用給的尺寸畫，不要另外放大。
// 側牆 side 可以不給：只剩柱子和屋頂，就是棚。
// 開著的鋪面、工坊：正面圖上要開口的地方留透明，inside 給一張和牆一樣大（w × h）的圖，畫屋裡的東西，會立在門面後面 deep 格。位置照正面圖畫就對得上。
export function house(T, C, {w, d, h, rise = 1.2, roof = 'front', front, side = null, cover, inside = null, deep = .9, trim = 'wood', eave = .32, thick = .14, dots = 24, bounce = .46}) {
  const g = new T.Group(), skins = new Map()
  const skin = (p, glow) => { const map = p.isTexture ? p : texture(T, p); return new T.MeshLambertMaterial({map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: glow, alphaTest: .5, side: T.DoubleSide}) }
  const art = (key, W, H, draw) => { if (!skins.has(key)) { const p = new Pic(Math.max(2, W * dots), Math.max(2, H * dots)); draw(p); skins.set(key, texture(T, p)) } return skins.get(key) }
  // 四個角照左上、右上、右下、左下給。
  const face = (a, b, c, e, m) => { const s = new T.BufferGeometry(); s.setAttribute('position', new T.Float32BufferAttribute([...a, ...b, ...c, ...e], 3)); s.setAttribute('uv', new T.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); s.setIndex([0, 3, 2, 0, 2, 1]); s.computeVertexNormals(); const o = new T.Mesh(s, m); o.castShadow = o.receiveShadow = true; g.add(o); return o }
  for (const [k, f] of [['side', side], ['cover', cover]]) if (typeof f !== 'function' && !(k === 'side' && !f)) throw Error(`${k} 要給函式：圖 => 在圖上畫`)
  const x = w / 2, gable = roof === 'gable', top = gable ? h + rise : h
  if (Math.abs(front.w - w * dots) > 1 || Math.abs(front.h - top * dots) > 1) throw Error(`正面圖要 ${Math.round(w * dots)}×${Math.round(top * dots)} 點，現在是 ${front.w}×${front.h}`)
  if (gable) front.mask((i, j) => j / dots >= Math.abs(i + .5 - front.w / 2) / (front.w / 2) * rise)
  face([-x, top, 0], [x, top, 0], [x, 0, 0], [-x, 0, 0], skin(front, bounce))
  const low = deep * .42 // 視線穿過開口是往下走的，屋裡的圖放低一點，才會和門面的開口對齊
  if (inside) face([-x, h - low, -deep], [x, h - low, -deep], [x, -low, -deep], [-x, -low, -deep], skin(inside, bounce * .9))
  const wall = side && skin(art('side', d, h, side), bounce * .74), tile = (W, D, key) => skin(art(key, W, D, cover), .2)
  if (wall) for (const q of [-x, x]) face([q, h, 0], [q, h, -d], [q, 0, -d], [q, 0, 0], wall)
  // 屋簷的厚度：上緣亮，下緣暗。
  const rim = L => skin(art('rim' + L.toFixed(2), L, thick, p => { for (let j = 0; j < p.h; j++) p.rect(0, j, p.w, 1, C[trim][j === 0 ? 4 : clamp(3 - j, 0, 2)]) }), .34)
  const peak = s => { if (!wall) return; const t = new T.BufferGeometry(); t.setAttribute('position', new T.Float32BufferAttribute(s, 3)); t.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, .5, .9], 2)); t.computeVertexNormals(); const o = new T.Mesh(t, wall); o.castShadow = o.receiveShadow = true; g.add(o) }
  if (!gable) {
    const m = d / 2, k = rise / m, X = x + .26, yr = h + rise, ye = h - eave * k * .5, L = Math.hypot(m + eave, yr - ye), t = tile(X * 2, L, 'top')
    face([-X, yr, -m], [X, yr, -m], [X, ye, eave], [-X, ye, eave], t); face([X, yr, -m], [-X, yr, -m], [-X, ye, -d - eave], [X, ye, -d - eave], t)
    face([-X, ye, eave], [X, ye, eave], [X, ye - thick, eave - .03], [-X, ye - thick, eave - .03], rim(X * 2))
    face([-X, yr + .1, -m + .03], [X, yr + .1, -m + .03], [X, yr - .08, -m + .06], [-X, yr - .08, -m + .06], rim(X * 2))
    for (const q of [-1, 1]) { peak([q * x, h, 0, q * x, h, -d, q * x, yr, -m]); face([q * X, yr, -m], [q * X, ye, eave], [q * X, ye - thick, eave], [q * X, yr - thick, -m], rim(L)) }
  } else {
    const k = rise / x, X = x + .26, yr = top + .04, ye = yr - X * k, L = Math.hypot(X, yr - ye), D = d + eave + .2, t = tile(D * .46, L, 'top') // 前後方向從鏡頭看只剩四成多，點數跟著少
    for (const q of [-1, 1]) {
      const a = [0, yr, eave], b = [0, yr, eave - D], c = [q * X, ye, eave - D], e = [q * X, ye, eave]
      q < 0 ? face(a, b, c, e, t) : face(b, a, e, c, t); face(e, c, [q * X, ye - thick, eave - D], [q * X, ye - thick, eave], rim(D))
      face(...(q < 0 ? [[q * X, ye, eave + .01], [0, yr, eave + .01], [0, yr - thick * 1.5, eave + .01], [q * X, ye - thick * 1.5, eave + .01]] : [[0, yr, eave + .01], [q * X, ye, eave + .01], [q * X, ye - thick * 1.5, eave + .01], [0, yr - thick * 1.5, eave + .01]]), rim(L))
    }
  }
  return g
}
