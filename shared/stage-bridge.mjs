import { bridgeVersion, methods, events } from './stage-methods.mjs'

const sdkStates = new WeakMap()
const own = Object.hasOwn
const roomMethod = name => name.startsWith('room.')
const roomEvent = name => name.startsWith('room:')
const transitions = new Set(['room.create', 'room.join', 'room.next', 'room.leave', 'room.end'])
const teardownEvents = new Set(['back', 'stage:close', 'dispose'])
const lifecycle = ['conversation:switch', ...teardownEvents, 'room:change', 'room:end']
const aliases = new Map([['room.ai.run', ['id', 'context']], ['room.ai.ask', ['id', 'context']], ['room.lead.pass', ['id', 'memberId']]])
const flatOptions = new Set(['room.create', 'room.join', 'room.messages', 'room.send', 'batch.open'])
const publicEvents = new Map(events)
const dispatch = new Map(methods.map(([name, kind, params, cancel, delta]) => [
  name, { path: name.split('.'), kind, params, cancel, delta },
]))
const fail = code => Object.assign(new Error(code), { code })
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const json = value => JSON.stringify(value ?? null)
function beforeInvoke(store) {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  store(promise)
  return operation => {
    try { resolve(operation()) } catch (error) { reject(error) }
  }
}

const invoke = operation => {
  try { return Promise.resolve(operation()) } catch (error) { return Promise.reject(error) }
}

function portable(value) {
  if (typeof value === 'number') return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))
  if (Array.isArray(value)) return value.every(portable)
  if (object(value)) return Object.entries(value).every(([key, child]) =>
    key !== '__proto__' && portable(child))
  return true
}

function allowedKeys(value, fields) {
  if (!object(value) || Object.keys(value).some(key => !fields.includes(key))) throw fail('INVALID_ARGS')
}

const contextOptions = 'instance source label worldbooks messages tool batch idempotencyKey'.split(' ')
const roomOptions = ['step', 'retry', 'instance', 'source', 'label', 'worldbooks', 'messages', 'tool']
const typedOptions = {
  ContextRunOptions: contextOptions,
  RoomAiRunOptions: [...roomOptions, 'to'],
  RoomAskOptions: roomOptions,
  RoomCreateOptions: 'capacity spectators lead graceSeconds leadSeconds presence dataWriters keep leadWaitAll'.split(' '),
  RoomUpdateOptions: ['locked', 'capacity', 'spectators', 'presence'],
  RoomSendOptions: ['text', 'data', 'to', 'keep', 'asLead', 'redo'],
  RoomSetOptions: ['ifVersion', 'readers', 'writers'],
  HistoryOptions: ['cursor', 'revision', 'limit', 'content'],
  MessageSendOptions: ['tool', 'as', 'from', 'batch', 'messages'],
  WorkshopDlcSetOptions: [], // beforeReload requires a function, which v1 does not transport.
}
const inlineKeys = type => Array.from(type.matchAll(/(?:^|[;{])\s*(\w+)\??:/g), match => match[1])

function validateArgument(type, value) {
  // Preserve explicit null and all audience values for SDK-specific validation.
  if (value === null) return
  if (own(typedOptions, type)) allowedKeys(value, typedOptions[type])
  if (type.startsWith('{')) allowedKeys(value, inlineKeys(type))
  if (type === 'RoomSendOptions' && own(value, 'redo')) {
    allowedKeys(value.redo, ['context', 'step', 'instance', 'source'])
  }
  if (type === 'MessageSendOptions' && own(value, 'from')) {
    allowedKeys(value.from, ['context', 'instance', 'source'])
  }
  if (type === 'RoomChange[]' || type === 'WorkshopPackChange[]' || type.startsWith('Array<{')) {
    if (!Array.isArray(value)) throw fail('INVALID_ARGS')
    const fields = type === 'RoomChange[]' ? ['key', 'value', 'remove', 'ifVersion', 'readers', 'writers']
      : type === 'WorkshopPackChange[]' ? ['workshopId', 'packId', 'enabled'] : inlineKeys(type)
    for (const item of value) allowedKeys(item, fields)
  }
}

function rejectDuplicateKeys(raw) {
  const containers = []
  // JSON.parse has already validated structure. Only a quoted token followed
  // by a colon is an object key. Decode it before comparing escaped names.
  for (const [token, key] of raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:|"(?:[^"\\]|\\.)*"|[{}\[\]]/gs)) {
    if (key) {
      const keys = containers.at(-1)
      const decoded = JSON.parse(key)
      if (keys.has(decoded)) throw fail('INVALID_ARGS')
      keys.add(decoded)
    } else if (token === '{' || token === '[') containers.push(new Set())
    else if (token === '}' || token === ']') containers.pop()
  }
}

