// Pure simulation steps. All time comes from the caller, including model deadlines.
const validTick = value => Number.isSafeInteger(value) && value >= 0
const nonempty = id => typeof id === 'string' && id.trim() !== ''

function unique(items) {
  const found = new Map()
  for (const item of items) {
    if (!nonempty(item?.id)) throw new TypeError('expected a nonempty string id')
    if (found.has(item.id)) throw new TypeError('duplicate id')
    found.set(item.id, item)
  }
  return found
}

// Counter-based draws. No shared cursor, so disabling one feature cannot shift another.
function draw({seed = '', tick = 0, actor = ''}, lane) {
  if (typeof seed !== 'string' || !validTick(tick) || typeof actor !== 'string') {
    throw new TypeError('expected string seed, string actor and a nonnegative integer tick')
  }
  let h = 2166136261
  for (const part of [seed, actor, String(tick), lane]) {
    h = Math.imul(h ^ part.length, 16777619)
    for (let i = 0; i < part.length; i++) h = Math.imul(h ^ part.charCodeAt(i), 16777619)
  }
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function rejection(action, order) {
  if (action.legal !== true) return 'illegal'
  if (order?.allow !== undefined &&
      (!Array.isArray(order.allow) || !order.allow.includes(action.id))) return 'excluded'
  if (!Number.isFinite(action.score)) return 'invalid'
  return null
}

function preference(order, id) {
  return Object.hasOwn(order?.prefer ?? {}, id) ? order.prefer[id] : 0
}

function estimateValid(estimate, tick) {
  return validTick(tick) && validTick(estimate?.expiresAt) && tick < estimate.expiresAt &&
    Number.isFinite(estimate.score)
}

function heldRejection(action, order, tick) {
  const reason = rejection(action, order)
  if (reason) return reason
  const bonus = preference(order, action.id)
  const score = estimateValid(action.estimate, tick) ? action.estimate.score : action.score
  return Number.isFinite(bonus) && Number.isFinite(score + bonus) ? null : 'invalid'
}

function evaluate(action, options) {
  const {scoreFn, observation, tick} = options
  const estimate = action.estimate
  if (scoreFn) {
    try {
      const score = scoreFn(action, observation)
      if (Number.isFinite(score)) return {score, source:'function'}
      // An accidental async scorer cannot participate in this simulation step.
      if (score instanceof Promise) score.catch(() => {})
    } catch { /* Keep the author's baseline. */ }
    return {score:action.score, source:'fallback'}
  }
  if (estimateValid(estimate,tick)) return {score:estimate.score, source:'estimate'}
  return {score:action.score, source:estimate ? 'fallback' : 'base'}
}

export function pick(actions, options = {}) {
  const {current, order, margin = 0, tie = 'first', mistake = {}, debug} = options
  const {chance = 0, top = 2, gap = 0} = mistake
  if (![margin, chance, gap].every(n => Number.isFinite(n) && n >= 0) ||
      chance > 1 || !Number.isSafeInteger(top) || top < 2 ||
      !['seeded','first'].includes(tie)) throw new RangeError('invalid decision settings')
  const trace = debug ? [] : null
  const ranked = []
  for (const action of unique(actions).values()) {
    const id = action.id
    const reason = rejection(action, order)
    if (reason) {
      trace?.push({id, reason})
      continue
    }
    const {score, source} = evaluate(action, options)
    const bonus = preference(order,id)
    const total = Number.isFinite(bonus) ? score + bonus : NaN
    if (!Number.isFinite(total)) {
      trace?.push({id, reason:'invalid'})
      continue
    }
    const row = {id, base:action.score, source, score, bonus, total, reason:'lower'}
    ranked.push(row)
    trace?.push(row)
  }
  ranked.sort((a,b) => b.total - a.total)
  let winner = ranked[0]
  let reason = winner ? 'best' : 'none'
  const incumbent = ranked.find(row => row.id === current)
  if (incumbent && winner.total - incumbent.total <= margin) {
    winner = incumbent
    reason = 'retain'
  } else if (winner) {
    const ties = ranked.filter(row => row.total === winner.total)
    if (ties.length > 1) {
      reason = tie
      if (tie === 'seeded') winner = ties[Math.floor(draw(options,'tie') * ties.length)]
    }
    if (chance > 0 && draw(options,'chance') < chance) {
      const near = ranked.slice(0,top).filter(row => row !== winner &&
        winner.total - row.total <= gap &&
        (!incumbent || row.total - incumbent.total > margin))
      if (near.length) {
        winner = near[Math.floor(draw(options,'alternative') * near.length)]
        reason = 'mistake'
      }
    }
  }
  if (winner) winner.reason = 'selected'
  const result = {id:winner?.id ?? null, reason}
  return trace ? {...result, trace} : result
}

// Preserve FIFO order across roster permutations. A served actor goes to the tail.
// After a priority slot reserve one due slot, even across calls with batchSize=1.
export function step(state, {tick, actors}, options = {}) {
  if (!validTick(tick) || (state && (state.version !== 1 || tick <= state.tick))) {
    throw new RangeError('expected a v1 snapshot and increasing integer tick')
  }
  const {interval = 1, batchSize = Math.max(1,actors.length), seed = state?.seed ?? ''} = options
  if (typeof seed !== 'string' || !validTick(interval) || !interval ||
      !validTick(batchSize) || !batchSize) throw new RangeError('invalid scheduling settings')
  const roster = unique(actors)
  const rows = new Map()
  for (const row of state?.queue ?? []) if (roster.has(row.id)) rows.set(row.id,{...row})
  const wakes = new Set(state?.wakes.filter(id => roster.has(id)))
  const candidates = new Map()
  for (const actor of actors) {
    const {id} = actor
    if (!rows.has(id)) rows.set(id,{id, last:null, current:null})
    if (actor.wake === true) wakes.add(id)
    candidates.set(id,unique(actor.actions))
  }
  const due = [...rows.values()].filter(row => row.last === null || tick - row.last >= interval)
  const slots = new Map()
  let reserve = state?.reserve ?? false
  let cursor = 0
  while (slots.size < batchSize) {
    while (cursor < due.length && slots.has(due[cursor].id)) cursor++
    const urgent = wakes.size > 0 && (!reserve || cursor === due.length)
    if (!urgent && cursor === due.length) break
    const id = urgent ? wakes.values().next().value : due[cursor++].id
    slots.set(id,urgent ? 'wake' : 'due')
    wakes.delete(id)
    reserve = urgent
  }
  const choices = []
  for (const [id,actor] of roster) {
    const row = rows.get(id)
    const action = candidates.get(id).get(row.current)
    if (slots.has(id)) {
      const result = pick(actor.actions,{...options, tick, seed, actor:id, current:row.current,
        order:actor.order, observation:actor.observation})
      row.current = result.id
      row.last = tick
      choices.push({actor:id, evaluated:true, slot:slots.get(id), ...result})
    } else {
      const invalid = action ? heldRejection(action, actor.order, tick) : 'missing'
      const reason = row.current === null ? 'waiting' : invalid ?? 'held'
      if (invalid) row.current = null
      choices.push({actor:id,evaluated:false,id:row.current,reason})
    }
  }
  const queue = [...rows.values()].filter(row => !slots.has(row.id))
  for (const id of slots.keys()) queue.push(rows.get(id))
  return {state:{version:1, seed, tick, queue, wakes:[...wakes], reserve}, choices}
}

// Call at the point of application. The game owns the request, clock and receipt.
export function resolvePlan(previous, request, reply, now) {
  const allowed = id => nonempty(id) && Array.isArray(now.options) && now.options.includes(id)
  const text = typeof reply?.text === 'string' ? reply.text.trim() : ''
  if (validTick(now.tick) && validTick(request?.expiresAt) && now.tick < request.expiresAt &&
      (validTick(now.epoch) || nonempty(now.epoch)) && request.epoch === now.epoch &&
      validTick(now.round) && request.round === now.round &&
      reply?.status === 'complete' && reply.settled === true &&
      Array.isArray(request.options) && request.options.includes(text) && allowed(text)) {
    return {id:text, reason:'accepted'}
  }
  if (allowed(previous)) return {id:previous, reason:'previous'}
  if (allowed(now.fallback)) return {id:now.fallback, reason:'fallback'}
  return {id:null, reason:'none'}
}
