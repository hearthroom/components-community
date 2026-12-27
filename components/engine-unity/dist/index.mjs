// A mount owns its DOM, callbacks and outstanding work. Nothing is installed on window.
let nextId = 0;
const failure = code => Object.assign(new Error(code), { code });
const named = value => typeof value === 'string' && value.trim().length > 0;
const copy = data => JSON.parse(JSON.stringify(data));

function bridge(game, session) {
  return async request => {
    if (session.signal.aborted) throw failure('unmounted');
    let epoch = session.epoch;
    let result;
    try {
      const req = copy(request ?? {});
      switch (req?.type) {
        case 'state':
          result = {};
          break;
        case 'dispatch': {
          if (!named(req.command)) throw failure('invalid_message');
          const { ok, error } = game.dispatch(req.command, req.args ?? {});
          result = { ok, error };
          break;
        }
        case 'turn': {
          if (!Array.isArray(req.steps) || !req.steps.length) throw failure('invalid_message');
          const steps = req.steps.map(item => {
            if (!named(item?.step)) throw failure('invalid_message');
            const step = { step: item.step };
            if (item.input !== undefined) step.input = item.input;
            if (typeof item.instance === 'string') step.instance = item.instance;
            return step;
          });
          const { rows } = await game.turn.run(steps);
          result = { rows: rows.map(({ step, status }) => ({ step, status })) };
          break;
        }
        case 'checkpoint': {
          const { ok, reason } = await game.save.checkpoint();
          result = { ok, reason };
          break;
        }
        case 'restore': {
          // The core synchronously invalidates the old route when a restore begins.
          const pending = game.save.restore();
          epoch = session.epoch;
          result = { ok: await pending };
          break;
        }
        default:
          throw failure('invalid_message');
      }
    } catch (error) {
      if (session.signal.aborted) throw failure('unmounted');
      if (session.epoch !== epoch) throw failure('route_changed');
      throw failure(error?.code || 'request_failed');
    }
    if (session.signal.aborted) throw failure('unmounted');
    if (session.epoch !== epoch) throw failure('route_changed');
    return copy({ ...result, state: game.state, turnNo: game.turnNo });
  };
}

function resize({ target, canvas, view, engine }) {
  const cssWidth = Math.max(1, target.clientWidth || 1);
  const cssHeight = Math.max(1, target.clientHeight || 1);
  const dpr = Math.min(view.devicePixelRatio || 1, 2, Math.sqrt(2400000 / cssWidth / cssHeight));
  const width = Math.max(1, Math.floor(cssWidth * dpr));
  const height = Math.max(1, Math.floor(cssHeight * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const size = { cssWidth, cssHeight, width, height, dpr };
  engine?.resize?.(size);
  return size;
}

function syncPause(s) {
  const paused = s.manual || s.lost || !!s.doc.hidden;
  if (s.paused === paused) return;
  s.paused = paused;
  if (paused) s.engine?.pause?.();
  else s.engine?.resume?.();
}

function dispose(engine) {
  try { Promise.resolve(engine?.dispose?.()).catch(() => {}); } catch { /* always release the mount */ }
}

async function instantiate(url, imports, signal) {
  if (!url) throw failure('asset_missing');
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw failure('wasm_fetch_failed');
  const streaming = WebAssembly.instantiateStreaming &&
    response.headers.get('content-type')?.split(';')[0] === 'application/wasm';
  const { instance } = streaming
    ? await WebAssembly.instantiateStreaming(response, imports)
    : await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  return instance;
}

export function createWebAdapter({ sdk, files = {}, loader, options = {} } = {}) {
  let current, transient = null, muted = false;

  function close(s, reason = failure('unmounted')) {
    if (current !== s) return;
    current = null;
    transient = null;
    s.controller.abort(reason);
    for (const off of s.cleanups.reverse()) {
      try { off?.(); } catch { /* one failing listener must not retain the others */ }
    }
    dispose(s.engine);
    s.root.remove();
  }

  async function mount(target, game) {
    const doc = target?.ownerDocument;
    if (!doc || !game?.assets || !game?.dispatch) throw failure('invalid_mount');
    if (current) close(current);
    const view = doc.defaultView ?? globalThis;
    const root = doc.createElement('div');
    const canvas = doc.createElement('canvas');
    const controller = new AbortController();
    const { signal } = controller;
    const s = current = { doc, target, view, root, canvas, controller, signal, epoch: 0,
      cleanups: [], engine: null, manual: false, lost: false, paused: false };
    const active = () => current === s;
    const listen = (node, event, fn) => {
      if (!node.addEventListener) return;
      node.addEventListener(event, fn);
      s.cleanups.push(() => node.removeEventListener(event, fn));
    };
    let timer;
    try {
      Object.assign(root.style, { width: '100%', height: '100%', position: 'relative' });
      Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block', touchAction: 'none' });
      canvas.id = 'hr-web-' + ++nextId;
      canvas.tabIndex = 0;
      root.append(canvas);
      target.append(root);
      for (const name of ['stage:close', 'dispose']) {
        s.cleanups.push(sdk?.on?.(name, () => close(s)));
      }
      s.cleanups.push(game.on('route:invalidate', () => {
        s.epoch++;
        if (active()) {
          transient = null;
          s.engine?.restoreTransient?.(null);
        }
      }));
      s.cleanups.push(game.on('state:change', event => {
        if (!active()) return;
        if (event.reason === 'restore') s.engine?.rebuild?.(game.state);
        else if (Array.isArray(event.events)) s.engine?.onEvents?.(event.events);
      }));
      listen(doc, 'visibilitychange', () => syncPause(s));
      listen(canvas, 'webglcontextlost', event => {
        event.preventDefault();
        s.lost = true;
        syncPause(s);
      });
      listen(canvas, 'webglcontextrestored', () => {
        s.lost = false;
        s.engine?.rebuild?.(game.state);
        syncPause(s);
      });
      const fit = () => active() && resize(s);
      listen(view, 'resize', fit);
      if (view.ResizeObserver) {
        const observer = new view.ResizeObserver(fit);
        s.cleanups.push(() => observer.disconnect());
        observer.observe(target);
      }
      fit();
      syncPause(s);

      const urls = Object.create(null);
      try {
        for (const [name, key] of Object.entries(files)) {
          if (!named(key) || !named(urls[name] = game.assets.url(key))) throw failure('asset_missing');
        }
      } catch { throw failure('asset_missing'); }
      Object.freeze(urls);
      const cancelled = new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason ?? failure('unmounted')), { once: true });
      });
      timer = setTimeout(() => close(s, failure('load_timeout')), options.timeoutMs ?? 120000);
      let reported = -1;
      function progress(value) {
        if (active() && Number.isFinite(value) && value > reported && value < 1) {
          reported = value;
          options.onProgress?.(value);
        }
      }
      async function start() {
        progress(0);
        const factory = loader ?? (urls.entry && (await import(urls.entry)).default);
        if (!active()) throw failure('unmounted');
        if (typeof factory !== 'function') throw failure('invalid_loader');
        const engine = await factory({ canvas, root, urls, signal, progress, message: bridge(game, s), get epoch() { return s.epoch; },
          instantiate: (imports = {}) => instantiate(urls.wasm, imports, signal) });
        if (!active()) { dispose(engine); return; }
        if (!engine || typeof engine !== 'object') throw failure('invalid_loader');
        s.engine = engine;
        fit();
        engine.rebuild?.(game.state);
        engine.restoreTransient?.(transient);
        engine.setMuted?.(muted);
        if (s.paused) engine.pause?.();
        reported = 1;
        if (active()) options.onProgress?.(1);
      }
      await Promise.race([start(), cancelled]);
    } catch (err) {
      close(s);
      throw failure(err?.code || 'load_failed');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    mount,
    unmount() { if (current) close(current); },
    get canvas() { return current?.canvas ?? null; },
    get engine() { return current?.engine ?? null; },
    get paused() { return current?.paused ?? false; },
    get muted() { return muted; },
    resize() { return current && resize(current); },
    pause() { if (current) { current.manual = true; syncPause(current); } },
    resume() { if (current) { current.manual = false; syncPause(current); } },
    setMuted(value) { muted = !!value; current?.engine?.setMuted?.(muted); },
    onEvents(events) { current?.engine?.onEvents?.(events); },
    rebuild(state) { current?.engine?.rebuild?.(state); },
    snapshotTransient() { return current?.engine?.snapshotTransient?.() ?? transient; },
    restoreTransient(data) { transient = data ?? null; current?.engine?.restoreTransient?.(transient); },
  };
}

