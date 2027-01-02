// 看整片地用的兩個鏡頭，沒有遠近變形，所以量得出高低。from、to 是要看的範圍的兩個角落 [x, 高, z]，留一點邊。
//   side：站在南邊平平地看過去，左是西、右是東；east: true 改從東邊看，左是南、右是北
//   top：從正上方往下看，上面是北（z 小的那邊）
//   const camera = survey(T, scene, view, w / h, {from: [-40, -3, -40], to: [40, 30, 30]})
// 它會把霧關掉，不然站這麼遠什麼都看不到。這兩張不用 finish，直接畫。
export function survey(T, scene, view, aspect, {from: [x0, y0, z0], to: [x1, y1, z1], east = false}) {
  scene.fog = null
  const top = view.endsWith('top'), wide = top || !east ? x1 - x0 : z1 - z0, tall = top ? z1 - z0 : y1 - y0, half = Math.max(wide / 2, tall / 2 * aspect) * 1.04
  const cam = new T.OrthographicCamera(-half, half, half / aspect, -half / aspect, .1, 2000), mid = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], far = 800
  if (top) { cam.up.set(0, 0, -1); cam.position.set(mid[0], mid[1] + far, mid[2]) } else cam.position.set(mid[0] + (east ? far : 0), mid[1], mid[2] + (east ? 0 : far))
  cam.lookAt(...mid); return cam
}
