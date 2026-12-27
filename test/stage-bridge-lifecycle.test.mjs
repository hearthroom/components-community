import assert from 'node:assert/strict'
import test from 'node:test'
import { createPlatformBridge } from '../shared/stage-bridge.mjs'

const flush = () => new Promise(resolve => setImmediate(resolve))
const closed = batchId => ({ batchId, status: 'closed', settled: true, charged: 3 })

function fixture() {
  const events = new Map()
  const registrations = new Map()
  const opens = []
  const closes = []
  const runs = []
  let conversation = 'chat'
  let room = { code: 'room', self: 'me' }
  const sdk = {
    capabilities: () => ({ contexts: true, rooms: true, roomAi: true }),
    on(name, fn) {
      registrations.set(name, (registrations.get(name) ?? 0) + 1)
      const list = events.get(name) ?? []
      list.push(fn)
      events.set(name, list)
    },
    room: {
      info: () => room,
      ai: { run: (...args) => { const task = Promise.withResolvers(); runs.push({ args, task }); return task.promise } },
    },
    context: {
      run: (...args) => { const task = Promise.withResolvers(); runs.push({ args, task }); return task.promise },
    },
    batch: {
      open(options) { const task = Promise.withResolvers(); opens.push({ options, task }); return task.promise },
      close(id) { const task = Promise.withResolvers(); closes.push({ id, conversation, task }); return task.promise },
    },
  }
  const emit = (name, value) => events.get(name)?.forEach(fn => fn(value))
  function mount(onNotify) {
    const messages = []
    const b = createPlatformBridge({ sdk, active: () => true, epoch: () => conversation, notify(event) {
      messages.push(event)
      onNotify?.(event, b)
    } })
    const call = (id, method, params, stream, managed) => b.call(id, method, JSON.stringify(params), stream, { managed })
    return { b, messages, call, open: (id, maxCharge = 9, idempotencyKey = 'same') =>
      call(id, 'batch.open', { options: { maxCharge, idempotencyKey } }, false, true) }
  }
  return { sdk, emit, opens, closes, runs, registrations, mount, route(id) {
    conversation = id
    emit('conversation:switch', { conversationId: id })
  }, move(next) {
    room = next
    emit('room:change', { info: next })
  } }
}

test('late managed open transfers to the new mount and closes once', async () => {
  const f = fixture(), a = f.mount()
  a.open(1)
  a.b.clear()
  const b = f.mount()
  b.open('one')
  assert.equal(f.opens.length, 1)
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  assert.deepEqual(a.messages, [])
  assert.deepEqual(b.messages.map(x => [x.id, x.ok, JSON.parse(x.json).batchId]), [['one', true, 'B']])
  assert.equal(f.closes.length, 0)
  b.call('close', 'batch.close', { batchId: 'B' })
  b.b.clear()
  assert.deepEqual(f.closes.map(x => x.id), ['B'])
  f.closes[0].task.resolve(closed('B'))
  await flush()
})

test('an unclaimed late open closes only within its original conversation', async () => {
  for (const moves of [false, true]) {
    const f = fixture(), a = f.mount()
    a.open(1)
    a.b.clear()
    if (moves) f.route('new')
    f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
    await flush()
    assert.deepEqual(f.closes.map(x => [x.id, x.conversation]), moves ? [] : [['B', 'chat']])
    assert.deepEqual(a.messages, [])
  }
})

test('a lost open can be explicitly retrieved with its original key and budget', async () => {
  const f = fixture(), a = f.mount()
  a.open(1)
  f.opens[0].task.reject({ code: 'NETWORK', data: { retryAfterMs: 20, debug: 'private' } })
  await flush()
  assert.deepEqual(a.messages, [{ op: 'done', id: 1, ok: false, code: 'NETWORK', json: 'null', data: { retryAfterMs: 20 } }])
  await flush()
  assert.equal(f.opens.length, 1)
  a.open(2)
  assert.deepEqual(f.opens.map(x => x.options), [{ maxCharge: 9, idempotencyKey: 'same' }, { maxCharge: 9, idempotencyKey: 'same' }])
  f.opens[1].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  a.call(3, 'batch.close', { batchId: 'B' })
  f.closes[0].task.reject({ code: 'NETWORK' })
  await flush()
  a.call(4, 'context.run', { id: 'guide', vars: {}, options: { batch: 'B' } })
  assert.equal(f.runs.length, 0)
  assert.equal(a.messages.at(-1).code, 'BATCH_CLOSED')
  a.call(5, 'batch.close', { batchId: 'B' })
  assert.deepEqual(f.closes.map(x => x.id), ['B', 'B'])
})