export const createPlatformBridge = (() => {
// stage-methods.mjs sha256 5ea437ca1284540cf26974aee5e588eb756b0f0b598f133a25031dd9798ed9be
// Generated from contracts/stage-public.json. Verified by stage-bridge-methods.test.mjs.
const bridgeVersion = 1
const methods = [
  ["archive.fork","call",[["messageId",false,"string"]],false,false],
  ["archive.list","call",[],false,false],
  ["archive.open","call",[["id",false,"string"]],false,false],
  ["archive.remove","call",[["id",false,"string"]],false,false],
  ["archive.rename","call",[["id",false,"string"],["title",false,"string"]],false,false],
  ["archive.save","call",[["title",true,"string"]],false,false],
  ["archive.start","call",[["opening",true,"number"]],false,false],
  ["batch.close","call",[["batchId",false,"string"]],false,false],
  ["batch.open","call",[["options",false,"{ maxCharge: number; idempotencyKey?: string }"]],false,false],
  ["cache.get","call",[["key",false,"string"]],false,false],
  ["cache.remove","call",[["key",false,"string"]],false,false],
  ["cache.set","call",[["key",false,"string"],["value",false,"unknown"]],false,false],
  ["capabilities","call",[],false,false],
  ["channel.append","call",[["events",false,"ChannelEvent | ChannelEvent[]"],["options",true,"{ source?: string }"]],false,false],
  ["channel.checkpoint","call",[["options",true,"{ source?: string }"]],false,false],
  ["channel.restore","call",[["token",false,"string | null"],["options",true,"{ source?: string }"]],false,false],
  ["channel.unpin","call",[["token",false,"string"],["options",true,"{ source?: string }"]],false,false],
  ["context.drop","call",[["id",false,"string"],["options",true,"{ instance?: string; source?: string }"]],false,false],
  ["context.instances","call",[],false,false],
  ["context.list","call",[["id",false,"string"],["options",true,"{ instance?: string; source?: string; afterSeq?: number; limit?: number }"]],false,false],
  ["context.models","call",[["id",false,"string"],["options",true,"{ source?: string }"]],false,false],
  ["context.pickModel","call",[["id",false,"string"],["options",true,"{ source?: string }"]],false,false],
  ["context.quote","call",[["id",false,"string"],["vars",false,"Record<string, unknown>"],["options",true,"{ instance?: string; source?: string; worldbooks?: string[]; messages?: ClientMessage[] }"]],false,false],
  ["context.quoteMany","call",[["items",false,"Array<{ id: string; vars: Record<string, unknown>; instance?: string; source?: string; worldbooks?: string[]; messages?: ClientMessage[] }>"]],false,false],
  ["context.run","call",[["id",false,"string"],["vars",false,"Record<string, unknown>"],["options",true,"ContextRunOptions"]],true,true],
  ["context.stop","call",[["callId",false,"string"]],false,false],
  ["context.truncate","call",[["id",false,"string"],["afterSeq",false,"number"],["options",true,"{ instance?: string; source?: string }"]],false,false],
  ["generation.act","call",[["action",false,"string"]],false,false],
  ["generation.get","call",[],false,false],
  ["history.capabilities","call",[],false,false],
  ["history.list","call",[["options",true,"HistoryOptions"]],false,false],
  ["input.add","call",[["text",false,"string"]],false,false],
  ["input.blur","call",[],false,false],
  ["input.clear","call",[],false,false],
  ["input.focus","call",[],false,false],
  ["input.get","call",[],false,false],
  ["input.getCursor","call",[],false,false],
  ["input.insert","call",[["text",false,"string"]],false,false],
  ["input.set","call",[["text",false,"string"]],false,false],
  ["input.setCursor","call",[["position",false,"number"]],false,false],
  ["message.capabilities","call",[],false,false],
  ["message.edit","call",[["id",false,"string"],["text",false,"string"]],false,false],
  ["message.send","call",[["text",true,"string"],["options",true,"MessageSendOptions"]],false,false],
  ["model.get","call",[],false,false],
  ["role.get","call",[],false,false],
  ["room.ai.ask","call",[["context",false,"string"],["vars",false,"Record<string, unknown>"],["options",false,"RoomAskOptions"]],true,false],
  ["room.ai.paying","call",[],false,false],
  ["room.ai.run","call",[["context",false,"string"],["vars",false,"Record<string, unknown>"],["options",false,"RoomAiRunOptions"]],true,false],
  ["room.ai.running","call",[],false,false],
  ["room.ai.status","call",[],false,false],
  ["room.connection","call",[],false,false],
  ["room.create","call",[["options",false,"RoomCreateOptions"]],false,false],
  ["room.data.get","call",[["key",false,"string"]],false,false],
  ["room.data.keys","call",[],false,false],
  ["room.data.remove","call",[["key",false,"string"],["options",true,"{ ifVersion?: string | null }"]],false,false],
  ["room.data.set","call",[["key",false,"string"],["value",false,"unknown"],["options",true,"RoomSetOptions"]],false,false],
  ["room.data.version","call",[["key",false,"string"]],false,false],
  ["room.data.write","call",[["changes",false,"RoomChange[]"]],false,false],
  ["room.end","call",[],false,false],
  ["room.forward","call",[["seq",false,"number"],["to",false,"RoomAudience"]],false,false],
  ["room.info","call",[],false,false],
  ["room.join","call",[["options",true,"{ code?: string; spectator?: boolean }"]],false,false],
  ["room.lead.claim","call",[],false,false],
  ["room.lead.get","call",[],false,false],
  ["room.lead.pass","call",[["memberId",false,"string"]],false,false],
  ["room.lead.release","call",[],false,false],
  ["room.leave","call",[],false,false],
  ["room.limits","call",[],false,false],
  ["room.link","call",[],false,false],
  ["room.members","call",[],false,false],
  ["room.messages","call",[["options",true,"{ after?: number; limit?: number }"]],false,false],
  ["room.next","call",[["options",true,"RoomCreateOptions"]],false,false],
  ["room.now","call",[],false,false],
  ["room.open","call",[["panel",false,"RoomPanel"],["memberId",true,"string"]],false,false],
  ["room.pending","call",[],false,false],
  ["room.remove","call",[["memberId",false,"string"]],false,false],
  ["room.send","call",[["options",false,"RoomSendOptions"]],false,false],
  ["room.spectate","call",[["on",false,"boolean"]],false,false],
  ["room.update","call",[["options",false,"RoomUpdateOptions"]],false,false],
  ["save.get","call",[["key",false,"string"]],false,false],
  ["save.keys","call",[],false,false],
  ["save.limits","call",[],false,false],
  ["save.remove","call",[["key",false,"string"]],false,false],
  ["save.set","call",[["key",false,"string"],["value",false,"unknown"]],false,false],
  ["share.link","call",[["context",true,"string"]],false,false],
  ["share.qr","call",[["text",false,"string"]],false,false],
  ["share.respond","call",[["option",false,"string"]],false,false],
  ["share.results","call",[],false,false],
  ["share.tallyLink","call",[["context",false,"string"],["pollKey",false,"string"]],false,false],
  ["shared.add","call",[["key",false,"string"],["delta",false,"number"]],false,false],
  ["shared.leaderboard","call",[["key",false,"string"],["options",true,"{ limit?: number }"]],false,false],
  ["shared.read","call",[["keys",false,"string | string[]"]],false,false],
  ["shared.vote","call",[["key",false,"string"],["option",false,"string"]],false,false],
  ["stage.visible","call",[],false,false],
  ["state.get","call",[],false,false],
  ["state.of","call",[["messageId",false,"string"]],false,false],
  ["state.set","call",[["patch",false,"Record<string, unknown>"]],false,false],
  ["text.convert","call",[["text",false,"string"]],false,false],
  ["text.ready","call",[],false,false],
  ["user.get","call",[],false,false],
  ["workshop.dlc.list","call",[],false,false],
  ["workshop.dlc.set","call",[["workshopId",false,"string"],["enabled",false,"boolean"],["options",true,"WorkshopDlcSetOptions"]],false,false],
  ["workshop.list","call",[],false,false],
  ["workshop.packs.apply","call",[["version",false,"string"],["changes",false,"WorkshopPackChange[]"]],false,false],
  ["workshop.packs.get","call",[],false,false],
  ["share.audience","read",[],false,false],
  ["share.context","read",[],false,false],
  ["share.enabled","read",[],false,false],
  ["share.poll","read",[],false,false],
  ["version","read",[],false,false],
]
const events = [
  ["back","sdk.on"],
  ["conversation:switch","sdk.on"],
  ["dispose","sdk.on"],
  ["generation:outcome","sdk.on"],
  ["generation:phase","sdk.on"],
  ["input:change","sdk.on"],
  ["message:done","sdk.on"],
  ["message:new","sdk.on"],
  ["message:stream","sdk.on"],
  ["model:change","sdk.on"],
  ["ready","sdk.on"],
  ["room:ai","sdk.on"],
  ["room:change","sdk.on"],
  ["room:data","sdk.on"],
  ["room:end","sdk.on"],
  ["room:lead","sdk.on"],
  ["room:message","sdk.on"],
  ["share:change","sdk.on"],
  ["stage:close","sdk.on"],
  ["state:change","sdk.on"],
  ["history:change","history.onChange"],
]

// stage-bridge.mjs sha256 6a7e160ca7dd6ff5ac25b1e1f6db9e2674cba796969ff9ef4b9aad48a6503398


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

function createPlatformBridge({ sdk, active = () => true, epoch = () => 0, notify }) {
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

return createPlatformBridge;
})();
const createStageText = (() => {
// stage-text.mjs sha256 d50f3288d860c24d9ec2a201d7c3ac76b5eb200ca512816984c0cbbad788d0fd
// Optional game-local controls. Mount in the positioned element containing the
// canvas (also in fullscreen). Never read or write the platform chat draft.
function createStageText({ root, onEditing, onEvent }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const viewport = view?.visualViewport;
  let current = null;
  let display = null;
  let displayPosition = 'top';
  let disposed = false;

  function element(tag, style) {
    const el = doc.createElement(tag);
    Object.assign(el.style, style);
    return el;
  }

  function labels() {
    const lang = (root.closest?.('[lang]')?.lang || doc.documentElement.lang || 'en').toLowerCase();
    if (/^zh-(hans|cn|sg)/.test(lang)) return ['输入文字', '确定', '取消'];
    if (lang.startsWith('zh')) return ['輸入文字', '確定', '取消'];
    if (lang.startsWith('ja')) return ['テキストを入力', '決定', 'キャンセル'];
    if (lang.startsWith('ko')) return ['텍스트 입력', '확인', '취소'];
    return ['Enter text', 'OK', 'Cancel'];
  }

  const panel = {
    position: 'absolute', insetInline: '0', boxSizing: 'border-box',
    color: 'CanvasText', background: 'Canvas', font: '16px/1.4 system-ui, sans-serif',
    padding: '8px', overflowWrap: 'anywhere', pointerEvents: 'auto',
  };

  function layout() {
    if (!current && !display) return;
    const rect = root.getBoundingClientRect();
    const top = viewport ? Math.max(0, viewport.offsetTop - rect.top) : 0;
    const bottom = viewport ? Math.max(0, rect.bottom - viewport.offsetTop - viewport.height) : 0;
    const height = Math.max(0, rect.height - top - bottom);
    function place(el, position, maxHeight) {
      el.style.top = position === 'top' ? `${top}px` : 'auto';
      el.style.bottom = position === 'bottom' ? `${bottom}px` : 'auto';
      el.style.maxHeight = `${maxHeight}px`;
    }
    if (current) place(current.bar, current.position, height);
    if (display) {
      const side = displayPosition === current?.position
        ? (displayPosition === 'top' ? 'bottom' : 'top') : displayPosition;
      place(display, side, Math.max(0, height - (current?.bar.offsetHeight || 0)));
    }
  }

  let watch;
  function updateLayout() {
    if (!current && !display) {
      watch?.abort();
      watch = null;
      return;
    }
    if (!watch) {
      watch = new AbortController();
      const { signal } = watch;
      viewport?.addEventListener('resize', layout, { signal });
      viewport?.addEventListener('scroll', layout, { signal });
      view?.addEventListener?.('resize', layout, { signal });
      if (view?.ResizeObserver) {
        const observer = new view.ResizeObserver(layout);
        observer.observe(root);
        signal.addEventListener('abort', () => observer.disconnect());
      }
    }
    layout();
  }

  function show({ text, position } = {}) {
    if (disposed) return;
    if (!display) {
      display = element('div', { ...panel, zIndex: '1', whiteSpace: 'pre-wrap', overflow: 'auto' });
      display.dir = 'auto';
      root.append(display);
    }
    displayPosition = position === 'bottom' ? 'bottom' : 'top';
    display.textContent = text ?? '';
    updateLayout();
  }

  function hide() {
    display?.remove();
    display = null;
    updateLayout();
  }

  function editing(session, active) {
    if (session.active === active) return;
    session.active = active;
    onEditing?.(active);
  }

  function close() {
    if (!current) return;
    const session = current;
    current = null;
    const restore = session.bar.contains(doc.activeElement);
    session.controller.abort();
    session.bar.remove();
    updateLayout();
    // Both the engine callback and restoring focus can synchronously open a new editor.
    const afterRemoval = doc.activeElement;
    editing(session, false);
    if (restore && !current && doc.activeElement === afterRemoval && session.previous?.isConnected) {
      session.previous.focus({ preventScroll: true });
    }
  }

  // Call directly inside the player gesture. A second open silently replaces the first.
  function open({ value = '', label, placeholder, submitLabel, cancelLabel, position } = {}) {
    if (disposed) return;
    close();
    if (disposed || current) return;
    const [defaultLabel, submit, cancel] = labels();
    const bar = element('div', {
      ...panel, display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center',
      zIndex: '2', overflow: 'auto', paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
    });
    const field = element('input', {
      font: 'inherit', flex: '1 1 8em', minWidth: '0', boxSizing: 'border-box', minHeight: '44px',
    });
    field.type = 'text';
    field.dir = 'auto';
    field.enterKeyHint = 'done';
    field.value = value ?? '';
    field.placeholder = placeholder ?? '';
    field.setAttribute('aria-label', label || placeholder || defaultLabel);
    const initial = field.value;
    let last = initial;
    let composing = false;
    const controller = new AbortController();
    const { signal } = controller;
    const session = {
      bar, controller, active: false, previous: doc.activeElement,
      position: position === 'top' ? 'top' : 'bottom',
    };

    function change() {
      if (session !== current || composing || last === field.value) return;
      last = field.value;
      onEvent?.({ type: 'change', value: last });
    }

    function finish(type) {
      if (session !== current || (composing && type === 'submit')) return;
      const value = type === 'cancel' ? initial : field.value;
      close();
      if (!disposed) onEvent?.({ type, value });
    }

    function handleKey(event) {
      // Closing aborts the bar listeners before this key bubbles to the engine.
      event.stopPropagation();
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key !== 'Escape' && !(event.target === field && event.key === 'Enter')) return;
      event.preventDefault();
      if (!event.repeat) finish(event.key === 'Enter' ? 'submit' : 'cancel');
    }

    function button(text, type) {
      const el = element('button', {
        font: 'inherit', minHeight: '44px', minWidth: '44px', maxWidth: '100%', overflowWrap: 'anywhere',
      });
      el.type = 'button';
      el.textContent = text;
      el.addEventListener('keydown', handleKey, { signal });
      el.addEventListener('click', event => {
        event.stopPropagation();
        finish(type);
      }, { signal });
      return el;
    }

    bar.addEventListener('focusin', () => editing(session, true), { signal });
    bar.addEventListener('focusout', event => {
      if (!bar.contains(event.relatedTarget)) editing(session, false);
    }, { signal });
    for (const type of ['keydown', 'keypress', 'keyup', 'pointerdown', 'pointerup', 'click']) {
      bar.addEventListener(type, event => event.stopPropagation(), { signal });
    }
    field.addEventListener('compositionstart', () => { composing = true; }, { signal });
    field.addEventListener('compositionend', () => {
      composing = false;
      change();
    }, { signal });
    field.addEventListener('input', event => {
      if (!event.isComposing) change();
    }, { signal });
    field.addEventListener('keydown', handleKey, { signal });
    bar.append(field, button(cancelLabel || cancel, 'cancel'), button(submitLabel || submit, 'submit'));
    current = session;
    root.append(bar);
    updateLayout();
    field.focus({ preventScroll: true });
  }

  function destroy() {
    disposed = true;
    close();
    hide();
  }

  return { open, show, hide, close, destroy };
}

return createStageText;
})();
const createReturnEntry = (() => {
// return-entry.mjs sha256 fe4271a4d26a6d4166ae4eb1aa0db442e92b905141c3a77dd976b83473ebffb4
// The "Back to game" entry the engine adapters show by default. Back closes the stage and the engine
// puts its canvas away; in a card without a game-barrier nothing else leads into the game again.
//
// It looks and reads exactly like game-barrier's entry (a test compares the two), but game-barrier does
// not import it: the engines bundle this file, so a card gets the entry by updating its engine alone.
// For the same reason a barrier is recognised by the style tag every published game-barrier leaves in
// the page, not by a new handshake that older ones would not answer.

const RETURN_TEXT = {
  'zh-Hant': { resume: '回到遊戲', resumeFailed: '沒能回到遊戲，請再試一次。' },
  'zh-Hans': { resume: '回到游戏', resumeFailed: '没能回到游戏，请再试一次。' },
  en: { resume: 'Back to game', resumeFailed: "Couldn't get back to the game. Try again." },
  ja: { resume: 'ゲームに戻る', resumeFailed: 'ゲームに戻れませんでした。もう一度お試しください。' },
  ko: { resume: '게임으로', resumeFailed: '게임으로 돌아가지 못했어요. 다시 시도해 주세요.' },
};

function returnLocale(locale) {
  const key = String(locale || '');
  if (RETURN_TEXT[key]) return key;
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return RETURN_TEXT[base] ? base : 'en';
}

// Not game-barrier's id: with that one taken, a barrier made later would skip its own styles.
const CSS_ID = 'hr-engine-return-css';
const BARRIER_CSS_ID = 'hr-game-barrier-css';
const RETURN_CSS = `
.hr-game-resume{flex:none;padding:8px 12px;border-top:1px solid var(--chat-border);background:var(--chat-bg);color:var(--chat-text)}
.hr-game-resume__fail{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:13px;color:var(--chat-text)}
.hr-game-resume__fail::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:var(--chat-danger,#e5484d)}
.hr-game-resume__btn{display:flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;width:100%;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent) 55%,transparent);background:color-mix(in srgb,var(--chat-accent) 14%,var(--chat-bg));color:var(--chat-text);font:inherit;cursor:pointer}
.hr-game-resume__btn:disabled{cursor:default}
.hr-game-resume__btn:focus-visible{outline:2px solid var(--chat-accent);outline-offset:2px}
.hr-game-resume__btn svg{flex:none;width:20px;height:20px}
.hr-game-resume__btn[aria-busy="true"] svg{animation:hr-game-resume-spin .9s linear infinite}
.hr-game-resume:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-game-resume:lang(ko){word-break:keep-all}
@media (min-width:700px){.hr-game-resume__btn{width:auto}}
@media (prefers-reduced-motion:reduce){.hr-game-resume__btn[aria-busy="true"] svg{animation:none}}
@keyframes hr-game-resume-spin{to{transform:rotate(360deg)}}`;

const PAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.2a2.4 2.4 0 0 1-4.2 1.1L14.6 15H9.4l-1.6 1.8a2.4 2.4 0 0 1-4.2-1.1L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 10.5v3M6.5 12h3"/><path d="M15.5 11.5h.01M17.5 13h.01"/></svg>';
const SPIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.6"/></svg>';

/**
 * @param {object} o
 * @param {object} [o.sdk]
 * @param {boolean} [o.enabled] false: the card has its own way back
 * @param {(target: HTMLElement, ...args: any[]) => Promise<void>} o.mount  the engine's own mount
 * @param {() => void} o.unmount    the engine's own teardown
 * @param {() => boolean} o.mounted whether an engine is up, loading included
 */
function createReturnEntry({ sdk, enabled = true, mount, unmount, mounted }) {
  const stage = sdk && sdk.stage;
  const on = enabled !== false && !!stage && typeof sdk.on === 'function';
  let last = null;     // the mount to repeat: { target, args, mode, running }
  let bar = null;
  let turn = 0;        // every open, close and press; a wait that finds it changed is out of date
  let closed = false;  // the platform closed the stage and nobody has come back yet
  let pressed = false;
  let listening = false;

  function hide() {
    if (bar) bar.remove();
    bar = null;
    pressed = false;
  }

  function show(failed) {
    hide();
    if (!last || stage.visible() || document.getElementById(BARRIER_CSS_ID)) return;
    const box = stage.el();
    if (!box || !box.contains(last.target)) return; // the card has put something else on its stage
    if (!document.getElementById(CSS_ID)) {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = RETURN_CSS;
      document.head.append(style);
    }
    const user = sdk.user && sdk.user.get ? sdk.user.get() : null;
    const lang = returnLocale(user && user.locale);
    bar = document.createElement('div');
    bar.className = 'hr-game-resume';
    bar.lang = lang;
    if (failed) {
      const fail = document.createElement('p');
      fail.className = 'hr-game-resume__fail';
      fail.textContent = RETURN_TEXT[lang].resumeFailed;
      fail.setAttribute('role', 'alert');
      bar.append(fail);
    }
    const button = document.createElement('button');
    button.className = 'hr-game-resume__btn';
    button.type = 'button';
    button.innerHTML = PAD_ICON;
    button.append(RETURN_TEXT[lang].resume);
    button.addEventListener('click', press);
    bar.append(button);
    const composer = document.querySelector('[data-chat="composer"]');
    if (composer && composer.parentNode) composer.before(bar);
    else (document.querySelector('[data-chat="root"]') || document.body).append(bar);
    button.focus({ preventScroll: true });
  }

  function run(it) {
    it.running = mount(it.target, ...it.args);
    return it.running;
  }

  async function press() {
    if (pressed || !last) return;
    pressed = true;
    closed = false;
    const mine = ++turn, it = last;
    const button = bar.querySelector('button');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.firstElementChild.outerHTML = SPIN_ICON;
    try {
      stage.open(it.mode); // before the mount, which sizes its canvas from the open stage
      if (!stage.el().contains(it.target)) throw new Error('The stage no longer holds the game');
      await (mounted() ? it.running : run(it));
    } catch (error) {
      if (mine !== turn) return;
      console.warn('[engine] return failed', error);
      unmount();
      stage.close();
      show(true);
      return;
    }
    if (mine !== turn) return;
    if (!stage.visible()) { unmount(); show(false); return; } // the card closed it meanwhile
    hide();
    const canvas = it.target.querySelector('canvas');
    if (canvas) canvas.focus({ preventScroll: true });
  }

  function listen() {
    if (listening) return;
    listening = true;
    // Decided after every listener has had its turn: the card's own may put the engine away or mount
    // it again, and turning to another chat closes the stage just before it says so.
    sdk.on('stage:close', () => {
      if (!last || stage.visible()) return;
      const mine = ++turn;
      closed = true;
      queueMicrotask(() => { if (mine === turn) show(false); });
    });
    sdk.on('conversation:switch', () => {
      if (!closed && !bar) return;
      forget();
    });
    sdk.on('dispose', forget);
  }

  function forget() {
    turn++;
    last = null;
    hide();
  }

  return {
    /** The platform closed the stage while the engine was still loading. */
    get closed() { return closed; },
    /** The card mounts the engine. */
    async mount(target, ...args) {
      if (!on) return mount(target, ...args);
      hide();
      closed = false;
      const mine = ++turn, box = stage.el();
      const it = last = { target, args, mode: box && box.getAttribute && box.getAttribute('data-stage') === 'content' ? 'content' : 'full' };
      listen();
      try {
        await run(it);
      } catch (error) {
        if (mine === turn) forget(); // it never worked, so there is nothing to go back to
        throw error;
      }
    },
    /** The card puts the engine away itself: what comes next is the card's to show. */
    forget,
  };
}

return createReturnEntry;
})();

