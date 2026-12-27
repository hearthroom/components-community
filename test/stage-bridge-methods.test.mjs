import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createPlatformBridge } from '../shared/stage-bridge.mjs'
import { events, methods, bridgeVersion } from '../shared/stage-methods.mjs'
import { registerStageBridgeTests } from './fixtures/stage/bridge-cases.mjs'

test('the embedded table matches the independently frozen contract', () => {
  const source = JSON.parse(readFileSync(new URL('../contracts/stage-public.json', import.meta.url), 'utf8'))
  const dispatch = Object.entries(source.methods).filter(([, m]) => m.kind === 'call' || m.kind === 'read')
    .map(([name, m]) => [name, m.kind, m.params.map(p => [p.name, p.optional, p.type]), Boolean(m.cancel), m.callback === 'delta'])
  assert.deepEqual(methods, dispatch)
  assert.deepEqual(events, Object.entries(source.events).filter(([, e]) => e.supported).map(([name, e]) => [name, e.source]))
  assert.equal(bridgeVersion, source.bridgeVersion)
})
registerStageBridgeTests(test, 'shared platform bridge', createPlatformBridge)
