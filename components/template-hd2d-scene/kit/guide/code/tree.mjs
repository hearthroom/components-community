import {dice, hex, Pic} from './pic.mjs'

const bark = '2a2126 4a352c 6d4c36 94694a'.split(' ').map(hex)
// 葉團手寫。0 最暗，3 最亮；邊緣不齊，團和團之間會留洞。
const clumps = ['...233... .2333232. 223322221 112222110 .1111100. ..0.00...', '..233.... .23332.23 233222322 122221211 .11011100 ..00..0..', '.233.. 233322 122221 .11110 ..00..', '..23...3. .2333.232 233223222 .22211221 1111.1100 .00...0..', '.23.2. 233322 .22211 11100.'].map(s => s.split(' '))
// leaf 從暗到亮四色。h 是總高幾點。
export function tree(leaf, {w = 67, h = 73, seed = 5, trunk = 6} = {}) {
  const page = new Pic(w, h), rand = dice(seed), c = leaf.split(' ').map(hex), mid = w >> 1
  const limb = (x0, y0, x1, y1, a, b) => { const n = Math.max(Math.abs(y1 - y0), Math.abs(x1 - x0)); for (let i = 0; i <= n; i++) { const u = i / n, r = Math.round(a + (b - a) * u), x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u); for (let j = 0; j < r; j++) page.px(x - (r >> 1) + j, y, bark[j === 0 ? 3 : j < r / 2 ? 2 : j === r - 1 ? 0 : 1]) } }
  const fork = Math.round(h * .66)
  limb(mid, h - 1, mid + 1, fork, trunk, trunk - 2); limb(mid - 2, h - 1, mid - 5, h - 1, 2, 1); limb(mid + 2, h - 1, mid + 5, h - 1, 2, 1)
  const ends = [[-.3, .5], [.3, .46], [-.13, .28], [.16, .24], [0, .4]].map(([x, y]) => [mid + x * w, y * h])
  for (const [x, y] of ends) limb(mid, fork, x, y, 3, 1)
  // 一枝一叢。先放後面的，整團壓暗；再放前面的，越靠左上越亮。
  for (const layer of [0, 1, 2]) for (const [ex, ey] of ends) for (let i = 0; i < 11; i++) {
    const a = rand() * 6.28, r = Math.sqrt(rand()), x = ex + Math.cos(a) * r * w * .2, y = ey + Math.sin(a) * r * h * .15 - layer * 2
    const s = clumps[Math.floor(rand() * clumps.length)], light = (-(x - mid) / w - (y - h * .4) / h) * 1.5, drop = layer === 0 ? 2 : light > .12 + rand() * .3 ? 0 : 1
    page.stamp(s, Math.round(x) - 4, Math.round(y) - 3, [0, 1, 2, 3].map(k => c[Math.max(0, k - drop)]))
  }
  return page
}

// 灌木和矮樹叢：同一種葉團堆成不齊的一坨，底下暗、左上亮，邊上有洞。挨著樹腳、牆腳、坎邊長，幾叢大小不同的靠在一起。
export function bush(leaf, {w = 46, h = 26, seed = 3} = {}) {
  const page = new Pic(w, h), rand = dice(seed), c = leaf.split(' ').map(hex), humps = Array.from({length: 3}, (_, i) => [(.2 + .3 * i + .1 * rand()) * w, .5 + .45 * rand()])
  const top = x => Math.max(...humps.map(([m, k]) => k * (1 - ((x - m) / (w * .34)) ** 2)))
  for (const layer of [0, 1, 2]) for (let i = 0; i < w * 1.1; i++) {
    const x = 4 + rand() * (w - 8), t = top(x); if (t < .12) continue
    const up = rand() ** 1.3 * t, y = h - 3 - up * (h - 7), s = clumps[Math.floor(rand() * clumps.length)], light = up / t * .8 - (x / w - .5) * .7, drop = layer === 0 ? 2 : light > .5 + rand() * .35 ? 0 : 1
    page.stamp(s, Math.round(x) - 4, Math.round(y) - 3, [0, 1, 2, 3].map(k => c[Math.max(0, k - drop)]))
  }
  let low = h - 1; while (low > 0 && !Array.from({length: w}, (_, x) => page.has(x, low)).some(Boolean)) low-- // lowest：圖的最下面一排就是踩地的地方
  return new Pic(w, low + 1).blit(page, 0, 0)
}