function argumentsFor(name, desc, raw) {
  let params = JSON.parse(raw)
  rejectDuplicateKeys(raw)
  if (!object(params) || !portable(params)) throw fail('INVALID_ARGS')
  const alias = aliases.get(name)
  if (alias && own(params, alias[0])) {
    if (own(params, alias[1])) throw fail('INVALID_ARGS')
    const [from, to] = alias
    params[to] = params[from]
    delete params[from]
  }
  if (flatOptions.has(name) && !own(params, 'options') && Object.keys(params).length) params = { options: params }
  allowedKeys(params, desc.params.map(([name]) => name))
  const args = desc.params.map(([name, optional, type]) => {
    if (!own(params, name)) {
      if (!optional) throw fail('INVALID_ARGS')
      return undefined
    }
    const value = params[name]
    validateArgument(type, value)
    return value
  })
  while (args.length && args.at(-1) === undefined) args.pop()
  return args
}

function binding(sdk, desc) {
  const receiver = desc.path.slice(0, -1).reduce((at, key) => at?.[key], sdk)
  const member = desc.path.at(-1)
  if (receiver == null || !(member in Object(receiver))) return null
  if (desc.kind === 'read') return () => receiver[member]
  const method = receiver[member]
  return typeof method === 'function' ? method.bind(receiver) : null
}

function flags(sdk) {
  return typeof sdk.capabilities === 'function' ? sdk.capabilities() ?? {} : {}
}

function available(sdk, name, caps) {
  if (roomMethod(name) && !caps.rooms) return false
  if (name === 'room.ai.ask' && !caps.roomAsk) return false
  if (name === 'room.ai.run' && !caps.roomAi) return false
  if ((name.startsWith('context.') || name.startsWith('batch.')) && !caps.contexts) return false
  if (name === 'context.pickModel' && !caps.modelPicker) return false
  if (name.startsWith('channel.') && !caps.channels) return false
  return true
}

function capabilities(sdk, caps) {
  const supports = name => {
    try { return available(sdk, name, caps) && Boolean(binding(sdk, dispatch.get(name))) } catch { return false }
  }
  const copy = {}
  for (const key of ['contexts', 'channels', 'modelPicker', 'runningBubble', 'saveGuard', 'rooms', 'roomAi', 'roomAsk']) {
    if (key in caps) copy[key] = caps[key]
  }
  return {
    ...copy, bridgeVersion,
    batch: supports('batch.open') && supports('batch.close'),
    generation: supports('generation.get'),
    tools: Boolean(sdk.message?.capabilities?.()?.tools),
    roomAi: supports('room.ai.run'), roomAsk: supports('room.ai.ask'),
    methods: [...dispatch.keys()].filter(supports),
  }
}

function stateFor(sdk) {
  let state = sdkStates.get(sdk)
  if (!state) {
    state = { handlers: new Map(), conversation: 0, batches: new Set(), unmanaged: [], retired: new Map(), serial: 0, channelTail: null }
    sdkStates.set(sdk, state)
  }
  return state
}

function hook(sdk, state, name, receive) {
  let entry = state.handlers.get(name)
  if (!entry) {
    entry = { targets: new Set(), registering: true }
    state.handlers.set(name, entry)
  }
  entry.targets.add(receive)
  if (entry.registering && !entry.callback) {
    entry.callback = value => {
      if (name === 'conversation:switch') {
        state.conversation += 1
        // The SDK is now bound to a different conversation. Abandon local
        // control of old holds and let the server expire or settle them.
        for (const record of state.batches) if (record.batchId) state.retired.set(record.batchId, { conversation: record.conversation, epoch: record.epoch })
        state.batches.clear()
        state.unmanaged.length = 0
        state.channelTail = null
      }
      for (const target of [...entry.targets]) if (entry.targets.has(target)) target(name, value)
    }
    try {
      const off = name === 'history:change'
        ? sdk.history?.onChange?.(entry.callback)
        : sdk.on?.(name, entry.callback)
      entry.off = typeof off === 'function' ? off : null
    } catch (error) {
      state.handlers.delete(name)
      throw error
    } finally {
      entry.registering = false
    }
  }
  return () => {
    entry.targets.delete(receive)
    if (entry.targets.size === 0 && entry.off &&
        (name !== 'conversation:switch' || state.batches.size === 0)) {
      state.handlers.delete(name)
      entry.off()
    }
  }
}

