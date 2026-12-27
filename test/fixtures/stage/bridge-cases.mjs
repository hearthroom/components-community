// Used against the same factory exported by each engine's built module.
import assert from 'node:assert/strict';

export const batchOpen = Object.freeze({ batchId: 'batch-demo', maxCharge: 30, expiresAt: '2030-01-01T00:00:00Z' });
export const batchClosed = Object.freeze({ batchId: batchOpen.batchId, status: 'closed', charged: 5, settled: true });
const answer = { callId: 'reply-demo', status: 'complete', text: '燈塔', charged: 2, settled: true };
const roomAnswer = { status: 'complete', text: '燈塔', reused: false, sameInput: true, needsRetry: false };
const step = { step: 'first', instance: 'pier', source: 'example' };
const own = (value, key) => Object.hasOwn(value, key);
const turn = () => new Promise(resolve => setImmediate(resolve));
const json = value => JSON.stringify(value);
const pending = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const sdkError = (code, data) => Object.assign(new Error('SDK refused the request'), { code, data });
const invalid = () => { throw sdkError('INVALID_ARGS'); };

function harness(factory, configure = () => {}) {
  let epoch = 'conversation-one';
  let info = { code: 'ABCDEFGH23', self: 'member-a', host: 'member-a' };
  const handlers = new Map(), events = [], registrations = [];
  const emit = (name, value) => { for (const f of handlers.get(name) ?? []) f(value); };
  const sdk = {
    capabilities: () => Object.defineProperty({ rooms: true, contexts: true, roomAi: true, modelPicker: true, channels: true }, 'roomAsk', { value: true }),
    on(name, handler) {
      registrations.push(name);
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(handler);
      // Mirrors the public SDK's void return.
    },
    history: {
      onChange(handler) {
        const name = 'history:change';
        const set = handlers.get(name) ?? new Set();
        handlers.set(name, set);
        set.add(handler);
        return () => set.delete(handler);
      },
    },
    room: { info: () => info, ai: {}, data: {} },
    context: {},
    batch: {},
    version: 'fixture-sdk',
  };
  configure(sdk);
  const client = (receive = () => {}) => factory({
    sdk, active: () => true, epoch: () => epoch,
    notify: envelope => { events.push(envelope); receive(envelope); },
  });
  return { sdk, events, registrations, handlers, emit, client,
    switchRoute() { epoch = 'conversation-two'; emit('conversation:switch', { conversationId: epoch }); },
    replaceMember() { info = { ...info, self: 'member-b' }; emit('room:change', { info, members: [], connection: 'online' }); },
  };
}
const replies = (h, id) => h.events.filter(e => e.op === 'done' && e.id === id);
function done(h, id) {
  const list = replies(h, id);
  assert.equal(list.length, 1, `Expected one completion for ${id}`);
  return list[0];
}
function ok(h, id, value) {
  const e = done(h, id);
  assert.equal(e.ok, true);
  assert.equal(e.code, '');
  assert.equal(typeof e.json, 'string');
  assert.deepEqual(JSON.parse(e.json), value);
}
function failure(h, id, code) {
  const e = done(h, id);
  assert.equal(e.ok, false);
  assert.equal(e.code, code);
  assert.equal(e.json, 'null');
  return e;
}
function audience(value) {
  if (value !== undefined && value !== 'lead' && value !== 'everyone' && (!Array.isArray(value) || value.some(x => typeof x !== 'string' || !x))) invalid();
}

