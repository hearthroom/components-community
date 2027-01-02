// 有坡的地：斜著上坡的土路、緩坡、伸進水裡的泥灘。平台和牆是人整出來的，沒人整過的地多半長這樣。
// slope(T, [左, 遠, 右, 近], (x, z) => 高度) 回傳一塊起伏的地，交給 stage.mjs 的 lay 鋪圖。
// 坡放緩：每走一格，高低差不要超過 .6，再陡圖就會被拉長，那種地方改用 bank 立一道坎。
export function slope(T, [x0, z0, x1, z1], height, {step = .25} = {}) {
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step), g = new T.PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)))
  g.computeVertexNormals(); return g
}
// 一條人走出來的路。line 是 [[x, 高度, z], ...]，可以斜、可以彎、可以一路上坡。half 是半寬，fall 是路肩往外每格降多少。
// height(x, z) 和旁邊的地取大的那個：Math.max(地的高度, 路.height(x, z))。walk(x, z) 交給 street。
// busy 是多少人走：.3 剛看得出一條線，.6 中間踩禿了。cart 是有車走：兩條輪印禿的，中間留一道草。
export function trail(line, {half = .7, fall = .5, busy = .6, cart = false} = {}) {
  const near = (x, z) => { let best = [1e9, 0]; for (let i = 1; i < line.length; i++) { const [ax, ay, az] = line[i - 1], [bx, by, bz] = line[i], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - dx * u, z - az - dz * u); if (d < best[0]) best = [d, ay + (by - ay) * u] } return best }
  const sway = (x, z) => .13 * Math.sin(x * 1.7 + z * .9) + .08 * Math.sin(z * 2.9 - x * 1.1) // 路邊不齊，有的地方寬一點
  return {
    height(x, z) { const [d, y] = near(x, z); return y - Math.max(0, d - half * 1.15) * fall },
    walk(x, z) { const d = near(x, z)[0] + sway(x, z) * .6, out = Math.max(0, 1 - Math.max(0, d - half * .35) / half); return busy * (cart ? Math.max(Math.exp(-(((d - half * .62) / (half * .26)) ** 2)), .46 * out) : out) }}
}