function identityOf(info) {
  return info?.code != null && info.self != null ? json([info.code, info.self]) : null
}

function roomIdentity(sdk) {
  return flags(sdk).rooms ? identityOf(sdk.room?.info?.()) : null
}

function sdkError(error) {
  const source = error?.data
  const data = {}
  for (const key of ['retryAfter', 'retryAfterMs', 'status', 'reason', 'next']) {
    if (['string', 'number', 'boolean'].includes(typeof source?.[key])) data[key] = source[key]
  }
  return {
    ok: false, code: typeof error?.code === 'string' && error.code ? error.code : 'REQUEST_FAILED', json: 'null',
    ...(Object.keys(data).length ? { data } : {}),
  }
}

const sameScope = (left, right) => left.conversation === right.conversation && Object.is(left.epoch, right.epoch)
const findBatch = (state, scope, match) => [...state.batches].find(record => sameScope(record, scope) && match(record))

function closeBatch(sdk, state, record, owner, currentScope) {
  if (!state.batches.has(record) || record.owner !== owner || !sameScope(record, currentScope) || !record.batchId) {
    throw fail('ROUTE_CHANGED')
  }
  if (record.closing) return record.closing
  record.phase = 'closing'
  const run = beforeInvoke(promise => {
    record.closing = promise.then(result => {
      if (result?.batchId === record.batchId && result.status === 'closed' && result.settled === true) {
        state.retired.set(record.batchId, { conversation: record.conversation, epoch: record.epoch, result })
        state.batches.delete(record)
      }
      return result
    }, error => {
      if (error?.code === 'BATCH_CLOSED') {
        state.retired.set(record.batchId, { conversation: record.conversation, epoch: record.epoch })
        state.batches.delete(record)
      }
      throw error
    }).finally(() => { record.closing = null })
  })
  const tracked = record.closing
  run(() => sdk.batch.close(record.batchId))
  return tracked
}

function autoClose(sdk, state, record, owner, currentScope) {
  if (record.owner !== owner || !owner.released || record.phase !== 'usable' ||
      !state.batches.has(record) || !sameScope(record, currentScope)) return
  void closeBatch(sdk, state, record, owner, currentScope).catch(() => {})
}

function openBatch(sdk, state, scope, owner, args, operation) {
  const options = args[0]
  if (!object(options)) throw fail('INVALID_ARGS')
  const { idempotencyKey: key, maxCharge } = options
  if (key !== undefined && state.unmanaged.some(raw => sameScope(raw, scope) && raw.key === key)) throw fail('BUSY')
  const existing = key === undefined ? undefined : findBatch(state, scope, record => record.key === key)
  if (existing && existing.maxCharge !== maxCharge) throw fail('INVALID_ARGS')
  if (existing && existing.phase === 'closing') throw fail('BATCH_CLOSED')
  if (existing && existing.owner !== owner && !existing.owner.released) throw fail('BUSY')
  const record = existing ?? { ...scope, key, maxCharge, phase: 'opening' }
  record.owner = owner
  const serial = ++state.serial
  record.serial = serial
  state.batches.add(record)
  if (!record.opening && record.phase !== 'usable') {
    const run = beforeInvoke(promise => {
      record.opening = promise.then(result => {
        if (typeof result?.batchId !== 'string' || !result.batchId || result.maxCharge !== maxCharge) {
          throw fail('REQUEST_FAILED')
        }
        if (!state.batches.has(record)) state.retired.set(result.batchId, { conversation: record.conversation, epoch: record.epoch })
        if (state.retired.has(result.batchId)) throw fail('BATCH_CLOSED')
        record.batchId = result.batchId
        record.result = result
        record.phase = 'usable'
        return result
      }).catch(error => {
        if (!key || !['NETWORK', 'REQUEST_FAILED'].includes(error?.code)) state.batches.delete(record)
        throw error
      }).finally(() => { record.opening = null })
    })
    run(() => operation(...args))
  }
  const result = record.opening ?? Promise.resolve(record.result)
  // Only the current holder's continuation may clean up. The record stores
  // tokens and platform data, with no native notification callbacks.
  return result.then(value => {
    if (record.serial === serial) autoClose(sdk, state, record, owner, {
      epoch: owner.readEpoch(), conversation: state.conversation,
    })
    return value
  })
}

