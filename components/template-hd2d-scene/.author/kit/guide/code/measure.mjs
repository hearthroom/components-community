// 畫完那一刻馬上呼叫 measure(renderer.domElement)，把整張畫面量一次。數字只幫你找問題，像不像還是要看圖。
export function measure(canvas) {
  const w = 960, h = Math.round(w * canvas.height / canvas.width), c = Object.assign(document.createElement('canvas'), {width: w, height: h}).getContext('2d', {willReadFrequently: true})
  c.imageSmoothingQuality = 'high'; c.drawImage(canvas, 0, 0, w, h)
  const d = c.getImageData(0, 0, w, h).data, n = w * h, light = new Float32Array(n), hues = new Array(12).fill(0); let sat = 0, loud = 0, dead = 0
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b), s = (hi - lo) / Math.max(hi, 1)
    light[i] = .2126 * r + .7152 * g + .0722 * b; sat += s; if (s > .6 && hi > 110) loud++; if (lo < 2) dead++
    if (s > .35 && hi > 76) { const k = hi - lo, t = hi === r ? ((g - b) / k + 6) % 6 : hi === g ? (b - r) / k + 2 : (r - g) / k + 4; hues[Math.floor(t * 2) % 12]++ }
  }
  const mid = [...light].sort((a, b) => a - b)[n >> 1], B = 36; let blocks = 0, dark = 0, busy = 0
  for (let y = 0; y + B <= h; y += B) for (let x = 0; x + B <= w; x += B) {
    let a = 0, q = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const v = light[(y + j) * w + x + i]; a += v; q += v * v }
    a /= B * B; q = Math.sqrt(Math.max(0, q / B / B - a * a)); blocks++; if (a < mid * .62) dark++; if (q > 35) busy++
  }
  const sixth = Math.floor(h / 6), bands = [0, 1, 2, 3, 4, 5].map(k => Math.round(light.subarray(k * sixth * w, (k + 1) * sixth * w).reduce((a, v) => a + v, 0) / sixth / w)), pct = v => Math.round(v * 100) + '%'
  return {平均飽和: +(sat / n).toFixed(2), 又亮又鮮: pct(loud / n), 有一色是零: pct(dead / n), 大片的暗: pct(dark / blocks), 細節很多的小塊: pct(busy / blocks), 色相幾種: hues.filter(v => v / n > .01).length, 由遠到近的亮度: bands.join(' ')}
}
