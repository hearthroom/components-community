// paint.mjs：一字一點。'.' 是透明，其他字查色盤。每列一定要一樣長。
export function paint(text, palette) {
  const rows = text.trim().split(/\s+/), w = rows[0].length, h = rows.length
  const data = new Uint8Array(w * h * 4)
  rows.forEach((row, y) => {
    if (row.length !== w) throw Error(`第 ${y + 1} 列是 ${row.length} 點，應為 ${w}`)
    ;[...row].forEach((c, x) => {
      if (c === '.') return
      if (!palette[c]) throw Error(`第 ${y + 1} 列第 ${x + 1} 點沒有這個色：${c}`)
      data.set([...palette[c].match(/../g).map(v => parseInt(v, 16)), 255], (y * w + x) * 4)
    })
  })
  return {w, h, data}
}
// 幾種石頭錯開排成一列。
export function course(kinds, order) {
  const parts = [...order].map(k => kinds[k].split('/'))
  return parts[0].map((_, y) => parts.map(p => p[y]).join('')).join(' ')
}
