// Node.js only. Each example is [distance in tiles, danger, would rescue first].
import { readFileSync } from 'node:fs'

const path = process.argv[2]
if (!path) throw Error('Usage: node train.mjs examples.json')
const rows = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
if (!Array.isArray(rows)) throw Error('Expected a list of examples')

const sums = [[0, 0], [0, 0]]
const counts = [0, 0]
for (const row of rows) {
  if (!Array.isArray(row) || row.length !== 3) throw Error('Expected three numbers')
  const [distance, danger, label] = row
  if (!Number.isFinite(distance) || distance < 0 || distance > 10 ||
      !Number.isFinite(danger) || danger < 0 || danger > 1 || ![0, 1].includes(label)) {
    throw Error('Expected distance 0..10, danger 0..1, label 0 or 1')
  }
  sums[label][0] += distance / 10
  sums[label][1] += danger
  counts[label]++
}
if (counts.includes(0)) throw Error('Give examples of both choices')

// Rank by squared distance to the negative center minus squared distance to the positive center.
const [no, yes] = sums.map((pair, i) => pair.map(sum => sum / counts[i]))
const squared = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
if (squared(no, yes) < 1e-12) throw Error('The two centers coincide. Change the features or examples.')

// Expand ||x-no||² - ||x-yes||² for the game. Keep independent reference values.
const w = yes.map((v, i) => 2 * (v - no[i]))
const bias = squared(no, [0, 0]) - squared(yes, [0, 0])
const checks = [[0, 0], [1, 0], [0, 1]].map(x => squared(x, no) - squared(x, yes))
console.log(JSON.stringify({ version: 1, features: ['distance/10', 'danger'], w, bias, checks }))