test('ten mounts reuse SDK handlers and stop delivering after clear', () => {
  const f = fixture()
  const mounts = Array.from({ length: 10 }, () => {
    const a = f.mount()
    assert.equal(a.b.subscribe('message:done'), true)
    a.b.clear()
    return a
  })
  const live = f.mount()
  live.b.subscribe('message:done')
  f.emit('message:done', { text: '燈塔' })
  assert.equal(f.registrations.get('message:done'), 1)
  assert.ok(mounts.every(x => x.messages.length === 0))
  assert.deepEqual(live.messages, [{ op: 'event', name: 'message:done', json: '{"text":"燈塔"}' }])
})

test('route invalidation removes old ids before notifying and never aborts the SDK', async () => {
  const f = fixture()
  const a = f.mount((msg, b) => {
    if (msg.code === 'ROUTE_CHANGED' && msg.id === 1) b.call(2, 'context.run', '{"id":"guide","vars":{}}')
  })
  a.call(1, 'context.run', { id: 'guide', vars: {} })
  a.call(3, 'context.run', { id: 'guide', vars: {} })
  f.route('other')
  assert.equal(f.runs.length, 3)
  assert.equal(f.runs[0].args[2].signal.aborted, false)
  f.runs[0].task.resolve({ text: 'old' })
  f.runs[1].task.resolve({ text: 'old' })
  f.runs[2].task.resolve({ text: 'new' })
  await flush()
  assert.deepEqual(a.messages.map(x => [x.id, x.code]), [[1, 'ROUTE_CHANGED'], [3, 'ROUTE_CHANGED'], [2, '']])
})

test('room identity change invalidates only room work', async () => {
  const f = fixture(), a = f.mount()
  a.call(1, 'room.ai.run', { context: 'guide', vars: {}, options: { step: 'one' } })
  a.call(2, 'context.run', { id: 'guide', vars: {} })
  f.move({ code: 'room', self: 'other' })
  assert.equal(a.b.cancel(1), false)
  assert.equal(a.b.cancel(2), true)
  f.runs[1].task.resolve({ status: 'stopped', settled: true, charged: 2 })
  await flush()
  assert.deepEqual(a.messages.map(x => [x.id, x.code]), [[1, 'ROUTE_CHANGED'], [2, '']])
})

test('a live holder cannot be replaced and a closing batch cannot be spent', async () => {
  const f = fixture(), a = f.mount(), b = f.mount()
  a.open(1)
  b.open(2, 10)
  b.open(3)
  assert.deepEqual(b.messages.map(x => x.code), ['INVALID_ARGS', 'BUSY'])
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  a.call(4, 'batch.close', { batchId: 'B' })
  a.b.clear()
  b.open(5)
  b.call(6, 'context.run', { id: 'guide', vars: {}, options: { batch: 'B' } })
  assert.deepEqual(b.messages.slice(-2).map(x => x.code), ['BATCH_CLOSED', 'BATCH_CLOSED'])
  assert.equal(f.opens.length, 1)
  assert.equal(f.closes.length, 1)
})

test('old managed batch id cannot be closed or spent from a new conversation', async () => {
  const f = fixture(), a = f.mount()
  a.open(1)
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  f.route('new')
  a.call(2, 'batch.close', { batchId: 'B' })
  a.call(3, 'context.run', { id: 'guide', vars: {}, options: { batch: 'B' } })
  assert.deepEqual(a.messages.slice(-2).map(x => x.code), ['ROUTE_CHANGED', 'ROUTE_CHANGED'])
  assert.equal(f.closes.length, 0)
  assert.equal(f.runs.length, 0)
})

