const tool = 'move';
const planSteps = [{ step: 'resolve' }];
const quote = { expectedCharge: 2, maxCharge: 3, expiresAt: '2099-12-31T12:00:00Z' };
const model = (by = 2) => ({
  status: 'complete', text: 'ok', charged: 2, settled: true,
  toolCall: { valid: true, name: tool, args: { by } },
});
const noArgs = { type: 'object', maxProperties: 0 };

function definition(overrides = {}) {
  return {
    id: 'fixture-game',
    saveVersion: 1,
    initial: (seed) => ({ seed, value: 0 }),
    commands: {
      move: {
        description: 'Move by a number',
        schema: { type: 'object', required: ['by'], additionalProperties: false, properties: { by: { type: 'integer' } } },
        validate: (_, { by }) => by === 0 ? 'Zero move' : null,
        apply(state, { by }) {
          state.value += by;
          return [{ type: 'moved' }];
        },
      },
      roll: {
        description: 'Roll',
        schema: noArgs,
        apply(state, _, { rng }) {
          state.value += rng.int(100);
          return [];
        },
      },
      broken: {
        description: 'Reject after changing the draft',
        schema: noArgs,
        apply(state, _, { rng }) {
          state.value += rng.int(100);
          throw new Error('reject');
        },
      },
    },
    project: (state) => ({ before: state.value }),
    steps: {
      resolve: { version: 1, channel: 'context', context: 'turn', tool, purpose: 'resolve',
        fallback: () => ({ name: tool, args: { by: 1 } }) },
      main: { version: 1, channel: 'main', tool, purpose: 'resolve', text: () => 'Recorded move',
        fallback: () => ({ name: tool, args: { by: 100 } }) },
    },
    ...overrides,
  };
}

function fixture({ stored = new Map(), transcript = { id: 'opaque', messages: [], contexts: [], revision: '1' } } = {}) {
  const writes = [];
  const calls = [];
  let listeners = new Map();
  const sdk = {
    capabilities: () => ({ contexts: true }),
    message: { capabilities: () => ({ tools: true }), async send(...args) { calls.push(['send', ...args]); } },
    generation: { get: () => ({ phase: 'idle' }) },
    history: {
      capabilities: () => ({ available: true }),
      async list() { return { conversationKey: 'history-' + transcript.id, revision: transcript.revision,
        complete: true, cursor: null, items: structuredClone(transcript.messages) }; },
    },
    archive: { async list() { return { items: [{ id: transcript.id, isCurrent: true }] }; } },
    save: {
      get: (key) => structuredClone(stored.get(key)),
      keys: () => [...stored.keys()],
      async set(key, value) { writes.push(key); stored.set(key, structuredClone(value)); },
      async remove(key) { stored.delete(key); },
    },
    batch: {
      async open(opts) { calls.push(['open', opts]); return { batchId: 'batch', ...quote, maxCharge: opts.maxCharge }; },
      async close(id) { calls.push(['close', id]); return { charged: 0, settled: true }; },
    },
    context: {
      async quoteMany(items) { calls.push(['plan', items]); return items.map(() => ({ ok: true, quote })); },
      async quote(id, vars, opts) { calls.push(['quote', id, vars, opts]); return quote; },
      async run(id, vars, opts) { calls.push(['run', id, vars, opts]); return model(); },
      async instances() { return [{ context: 'turn', instance: '', source: 'card' }]; },
      async list() { return { entries: structuredClone(transcript.contexts), nextAfterSeq: 0 }; },
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(listener);
    },
  };
  return { sdk, calls, stored, writes, transcript,
    admit(vars) {
      const seq = (transcript.contexts.at(-1)?.seq ?? 0) + 1;
      const callId = `context-${seq}`;
      transcript.contexts.push({ role: 'user', seq, callId, vars: structuredClone(vars) });
      return callId;
    },
    emit(event, payload) { for (const listener of listeners.get(event) ?? []) listener(payload); } };
}

function nextGameEvent(game, type) {
  return new Promise(resolve => {
    const stop = game.on(type, event => { stop(); resolve(event); });
  });
}

function completeMainReply(f, id, toolCall = model().toolCall, content = 'Recorded move') {
  f.transcript.revision = '2';
  f.transcript.messages.push(
    { id: `user-${id}`, role: 'user', complete: true, replyTo: null, content },
    { id, role: 'ai', complete: true, replyTo: `user-${id}`, toolCall },
  );
  f.emit('message:done', { id: `shell-${id}`, serverId: id, role: 'ai', toolCall });
}

export { completeMainReply, definition, fixture, model, nextGameEvent, noArgs, planSteps, quote, tool };
