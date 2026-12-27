import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { loadPolicy } from '../docs/examples/decision-model/policy.mjs'

const cwd = new URL('../docs/examples/decision-model/', import.meta.url)
const train = file => spawnSync(process.execPath, ['train.mjs', file], { cwd, encoding: 'utf8' })
const url = body => 'data:application/json,' + encodeURIComponent(body)
const roster = [
  { id: 'near', legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 },
  { id: 'blocked', legal: false, distance: 0, danger: 1 }
]

test('same program + different demonstrations change the choice after JSON transport', async () => {
  for (const [file, expected] of [['near.json', 'near'], ['urgent.json', 'urgent']]) {
    const result = train(file)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, train(file).stdout)
    const policy = await loadPolicy(() => url(result.stdout))
    assert.equal(policy.source, 'model')
    assert.equal(policy.choose(roster), expected)
    assert.equal(policy.choose(roster.slice(2)), null)
    assert.equal(policy.choose([roster[0], {...roster[0], id:'tie'}]), 'near')
    assert.equal(policy.choose([{ ...roster[0], distance: NaN }, roster[1]]), 'urgent')
  }
})

test('cannot publish a model with only one class or invalid features', () => {
  for (const rows of [[[2,0,1]], [[2,2,1],[1,0,0]], [[1,0,1],[1,0,0]], [[null,0,1],[1,1,0]]]) {
    const result = spawnSync(process.execPath, ['train.mjs','-'], {cwd, input: JSON.stringify(rows), encoding:'utf8'})
    assert.notEqual(result.status, 0)
    assert.equal(result.stdout, '')
  }
})

test('bad data, schema drift or a wrong verification score keep the nearest legal target', async () => {
  const good = JSON.parse(train('urgent.json').stdout)
  const cases = [
    '{', 'null', ' '.repeat(4096) + JSON.stringify(good),
    ...[{version:2}, {features:['danger','distance']}, {w:[1]}, {w:[null,0]},
        {w:[1e100,1]}, {bias:good.bias+0.1}, {checks:[]}, {checks:[0,0,null]}]
       .map(change => JSON.stringify({...good, ...change}))
  ]
  for (const body of cases) {
    const policy = await loadPolicy(() => url(body))
    assert.equal(policy.source, 'rules')
    assert.equal(policy.choose(roster), 'near')
    assert.equal(policy.choose([]), null)
  }
})

test('missing manifest entry, HTTP error, stalled body and cancellation all return rules', async t => {
  const missing = await loadPolicy(() => { throw Error('no asset') })
  assert.equal(missing.source, 'rules')
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('missing', {status:404}))
  assert.equal((await loadPolicy(() => 'test')).source, 'rules')
  let cancelled = false
  fetch.mock.mockImplementation(async () => new Response(new ReadableStream({cancel(){cancelled=true}})))
  assert.equal((await loadPolicy(() => 'test', {timeoutMs:10})).source, 'rules')
  assert.equal(cancelled, true)
  const signal = AbortSignal.abort()
  assert.equal((await loadPolicy(() => 'test', {signal})).source, 'rules')
})

test('the copyable check prints a model result, and the no-weights result when missing', () => {
  for (const [input, expected] of [['urgent.json','model urgent'], ['near.json','model near'], [null,'rules near']]) {
    const data = input ? train(input).stdout : ''
    const demo = spawnSync(process.execPath, ['check.mjs'], {cwd, input:data, encoding:'utf8'})
    assert.equal(demo.status, 0, demo.stderr)
    assert.equal(demo.stdout.trim(), expected)
  }
})
