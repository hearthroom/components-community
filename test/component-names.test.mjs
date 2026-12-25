import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'

// The rules are explained in AGENTS.md, "Names and summaries".
const LONGEST = { 'zh-Hant': 14, 'zh-Hans': 14, ja: 16, ko: 16, en: 32 }
const VAGUE = new Set(['util', 'utils', 'common', 'misc', 'helper', 'helpers', 'shared', 'stuff'])
const GUIDE = 'See "Names and summaries" in AGENTS.md.'
const root = new URL('../components/', import.meta.url)

const components = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/component.json`, root)))
  .map((entry) => ({ name: entry.name, manifest: JSON.parse(readFileSync(new URL(`${entry.name}/component.json`, root), 'utf8')) }))

export function problems(list) {
  const found = [], seen = new Map()
  for (const { name, manifest } of list) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) found.push(`${name}: use lowercase words joined by single hyphens`)
    for (const word of name.split('-')) if (VAGUE.has(word)) found.push(`${name}: "${word}" fits any component, say what this one does`)
    for (const [language, title] of Object.entries(manifest.title ?? {})) {
      const at = `${name} title.${language} "${title}"`
      const length = [...title].length, longest = LONGEST[language]
      if (longest && length > longest) found.push(`${at}: ${length} characters, at most ${longest}`)
      if (title !== title.trim() || /[.。!！,，、:：;；]$/u.test(title)) found.push(`${at}: remove the closing punctuation or spaces`)
      if (/\bv\d+(\.\d+)*\b|\b\d+\.\d+\.\d+\b/i.test(title)) found.push(`${at}: leave out the version`)
      if (name.includes('-') && title.toLowerCase().includes(name)) found.push(`${at}: leave out the ID`)
      const key = `${language}:${title.trim().toLowerCase()}`
      if (seen.has(key)) found.push(`${at}: ${seen.get(key)} already uses this title`)
      else seen.set(key, name)
    }
  }
  return found
}

test('component names and titles follow the naming rules', () => {
  assert.ok(components.length > 0)
  assert.deepEqual(problems(components), [], GUIDE)
})

test('the naming check reports each kind of mistake', () => {
  const bad = (name, title) => problems([{ name, manifest: { title } }])
  assert.match(bad('Dice_Kit', { en: 'Dice' })[0], /lowercase words/)
  assert.match(bad('dice-utils', { en: 'Dice' })[0], /fits any component/)
  assert.match(bad('dice-kit', { 'zh-Hant': '一'.repeat(15) })[0], /at most 14/)
  assert.match(bad('dice-kit', { en: 'x'.repeat(33) })[0], /at most 32/)
  assert.match(bad('dice-kit', { en: 'Dice checks.' })[0], /closing punctuation/)
  assert.match(bad('dice-kit', { en: 'Dice checks v2' })[0], /version/)
  assert.match(bad('dice-kit', { en: 'dice-kit for games' })[0], /leave out the ID/)
  const twice = problems([{ name: 'a', manifest: { title: { en: 'Dice' } } }, { name: 'b', manifest: { title: { en: 'dice' } } }])
  assert.match(twice[0], /a already uses this title/)
  assert.deepEqual(bad('dice-kit', { en: 'Dice checks', 'zh-Hant': '擲骰檢定' }), [])
})