// One input surface per mount. The card maps physical keys and CSS coordinates
// to action bits. Keep short presses until the next Unity Update.
export function attachControls(canvas, controls, signal, setMuted) {
  const doc = canvas.ownerDocument;
  const view = doc.defaultView;
  const owners = new Map();
  let held = 0, pressed = 0, paused = false, muted = false, unlocked = false;
  let context, master;
  const listen = (target, type, fn, passive = false) =>
    target.addEventListener(type, fn, { capture: true, signal, passive });
  function update(id, bit) {
    if (bit) owners.set(id, bit & 255);
    else owners.delete(id);
    let next = 0;
    for (const mask of owners.values()) next |= mask;
    pressed |= next & ~held;
    held = next;
  }
  function reset() {
    owners.clear();
    held = pressed = 0;
  }
  // Embedded views can report only a mouse even on a small touch screen.
  const wideMouse = view.matchMedia?.('(min-width: 960px) and (orientation: landscape) and (hover: hover) and (pointer: fine)');
  function layout() {
    reset();
    canvas.hearthroomCompact = view.navigator?.maxTouchPoints === 0 && !!wideMouse?.matches;
  }
  layout();
  if (wideMouse) listen(wideMouse, 'change', layout);
  function syncSound() {
    const silent = !unlocked || muted || paused || doc.hidden;
    if (master) master.gain.value = silent ? 0 : 1;
    setMuted(silent);
  }
  function unlock(event) {
    if (!event.isTrusted) return;
    if (!unlocked) {
      unlocked = true;
      if (view.AudioContext) {
        try {
          context = new view.AudioContext();
          master = context.createGain();
          master.connect(context.destination);
        } catch { /* continue silently on browsers without a usable output */ }
      }
      syncSound();
    }
    if (context?.state === 'suspended') context.resume().catch(() => {});
  }
  canvas.hearthroomTone = (hz, ms) => {
    if (!master || !master.gain.value || context.state !== 'running' || !(hz > 0 && ms > 0)) return;
    const source = context.createOscillator(), volume = context.createGain();
    const now = context.currentTime, end = now + Math.min(ms, 2000) / 1000;
    source.frequency.value = Math.min(16000, hz);
    volume.gain.setValueAtTime(.08, now);
    volume.gain.exponentialRampToValueAtTime(.0001, end);
    source.connect(volume).connect(master);
    source.start(now);
    source.stop(end);
  };
  const blocked = () => canvas.hearthroomEditing || paused || doc.hidden || doc.querySelector?.('dialog[open], [aria-modal="true"]:not([hidden])');
  canvas.hearthroomInput = (consume = 1) => {
    if (blocked()) reset();
    const bits = held | (pressed << 8);
    if (consume) pressed = 0;
    return bits;
  };
  listen(view, 'keydown', event => {
    if (blocked() || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || doc.activeElement !== canvas) return;
    const bit = controls.keys?.[event.code];
    if (!Number.isInteger(bit)) return;
    event.preventDefault();
    if (!event.repeat) {
      unlock(event);
      update(event.code, bit);
    }
  });
  listen(view, 'keyup', event => update(event.code, 0));
  function point(event) {
    const r = canvas.getBoundingClientRect();
    const x = event.clientX - r.left, y = event.clientY - r.top;
    const inside = x >= 0 && x < r.width && y >= 0 && y < r.height;
    // Retain ownership while sliding across a neutral zone.
    const bit = inside ? controls.hitTest?.(x, y, r.width, r.height, event.type, canvas.hearthroomCompact) : 0;
    update(event.pointerId, bit || 0);
    if (!bit) owners.set(event.pointerId, 0);
  }
  listen(canvas, 'pointerdown', event => {
    if (event.button !== 0 || blocked()) return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    unlock(event);
    point(event);
  });
  listen(canvas, 'pointermove', event => {
    if (owners.has(event.pointerId) && !blocked()) point(event);
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    listen(canvas, type, event => update(event.pointerId, 0));
  }
  listen(view, 'blur', reset);
  listen(canvas, 'blur', reset);
  listen(doc, 'visibilitychange', reset);
  listen(doc, 'pointerdown', e => { if (e.target !== canvas) reset(); });
  if (!doc.hidden && (doc.activeElement === doc.body || !doc.activeElement)) canvas.focus({preventScroll:true});
  signal.addEventListener('abort', () => {
    reset();
    if (master) master.disconnect();
    context?.close().catch(() => {});
    delete canvas.hearthroomTone;
    delete canvas.hearthroomInput;
    delete canvas.hearthroomCompact;
  }, { once:true });
  return {
    pause(flag) { paused = flag; if (flag) reset(); syncSound(); },
    mute(flag) { muted = flag; syncSound(); },
    reset,
  };
}

const liveClients = new WeakSet();
const leaving = new WeakSet();
function stopRequests(canvas) {
  leaving.add(canvas);
  delete canvas.hearthroomRequest;
  delete canvas.hearthroomStage;
}

// One transport per canvas. All SDK dispatch and authorization stay in the shared bridge and SDK.
export function attachUnityStage(sdk, ctx, send, createBridge, createText) {
  const { canvas, signal } = ctx;
  const starting = new Set();
  const subscribed = new Set(), watched = new Set(), pending = new Map();
  let text, roomEvent, refreshRoom, native = false, next = 0, paused = false;
  const active = () => !signal.aborted;
  function notify(packet) {
    if (!active()) return;
    const {op,id,name,json} = packet;
    // An inline SDK error must not outrun assignment of the returned C# id.
    // Keep the invocation itself synchronous for user gestures.
    if (op === 'done' && starting.has(id)) {
      queueMicrotask(() => notify(packet));
      return;
    }
    if (op === 'event') {
      if (name === 'back' || name === 'stage:close' || name === 'dispose') stopRequests(canvas);
      if (watched.has(name)) roomEvent(name,JSON.parse(json));
      if (subscribed.has(name)) send({kind:'stage:event',name,json});
    } else if (op === 'delta') {
      send({kind:'stage:delta',id,piece:packet.piece,text:packet.text});
    } else if (op === 'done') {
      const job = pending.get(id);
      if (job) {
        pending.delete(id);
        if (packet.ok) job.resolve(JSON.parse(json));
        else job.reject(Object.assign(new Error(packet.code),{
          code:packet.code === 'ROUTE_CHANGED' ? 'ROOM_CHANGED' : packet.code,
        }));
      } else if (typeof id === 'number') {
        send({kind:'reply',id,ok:packet.ok,code:packet.code || '',json,
          data:JSON.stringify(packet.data ?? null)});
      }
    }
  }
  // SDK conversation:switch scopes the shared bridge. The Web adapter also
  // advances ctx.epoch on a local save restore, which must not orphan a batch.
  const bridge = createBridge({sdk,active,notify});
  function subscribe(group, name) {
    if (group.has(name)) return true;
    const first = !watched.has(name) && !subscribed.has(name);
    group.add(name); // Some events replay synchronously.
    if (!first || bridge.subscribe(name)) return true;
    group.delete(name);
    return false;
  }
  function nativeText() {
    return text ??= createText({root:ctx.root,
      onEditing(flag) {
        if (!active()) return;
        canvas.hearthroomEditing = flag;
        send({kind:'stage:editing',flag});
      },
      onEvent({type,value}) {
        if (active()) send({kind:'stage:text',name:type,text:value});
      },
    });
  }
  function request(op,id,key,json,flags) {
    if (!active() || leaving.has(canvas)) return 0;
    switch (op) {
      case 'version': native = true; return bridge.bridgeVersion;
      case 'call':
        if (starting.has(id)) return 0;
        starting.add(id);
        try { return Number(bridge.call(id,key,json,!!(flags & 1),{managed:!!(flags & 2)})); }
        finally { starting.delete(id); }
      case 'cancel': return Number(bridge.cancel(id));
      case 'subscribe': return Number(subscribe(subscribed,key));
      case 'unsubscribe':
        if (!subscribed.delete(key)) return 0;
        return Number(watched.has(key) || bridge.unsubscribe(key));
      case 'open':
      case 'show':
        if (paused) return 0;
        try {
          const options = JSON.parse(json);
          if (op === 'open') nativeText().open(options);
          else nativeText().show(options);
          return 1;
        } catch { return 0; }
      case 'hide': text?.hide(); return 1;
      case 'close': text?.close(); return 1;
      default: return 0;
    }
  }
  liveClients.add(canvas);
  canvas.hearthroomStage = request;
  canvas.addEventListener('click', event => {
    if (!event.isTrusted || !active() || paused) return;
    const r=canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const xy = {x:(event.clientX-r.left)/r.width,y:(event.clientY-r.top)/r.height};
    if (native) send({kind:'stage:tap',...xy});
    if (roomEvent) send({kind:'room:tap',...xy});
  },{capture:true,signal});
  signal.addEventListener('abort',()=>{
    liveClients.delete(canvas);
    delete canvas.hearthroomStage;
    delete canvas.hearthroomEditing;
    pending.clear();
    watched.clear();
    subscribed.clear();
    bridge.clear();
    text?.destroy();
  },{once:true});
  return {
    request,
    rooms(names, receive, refresh) {
      refreshRoom = refresh;
      roomEvent = receive;
      for (const name of names) subscribe(watched,name);
    },
    legacy(method, params) {
      const id = 'room-' + (++next);
      return new Promise((resolve,reject) => {
        pending.set(id,{resolve,reject});
        try {
          if (bridge.call(id,method,JSON.stringify(params))) return;
          throw Object.assign(new Error('NOT_SUPPORTED'),{code:'NOT_SUPPORTED'});
        } catch (error) { pending.delete(id); reject(error); }
      });
    },
    pause() { paused=true; text?.close(); bridge.pause(); },
    async resume() {
      paused=false;
      await bridge.resume();
      // A room:data frame can resolve a turn without any membership change.
      if (active() && !paused && !leaving.has(canvas)) refreshRoom?.();
    },
    reset() { text?.close(); text?.hide(); },
  };
}

// Created on the first C# room request. Only the current mount receives events.
export function attachRooms(sdk, { signal }, send, createTurns, transport) {
  const caps = () => sdk?.capabilities?.() ?? {};
  const room = caps().rooms && sdk.room;
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const call = transport.legacy;
  let generation = 0, current = '', turns;
  function sync() {
    const info = room && room.info();
    const identity = info ? JSON.stringify([info.code,info.self]) : '';
    if (identity === current) return;
    current = identity;
    generation++;
    turns?.destroy();
    turns = undefined;
    if (info && createTurns) turns = createTurns({sdk,secretPicks:true,hideOffline:false});
  }
  function actorLeft(turn, members) {
    return turn.actors.some(id => !members.some(m => !m.spectator && m.id === id));
  }
  function snapshot() {
    if (!room) return {available:false,connection:'closed'};
    const info = room.info();
    const result = {available:true,pending:room.pending(),connection:room.connection(),
      roomAi:!!caps().roomAi, roomAsk:!!caps().roomAsk};
    if (!info) return result;
    Object.assign(result,{code:info.code,self:info.self,host:info.host,
      members:room.members(),lead:room.lead.get(),aiStatus:room.ai?.status?.()});
    if (turns) {
      const t=turns.snapshot();
      const left=actorLeft(t,result.members);
      const picks=!left && t.status==='resolved' && t.lastResolution?.picks;
      result.turn={actorLeft:left,stepId:t.stepId,round:t.round,status:t.status,canSubmit:t.canSubmit,
        submitted:t.mySubmitted, picks:picks ? Object.entries(picks).map(([id,value]) =>
          ({id,json:JSON.stringify(value)})) : []};
    }
    return result;
  }
  if (room) sync();
  transport.rooms(room ? ['room:change','room:message','room:data','room:lead','room:end','room:ai'] : [],
    (kind,data) => {
      sync();
      send({kind,room:snapshot(),json:JSON.stringify(data)});
    }, () => {
      if (!room) return;
      sync();
      send({kind:'room:change',room:snapshot(),json:'null'});
    });
  signal.addEventListener('abort',()=>{
    generation++;
    turns?.destroy();
  },{once:true});

  return async function request(q) {
    if (signal.aborted) fail('unmounted');
    if (q.op==='watch') return {room:snapshot()};
    if (!room) fail('NOT_SUPPORTED');
    sync();
    const start=generation;
    const enter=q.op==='create'||q.op==='join'||q.op==='leave';
    if (!enter) {
      if (!room.info()) fail('NOT_IN_ROOM');
      if (room.connection()!=='online') fail('OFFLINE');
    }
    const members=q.defaultMembers ? undefined : q.members;
    const readers=q.defaultReaders ? undefined : q.readers;
    const to=members === undefined ? (q.to === undefined ? 'everyone' : q.to) : members;
    const ids=list => Array.isArray(list) && list.length && list.every(id=>typeof id==='string' && id.trim());
    if (['text','action','run'].includes(q.op) && to!=='everyone' && to!=='lead' && !ids(to)) fail('INVALID_ARGS');
    const options={ifVersion:q.version || null};
    let result;
    switch(q.op) {
      case 'create': {
        const settings={capacity:q.capacity};
        if (q.manual) settings.lead='manual';
        result=await call('room.create',{options:settings});
        break;
      }
      case 'join': result=await call('room.join',room.pending() ? {} : {options:{code:q.code.trim().toUpperCase()}}); break;
      case 'invite': result=await call('room.open',{panel:'invite'}); break;
      case 'link': result=await call('room.link',{}); break;
      case 'leave': result=await call('room.leave',{}); break;
      case 'text': result=await call('room.send',{options:{text:q.text,to}}); break;
      case 'action': result=await call('room.send',{options:{data:JSON.parse(q.json),to}}); break;
      case 'messages': result=await call('room.messages',{options:{after:q.after,limit:200}}); break;
      case 'read': return {room:snapshot(),json:JSON.stringify(room.data.get(q.key)),version:room.data.version(q.key)};
      case 'write':
        if (readers !== undefined) {
          if (!ids(readers)) fail('INVALID_ARGS');
          options.readers=readers;
        }
        result=await call('room.data.set',{key:q.key,value:JSON.parse(q.json),options});
        break;
      case 'remove': result=await call('room.data.remove',{key:q.key,options}); break;
      case 'pass': result=await call('room.lead.pass',{memberId:q.member}); break;
      case 'release': result=await call('room.lead.release',{}); break;
      case 'claim': result=await call('room.lead.claim',{}); break;
      case 'run':
      case 'ask': {
        const personal=q.op==='ask';
        if (!(personal ? caps().roomAsk : caps().roomAi)) fail('NOT_SUPPORTED');
        if (!personal && !room.lead.get().self) fail('NOT_ALLOWED');
        const args={step:q.step};
        if (q.retry) args.retry=q.retry;
        if (!personal) args.to=to;
        const vars=JSON.parse(q.json);
        result=await call(personal ? 'room.ai.ask' : 'room.ai.run',{context:q.context,vars,options:args});
        break;
      }
      case 'startTurn': {
        if (!turns) fail('NOT_SUPPORTED');
        const active=turns.snapshot();
        if (active.status==='open' && !actorLeft(active,room.members())) fail('CONFLICT');
        result=await turns.startStep({mode:'simultaneous',actors:q.members});
        break;
      }
      case 'submit':
        if (!turns) fail('NOT_SUPPORTED');
        result=await turns.submit(JSON.parse(q.json),{stepId:q.stepId});
        break;
      default: fail('invalid_message');
    }
    if (signal.aborted) fail('unmounted');
    sync();
    if (!enter && start!==generation) fail('ROOM_CHANGED');
    return {room:snapshot(),json:JSON.stringify(result),version:result?.version};
  };
}

// Capture the factory from this script's load callback. Each build owns its own loader.
function loadFactory(canvas, src, signal) {
  return new Promise((resolve, reject) => {
    const doc = canvas.ownerDocument;
    const tag = doc.createElement('script');
    const abort = () => finish(null, 'unmounted');
    function finish(factory, code) {
      signal.removeEventListener('abort', abort);
      tag.onload = tag.onerror = null;
      tag.remove();
      if (typeof factory === 'function') resolve(factory);
      else reject(failure(code));
    }
    const previous = doc.defaultView.createUnityInstance;
    tag.src = src;
    tag.onload = () => {
      const factory = doc.defaultView.createUnityInstance;
      finish(factory === previous ? null : factory, 'invalid_loader');
    };
    tag.onerror = () => finish(null, 'loader_failed');
    signal.addEventListener('abort', abort, { once: true });
    doc.head.append(tag);
  });
}

function startupFailure(cause) {
  const text = String(cause?.message ?? cause);
  return failure(/out of memory|cannot enlarge memory|could not allocate memory|allocation failed|insufficient memory|memory access out of bounds.*oom/i.test(text)
    ? 'out_of_memory' : 'load_failed');
}

function releaseSurface(canvas) {
  const gl = canvas.getContext?.('webgl2');
  if (gl && !gl.isContextLost?.()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.width = canvas.height = 0;
}

async function quitPlayer(instance, canvas) {
  try { await instance?.Quit?.(); }
  finally { releaseSurface(canvas); }
}

function startPlayer(create, canvas, config, progress, signal) {
  // Some Web loaders only report a failed framework download through showBanner.
  // Keep the failed attempt separate from any player created after a retry.
  return new Promise((resolve, reject) => {
    const cleanups = [];
    let failed = false, started = false;
    function cleanBoot() {
      for (const off of cleanups.splice(0)) {
        try { off(); } catch { /* other hooks must still run */ }
      }
      releaseSurface(canvas);
    }
    Object.defineProperty(cleanups, 'push', {
      value(...callbacks) {
        const length = Array.prototype.push.apply(this, callbacks);
        // An in-flight framework can register more resources after abort.
        // Let the registration finish before running its deinitializer.
        if (failed) queueMicrotask(cleanBoot);
        return length;
      },
    });
    const abort = () => fail(signal.reason || failure('unmounted'));
    signal.addEventListener('abort', abort, { once:true });
    function fail(reason) {
      if (started || failed) return;
      failed = true;
      signal.removeEventListener('abort', abort);
      reject(signal.aborted ? reason : startupFailure(reason));
      // A failed boot has no player to Quit. Release only this loader's hooks.
      cleanBoot();
    }
    try {
      Promise.resolve(create(canvas, {
        ...config,
        deinitializers: cleanups,
        // Replaced by the framework when available. Early cleanup also calls it.
        disableAccessToMediaDevices() {},
        showBanner(text, type) { if (type === 'error') fail(text); },
      }, progress)).then(instance => {
        if (failed) {
          // Unity may need another frame to finish Quit. Startup cleanup may
          // have cancelled that frame already, so release the surface here.
          try { return instance?.Quit?.(); }
          finally { cleanBoot(); }
        }
        signal.removeEventListener('abort', abort);
        started = true;
        resolve(instance);
      }, fail).catch(fail);
    } catch (error) { fail(error); }
  });
}

async function unityPlayer(ctx, options, sdk) {
  const { canvas, urls, signal, message, progress } = ctx;
  if (!urls.loader || !urls.data || !urls.framework || !urls.wasm) throw failure('asset_missing');
  if (options.threads) throw failure('threads_unsupported');
  const probe = canvas.ownerDocument.createElement('canvas');
  if (probe.getContext) {
    const gl = probe.getContext('webgl2');
    if (!gl) throw failure('webgl2_unsupported');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const create = await loadFactory(canvas, urls.loader, signal);
  if (signal.aborted) throw failure('unmounted');
  let player;
  const queue = [];
  const bridge = options.bridge !== false;
  function send(packet, epoch = ctx.epoch) {
    if (!bridge || signal.aborted || (leaving.has(canvas) && packet.kind !== 'stage:event')) return;
    if (!player) { queue.push({ packet, epoch }); return; }
    if (epoch !== ctx.epoch) {
      packet = { kind: 'reply', id: packet.id, ok: false, code: 'route_changed' };
    }
    player.SendMessage('Hearthroom', 'Receive', JSON.stringify(packet));
  }
  let stage, rooms, pauseRevision = 0;
  let replay = Promise.resolve();
  function platform() {
    return stage ??= attachUnityStage(sdk,ctx,send,createPlatformBridge,createStageText);
  }
  async function request(id, raw) {
    if (signal.aborted || leaving.has(canvas)) return;
    try {
      const req = JSON.parse(raw);
      if (req.type === 'room') {
        rooms ??= attachRooms(sdk,ctx,send,options.createRoomTurns,platform());
        const epoch = ctx.epoch;
        const response = await rooms(req);
        send({kind:'reply',id,ok:true,...response},epoch);
        return;
      }
      const pending = message(req);
      const epoch = ctx.epoch;
      const result = await pending;
      const failed = result.rows?.find(row => row.status !== 'applied' && row.status !== 'fallback');
      send({ kind: 'reply', id, ok: result.ok !== false && !failed,
        code: failed?.status ?? result.reason ?? (result.ok === false ? 'declined' : ''),
        state: JSON.stringify(result.state), rows: JSON.stringify(result.rows ?? []) }, epoch);
    } catch (error) {
      send({ kind: 'reply', id, ok: false, code: error?.code || 'invalid_message' });
    }
  }
  if (bridge) {
    canvas.hearthroomRequest = request;
    canvas.hearthroomStage = (...args) => platform().request(...args);
    canvas.hearthroomRoomGame = !!options.roomGame;
  }
  signal.addEventListener('abort', () => {
    delete canvas.hearthroomRequest;
    delete canvas.hearthroomStage;
    delete canvas.hearthroomRoomGame;
    queue.length = 0;
  }, { once: true });
  // Button-only games can use native browser clicks, including taps. Do not
  // preventDefault here: that would suppress the compatibility mouse events.
  if (options.tapOnly === true || options.controls) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      canvas.addEventListener(type, event => event.stopImmediatePropagation(),
        { capture: true, passive: true, signal });
    }
  }
  const input = options.controls && attachControls(canvas, options.controls, signal,
    flag => send({ kind:'mute', flag }));
  player = await startPlayer(create, canvas, {
    dataUrl: urls.data, frameworkUrl: urls.framework, codeUrl: urls.wasm,
    companyName: options.companyName, productName: options.productName, productVersion: options.productVersion,
    matchWebGLToCanvasSize: false,
  }, progress, signal);
  if (!player?.SendMessage || !player?.Quit) {
    await quitPlayer(player, canvas);
    throw failure('invalid_player');
  }
  try { for (const { packet, epoch } of queue.splice(0)) send(packet, epoch); }
  catch (error) { await quitPlayer(player, canvas); throw error; }

  return {
    onEvents(events) { send({ kind: 'events', events: JSON.stringify(events) }); },
    rebuild(state) { send({ kind: 'state', state: JSON.stringify(state) }); },
    pause() {
      pauseRevision++;
      stage?.pause();
      input?.pause(true);
      send({ kind:'pause', flag:true });
    },
    resume() {
      const revision = ++pauseRevision;
      const current = () => revision === pauseRevision && !signal.aborted && !leaving.has(canvas);
      function ready() {
        input?.pause(false);
        send({ kind:'pause', flag:false });
      }
      if (!stage) return ready();
      // A previous room replay can still be pending after another pause.
      replay = replay.then(async () => {
        if (!current()) return;
        await stage.resume();
        if (current()) ready();
      });
    },
    restoreTransient() { stage?.reset(); input?.reset(); },
    setMuted(flag) { if (input) input.mute(flag); else send({ kind: 'mute', flag }); },
    dispose() { return quitPlayer(player, canvas); },
  };
}

export function createUnityAdapter({ sdk, files, options = {}, returnEntry = true }) {
  // The Web loader subscribes on every mount. SDKs without unsubscribe need
  // only one listener per event, pointing to the current mount.
  const handlers = new Map();
  const host = {
    on(name, close) {
      let slot = handlers.get(name);
      if (!slot) {
        slot = {};
        handlers.set(name, slot);
        sdk?.on?.(name, () => {
          if (name === 'stage:close' && sdk.stage?.visible?.()) return;
          const leave = slot.close;
          if (!leave) return;
          if (!liveClients.has(adapter.canvas)) return leave();
          // Let the native bridge finish its exit notification synchronously.
          stopRequests(adapter.canvas);
          queueMicrotask(leave);
        });
      }
      slot.close = close;
      return () => { if (slot.close === close) slot.close = null; };
    },
  };
  const adapter = createWebAdapter({ sdk:host, files, options, loader: ctx => unityPlayer(ctx, options, sdk) });
  const { mount, unmount } = adapter;
  const entry = createReturnEntry({
    sdk, enabled: returnEntry, mount, unmount, mounted: () => !!adapter.canvas,
  });
  adapter.mount = entry.mount;
  adapter.unmount = () => {
    entry.forget();
    unmount();
  };
  return adapter;
}
