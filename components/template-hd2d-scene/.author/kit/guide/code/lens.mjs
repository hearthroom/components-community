// 哪裡清楚、哪裡糊、看多近。先想：要人看誰？他前面有什麼、後面有什麼，糊一點會不會更看得出遠近？
// 清楚的範圍照人和動物站的地方算，不用猜離鏡頭幾格：鏡頭裡最近的到最遠的都清楚，再往外才慢慢糊。
// kind：off 不糊、light 輕、strong 強、tilt 移軸（只留畫面中間一橫條清楚，像在看模型）。strength 0–100，40 是平常。
//   finish(T, renderer, scene, camera, {people, ...lens(T, camera, people, {kind: 'light'}), glow: .07})
// 場景裡的人和動物都要給它，不在 people 裡的動物也加進來：[...people, 狗, 雞]。要在它們都站好之後才算。
const kinds = {light: [4, 10, 3, 21, 6.5], strong: [3, 8, 2, 15, 8]} // 往前幾格開始糊、幾格最糊，往後幾格開始糊、幾格最糊，糊多大
export function lens(T, camera, live, {kind = 'light', strength = 40} = {}) {
  const size = strength / 40
  if (kind === 'off' || !size) return {blurFrom: 1e4, blurFull: 2e4, blur: 0}
  if (kind === 'tilt') return {tilt: [.585, .105, .335], blur: 8 * size}
  camera.updateMatrixWorld()
  const spot = []
  for (const one of live) { one.updateWorldMatrix(true, true); one.traverse(o => { if (o.isMesh) { const b = new T.Box3().setFromObject(o), c = b.getCenter(new T.Vector3()); spot.push(c.setY(b.min.y)) } }) }
  if (!spot.length) return {} // 還沒有人，就照 finish 平常的樣子
  const inside = spot.filter(p => { const q = p.clone().project(camera); return Math.abs(q.x) < 1 && Math.abs(q.y) < 1 })
  const far = (inside.length ? inside : spot).map(p => -p.clone().applyMatrix4(camera.matrixWorldInverse).z), near = Math.min(...far), last = Math.max(...far)
  const [a, b, c, d, blur] = kinds[kind]
  return {nearFrom: near - a, nearFull: near - b, blurFrom: last + c, blurFull: last + d, blur: blur * size}
}
// 看多近：75 是平常，56 最遠，100 最近。gameCamera(T, at, aspect, {tall: tall(75)})
export const tall = (zoom = 75, usual = 13.5) => usual * 75 / Math.min(100, Math.max(56, zoom))
