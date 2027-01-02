import {dice, hex, Pic} from './pic.mjs'

const cut = list => list.map(s => s.split(' '))
// 草叢、碎石、石面的缺點都是手寫的小單位。0 暗、1 中、2 亮，'.' 不畫。
const tufts = cut(['..2..... .21..2.. .21.21.. 2112110. 01111100 .000000.', '.2....2.. .21..21.. 2112.1120 011111110 .0000000.', '..2.. 2.21. 21210 01100 .000.'])
// 沒人割的草：高矮不一，往一邊倒。
const tall = cut(['.2....2 .1.2.1. .1.1.1. 01.101. .01010.', '..2.. 2.1.2 1.1.1 .010.', '...2...2. .2.1.2.1. .1.1.1.1. 01.101.1. .0101010.', '2..2 1.1. 0101 .00.'])
const chips = cut(['.221. 21110 .000.', '22. 110 .0.', '000000.. ..00.000'])
const flaws = cut(['0. 00', '0 0 0', '00', '2 .2', '22'])
// 這四樣預設是石階鎮的，換成你那裡的石頭、泥和草。太陽偏黃，顏色先畫灰一點。
// rock 每種石頭：縫、暗、石面、亮。縫只比石面深三成，不是黑線。clay 碎石三階；soil 是乾泥、濕泥；grass 是草地、草地深處；leaf 草叢三階。
const ROCK = ['7d6e56 a29274 b5a586 c8b999', '766852 97886c a99a7d bcae90', '726b60 928b7e a59e90 b8b1a3'], CLAY = '6f5d47 9c8a6e b3a284', SOIL = '8d7a5f 826f55', GRASS = '506038 475634', LEAF = '3a4a30 5a6e3e 839154'
const tones = s => s.trim().split(/\s+/).map(hex)

