import {paint} from './paint.mjs'

// 把一張像素圖變成貼圖。放大要留硬邊，縮小要平均，遠處才不閃。
export function texture(T, picture) {
  const {w, h, data} = picture, flipped = new Uint8Array(data.length)
  for (let y = 0; y < h; y++) flipped.set(data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4)
  const map = new T.DataTexture(flipped, w, h, T.RGBAFormat) // 貼圖從最下面一列算起，所以先倒過來
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.NearestFilter
  map.minFilter = T.NearestMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// 立起一片。dots 是一格幾點，foot 是圖上踩地的那一點，z 是往街道凸出多少。
export function stand(T, picture, {dots = 24, foot, z = 0, bounce = .54}) {
  const map = texture(T, picture), [fx, fy] = foot
  const shape = new T.PlaneGeometry(picture.w / dots, picture.h / dots)
  shape.translate((picture.w / 2 - fx) / dots, (fy - picture.h / 2) / dots, z)
  // 太陽從屋後來，正面背光。讓圖自己發一點光，畫好的明暗才看得到。
  const skin = new T.MeshLambertMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: bounce, alphaTest: .5, side: T.DoubleSide})
  const mesh = new T.Mesh(shape, skin)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
