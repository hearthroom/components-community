// 白天的光和遊戲鏡頭。數值是石階鎮遊戲裡用的。fog 是霧從離鏡頭幾格開始、幾格最濃；人在 68。haze 是霧和天的顏色，照你那裡的天氣換。
export function daylight(T, scene, centre = [0, 0, 0], reach = 18, {fog = [69, 89], haze = 0xbcb599} = {}) {
  scene.background = new T.Color(haze); scene.fog = new T.Fog(haze, ...fog)
  const sky = new T.HemisphereLight(0xc3dbff, 0xe0bb99, .69), sun = new T.DirectionalLight(0xffe0a4, 5.6)
  sun.target.position.set(...centre); sun.position.set(centre[0] - 14, centre[1] + 22, centre[2] - 14)
  sun.castShadow = true; Object.assign(sun.shadow.camera, {left: -reach, right: reach, top: reach, bottom: -reach, near: .1, far: 80})
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .012; sun.shadow.bias = -.0003
  scene.add(sky, sun, sun.target)
}
// at 是人站的地方；tall 是畫面看得到幾格高。人的腳落在畫面從上往下 62% 的地方。
export function gameCamera(T, at, aspect, {tall = 13.5, pitch = 23, distance = 68} = {}) {
  const a = pitch * Math.PI / 180, cam = new T.PerspectiveCamera(2 * Math.atan(tall / (2 * distance)) * 180 / Math.PI, aspect, 1, 300)
  const y = at[1] + .12 * tall / Math.cos(a)
  cam.position.set(at[0], y + distance * Math.sin(a), at[2] + distance * Math.cos(a)); cam.lookAt(at[0], y, at[2])
  return cam
}
// 把一張俯視的圖鋪在地上。幾何要朝上，頂點先移到它在世界裡的位置（用 geometry.translate，不是 mesh.position），貼圖才對得準、跨橋也接得起來。
// from 是圖的左上角在世界的 [x, z]，size 是圖蓋住幾格。
export function lay(T, geometry, map, {from, size, dim = 0xf0faff}) {
  const p = geometry.attributes.position, uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) uv.set([(p.getX(i) - from[0]) / size[0], 1 - (p.getZ(i) - from[1]) / size[1]], i * 2)
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2)); map.anisotropy = 8
  const m = new T.Mesh(geometry, new T.MeshLambertMaterial({map, color: dim})); m.receiveShadow = true // dim：稍微偏冷，抵掉太陽的橘
  return m
}