test('stage close emits its lifecycle event and permanently releases the mounting', async () => {
  const f = fixture(), a = f.mount()
  a.b.subscribe('stage:close')
  a.call(1, 'context.run', { id: 'guide', vars: {} })
  f.emit('stage:close')
  f.runs[0].task.resolve({ status: 'complete', settled: true })
  await flush()
  assert.deepEqual(a.messages.map(x => x.op), ['event'])
  assert.equal(a.call(2, 'context.run', { id: 'guide', vars: {} }), false)
  assert.equal(f.runs[0].args[2].signal.aborted, false)
})

test('resuming room updates reads persisted messages in order before newer terminal replies', async () => {
  const f = fixture(), a = f.mount()
  const page = Promise.withResolvers()
  f.sdk.room.messages = () => page.promise
  a.b.subscribe('room:message')
  f.emit('room:message', { seq: 1 })
  a.call(1, 'room.ai.run', { context: 'guide', vars: {}, options: { step: 'key' } })
  a.b.pause()
  const resumed = a.b.resume()
  f.emit('room:message', { seq: 3 })
  f.runs[0].task.resolve({ status: 'complete', settled: true, text: '終值' })
  page.resolve({ items: [{ seq: 2 }, { seq: 3 }], more: false })
  await resumed
  await flush()
  assert.deepEqual(a.messages.map(x => x.op === 'event' ? JSON.parse(x.json).seq : x.id), [1, 2, 3, 1])
})

test('a stale room transition cannot report room info from an unrelated new room', async () => {
  const f = fixture(), a = f.mount()
  const joining = Promise.withResolvers()
  f.sdk.room.join = () => joining.promise
  a.call(1, 'room.join', { options: { code: 'wanted' } })
  f.move({ code: 'later', self: 'me' })
  joining.resolve({ code: 'wanted', self: 'me' })
  await flush()
  assert.equal(a.messages.at(-1).code, 'ROUTE_CHANGED')
})

test('duplicate JSON keys are rejected before budget or model callbacks run', () => {
  const f = fixture(), a = f.mount()
  a.b.call(1, 'batch.open', '{"options":{"maxCharge":5,"m\\u0061xCharge":10}}', false, { managed: true })
  assert.deepEqual(a.messages.map(x => x.code), ['INVALID_ARGS'])
  assert.equal(f.opens.length, 0)
})

test('synchronous SDK callbacks cannot start another open or close for the same managed budget', async () => {
  const f = fixture(), a = f.mount()
  const { open, close } = f.sdk.batch
  let opened = false
  let closing = false
  f.sdk.batch.open = options => {
    if (!opened) { opened = true; a.open(2) }
    return open(options)
  }
  f.sdk.batch.close = id => {
    if (!closing) { closing = true; a.call('second', 'batch.close', { batchId: id }) }
    return close(id)
  }
  a.open(1)
  assert.equal(f.opens.length, 1)
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  assert.deepEqual(a.messages.map(x => x.ok), [true, true])
  a.call('first', 'batch.close', { batchId: 'B' })
  assert.equal(f.closes.length, 1)
  f.closes[0].task.resolve(closed('B'))
  await flush()
  assert.equal(a.messages.filter(x => x.ok).length, 4)
  a.call('check', 'batch.close', { batchId: 'B' })
  await flush()
  assert.equal(a.messages.at(-1).ok, true)
  assert.deepEqual(JSON.parse(a.messages.at(-1).json), closed('B'))
})

test('paused lifecycle reaches the adapter before stale terminals', async () => {
  const f = fixture(), a = f.mount()
  a.b.listen(['stage:close', 'conversation:switch'])
  a.b.pause()
  f.route('fresh')
  assert.deepEqual(a.messages.map(x => x.name), ['conversation:switch'])
  f.emit('stage:close')
  assert.deepEqual(a.messages.map(x => x.name), ['conversation:switch', 'stage:close'])
})

test('compatibility aliases are translated once and mixed shapes are refused', async () => {
  const f = fixture(), a = f.mount()
  a.call(1, 'room.ai.run', { id: 'guide', vars: {}, options: { step: 'a', to: [] } })
  a.call(2, 'room.ai.run', { id: 'guide', context: 'guide', vars: {}, options: { step: 'a' } })
  a.call(3, 'batch.open', { maxCharge: 4 })
  a.call(4, 'batch.open', { maxCharge: 4, options: { maxCharge: 4 } })
  assert.equal(f.runs.length, 1)
  assert.equal(f.runs[0].args[0], 'guide')
  assert.deepEqual(f.runs[0].args[2].to, [])
  assert.deepEqual(f.opens.map(x => x.options), [{ maxCharge: 4 }])
  assert.deepEqual(a.messages.map(x => [x.id, x.code]), [[2, 'INVALID_ARGS'], [4, 'INVALID_ARGS']])
})