const cases = [
  ['calls the SDK in the original gesture and serializes null and void', async factory => {
    let withinGesture = false;
    const h = harness(factory, sdk => {
      sdk.context.pickModel = function(id, options) {
        assert.equal(this, sdk.context);
        assert.equal(withinGesture, true);
        assert.equal(id, 'guide');
        assert.equal(options, undefined);
        return Promise.resolve(null);
      };
      sdk.input = { blur: () => undefined };
    });
    const b = h.client();
    assert.equal(b.bridgeVersion, 1);
    withinGesture = true;
    assert.equal(b.call(7, 'context.pickModel', json({ id: 'guide' })), true);
    withinGesture = false;
    b.call('read', 'version', '{}');
    b.call('void', 'input.blur', '{}');
    await turn();
    ok(h, 7, null);
    ok(h, 'read', 'fixture-sdk');
    ok(h, 'void', null);
    b.clear();
  }],
  ['rejects excluded methods, unsafe paths, unknown parameters and callback injection', async factory => {
    let calls = 0;
    const h = harness(factory, sdk => {
      sdk.context.setModel = sdk.context.run = () => { calls++; };
      sdk.main = { onCompose: () => { calls++; } };
    });
    const b = h.client();
    for (const method of ['main.onCompose', 'context.setModel', 'context.constructor', 'context.run.call']) {
      b.call(method, method, '{}');
    }
    b.call('unknown', 'context.run', json({ id: 'guide', vars: {}, budget: 10 }));
    for (const name of ['signal', 'onDelta']) {
      b.call(name, 'context.run', json({ id: 'guide', vars: {}, options: { [name]: {} } }));
    }
    await turn();
    for (const id of ['main.onCompose', 'context.setModel', 'context.constructor', 'context.run.call']) failure(h, id, 'NOT_SUPPORTED');
    for (const id of ['unknown', 'signal', 'onDelta']) failure(h, id, 'INVALID_ARGS');
    assert.equal(calls, 0);
    b.clear();
  }],
  ['rooms=false never evaluates room getters and roomAsk is read even when non-enumerable', async factory => {
    const off = harness(factory, sdk => {
      sdk.capabilities = () => ({ rooms: false });
      Object.defineProperty(sdk, 'room', { get() { assert.fail('read the room object with rooms disabled'); } });
    });
    const b = off.client();
    b.call(1, 'room.info', '{}');
    await turn();
    failure(off, 1, 'NOT_SUPPORTED');
    b.clear();
    const on = harness(factory, sdk => { sdk.room.ai.ask = () => roomAnswer; });
    const client = on.client();
    client.call(1, 'capabilities', '{}');
    await turn();
    const flags = JSON.parse(done(on, 1).json);
    assert.equal(flags.rooms, true);
    assert.equal(flags.roomAsk, true);
    client.clear();
  }],
  ['reports SDK failures once, with public fields and their original units', async factory => {
    const h = harness(factory, sdk => {
      sdk.context.pickModel = () => Promise.reject(sdkError('RATE_LIMITED',
        { reason: 'busy', retryAfterMs: 240, debug: 'discard me' }));
    });
    const b = h.client();
    b.call(1, 'context.pickModel', json({ id: 'guide' }));
    await turn();
    const e = failure(h, 1, 'RATE_LIMITED');
    assert.deepEqual(e.data, { reason: 'busy', retryAfterMs: 240 });
    assert.equal(own(e, 'stack'), false);
    b.clear();
  }],
  ['preserves omission, null, empty and invalid audiences in the SDK call', async factory => {
    const received = [];
    const h = harness(factory, sdk => {
      const check = (value, key) => {
        received.push({ value: value[key], present: own(value, key) });
        audience(value[key]);
      };
      sdk.room.send = options => { check(options, 'to'); return { seq: 7 }; };
      sdk.room.forward = (seq, to) => { assert.equal(seq, 4); check({ to }, 'to'); return { seq: 7 }; };
      sdk.room.ai.run = (_context, _vars, options) => {
        received.push({ value: options.to, present: own(options, 'to') });
        audience(options.to ?? undefined);
        return roomAnswer;
      };
      sdk.room.data.set = (_key, _value, options) => {
        assert.equal(options.ifVersion, null);
        check(options, 'readers'); check(options, 'writers');
        return { version: '1' };
      };
      sdk.room.data.write = changes => {
        assert.equal(changes[0].ifVersion, null);
        assert.equal(changes[1].ifVersion, '1');
        for (const c of changes) { check(c, 'readers'); check(c, 'writers'); }
        return { versions: { a: '1', b: '2' } };
      };
      sdk.room.ai.ask = () => assert.fail('personal questions cannot accept to');
    });
    const b = h.client();
    const variants = [undefined, [], null, [''], ['member-b']];
    let id = 0;
    const expected = (value, present = value !== undefined) => ({ value, present });
    for (const value of variants) {
      const cases = [
        ['room.send', { options: { text: 'hello', to: value } }, [expected(value)], { seq: 7 }],
        ['room.forward', { seq: 4, to: value }, value === undefined ? [] : [expected(value)], { seq: 7 }],
        ['room.ai.run', { context: 'guide', vars: {}, options: { ...step, to: value } }, [expected(value)], roomAnswer],
        ['room.data.set', { key: 'a', value: 0, options: { ifVersion: null, readers: value, writers: [] } },
          [expected(value), ...([null, variants[3]].includes(value) ? [] : [expected([])])], { version: '1' }],
        ['room.data.set', { key: 'a', value: 0, options: { ifVersion: null, readers: [], writers: value } },
          [expected([]), expected(value)], { version: '1' }],
      ];
      for (const [method, params, expectedReads, result] of cases) {
        received.length = 0;
        b.call(++id, method, json(params));
        await turn();
        assert.deepEqual(received, expectedReads, method);
        if (value === variants[3] || (value === null && method !== 'room.ai.run') || (value === undefined && method === 'room.forward')) {
          failure(h, id, 'INVALID_ARGS');
        } else ok(h, id, result);
      }
    }
    for (const field of ['readers', 'writers']) {
      for (const value of variants) {
        received.length = 0;
        b.call(++id, 'room.data.write', json({ changes: [
          { key: 'a', value: false, ifVersion: null, [field]: value },
          { key: 'b', value: 0, ifVersion: '1' },
        ] }));
        await turn();
        const invalidAudience = value === null || value === variants[3];
        const reads = field === 'readers' ? [expected(value), expected(undefined)] : [expected(undefined), expected(value)];
        const expectedReads = invalidAudience
          ? reads.slice(0, field === 'readers' ? 1 : 2)
          : [...reads, expected(undefined), expected(undefined)];
        assert.deepEqual(received, expectedReads, field);
        if (invalidAudience) failure(h, id, 'INVALID_ARGS');
        else ok(h, id, { versions: { a: '1', b: '2' } });
      }
    }
    received.length = 0;
    b.call(++id, 'room.data.write', json({ changes: [
      { key: 'a', value: false, ifVersion: null, readers: [], writers: ['member-b'] },
      { key: 'b', value: 0, ifVersion: '1', readers: ['member-a'] },
    ] }));
    b.call(++id, 'room.ai.ask', json({ context: 'guide', vars: {}, options: { ...step, to: [] } }));
    await turn();
    assert.deepEqual(received, [expected([]), expected(['member-b']), expected(['member-a']), expected(undefined)]);
    ok(h, id - 1, { versions: { a: '1', b: '2' } });
    failure(h, id, 'INVALID_ARGS');
    b.clear();
  }],
  ['subscribes once across mounts and releases history handlers', async factory => {
    const h = harness(factory);
    for (let i = 0; i < 10; i++) {
      const b = h.client();
      b.subscribe('room:data');
      b.subscribe('history:change');
      h.emit('room:data', { key: 'clue' });
      h.emit('history:change', { kind: 'append' });
      b.clear();
      assert.equal(h.handlers.get('history:change').size, 0);
      const count = h.events.length;
      h.emit('room:data', { key: 'clue' });
      assert.equal(h.events.length, count);
    }
    assert.equal(h.registrations.filter(x => x === 'room:data').length, 1);
    assert.equal(h.events.filter(e => e.op === 'event' && e.name === 'room:data' && e.json === '{"key":"clue"}').length, 10);
    assert.equal(h.events.filter(e => e.op === 'event' && e.name === 'history:change').length, 10);
  }],
  ['marks changed routes without clearing new calls issued from a completion', async factory => {
    const old = pending();
    const h = harness(factory, sdk => {
      sdk.context.models = id => id === 'old' ? old.promise : Promise.resolve({ models: [] });
    });
    const b = h.client(e => {
      if (e.op === 'done' && e.id === 'old') b.call('new', 'context.models', json({ id: 'new' }));
    });
    b.call('old', 'context.models', json({ id: 'old' }));
    h.switchRoute();
    old.resolve({ models: [{ name: 'late' }] });
    await turn();
    failure(h, 'old', 'ROUTE_CHANGED');
    ok(h, 'new', { models: [] });
    b.clear();
  }],
  ['routes room completions by member and never aborts on scope loss', async factory => {
    const work = pending();
    let signal;
    const h = harness(factory, sdk => {
      sdk.room.ai.run = (_id, _vars, options) => { signal = options.signal; return work.promise; };
    });
    const b = h.client();
    b.call('old', 'room.ai.run', json({ context: 'guide', vars: {}, options: step }));
    h.replaceMember();
    work.resolve(roomAnswer);
    await turn();
    failure(h, 'old', 'ROUTE_CHANGED');
    assert.equal(signal.aborted, false);
    assert.equal(b.cancel('old'), false);
    b.clear();
  }],
  ['cancels only supported requests and waits for terminal status', async factory => {
    const nonCancellable = pending();
    const calls = [];
    const h = harness(factory, sdk => {
      for (const [path, key] of [[sdk.context, 'run'], [sdk.room.ai, 'run'], [sdk.room.ai, 'ask']]) {
        path[key] = (_context, vars, options) => {
          const def = pending();
          calls.push({ vars, options, def });
          return def.promise;
        };
      }
      sdk.context.models = () => nonCancellable.promise;
    });
    const b = h.client();
    const methods = ['context.run', 'room.ai.run', 'room.ai.ask'];
    for (const [i, method] of methods.entries()) {
      const options = i ? step : { instance: 'pier' };
      b.call(i, method, json({ [i ? 'context' : 'id']: 'guide', vars: {}, options }), true);
      const { def, options: sdkOptions } = calls[i];
      if (i === 0) sdkOptions.onDelta('燈', '燈');
      else assert.equal(own(sdkOptions, 'onDelta'), false);
      assert.equal(b.cancel(i), true);
      assert.equal(sdkOptions.signal.aborted, true);
      assert.equal(b.cancel(i), false);
      assert.equal(replies(h, i).length, 0);
      sdkOptions.onDelta?.('塔', '燈塔');
      const result = { ...(i ? roomAnswer : answer), status: 'stopped' };
      def.resolve(result);
      await turn();
      ok(h, i, result);
      assert.equal(b.cancel(i), false);
    }
    assert.deepEqual(h.events.filter(e => e.op === 'delta'), [{ op: 'delta', id: 0, piece: '燈', text: '燈' }]);
    b.call('models', 'context.models', json({ id: 'guide' }));
    assert.equal(b.cancel('models'), false);
    nonCancellable.resolve({ models: [] });
    await turn();
    ok(h, 'models', { models: [] });
    b.call('quiet', 'context.run', json({ id: 'guide', vars: {} }), false);
    const quiet = calls.at(-1);
    assert.equal(own(quiet.options, 'onDelta'), false);
    assert.equal(b.cancel('quiet'), true);
    quiet.def.resolve({ ...answer, status: 'stopped' });
    await turn();
    ok(h, 'quiet', { ...answer, status: 'stopped' });
    b.clear();
  }],
  ['stops before and after platform acceptance for all signal methods and never on unmount', async factory => {
    for (const method of ['context.run', 'room.ai.run', 'room.ai.ask']) {
      for (const timing of ['before', 'after', 'unmount']) {
        const work = pending();
        let accepted = false, signal;
        const stops = [];
        const isRoom = method.startsWith('room.');
        const h = harness(factory, sdk => {
          const target = isRoom ? sdk.room.ai : sdk.context;
          target[method.split('.').at(-1)] = (_id, _vars, options) => {
            signal = options.signal;
            signal.addEventListener('abort', () => stops.push(accepted ? 'accepted' : 'pending'), { once: true });
            return work.promise;
          };
        });
        const b = h.client();
        b.call(1, method, json({ [isRoom ? 'context' : 'id']: 'guide', vars: {}, options: isRoom ? step : {} }));
        assert.ok(signal, method);
        if (timing === 'after') accepted = true;
        if (timing === 'unmount') b.clear();
        else assert.equal(b.cancel(1), true);
        assert.deepEqual(stops, timing === 'unmount' ? [] : [timing === 'after' ? 'accepted' : 'pending']);
        accepted = true;
        const result = { ...(isRoom ? roomAnswer : answer), status: signal.aborted ? 'stopped' : 'complete' };
        work.resolve(result);
        await turn();
        if (timing === 'unmount') assert.equal(replies(h, 1).length, 0);
        else ok(h, 1, result);
        assert.deepEqual(stops, timing === 'unmount' ? [] : [timing === 'after' ? 'accepted' : 'pending']);
        assert.equal(b.cancel(1), false);
        b.clear();
      }
    }
  }],
  ['a same-key cancellation can stop both waiters without stopping a different work item', async factory => {
    for (const method of ['run', 'ask']) {
      const work = new Map();
      const h = harness(factory, sdk => {
        sdk.room.ai[method] = (_context, _vars, options) => {
          const key = options.step;
          if (!work.has(key)) work.set(key, pending());
          const operation = work.get(key);
          options.signal.addEventListener('abort', () => operation.resolve({ ...roomAnswer, status: 'stopped' }), { once: true });
          return operation.promise;
        };
      });
      const b = h.client();
      for (const [id, key] of [['first', 'shared'], ['second', 'shared'], ['third', 'independent']]) {
        b.call(id, 'room.ai.' + method, json({ context: 'guide', vars: { id }, options: { ...step, step: key } }));
      }
      assert.equal(work.size, 2);
      assert.equal(b.cancel('first'), true);
      await turn();
      assert.equal(replies(h, 'third').length, 0);
      for (const id of ['first', 'second']) ok(h, id, { ...roomAnswer, status: 'stopped' });
      work.get('independent').resolve(roomAnswer);
      await turn();
      ok(h, 'third', roomAnswer);
      b.clear();
    }
  }],
  ['a new mount takes a pending managed batch before a late open can close it', async factory => {
    for (const settleBeforeTakeover of [false, true]) {
      const open = pending(), calls = [];
      const h = harness(factory, sdk => {
        sdk.batch.open = options => { calls.push(['open', options]); return open.promise; };
        sdk.batch.close = batchId => { calls.push(['close', batchId]); return Promise.resolve(batchClosed); };
      });
      const managed = { managed: true };
      const options = { maxCharge: 30, idempotencyKey: 'round-one-budget' };
      const first = h.client();
      first.call('owner-before', 'batch.open', json({ options }), false, managed);
      first.clear();
      if (settleBeforeTakeover) open.resolve(batchOpen);
      const second = h.client();
      second.call('owner-now', 'batch.open', json({ options }), false, managed);
      if (!settleBeforeTakeover) open.resolve(batchOpen);
      await turn();
      assert.equal(replies(h, 'owner-before').length, 0);
      ok(h, 'owner-now', batchOpen);
      assert.deepEqual(calls, [['open', options]]);
      second.call('close', 'batch.close', json({ batchId: batchOpen.batchId }));
      await turn();
      ok(h, 'close', batchClosed);
      second.clear();
      await turn();
      assert.deepEqual(calls, [['open', options], ['close', batchOpen.batchId]]);
    }
  }],
  ['an unclaimed late managed batch is closed once and new routes never close an old budget', async factory => {
    for (const switchRoute of [false, true]) {
      const open = pending(), closings = [];
      const h = harness(factory, sdk => {
        sdk.batch.open = () => open.promise;
        sdk.batch.close = id => { closings.push(id); return Promise.resolve(batchClosed); };
      });
      const b = h.client();
      b.call(1, 'batch.open', json({ options: { maxCharge: 30, idempotencyKey: 'old' } }), false, { managed: true });
      if (switchRoute) h.switchRoute();
      b.clear();
      open.resolve(batchOpen);
      await turn();
      assert.deepEqual(closings, switchRoute ? [] : [batchOpen.batchId]);
    }
  }],
  ['an unsettled close keeps the batch unavailable to a later mount', async factory => {
    let opens = 0, spends = 0, closes = 0;
    const closing = pending();
    const h = harness(factory, sdk => {
      sdk.batch.open = () => { opens++; return Promise.resolve(batchOpen); };
      sdk.batch.close = () => ++closes === 1 ? closing.promise : Promise.resolve(batchClosed);
      sdk.context.run = () => { spends++; return answer; };
    });
    const args = json({ options: { maxCharge: 30, idempotencyKey: 'same-budget' } });
    const managed = { managed: true };
    const first = h.client();
    first.call(1, 'batch.open', args, false, managed);
    await turn();
    ok(h, 1, batchOpen);
    first.call(2, 'batch.close', json({ batchId: batchOpen.batchId }));
    const second = h.client();
    second.call('in-flight-close', 'batch.open', args, false, managed);
    await turn();
    failure(h, 'in-flight-close', 'BATCH_CLOSED');
    closing.resolve({ ...batchClosed, status: 'closing', settled: false });
    await turn();
    ok(h, 2, { ...batchClosed, status: 'closing', settled: false });
    first.call('spend', 'context.run', json({ id: 'guide', vars: {}, options: { batch: batchOpen.batchId } }));
    await turn();
    failure(h, 'spend', 'BATCH_CLOSED');
    first.clear();
    second.call(3, 'batch.open', args, false, managed);
    await turn();
    failure(h, 3, 'BATCH_CLOSED');
    assert.deepEqual([opens, spends, closes], [1, 0, 1]);
    second.clear();
  }],
  ['does not auto-retry an unknown batch open and retains the original key for explicit recovery', async factory => {
    const calls = [];
    const h = harness(factory, sdk => {
      sdk.batch.open = options => {
        calls.push(options);
        return calls.length === 1 ? Promise.reject(sdkError('NETWORK')) : Promise.resolve(batchOpen);
      };
      sdk.batch.close = () => Promise.resolve(batchClosed);
    });
    const managed = { managed: true };
    const options = { maxCharge: 30, idempotencyKey: 'one-attempt' };
    const b = h.client();
    b.call(1, 'batch.open', json({ options }), false, managed);
    await turn();
    failure(h, 1, 'NETWORK');
    assert.deepEqual(calls, [options]);
    b.call(2, 'batch.open', json({ options: { ...options, maxCharge: 31 } }), false, managed);
    await turn();
    failure(h, 2, 'INVALID_ARGS');
    assert.deepEqual(calls, [options]);
    b.call(3, 'batch.open', json({ options }), false, managed);
    await turn();
    ok(h, 3, batchOpen);
    assert.deepEqual(calls, [options, options]);
    b.clear();
  }],
  ['pauses UI delivery while the platform call keeps running', async factory => {
    const work = pending();
    let calls = 0, signal;
    const h = harness(factory, sdk => {
      sdk.context.run = (_id, _vars, options) => {
        calls++; signal = options.signal;
        return work.promise;
      };
    });
    const b = h.client();
    b.call('pending', 'context.run', json({ id: 'guide', vars: {} }));
    b.pause();
    assert.equal(b.call('tap-while-paused', 'context.run', json({ id: 'guide', vars: {} })), false);
    work.resolve(answer);
    await turn();
    assert.equal(replies(h, 'pending').length, 0);
    assert.equal(signal.aborted, false);
    await b.resume();
    await turn();
    ok(h, 'pending', answer);
    assert.equal(calls, 1);
    b.clear();
  }],
];

export function registerStageBridgeTests(test, label, factory) {
  for (const [name, run] of cases) test(`${label}: ${name}`, () => run(factory));
}
