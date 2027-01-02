// 一天裡的光。先想：現在幾月、幾點？太陽走到哪一邊、多高？誰家點燈了？
// atHour(T, scene, 17.25, [0, 0, 0]) 代替 daylight，把太陽、天光、霧一起放好。回傳 lamp：0 燈都還沒點，1 都點了，拿去乘窗光和燈。
// 回傳 water：這個時候水的顏色，傳進 lake 的選項（{...water}）。水映的是天，天黑了水還亮著會很怪。
// 鐘點是春秋的日子。你的季節天黑得早，就往後挑：深冬四點半，用 17.25 的光。haze 是那裡空氣的顏色，想換就傳。
const keys = [ // 幾點、太陽在哪一邊、太陽的顏色和強度、天空色、地面反光色、天光強度、空氣的顏色、燈、水（深處、水底、映的天）
  [5.25, [34, 8, -24], 0x9aa9dc, 1.03, 0x7088cc, 0x5a5578, .62, 0x3a4568, 1, [0x0a1526, 0x24242f, 0x414c74]],
  [6.75, [40, 14, -20], 0xffc890, 5.6, 0xb4ceff, 0xc9bfc0, 1, 0xd6d3d0, .1, [0x2c5868, 0x80735a, 0xc9c6c8]],
  [9.5, [14, 22, -16], 0xffe4b4, 5.4, 0xc3dbff, 0xe0bb99, .75, 0xc2c0ae, 0, [0x0e3a40, 0x6a5e49, 0x5b7f84]],
  [12, [-4, 26, -12], 0xfff3dc, 4.6, 0xcfe2ff, 0xd8c8b2, .95, 0xc4cbc4, 0, [0x0e3f48, 0x6a5e49, 0x6690a0]],
  [14.5, [-14, 22, -14], 0xffe0a4, 5.6, 0xc3dbff, 0xe0bb99, .69, 0xbcb599, 0, [0x0c3034, 0x6a5e49, 0x476b6d]],
  [16.25, [-38, 13, -15], 0xffb768, 8, 0xa6bcf2, 0xc49a86, .8, 0xc8ac94, .2, [0x24454f, 0x7a5c44, 0xb39c94]],
  [17.25, [-37, 9, -5], 0xffaf65, 2.48, 0x87a7ec, 0xb57a74, .88, 0x645f78, 1, [0x0a1a2b, 0x3a3440, 0x6a6486]],
  [19, [-37, 11, -15], 0x9aa9dc, 1.03, 0x7088cc, 0x5a5578, .62, 0x3a4568, 1, [0x0a1526, 0x24242f, 0x414c74]],
]
export function atHour(T, scene, hour, centre = [0, 0, 0], reach = 18, {fog = [69, 89], haze} = {}) {
  const i = keys.findLastIndex(k => k[0] <= hour), a = keys[i] ?? keys.at(-1), b = keys[i + 1] ?? a, t = a === b || i < 0 ? 0 : (hour - a[0]) / (b[0] - a[0])
  const mix = n => a[n] + (b[n] - a[n]) * t, tint = n => new T.Color(a[n]).lerp(new T.Color(b[n]), t)
  const from = new T.Vector3(...a[1]).normalize().lerp(new T.Vector3(...b[1]).normalize(), t).normalize(), air = haze === undefined ? tint(7) : new T.Color(haze)
  const sun = new T.DirectionalLight(tint(2), mix(3)), sky = new T.HemisphereLight(tint(4), tint(5), mix(6)), away = Math.max(30, reach * 2)
  scene.background = air; scene.fog = new T.Fog(air.clone(), ...fog)
  sun.target.position.set(...centre); sun.position.copy(from).multiplyScalar(away).add(sun.target.position); sun.castShadow = true
  Object.assign(sun.shadow.camera, {left: -reach, right: reach, top: reach, bottom: -reach, near: .1, far: away * 2 + 20})
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .012; sun.shadow.bias = -.0003
  scene.add(sky, sun, sun.target)
  const [deep, bed, above] = a[9].map((c, n) => new T.Color(c).lerp(new T.Color(b[9][n]), t).getHex())
  return {sun, sky, lamp: mix(8), water: {deep, bed, sky: above}}
}
// 畫好的東西白天自己會亮一點。燈點了以後一起降下來，樹和草才不會還像正午。放完所有東西、點燈之前呼叫：hush(scene, lamp)
export function hush(scene, lamp) {
  const done = new Set(), k = 1 - .7 * lamp
  scene.traverse(o => [o.material].flat().forEach(m => { if (m?.emissiveMap && !done.has(m)) { done.add(m); m.emissiveIntensity *= k } }))
}