export function createPlatformBridge({ sdk, active = () => true, epoch = () => 0, notify }) {
  const state = stateFor(sdk)
  const pending = new Map()
  const subscriptions = new Set()
  const off = new Map()
  const queued = []
  const snapshots = new Map()
  let room = roomIdentity(sdk)
  let roomRevision = 0
  let current = { conversation: state.conversation, epoch: epoch() }
  const scope = () => ({ conversation: state.conversation, epoch: epoch() })
  let owner = { readEpoch: epoch, released: false }
  let disposed = false
  let paused = false
  let roomSeq = 0
  let replaying = false
  let liveRoomMessages = []
  let roomCatchupRequired = false
  const live = () => !disposed && active()

  function emit(message) {
    if (!live()) return
    try { notify(message) } catch { /* Native callbacks cannot interrupt SDK delivery. */ }
  }

  function valid(record) {
    return sameScope(record, current) && (!record.room || record.roomRevision === roomRevision || record.transition)
  }

  function done(record, fields) {
    if (pending.get(record.id) !== record) return
    pending.delete(record.id)
    const message = { op: 'done', id: record.id, ...fields }
    if (paused || replaying) queued.push({ record, message })
    else emit(message)
  }

  function reconcile(name) {
    const next = scope()
    const nextRoom = roomIdentity(sdk)
    if (!sameScope(current, next)) {
      for (const record of state.batches) {
        if (sameScope(record, current)) {
          if (record.batchId) state.retired.set(record.batchId, { conversation: record.conversation, epoch: record.epoch })
          state.batches.delete(record)
        }
      }
      owner.released = true
      owner = { readEpoch: epoch, released: false }
      current = next
      snapshots.clear()
      roomSeq = 0
      liveRoomMessages = []
      roomCatchupRequired = false
    }
    if (room !== nextRoom || name === 'room:end') {
      room = nextRoom
      roomRevision += 1
      for (const key of snapshots.keys()) if (roomEvent(key)) snapshots.delete(key)
      roomSeq = 0
      liveRoomMessages = []
      roomCatchupRequired = false
    }
    const invalid = []
    for (const record of pending.values()) {
      if (!valid(record)) {
        pending.delete(record.id)
        invalid.push(record)
      }
    }
    for (const record of invalid) {
      const message = { op: 'done', id: record.id, ...sdkError(fail('ROUTE_CHANGED')) }
      if (paused || replaying) queued.push({ record: null, message })
      else emit(message)
    }
  }

  function event(name, value) {
    if (!live()) return
    // The shell closes the stage before dispatch. An earlier listener may
    // already have mounted a new player on the same SDK during this event.
    if (name === 'stage:close' && sdk.stage?.visible?.()) return
    if (teardownEvents.has(name)) {
      const shouldNotify = subscriptions.has(name)
      clear()
      if (shouldNotify) {
        try { notify({ op: 'event', name, json: json(value) }) } catch { /* Native may already be gone. */ }
      }
      return
    }
    const oldScope = current
    const oldRoom = roomRevision
    reconcile(name)
    // A notification can synchronously switch route or remove the bridge.
    if (!live() || !sameScope(current, scope()) || !subscriptions.has(name)) return
    if (roomEvent(name) && !flags(sdk).rooms) return
    if (name === 'room:message' && Number.isSafeInteger(value?.seq)) {
      if (replaying) { liveRoomMessages.push(value); return }
      if (paused || roomCatchupRequired || value.seq <= roomSeq) return
      roomSeq = value.seq
    }
    if (name !== 'conversation:switch' && name !== 'room:change' && name !== 'room:end' &&
      (!sameScope(oldScope, current) || oldRoom !== roomRevision)) return
    const message = { op: 'event', name, json: json(value) }
    if (name === 'conversation:switch' || (!paused && !replaying)) emit(message)
    else if (['room:change', 'room:lead', 'history:change', 'state:change', 'generation:phase', 'generation:outcome', 'model:change', 'share:change'].includes(name)) {
      snapshots.set(name, message)
    }
  }

  function retain(name) {
    if (off.has(name)) return
    // sdk.on can replay synchronously, including into a native callback that
    // unsubscribes or clears the just-created bridge.
    off.set(name, () => {})
    try {
      const remove = hook(sdk, state, name, event)
      if (!off.has(name)) remove()
      else off.set(name, remove)
    } catch (error) {
      off.delete(name)
      throw error
    }
  }

  function subscribe(name) {
    if (!live() || !publicEvents.has(name) || (roomEvent(name) && !flags(sdk).rooms)) return false
    if (subscriptions.has(name)) return true
    subscriptions.add(name)
    try { retain(name) } catch {
      subscriptions.delete(name)
      return false
    }
    return true
  }

  function unsubscribe(name) {
    if (!subscriptions.delete(name)) return false
    snapshots.delete(name)
    if (!lifecycle.includes(name)) {
      const remove = off.get(name)
      off.delete(name)
      remove?.()
    }
    return true
  }

  function start(name, args, method, options, record) {
    if (name === 'batch.open' && options.managed) return openBatch(sdk, state, current, owner, args, method)
    if (name === 'batch.open' && typeof args[0]?.idempotencyKey === 'string') {
      const key = args[0].idempotencyKey
      if (findBatch(state, current, r => r.key === key)) throw fail('BUSY')
      // Record the raw intent before touching the SDK. A raw retry after a
      // network error may still find an existing batch under this key.
      if (!state.unmanaged.some(raw => sameScope(raw, current) && raw.key === key)) {
        state.unmanaged.push({ ...current, key })
      }
    }
    if (name === 'batch.close') {
      const batch = findBatch(state, current, r => r.batchId === args[0])
      if (batch) {
        // A synchronous remount may arrive before the old holder's cleanup.
        // closeBatch enters closing before invoking the SDK, blocking new spend.
        if (batch.owner.released && (batch.phase === 'usable' || batch.phase === 'closing')) {
          batch.owner = owner
          batch.serial = ++state.serial
        }
        return closeBatch(sdk, state, batch, owner, current)
      }
      if ([...state.batches].some(r => r.batchId === args[0])) throw fail('ROUTE_CHANGED')
      const retired = state.retired.get(args[0])
      if (retired) {
        if (!sameScope(retired, current)) throw fail('ROUTE_CHANGED')
        if (retired.result) return retired.result
        throw fail('BATCH_CLOSED')
      }
    }
    if (name === 'context.run' || name === 'message.send') {
      const batchId = args.at(-1)?.batch
      const batch = batchId && [...state.batches].find(r => r.batchId === batchId)
      const retired = state.retired.get(batchId)
      if ((retired && !sameScope(retired, current)) || (batch && !sameScope(batch, current))) throw fail('ROUTE_CHANGED')
      if (retired || batch && (batch.owner !== owner || batch.phase !== 'usable')) throw fail('BATCH_CLOSED')
    }
    if (name === 'channel.append') {
      const send = () => {
        if (!live() || pending.get(record.id) !== record || !sameScope(record, scope())) throw fail('ROUTE_CHANGED')
        return method(...args)
      }
      const next = state.channelTail ? state.channelTail.then(send, send) : invoke(send)
      const tail = next.catch(() => {}).finally(() => { if (state.channelTail === tail) state.channelTail = null })
      state.channelTail = tail
      return next
    }
    return method(...args)
  }

  function call(id, name, raw = '{}', stream = false, options = {}) {
    if (!live() || paused || replaying || pending.has(id) || queued.some(x => x.message.id === id) ||
        !((typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id))) return false
    reconcile()
    if (!live() || pending.has(id)) return false
    const desc = dispatch.get(name)
    const record = { ...current, id, room: roomMethod(name), transition: transitions.has(name), roomRevision }
    pending.set(id, record)
    try {
      const caps = flags(sdk)
      if (!desc || !available(sdk, name, caps)) throw fail('NOT_SUPPORTED')
      if (typeof raw !== 'string' || typeof stream !== 'boolean' ||
          (options.managed !== undefined && (typeof options.managed !== 'boolean' || (options.managed && name !== 'batch.open')))) throw fail('INVALID_ARGS')
      const args = argumentsFor(name, desc, raw)
      const method = name === 'capabilities' ? () => capabilities(sdk, caps) : binding(sdk, desc)
      if (!method) throw fail('NOT_SUPPORTED')
      if (desc.cancel) {
        if (args[2] === null) throw fail('INVALID_ARGS')
        record.controller = new AbortController()
        args[2] = { ...args[2], signal: record.controller.signal }
        if (desc.delta && stream) args[2].onDelta = (piece, text) => {
          if (!live() || pending.get(id) !== record || !sameScope(record, scope()) || record.controller.signal.aborted) return
          const packet = { op: 'delta', id, piece, text }
          if (paused || replaying) record.delta = { ...packet, piece: text }
          else emit(packet)
        }
      }
      // Do not defer invocation: the SDK must see the original gesture.
      const result = start(name, args, method, options, record)
      Promise.resolve(result).then(value => {
        if (!live()) return
        reconcile()
        if (pending.get(id) !== record) return
        if (record.transition && record.roomRevision !== roomRevision) {
          const target = identityOf(value)
          const leaving = name === 'room.leave' || name === 'room.end'
          if ((leaving && room !== null) || (!leaving && (!target || target !== room))) {
            done(record, sdkError(fail('ROUTE_CHANGED')))
            return
          }
        }
        done(record, { ok: true, code: '', json: json(value) })
      }).catch(error => {
        if (!live()) return
        reconcile()
        done(record, sdkError(error))
      })
    } catch (error) {
      done(record, sdkError(error instanceof SyntaxError || error instanceof RangeError ? fail('INVALID_ARGS') : error))
    }
    return true
  }

  function cancel(id) {
    if (!live()) return false
    reconcile()
    const record = pending.get(id)
    if (!record?.controller || record.controller.signal.aborted) return false
    record.delta = null
    record.controller.abort()
    return true
  }

  function clear() {
    if (disposed) return
    disposed = true
    pending.clear()
    queued.length = 0
    snapshots.clear()
    subscriptions.clear()
    owner.released = true
    const released = owner
    // The SDK emits stage:close immediately before conversation:switch.
    // Check in a microtask so both the SDK route and a synchronous remount
    // have had a chance to update the holder before any cleanup is sent.
    queueMicrotask(() => {
      for (const record of state.batches) autoClose(sdk, state, record, released, scope())
    })
    const detach = [...off.values()]
    off.clear()
    for (const stop of detach) stop()
  }

  function pause() { if (live()) paused = true }

  async function resume() {
    if (!live() || (!paused && !roomCatchupRequired) || replaying) return
    reconcile()
    paused = false
    const serial = roomRevision
    const resumed = current
    replaying = Boolean(room && subscriptions.has('room:message') && sdk.room?.messages)
    if (replaying) {
      let caughtUp = false
      try {
        let more
        do {
          const page = await sdk.room.messages({ after: roomSeq })
          if (!live() || paused || serial !== roomRevision || !sameScope(resumed, scope())) break
          const after = roomSeq
          for (const item of page?.items ?? []) {
            if (!live() || paused || serial !== roomRevision || !sameScope(resumed, scope())) break
            if (!Number.isSafeInteger(item?.seq) || item.seq <= roomSeq) continue
            roomSeq = item.seq
            emit({ op: 'event', name: 'room:message', json: json(item) })
          }
          more = page?.more && roomSeq > after
        } while (more && subscriptions.has('room:message'))
        caughtUp = !paused && serial === roomRevision && sameScope(resumed, scope())
      } catch { /* Keep the cursor for the next resume. */ }
      finally { replaying = false }
      const additions = liveRoomMessages
      liveRoomMessages = []
      if (serial === roomRevision && sameScope(resumed, scope())) roomCatchupRequired = !caughtUp
      for (const item of (caughtUp ? additions : []).sort((a, b) => a.seq - b.seq)) {
        if (!live() || paused || serial !== roomRevision || !sameScope(resumed, scope())) break
        if (item.seq <= roomSeq || !subscriptions.has('room:message')) continue
        roomSeq = item.seq
        emit({ op: 'event', name: 'room:message', json: json(item) })
      }
    }
    if (!live() || paused) return
    reconcile()
    for (const [name, message] of [...snapshots]) {
      if (!live() || paused) return
      if (snapshots.get(name) !== message) continue
      snapshots.delete(name)
      if (subscriptions.has(name)) emit(message)
    }
    while (queued.length && live() && !paused) {
      reconcile()
      if (!live() || paused || !queued.length) return
      const { record, message } = queued.shift()
      if (!record || valid(record)) emit(message)
      else emit({ op: 'done', id: record.id, ...sdkError(fail('ROUTE_CHANGED')) })
    }
    for (const record of [...pending.values()]) {
      if (!live() || paused) return
      reconcile()
      if (pending.get(record.id) !== record) continue
      const delta = record.delta
      record.delta = null
      if (delta && valid(record)) emit(delta)
    }
  }

  for (const name of lifecycle) {
    if (!roomEvent(name) || flags(sdk).rooms) retain(name)
  }
  return { bridgeVersion, call, cancel, listen: names => Array.isArray(names) && names.map(subscribe).every(Boolean), subscribe, unsubscribe, pause, resume, clear }
}
