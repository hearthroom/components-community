import {Pic} from './pic.mjs'
// 把一疊圖放大、攤在同一張上看。回傳 {scene, camera}，和場景一樣拿去畫。進場景之前先看這張。
export function spread(T, renderer, pictures, {zoom = 4, w = 1500, h = 1100, back = [104, 122, 92]} = {}) {
  const page = new Pic(w, h).rect(0, 0, w, h, back); let x = 8, y = 8, tall = 0
  for (const p of pictures) {
    if (x + p.w * zoom > w) { x = 8; y += tall + 10; tall = 0 }
    for (let j = 0; j < p.h * zoom; j++) for (let i = 0; i < p.w * zoom; i++) { const n = ((j / zoom | 0) * p.w + (i / zoom | 0)) * 4; if (p.data[n + 3]) page.px(x + i, y + j, [p.data[n], p.data[n + 1], p.data[n + 2]]) }
    x += p.w * zoom + 10; tall = Math.max(tall, p.h * zoom)
  }
  const map = new T.DataTexture(page.data, w, h, T.RGBAFormat); map.colorSpace = T.SRGBColorSpace; map.needsUpdate = true
  const g = new T.PlaneGeometry(1, 1), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  const scene = new T.Scene(); scene.add(new T.Mesh(g, new T.MeshBasicMaterial({map}))); renderer.setPixelRatio(1); renderer.setSize(w, h)
  return {scene, camera: new T.OrthographicCamera(-.5, .5, .5, -.5, -1, 1)}
}
