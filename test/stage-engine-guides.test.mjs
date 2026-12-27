import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const components = new URL('../components/', import.meta.url)
const read = path => readFileSync(new URL(path, components), 'utf8')
const engines = ['engine-unity', 'engine-godot']

test('engine installation paths in every language match the packaged versions', () => {
  const versions = new Map(engines.map(name => {
    const { id, version } = JSON.parse(read(name + '/component.json'))
    return [id, version]
  }))
  const stale = []
  for (const dir of [...engines, '../docs/stage-engines']) {
    for (const file of readdirSync(new URL(dir + '/', components)).filter(n => n.endsWith('.md'))) {
      const path = dir + '/' + file
      for (const [, id, version] of read(path).matchAll(/(community\/engine-(?:unity|godot))@(\d+\.\d+\.\d+(?:-[\w.-]+)?)/g)) {
        if (versions.get(id) !== version) stale.push(`${path}: ${id}@${version} (expected ${versions.get(id)})`)
      }
    }
  }
  assert.deepEqual(stale, [])
})

test('Unity launch rules explicitly include the data file skipped by older CLI scans', () => {
  for (const file of ['rules.json', 'action/rules.json', 'rooms/rules.json']) {
    const { rules } = JSON.parse(read('engine-unity/templates/' + file))
    const launch = rules.find(rule => rule.id === 'game-launch')
    const manifest = launch.replace.split('/*hr:manifest*/')[1].split('/*/hr:manifest*/')[0]
    assert.equal(JSON.parse(manifest).assets['stars/Stars.data']?.path, 'stars/Stars.data', file)
  }
})