test('a raw open under the same key cannot be promoted to a bridge-managed hold', async () => {
  const f = fixture(), a = f.mount(), b = f.mount()
  a.call('raw', 'batch.open', { options: { maxCharge: 9, idempotencyKey: 'same' } })
  b.open('managed')
  assert.equal(f.opens.length, 1)
  assert.equal(b.messages.at(-1).code, 'BUSY')
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  b.b.clear()
  a.b.clear()
  await flush()
  assert.equal(f.closes.length, 0)
})

test('a route change from the first resumed snapshot suppresses the remaining snapshots', async () => {
  const f = fixture()
  const a = f.mount(event => { if (event.name === 'state:change') f.route('new') })
  a.b.listen(['state:change', 'model:change', 'conversation:switch'])
  a.b.pause()
  f.emit('state:change', { old: true })
  f.emit('model:change', { name: 'old' })
  await a.b.resume()
  assert.deepEqual(a.messages.map(x => x.name), ['state:change', 'conversation:switch'])
})

test('failed room catch-up preserves the cursor for the next resume', async () => {
  const f = fixture(), a = f.mount(), cursors = []
  const failed = Promise.withResolvers()
  f.sdk.room.messages = ({ after }) => {
    cursors.push(after)
    return cursors.length === 1 ? failed.promise : Promise.resolve({ items: [{ seq: 2 }, { seq: 3 }, { seq: 4 }], more: false })
  }
  a.b.subscribe('room:message')
  f.emit('room:message', { seq: 1 })
  a.b.pause()
  const first = a.b.resume()
  f.emit('room:message', { seq: 3 })
  failed.reject({ code: 'NETWORK' })
  await first
  f.emit('room:message', { seq: 4 })
  assert.deepEqual(a.messages.map(x => JSON.parse(x.json).seq), [1])
  await a.b.resume()
  assert.deepEqual(cursors, [1, 1])
  assert.deepEqual(a.messages.map(x => JSON.parse(x.json).seq), [1, 2, 3, 4])
})

test('a synchronous remount can close a usable batch before cleanup without reopening it', async () => {
  const f = fixture(), a = f.mount()
  a.open(1)
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  a.b.clear()
  const b = f.mount()
  b.call(2, 'batch.close', { batchId: 'B' })
  b.call(3, 'context.run', { id: 'guide', vars: {}, options: { batch: 'B' } })
  await flush()
  assert.equal(f.opens.length, 1)
  assert.deepEqual(f.closes.map(c => c.id), ['B'])
  assert.equal(f.runs.length, 0)
  f.closes[0].task.resolve(closed('B'))
  await flush()
  const reply = b.messages.find(m => m.id === 2)
  assert.equal(reply.ok, true, reply.code)
  assert.deepEqual(JSON.parse(reply.json), closed('B'))
  assert.equal(b.messages.find(m => m.id === 3).code, 'BATCH_CLOSED')
})

test('a new holder can check a close of unknown outcome without gaining spending access', async () => {
  const f = fixture(), a = f.mount()
  a.open(1)
  f.opens[0].task.resolve({ batchId: 'B', maxCharge: 9 })
  await flush()
  a.call(2, 'batch.close', { batchId: 'B' })
  f.closes[0].task.reject({ code: 'NETWORK' })
  await flush()
  a.b.clear()
  const b = f.mount()
  b.call(3, 'batch.close', { batchId: 'B' })
  assert.deepEqual(f.closes.map(x => x.id), ['B', 'B'])
  b.call(4, 'context.run', { id: 'guide', vars: {}, options: { batch: 'B' } })
  assert.equal(b.messages.at(-1).code, 'BATCH_CLOSED')
  b.open(5)
  assert.equal(b.messages.at(-1).code, 'BATCH_CLOSED')
  f.closes[1].task.resolve(closed('B'))
  await flush()
  assert.deepEqual(JSON.parse(b.messages.at(-1).json), closed('B'))
})