// 一塊地長什麼樣，看四股力量誰比較強。四個都是 (x, z) => 0 到 1，x、z 從圖的左上角算起，單位是格：
//   walk 多常有人走。0 沒人去，.2 草變薄，.4 踩禿成泥，1 是街心。
//   pave 有沒有人花錢鋪、還在修。沒給就跟著 walk：走得多的地方才鋪。土路給 () => 0。越偏越稀，就讓它越來越小。
//   wild 草木搶回去多少。0 是常有人踩、有羊吃的短草，1 是多年沒人管的深草。
//   wet 水常不常到。水邊、屋簷下、井邊：泥變深，石頭長青苔，一直泡著就不長草。
// 讓它們慢慢變，不要一刀切。邊界的碎和雜由這裡處理。
// 石頭約 11 點寬、12 點深：直著畫，從遊戲鏡頭看被壓扁之後才像一顆石頭。
export function street(w, d, walk, {pave = walk, wild = () => 0, wet = () => 0, moss = '43512f 5b6b3a', dots = 48, seed = 7, wide: U = 11, deep: V = 12, rock: stones = ROCK, clay: grit = CLAY, soil = SOIL, grass = GRASS, leaf: blades = LEAF} = {}) {
  const rock = stones.map(tones), clay = tones(grit), [EARTH, DAMP] = tones(soil), [GREEN, SHADE] = tones(grass), leaf = tones(blades), [MOSS, FUZZ] = tones(moss), THIN = GREEN.map((v, k) => v * .62 + EARTH[k] * .38)
  const W = w * dots, H = d * dots, page = new Pic(W, H), put = (x, y, c, k) => page.px(x, y, c, k), rand = dice(seed), pick = a => a[Math.floor(rand() * a.length)]
  const ask = f => (x, y) => f(x / dots, y / dots), water = ask(wet), at = (x, y) => Math.max(walk(x / dots, y / dots), water(x, y) * 1.1 - .55), laying = ask(pave), wilds = ask(wild)
  const grain = Float32Array.from({length: (W >> 2) * (H >> 1) + W}, rand), blot = (x, y) => grain[(y >> 1) * (W >> 2) + (x >> 2)] - .5 // 一小撮一小撮的雜
  const shade = (x, y) => .95 + .035 * Math.round(2.4 * Math.sin(x * .021 + y * .013) * Math.cos(y * .034 - x * .009)) // 大片深淺，一階一階
  const patch = (x, y) => Math.sin(x * .031 + 1.7 * Math.sin(y * .023)) + Math.cos(y * .052 - x * .017)
  const stamp = (s, x, y, c, k = 1) => page.stamp(s, x, y, c, {k: k * shade(x, y)})
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const lush = patch(x >> 1, y >> 1), tuft = blot(x, y), a = at(x, y), b = a + .2 * tuft + .05 * lush, damp = water(x, y)
    if (b < .15) put(x, y, lush + tuft > .5 - wilds(x, y) * .6 ? SHADE : GREEN, 1 + .07 * tuft)
    else if (b < .31) put(x, y, tuft > .1 ? GREEN : THIN)          // 踩薄了，草黃黃的
    else put(x, y, lush > .7 || damp + tuft * .5 > .5 ? DAMP : EARTH, shade(x, y) * (1 - .22 * damp))
  }
  // 石頭的中心隔排錯開，再各自挪一點。越少人走，越常整顆不放，底下的泥就露出來。
  const C = Math.ceil(W / U) + 3, R = Math.ceil(H / V) + 3, rocks = []
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const x = (c - 1 + (r % 2) / 2 + (rand() - .5) * .46) * U, y = (r - 1 + (rand() - .5) * .3) * V, a = laying(x, y), luck = rand()
    rocks.push({x, y, laid: a > .86 || luck < (a - .42) * 1.9, soft: water(x, y), c: rock[Math.floor(rand() ** 1.4 * rock.length)], k: .95 + .1 * rand()})
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let one = null, a = 1e9, b = 1e9
    const r0 = Math.round(y / V) + 1
    for (let r = Math.max(0, r0 - 1); r <= Math.min(R - 1, r0 + 1); r++) for (let c = Math.max(0, Math.floor(x / U)), e = Math.min(C - 1, c + 3); c <= e; c++) {
      const s = rocks[r * C + c], q = Math.hypot(x - s.x, (y - s.y) * .95)
      if (q < a) { b = a; a = q; one = s } else if (q < b) b = q
    }
    if (!one?.laid) continue
    const up = y - one.y + (x - one.x) * .4
    const seam = b - a < 1.5 + 1.2 * one.soft
    if (one.soft > .25 && (seam || blot(x, y) + .5 < one.soft * .45)) put(x, y, blot(y, x % H) > 0 ? FUZZ : MOSS, shade(x, y))
    else put(x, y, one.c[seam ? 0 : up < -3.4 && b - a < 4.5 ? 3 : up > 3.6 && b - a < 3.5 ? 1 : 2], one.k * shade(x, y) * (1 - .15 * one.soft))
  }
  for (const s of rocks) if (s.laid && rand() < .5) stamp(pick(flaws), Math.round(s.x + rand() * 4 - 2), Math.round(s.y + rand() * 4 - 2), [s.c[1], s.c[2], s.c[3]], s.k)
  // 碎石落在路肩。草叢在交界排得密，咬進泥裡；草地上只在深色處成群，其餘留白。
  for (let i = 0; i < w * d * 110; i++) {
    const x = Math.floor(rand() * W), y = Math.floor(rand() * H), a = at(x, y), edge = Math.abs(a - .2), deep = wilds(x, y)
    if (a < .24 && rand() < .7 * deep * (.7 + .3 * patch(y >> 1, x >> 1))) stamp(pick(tall), x, y, leaf, .8 + .28 * rand())
    else if (edge < .07 + .05 * patch(y, x) && rand() < .45) stamp(pick(tufts), x, y, leaf, .9 + .2 * rand())
    else if (a < .15 && patch(x >> 1, y >> 1) > .9 && rand() < .22) stamp(pick(tufts), x, y, leaf, .85 + .15 * rand())
    else if (a > .4 && a < .7 && rand() < .05) stamp(pick(chips), x, y, clay)
  }
  return page
}
