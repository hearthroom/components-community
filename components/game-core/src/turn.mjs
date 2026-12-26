import { directJournal } from './direct.mjs';
import { byteLength, canonical, clone, executionId } from './state.mjs';
import { contextKey, readHistory, readPages } from './saves.mjs';
import { markNotSent, turnError } from './errors.mjs';

// What a context step's AI got wrong after its repairs, kept on the row (row.toolError).
const TOOL_ERRORS = new Set(['tool_missing', 'wrong_tool', 'invalid_tool_args', 'command_rejected']);
// Why the platform says a model call failed, kept on the row (row.reason) for the status line.
const MODEL_REASONS = new Set(['output_limit', 'forced_tool_missing', 'service_unavailable']);

const MAX_STEPS = 16;
const REPAIR_HINT_MAX_BYTES = 1000;
const USER_CANCEL = Symbol('player cancelled');
const RECONCILE_ATTEMPTS = 2;
const modelFailures = new Set(['interrupted', 'stopped', 'failed', 'moderated', 'discarded']);
const deniedBeforeSend = new Set(['UNAUTHORIZED', 'INVALID_ARGS', 'NOT_SUPPORTED', 'BUSY',
  'PAUSED', 'RATE_LIMITED', 'tool_mode_unsupported']);
// The server stopped answering (a 5xx or a dropped connection). Once a turn has sent something,
// a save that fails this way must not end the turn: the turn is kept so it can be checked
// or retried on the same idempotency key.
const TRANSIENT = new Set(['NETWORK', 'RATE_LIMITED']);
const admissionRefusals = new Set(['INSUFFICIENT', 'CHARGE_LIMIT', 'LIMIT_REACHED', 'PAUSED', 'RATE_LIMITED',
  'BUSY', 'CONFLICT', 'INVALID_ARGS', 'NOT_SUPPORTED', 'CONTEXT_UNAVAILABLE', 'MODEL_UNSUPPORTED', 'BATCH_CLOSED']);

function platformReason(response) {
  return MODEL_REASONS.has(response.reasonCode) ? response.reasonCode
    : MODEL_REASONS.has(response.reason) ? response.reason : null;
}

function repairCount(step) {
  return Number.isFinite(step.repair) ? Math.min(2, Math.max(0, Math.trunc(step.repair))) : 1;
}

function waitHint(error) {
  const reason = error?.code ?? error?.error;
  if (reason !== 'PAUSED' && reason !== 'RATE_LIMITED') return {};
  const retryAfter = Math.ceil(Number(error?.data?.retryAfter ?? error?.retryAfter));
  return Number.isSafeInteger(retryAfter) && retryAfter > 0 ? { retryAfter } : {};
}

function mainReply(history, operation, matchesUser) {
  if (!operation.conversationKey || history?.conversationKey !== operation.conversationKey ||
      !/^\d+$/.test(history.revision) || !/^\d+$/.test(operation.historyRevision) ||
      BigInt(history.revision) <= BigInt(operation.historyRevision)) return null;
  const tail = operation.historyTail === null ? -1 : history.items.findIndex((item) => item.id === operation.historyTail);
  if (operation.historyTail !== null && tail === -1) return null;
  const appended = history.items.slice(tail + 1);
  const users = appended.filter((item) => item.role === 'user' && matchesUser(item));
  if (users.length !== 1 || !users[0].complete) return null;
  const [user] = users;
  const replies = appended.slice(appended.indexOf(user) + 1).filter((item) => item.role === 'ai' && item.replyTo === user.id);
  return replies.length === 1 && replies[0].complete ? { user, reply: replies[0], revision: history.revision } : null;
}

function knownMainReply(history, operation) {
  const user = history?.items.find((item) => item.id === operation.userId && item.role === 'user');
  if (typeof user?.content !== 'string') return null;
  const match = mainReply(history, operation, (item) => item.content === user.content);
  return match?.user.id === operation.userId ? match : null;
}

function truncateUtf8(text, maxBytes) {
  if (byteLength(text) <= maxBytes) return text;
  let out = '';
  let used = 0;
  for (const ch of text) {
    const b = byteLength(ch);
    if (used + b > maxBytes) break;
    out += ch;
    used += b;
  }
  return out;
}

function formatRepairReason(raw, maxBytes = 240) {
  if (typeof raw !== 'string') return '';
  return truncateUtf8(raw.replace(/\s+/g, ' ').trim(), maxBytes);
}

function buildRepairHint(spec, expectedTool = null, fallbackError = null) {
  if (!spec || typeof spec !== 'object') return null;
  const expected = typeof expectedTool === 'string' && expectedTool.trim() ? expectedTool.trim() : null;
  if (spec.code === 'tool_missing' && spec.forced) {
    // The platform's forced_tool_missing covers no call, several calls and a call to a name that
    // is not declared, and does not say which: the line has to read right for all three.
    return expected
      ? `Call ${expected} exactly once, with every argument its schema requires.`
      : 'Call exactly one declared tool, with every argument its schema requires.';
  }
  if (spec.code === 'tool_missing') {
    return expected
      ? `No tool call was returned. Call ${expected} with valid arguments instead of replying with plain text.`
      : 'No tool call was returned. Call a declared tool with valid arguments instead of replying with plain text.';
  }
  if (spec.code === 'wrong_tool') {
    const called = formatRepairReason(spec.called, 64) || 'another tool';
    return expected
      ? `Called ${called} instead of ${expected}. Call ${expected} with valid arguments.`
      : `Called ${called}, which is not an available tool. Call a declared tool with valid arguments.`;
  }
  if (spec.code === 'invalid_tool_args') {
    const target = expected || formatRepairReason(spec.called, 64) || 'the required tool';
    const detail = formatRepairReason(spec.detail, 240);
    return detail
      ? `Arguments for ${target} were invalid: ${detail}. Call ${target} again with valid arguments matching its schema.`
      : `Arguments for ${target} failed schema validation. Call ${target} again with valid arguments matching its schema.`;
  }
  if (spec.code === 'command_rejected') {
    return formatRepairReason(spec.detail ?? fallbackError, 240) || 'Command rejected';
  }
  return null;
}

function materializeOperationVars(operation, repairError = null) {
  if (!operation?.vars) return operation?.vars;
  if (operation.vars.hgRepair !== undefined || !operation.repair) return operation.vars;
  const hint = buildRepairHint(operation.repair, operation.tool ?? null, repairError);
  return hint ? { ...operation.vars, hgRepair: hint } : operation.vars;
}

function contextAdmission(task, history) {
  const operation = task.inFlight;
  if (operation.vars.hg?.operation !== operation.key) return 'missing';
  const scopeKey = contextKey({ context: operation.context, instance: operation.instance });
  const after = task.position.contexts.find(({ key }) => key === scopeKey)?.seq ?? 0;
  const entries = history.contexts.find(scope => contextKey(scope) === scopeKey)?.entries ?? [];
  const matches = entries.filter((entry) => entry.seq > after && entry.role === 'user' &&
    entry.vars?.hg?.operation === operation.key);
  if (!matches.length) return 'missing';
  const expectedVars = materializeOperationVars(operation, task.repairError);
  if (matches.length === 1 && matches[0].callId && canonical(matches[0].vars) === canonical(expectedVars)) return 'accepted';
  return 'ambiguous';
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    function stop() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** One signal that follows several. AbortSignal.any is missing before Safari 17.4. */
function follow(...sources) {
  const link = new AbortController();
  const undo = [];
  function add(source) {
    if (!source) return;
    if (source.aborted) { link.abort(source.reason); return; }
    const pass = () => link.abort(source.reason);
    source.addEventListener('abort', pass, { once: true });
    undo.push(() => source.removeEventListener('abort', pass));
  }
  sources.forEach(add);
  return { signal: link.signal, add, stop: (reason) => link.abort(reason), release: () => { for (const off of undo) off(); } };
}

function abortError(message = 'Narration aborted') {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = 'ABORTED';
  return error;
}

function busyError(message = 'A turn is already running') {
  const error = new Error(message);
  error.code = 'BUSY';
  return error;
}

function raceAbort(promise, signal, toError) {
  if (signal.aborted) {
    Promise.resolve(promise).catch(() => {});
    return Promise.reject(toError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(toError());
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error) => { signal.removeEventListener('abort', onAbort); reject(signal.aborted ? toError() : error); },
    );
  });
}

export function turnSystem(runtime, saves, mainReplyTimeoutMs) {
  const { def, sdk, emit } = runtime;
  let proposed;
  let unsent;
  const direct = directJournal(runtime, saves);
  // This run is a retry that sends a request again. It keeps the first try's count, and like any
  // other retry it is saved before it is reported.
  let resending = false;
  let batchReceipt = null;
  let retryState = null;
  let cancelToken = 0;
  // Set while run, retry, resume or call is under way: aborted by stop(). Unlike a cancelled
  // turn, a stopped one waits for the platform to settle the call it stopped.
  let stopControl = null;
  let underWay = 0;
  let controller;
  let liveTurn;
  let persistedInFlightKey = null;
  let persistedLiveToken = null;
  let inFlightWasPersisted = false;
  let activeNarration = null;
  let lastNarrationPacket = Promise.resolve();
  // A turn whose outcome is unknown and whose journal could not be saved (the server was down
  // for the call and for the save after it). pending() and resume() use it like a saved journal,
  // for this conversation and this page only.
  // Requests this page sent itself: another tab retrying the same turn sends on the same
  // game line, so the line alone does not tell this page's calls from that tab's.
  const sentOperations = runtime.sentOperations = new Set();
  let unsaved = null;
  // The turn of a check that ends nothing it is not sure of: resume({ keep: true }).
  let keeping = null;
  let wakeMain;
  let wakeMainPhase;
  const calls = [];
  sdk.on?.('message:done', (message) => wakeMain?.(message));
  sdk.on?.('generation:phase', () => wakeMainPhase?.());

  function abortActiveNarration(reason = 'cancelled') {
    const current = activeNarration;
    if (!current) return null;
    activeNarration = null;
    current.reason = reason;
    current.controller.abort();
    return current;
  }
  const stopping = () => Boolean(stopControl?.signal.aborted);
  const stoppable = (fn) => async (...args) => {
    if (!underWay++) stopControl = new AbortController();
    try { return await fn(...args); } finally { if (!--underWay) stopControl = null; }
  };
  /** Stop what is on its way, as the player's stop in the platform's call list does: it settles at
   * what it used, an answer already there is kept, and nothing more is sent. The turn ends on that
   * step. Returns false when there is nothing to stop; true means nothing unsent goes out. */
  function stop() {
    if (runtime.disposed) return false;
    const current = [activeNarration?.stop, stopControl].filter(Boolean);
    for (const control of current) control.abort();
    // At once: a page opened after this one must not go on by itself, also when the stop reached
    // neither the platform nor the save before this page went.
    runtime.presence.own.clear();
    return current.length > 0;
  }
  function clearRetryable() {
    retryState = null;
  }
  function currentRetryState() {
    if (!retryState || runtime.disposed || runtime.busy || runtime.progressLock || !runtime.routeReady) return null;
    if (retryState.epoch !== runtime.epoch || retryState.revision !== runtime.revision) return null;
    if (pending()) return null;
    return retryState;
  }
  function restoreRetryable(meta) {
    if (!meta || !Array.isArray(meta.steps) || !meta.steps.length) { retryState = null; return; }
    if (typeof meta.execution !== 'string' || !meta.execution ||
        !Number.isSafeInteger(meta.turn) || meta.turn < 1 || !Number.isSafeInteger(meta.baseOffset) || meta.baseOffset < 0) {
      retryState = null;
      return;
    }
    if (meta.steps.some((item) => getStep(item.step)?.version !== item.version)) {
      retryState = null;
      return;
    }
    retryState = {
      epoch: runtime.epoch,
      revision: runtime.revision,
      execution: meta.execution,
      turn: meta.turn,
      steps: clone(meta.steps),
      baseOffset: meta.baseOffset,
      retryCount: Number.isSafeInteger(meta.retryCount) && (meta.retryCount > 0 || meta.resend || meta.unsent && meta.maxCharge == null) ? meta.retryCount : 1,
      ...(meta.resend ? { resend: clone(meta.resend) } : {}),
      ...(meta.unsent === true ? { unsent: true } : {}),
      maxCharge: Number.isSafeInteger(meta.maxCharge) ? meta.maxCharge : null,
      error: typeof meta.error === 'string' ? meta.error : null,
      ...(meta.reason === 'context_full' || MODEL_REASONS.has(meta.reason) ? { reason: meta.reason } : {}),
      ...(TOOL_ERRORS.has(meta.toolError) ? { toolError: meta.toolError } : {}),
      channel: meta.channel === 'main' ? 'main' : 'context',
      charge: meta.charge === 'none' || meta.charge === 'some' || meta.charge === 'unknown' ? meta.charge : 'unknown',
      ...(['none', 'some', 'unknown'].includes(meta.stepCharge) ? { stepCharge: meta.stepCharge } : {}),
    };
  }
  function exportRetryable() {
    const saved = currentRetryState();
    if (!saved) return null;
    return clone({
      execution: saved.execution,
      turn: saved.turn,
      steps: saved.steps,
      baseOffset: saved.baseOffset,
      retryCount: saved.retryCount,
      ...(saved.resend ? { resend: saved.resend } : {}),
      ...(saved.unsent ? { unsent: true } : {}),
      maxCharge: saved.maxCharge,
      error: saved.error,
      ...(saved.reason ? { reason: saved.reason } : {}),
      ...(saved.toolError ? { toolError: saved.toolError } : {}),
      channel: saved.channel,
      charge: saved.charge ?? 'unknown',
      ...(saved.stepCharge ? { stepCharge: saved.stepCharge } : {}),
    });
  }
  function retryable() {
    const saved = currentRetryState();
    if (!saved) return null;
    return clone({
      turn: saved.turn,
      steps: saved.steps,
      offset: saved.baseOffset,
      retryCount: saved.retryCount,
      ...(saved.unsent ? { unsent: true } : {}),
      error: saved.error,
      ...(saved.reason ? { reason: saved.reason } : {}),
      ...(saved.toolError ? { toolError: saved.toolError } : {}),
      channel: saved.channel,
      charge: saved.charge ?? 'unknown',
      ...(saved.stepCharge ? { stepCharge: saved.stepCharge } : {}),
    });
  }
  runtime.clearRetryable = clearRetryable;
  runtime.restoreRetryable = restoreRetryable;
  runtime.exportRetryable = exportRetryable;
  runtime.abortNarration = abortActiveNarration;

  const getStep = (name) => def.steps && Object.hasOwn(def.steps, name) ? def.steps[name] : undefined;
  const code = (error) => error?.code ?? 'NETWORK';

  function taskScopes(task) {
    const scopes = [];
    if (task?.inFlight?.channel === 'context') {
      scopes.push({ context: task.inFlight.context, instance: task.inFlight.instance ?? '', source: 'card' });
    }
    for (const item of task?.steps ?? []) {
      const step = getStep(item.step);
      if (step?.channel === 'context') {
        scopes.push({ context: step.context, instance: item.instance ?? '', source: 'card' });
      }
    }
    return scopes;
  }

  function resultOf(task) {
    return {
      rows: clone(task.rows),
      charged: task.rows.some((row) => row.charged === null) ? null :
        task.rows.reduce((sum, row) => sum + row.charged, 0),
    };
  }

  function requiredCapability(step) {
    const supports = runtime.capabilities();
    const required = [...(def.requires ?? []), 'contexts'];
    if (step.channel === 'main' && step.tool) required.push('cardTools');
    return required.find((capability) => !supports[capability]);
  }

  async function vars(step, input, { repair, task, operation, allowCheckpoint = false } = {}) {
    const state = clone(runtime.machine.state);
    // Only a game that declares definition.channel gets the third argument: older cards give
    // their own vars more parameters (vars(state, input, lang)) and must keep their defaults.
    const env = def.channel ? [{ channels: runtime.channel?.hears(state) ?? false }] : [];
    const projected = step.vars?.(state, input, ...env) ??
      def.project?.(state, step.purpose) ?? {};
    const exec = task?.execution ?? runtime.execution;
    let hg = step.replay === 'none' ? null : await saves.packet(false, operation, undefined, exec);
    let frame;
    if (step.replay === 'none' || task?.compact && hg?.broken && !runtime.broken) {
      frame = await saves.turnFrame(task?.position);
      hg = { execution: exec, base: saves.baseline(frame), ...(operation ? { operation } : {}) };
      if (step.replay !== 'none') Object.assign(hg, { from: frame.machine.g + 1, through: frame.machine.g, commands: [] });
    } else if ((allowCheckpoint || task && !task.compact) && hg.broken) {
      hg = await saves.packet(true, operation, undefined, exec);
    }
    return { variables: clone({ ...projected, ...(repair ? { hgRepair: repair } : {}), hg }), frame };
  }

  async function plan(steps) {
    try { return await planTurn(steps); }
    catch (error) { throw markNotSent(error, 0); }
  }

  async function planTurn(steps) {
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    if (!runtime.routeReady) throw turnError('not_ready', 'Restore or start a new game first');
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) throw turnError('invalid_plan', 'Plan requires 1–16 steps');
    await runtime.probe();
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    const revision = runtime.revision;
    const epoch = runtime.epoch;
    const ordered = steps.map(({ step, input, instance }) => {
      const defStep = getStep(step);
      if (!defStep) throw turnError('invalid_plan', 'Unknown step');
      return { step, version: defStep.version, input: clone(input ?? null), ...(instance === undefined ? {} : { instance }) };
    });
    const pendingQuotes = [];
    const rows = [];
    for (const [index, item] of ordered.entries()) {
      const step = getStep(item.step);
      const missing = requiredCapability(step);
      const row = { step: item.step, channel: step.channel, ok: !missing, expectedCharge: null };
      rows.push(row);
      if (missing) {
        emit('capability:missing', { capability: missing, step: item.step });
        row.code = 'capability_missing';
      } else if (step.channel === 'context') {
        pendingQuotes.push({ index, request: {
          id: step.context, vars: (await vars(step, item.input, {
            operation: key({ execution: runtime.execution, turn: runtime.machine.turn + 1 }, index, 0),
          })).variables,
          ...(item.instance === undefined ? {} : { instance: item.instance }),
        } });
      }
    }

    let maxCharge = 0;
    let expiresAt = null;
    if (pendingQuotes.length) {
      let values;
      try {
        values = await sdk.context.quoteMany(pendingQuotes.map(({ request }) => request));
      } catch (error) {
        values = pendingQuotes.map(() => ({ ok: false, code: code(error), ...waitHint(error) }));
      }
      pendingQuotes.forEach(({ index }, offset) => {
        const result = values[offset];
        if (!result?.ok) {
          const refused = result?.code ?? 'NETWORK';
          Object.assign(rows[index], { ok: false, code: refused, ...waitHint(result),
            ...(runtime.channel?.full(refused, runtime.machine.state) ? { reason: 'context_full' } : {}) });
        }
        else {
          rows[index].expectedCharge = result.quote.expectedCharge;
          maxCharge += result.quote.maxCharge * (1 + repairCount(getStep(rows[index].step)));
          const expiry = result.quote.expiresAt;
          if (expiry && (expiresAt === null || Date.parse(expiry) < Date.parse(expiresAt))) expiresAt = expiry;
        }
      });
    }
    const quote = {
      id: executionId(), maxCharge, expiresAt, steps: rows,
      expectedCharge: rows.some((row) => row.expectedCharge === null) ? null :
        rows.reduce((sum, row) => sum + row.expectedCharge, 0),
    };
    if (runtime.epoch !== epoch || runtime.revision !== revision) throw turnError('quote_stale', 'Turn quote is stale');
    proposed = { quote, steps: ordered, epoch, revision };
    retryState = null;
    emit('turn:quote', { quote });
    return clone(quote);
  }

  async function metered(invoke, signal) {
    for (;;) {
      signal?.throwIfAborted();
      const now = Date.now();
      while (calls.length && calls[0] <= now - 60000) calls.shift();
      if (calls.length < 30) {
        calls.push(now);
        break;
      }
      await wait(calls[0] + 60000 - now, signal);
    }
    return invoke();
  }

  function key(task, offset, attempt) {
    const realOffset = typeof offset === 'number' ? (task.baseOffset ?? 0) + offset : offset;
    const parts = ['hg', def.id, task.execution, task.turn, realOffset, attempt];
    if (task.retryCount > 0) parts.push(`r${task.retryCount}`);
    return parts.join(':');
  }

  function row(task, offset, status, charged, settled, error) {
    const step = task.steps[offset].step;
    const channel = getStep(step).channel;
    const delivery = channel === 'main' && error === 'main_not_sent' ? 'not_sent' :
      channel === 'main' && status === 'unknown' ? 'unknown' : undefined;
    return { step, channel, status, charged, settled, ...(error ? { error } : {}), ...(delivery ? { delivery } : {}) };
  }

  // A step's own repair line (step.repairHint) says what this step needs, which the generic line
  // cannot: which kind, which fields. It is written into the sent vars, so a reload resends the
  // same words. A hook that throws or returns nothing leaves the generic line.
  function stepRepairHint(step, input, spec, repairError) {
    if (typeof step.repairHint !== 'function') return null;
    try {
      const hint = buildRepairHint(spec, step.tool ?? null, repairError);
      const text = step.repairHint(clone(runtime.machine.state), clone(input), { ...clone(spec), ...(hint ? { hint } : {}) });
      return typeof text === 'string' && text.trim() ? truncateUtf8(text.trim(), REPAIR_HINT_MAX_BYTES) : null;
    } catch {
      return null;
    }
  }

  function note(task, record) {
    task.rows.push(record);
    emit('turn:step', { ...record });
  }

  function fallback(step, item) {
    if (typeof step.fallback !== 'function') return null;
    const action = step.fallback(clone(runtime.machine.state), clone(item.input));
    return action ? runtime.commit(action.name, action.args, 'system') : null;
  }

  function adoptModel(step, result) {
    const tool = result.toolCall;
    const expected = typeof step.tool === 'string' && step.tool.trim() ? step.tool.trim() : null;
    if (!tool || typeof tool.name !== 'string' || !tool.name.trim()) {
      return { ok: false, error: 'tool_missing', repairSpec: { code: 'tool_missing' } };
    }
    if ((expected && tool.name !== expected) || (!tool.valid && tool.error === 'unknown_tool')) {
      const called = formatRepairReason(tool.name, 64);
      return {
        ok: false,
        error: 'wrong_tool',
        repairSpec: { code: 'wrong_tool', ...(called ? { called } : {}) },
      };
    }
    if (!tool.valid) {
      const called = formatRepairReason(tool.name, 64);
      const detail = formatRepairReason(tool.error, 240);
      return {
        ok: false,
        error: 'invalid_tool_args',
        repairSpec: {
          code: 'invalid_tool_args',
          ...(called ? { called } : {}),
          ...(detail ? { detail } : {}),
        },
      };
    }
    const committed = runtime.commit(tool.name, tool.args, 'model');
    if (committed.ok) return committed;
    return { ...committed, repairSpec: { code: 'command_rejected' } };
  }

  /** askedAgain: the player asked for this very request again. It may be running already or start
   * now, so a stop holds it back until it goes out, and reaches it from then on. */
  async function invokeContext(operation, signal, repairError = null, outcome = {}, askedAgain = false) {
    let submitted = Boolean(operation.recovery);
    let wentOut = false;
    const sendVars = materializeOperationVars(operation, repairError);
    // Nobody asked for this check: a page that turns to another chat, or closes the game, only stops
    // waiting for the answer. The call goes on, for the player's stop or cancel alone to end.
    const unasked = Boolean(keeping) && keeping === liveTurn?.task && operation.recovery;
    const invoke = async () => {
      // A call taken back is already running on the platform: it has to be taken back before it
      // can be stopped, so a stop reaches it only once it is. One asked for again is held back.
      const link = follow(unasked ? null : signal, operation.recovery && !askedAgain ? null : stopControl?.signal);
      const cancelled = () => { if (signal.reason === USER_CANCEL) link.stop(signal.reason); };
      if (unasked) signal.addEventListener('abort', cancelled, { once: true });
      try {
        const answer = metered(() => {
          // It waited for its turn under the page's own limit, and the page has gone on since.
          if (unasked) signal.throwIfAborted();
          submitted = true;
          wentOut = true;
          sentOperations.add(operation.key);
          if (!operation.recovery || askedAgain) runtime.presence.own.set(runtime.callsOfTurn());
          const running = sdk.context.run(operation.context, clone(sendVars), {
            ...(operation.batch ? { batch: operation.batch } : {}),
            ...(operation.tool ? { tool: operation.tool } : {}),
            ...(operation.instance === undefined ? {} : { instance: operation.instance }),
            idempotencyKey: operation.key,
            signal: link.signal,
          });
          if (operation.recovery && !askedAgain) link.add(stopControl?.signal);
          return running;
        }, link.signal);
        return await (unasked ? raceAbort(answer, signal, () => abortError('The page went on')) : answer);
      } finally { link.release(); signal?.removeEventListener('abort', cancelled); }
    };
    const attempts = operation.recovery ? 1 : RECONCILE_ATTEMPTS;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (signal?.aborted) {
        return submitted ? null : { status: 'admission_denied', error: 'cancelled', settled: true, charged: 0 };
      }
      // Whether the lost request arrived is not known, and sending it again could start it now.
      if (submitted && !operation.recovery && stopping()) return null;
      const heldBack = () => askedAgain && !wentOut && stopping();
      const stoppedAgain = { status: 'receipt_unavailable', error: 'stopped', settled: null, charged: null };
      if (heldBack()) return stoppedAgain;
      try {
        const response = await invoke();
        if (response.settled && Number.isSafeInteger(response.charged) && response.charged >= 0) return response;
        if (response.settled) outcome.noCharge = true;
      } catch (error) {
        if (!submitted && signal?.aborted) return { status: 'admission_denied', error: 'cancelled', settled: true, charged: 0 };
        if (!submitted && stopping()) return { status: 'admission_denied', error: 'stopped', settled: true, charged: 0 };
        // Stopped while it waited for its turn under the page's own rate limit.
        if (heldBack()) return stoppedAgain;
        const reason = code(error);
        if (admissionRefusals.has(reason)) {
          const refusal = { error: reason, ...waitHint(error) };
          return attempt === 0 && !operation.recovery
            ? { ...refusal, status: 'admission_denied', settled: true, charged: 0 }
            : { ...refusal, status: 'receipt_unavailable', settled: null, charged: null };
        }
        if (reason !== 'NETWORK') return null;
        // A failed transport can hide an accepted paid call. Reuse its key.
        outcome.network = true;
      }
    }
    return null;
  }

  function syncTaskState(task) {
    task.commands = runtime.rows.filter((command) => command.g > task.startG);
    task.carry = [...runtime.carry, ...runtime.rows].filter((command) => command.g <= task.startG && command.g > runtime.sentThrough);
    task.sentThrough = runtime.sentThrough;
    task.replayBaseline = runtime.base;
  }

  async function persist(task, epoch, options) {
    if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
    syncTaskState(task);
    await saves.writePending(task, options);
  }

  // What the earlier steps of this turn were charged: null while any of them is unsettled.
  function chargedSoFar(task) {
    let total = 0;
    for (const record of task.rows) {
      if (!Number.isSafeInteger(record.charged) || record.settled !== true) return null;
      total += record.charged;
    }
    return total;
  }

  // A turn refused while saving its journal never reaches the platform, so the page console is
  // the only place its reason shows up (a full save key went unseen for a day on 2026-12-18).
  async function persistBeforeSend(task, epoch) {
    try {
      return await persistJournalBeforeSend(task, epoch);
    } catch (error) {
      if (error?.message !== 'Conversation changed' && error?.name !== 'AbortError') {
        console.error('[game-core] Turn not sent: saving it before sending failed.', error?.code ?? '', error?.message ?? error);
      }
      throw markNotSent(error, chargedSoFar(task), notSentStep(task));
    }
  }

  async function persistJournalBeforeSend(task, epoch) {
    const hasRepair = task.steps.some((item) => repairCount(getStep(item.step) ?? {}) > 0);
    const reserve = task.compact && !task.spent && !task.rows.length && !task.commands?.length
      ? Math.max(1024, task.steps.length * 256 + 512) + (hasRepair ? 512 : 0)
      : 0;
    if (task.compact && task.maxCharge == null && task.inFlight?.channel === 'context') {
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      syncTaskState(task);
      await saves.validatePending(task, { reserve });
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      // Wait for one recoverable copy. With synchronous browser storage
      // the stage write can still overlap the call.
      if (runtime.slots || saves.recordFlat(task)) {
        const recorded = runtime.slots && await runtime.slots.recordTurn(task);
        retryState = null;
        return Boolean(runtime.slots) && recorded !== 'local';
      }
      // No slots or browser storage: use the normal durable journal.
    }
    try {
      await persist(task, epoch, { reserve });
      if (epoch === runtime.epoch) {
        persistedInFlightKey = task.inFlight?.key ?? '__main__';
        inFlightWasPersisted = true;
        retryState = null;
        return task.compact && task.maxCharge == null && task.inFlight?.channel === 'context';
      }
      // A known pre-send switch left a journal for the old conversation. Retire just that operation.
      await saves.writePending({ ...task, inFlight: null, stopReason: 'cancelled', offset: task.steps.length,
        ...(task.compact ? { completed: true } : {}) });
      throw turnError('conversation_changed', 'Conversation changed');
    } catch (error) {
      // This step never called the SDK. Release any unused reservation in its batch.
      if (task.batch) {
        try { await sdk.batch.close(task.batch); } catch { /* the reservation expires automatically */ }
        if (epoch === runtime.epoch && retryState && task.retryCount > 0) {
          retryState = { ...retryState, retryCount: task.retryCount + 1 };
        }
      }
      throw error;
    }
  }

  // stop() came before this step was sent: it ends the turn here like a stopped call, uncharged.
  function stoppedBeforeSend(task, offset, channel) {
    task.failedAt ??= { offset, error: 'stopped', channel };
    note(task, row(task, offset, 'stopped', 0, true, 'stopped'));
    return 'blocked';
  }

  // The platform answered this key, but the call is not on the list (charged: null when it did not
  // say what it cost): sending it again would only bring the same answer. Kept for the check that
  // follows, over any record of this call already written.
  function answeredBefore(task, charged) {
    if (task.inFlight) task.inFlight.charged = charged;
    persistedInFlightKey = null;
  }

  // What a confirmed retry needs to send the very same request, with the seats as they were then.
  // A repair's own words are put in here: the reason they were made from is not kept.
  function resendOf({ recovery: _recovery, recoveryRefused: _refused, retryAfter: _wait, error: _error, ...operation }, task) {
    return { operation: { ...operation, vars: materializeOperationVars(operation, task.repairError) }, contexts: task.position.contexts };
  }

  // A request asked for again was refused. While its call is not on the list nothing was charged
  // for it, so the turn stops like any refused one and can be retried, with the same request.
  async function refusedAgain(task, refusal, epoch) {
    const now = await captureAgainIfUnavailable(epoch, taskScopes(task));
    if (epoch !== runtime.epoch || !saves.positionMatches(task.position, now)) return 'unknown';
    if (hasLaterAdmission(task, now)) return 'stale';
    if (contextAdmission(task, now) !== 'missing') return refusal;
    // The seat or the key is taken for now, perhaps by this very request: it stays to be checked.
    if (refusal.error === 'BUSY') return 'unknown';
    if (refusal.error === 'CONFLICT') { answeredBefore(task, null); return 'unknown'; }
    return { ...refusal, status: 'admission_denied', settled: true, charged: 0 };
  }

  // askedAgain: the player has just asked for pendingOperation again. Never stored: after a reload
  // the player is asked anew.
  async function contextStep(task, step, item, offset, epoch, pendingOperation = null, askedAgain = false) {
    const signal = controller.signal;
    const repairs = pendingOperation?.attempt ?? repairCount(step);
    let repairSpec = null;
    // What the last answer got wrong when it was a tool problem (no call, the wrong tool, bad
    // arguments, a move the card refused), kept on the final failed row as toolError.
    let toolFailure = null;
    for (let attempt = pendingOperation?.attempt ?? task.attempt ?? 0; attempt <= repairs; attempt++) {
      toolFailure = null;
      let operation;
      if (pendingOperation) {
        operation = { ...pendingOperation, recovery: true };
      } else {
        if (signal.aborted) return 'stopped';
        if (stopping()) return stoppedBeforeSend(task, offset, 'context');
        // Seats that hear the card stream get what the game recorded since their last call.
        // Nothing was sent if that write fails: the step stops like a refused call, to retry.
        try {
          await orStopped(runtime.channel?.flush(clone(runtime.machine.state)));
        } catch (error) {
          if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
          const err = code(error) ?? 'NETWORK';
          task.failedAt ??= { offset, error: err, channel: 'context' };
          note(task, { ...row(task, offset, 'stopped', 0, true, err), ...waitHint(error) });
          return 'blocked';
        }
        if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
        if (signal.aborted) return 'stopped';
        if (stopping()) return stoppedBeforeSend(task, offset, 'context');
        const idempotencyKey = key(task, offset, attempt);
        const { variables, frame } = await vars(step, item.input, { task, operation: idempotencyKey });
        const activeRepair = repairSpec ?? (task.repairError ? { code: 'command_rejected' } : null);
        const cardHint = activeRepair ? stepRepairHint(step, item.input, activeRepair, task.repairError) : null;
        if (cardHint) variables.hgRepair = cardHint;
        operation = {
          channel: 'context', context: step.context, attempt, vars: variables,
          ...(activeRepair ? { repair: activeRepair } : {}),
          ...(task.batch ? { batch: task.batch } : {}),
          key: idempotencyKey,
          ...(step.tool ? { tool: step.tool } : {}),
          ...(item.instance === undefined ? {} : { instance: item.instance }),
        };
        if (task.maxCharge != null) {
          let allowance;
          try {
            allowance = await sdk.context.quote(step.context, clone(materializeOperationVars(operation, task.repairError)),
              item.instance === undefined ? undefined : { instance: item.instance });
          } catch (error) {
            const err = code(error);
            task.failedAt ??= { offset, error: err, channel: 'context' };
            // The turn's new lines went out before this quote: it is refused like the plan and the run.
            const full = runtime.channel?.full(err, runtime.machine.state) ? { reason: 'context_full' } : {};
            if (full.reason && task.failedAt.offset === offset) task.failedAt.reason = full.reason;
            note(task, { ...row(task, offset, 'stopped', 0, true, err), ...waitHint(error), ...full });
            return 'blocked';
          }
          const validAllowance = Number.isSafeInteger(allowance.maxCharge) && allowance.maxCharge >= 0;
          if (!validAllowance || allowance.maxCharge > task.maxCharge - task.spent) {
            if (validAllowance && task.repairError) {
              const applied = fallback(step, item);
              if (applied?.ok) {
                task.stopReason = 'budget_exceeded';
                note(task, row(task, offset, 'fallback', 0, true, 'budget_exceeded'));
                return 'done';
              }
            }
            task.failedAt ??= { offset, error: 'budget_exceeded', channel: 'context' };
            note(task, row(task, offset, 'stopped', 0, true, 'budget_exceeded'));
            return 'blocked';
          }
        }
        task.inFlight = operation;
        let waited;
        if (frame) {
          const before = { base: runtime.base, sentThrough: runtime.sentThrough };
          // Commit the replay anchor and the request identity in the same save.
          task.frame = frame;
          task.startG = frame.machine.g;
          runtime.base = variables.hg.base;
          runtime.sentThrough = frame.machine.g;
          try { waited = await persistBeforeSend(task, epoch); } catch (error) {
            if (epoch === runtime.epoch) Object.assign(runtime, before);
            throw error;
          }
        } else waited = await persistBeforeSend(task, epoch);
        if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
        // Another page may have played while this one waited for the stage.
        if (waited && !signal.aborted && !stopping()) {
          const after = task.position.contexts.find(row => row.key === contextKey(operation))?.seq ?? 0;
          let entries;
          try {
            entries = await readPages(sdk, { context: operation.context, instance: operation.instance ?? '', source: 'card' },
              after, true, after);
          } catch { return 'unknown'; }
          if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
          if (entries?.some(e => e.seq > after && e.role === 'user' &&
            e.vars?.hg?.operation?.startsWith?.(`hg:${def.id}:`) && e.vars.hg.operation !== operation.key)) return 'stale';
        }
      }

      const outcome = {};
      let response = operation.admissionError
        ? { status: 'admission_denied', error: operation.admissionError, settled: true, charged: 0 }
        : await invokeContext(operation, signal, task.repairError, outcome, askedAgain);
      if (askedAgain && response?.status === 'receipt_unavailable' && epoch === runtime.epoch) {
        response = await refusedAgain(task, response, epoch);
        if (typeof response === 'string') return response;
      }
      // Refused, or cancelled before it was sent: there is no call to take back.
      // Not waited for: removing the record queues behind any earlier write of it, and the player
      // must learn of the refusal now.
      if (response?.status === 'admission_denied') {
        if (runtime.slots) void runtime.slots.forgetTurn(task);
        else saves.forgetFlat(task);
      }
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (!response) {
        // The result is unknown because the server did not answer: say so, so the player sees that
        // the server is not answering, not only that the result is unconfirmed.
        if (outcome.network && task.inFlight) task.inFlight.error = 'NETWORK';
        if (outcome.noCharge && askedAgain) answeredBefore(task, null);
        return 'unknown';
      }
      if (response.status === 'receipt_unavailable') {
        delete task.inFlight.retryAfter;
        Object.assign(task.inFlight, { error: response.error, recoveryRefused: true, ...waitHint(response) });
        // Retry only the history read so a transient error cannot lose the
        // manual-only marker. Verify the route before updating its journal.
        const confirmed = await captureAgainIfUnavailable(epoch, taskScopes(task));
        if (epoch !== runtime.epoch || !saves.positionMatches(task.position, confirmed)) return 'unknown';
        if (hasLaterAdmission(task, confirmed)) return 'stale';
        if (signal.reason === USER_CANCEL) task.cancelledPending = true;
        await persist(task, epoch);
        persistedInFlightKey = task.inFlight?.key ?? '__main__';
        inFlightWasPersisted = true;
        return 'unknown';
      }
      if (!task.compact && response.status === 'admission_denied' && !operation.admissionError && response.error !== 'cancelled') {
        // Save the denial before updating the offset, which may fail independently.
        task.inFlight.admissionError = response.error;
        try {
          await persist(task, epoch);
        } catch (error) {
          if (epoch === runtime.epoch) {
            // A stale submitted journal cannot admit a new request on a closed batch.
            if (task.batch) {
              try { await sdk.batch.close(task.batch); } catch { /* clearing the journal is independent */ }
            }
            let retained = !task.commands.length;
            if (epoch === runtime.epoch && !retained) retained = (await saves.checkpoint(undefined,
              { execution: task.execution, turn: task.turn })).ok;
            if (epoch === runtime.epoch && retained) await saves.clearPending();
          }
          throw error;
        }
      }
      if (response.status !== 'admission_denied') {
        const confirmed = await saves.capture({ scopes: taskScopes(task) });
        if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
        if (!saves.positionMatches(task.position, confirmed)) return 'unknown';
        if (hasLaterAdmission(task, confirmed)) return 'stale';
        if (response.callId && !confirmed.contexts.some((scope) => (scope.source ?? 'card') === 'card' &&
          scope.context === operation.context && (scope.instance ?? '') === (operation.instance ?? '') &&
          scope.entries.some((entry) => entry.callId === response.callId))) {
          if (askedAgain) answeredBefore(task, response.charged);
          return 'unknown';
        }
        if (response.status === 'complete' || modelFailures.has(response.status)) {
          task.admitted = true;
          task.position = saves.settlePosition(confirmed.position, operation);
          saves.discardDirty(epoch, { preserveStreak: true });
        }
      }
      task.inFlight = null;
      task.spent += response.charged;
      if (response.status === 'admission_denied') {
        if (response.error !== 'cancelled') {
          task.contextAdmissionError = response.error;
          task.failedAt ??= { offset, error: response.error, channel: 'context',
            ...(askedAgain ? { resend: resendOf(operation, task) } : {}) };
        }
        // A seat on the card stream is refused once its history no longer fits the model.
        const full = runtime.channel?.full(response.error, runtime.machine.state) ? { reason: 'context_full' } : {};
        if (full.reason && task.failedAt?.offset === offset) task.failedAt.reason = full.reason;
        note(task, { ...row(task, offset, 'stopped', 0, true, response.error), ...waitHint(response), ...full });
        return 'blocked';
      }
      if (Number.isSafeInteger(operation.vars.hg?.through)) {
        runtime.sentThrough = Math.max(runtime.sentThrough, operation.vars.hg.through);
      }
      if (response.status === 'complete') {
        const applied = adoptModel(step, response);
        if (applied.ok) {
          note(task, row(task, offset, 'applied', response.charged, true));
          return 'done';
        }
        task.repairError = applied.error;
        repairSpec = applied.repairSpec ?? { code: 'command_rejected' };
        toolFailure = repairSpec.code;
        task.attempt = attempt + 1;
        if (!pendingOperation && attempt < repairs && !signal.aborted) {
          note(task, row(task, offset, 'failed', response.charged, true, applied.error));
          if (!task.compact) await persist(task, epoch);
          continue;
        }
      } else if (response.status === 'failed' && platformReason(response) === 'forced_tool_missing') {
        // The platform required the tool and the model answered without it: the same as a
        // complete reply with no tool call, so the step is sent again with the repair hint.
        // Repairs used up, the row keeps the platform's failure and reason.
        repairSpec = { code: 'tool_missing', forced: true };
        task.repairError = 'tool_missing';
        toolFailure = 'tool_missing';
        task.attempt = attempt + 1;
        if (!pendingOperation && attempt < repairs && !signal.aborted) {
          note(task, { ...row(task, offset, 'failed', response.charged, true, 'failed'), reason: 'forced_tool_missing' });
          if (!task.compact) await persist(task, epoch);
          continue;
        }
        task.repairError = null;
      } else if (!modelFailures.has(response.status)) {
        task.inFlight = operation;
        task.spent -= response.charged;
        return 'unknown';
      }
      const applied = fallback(step, item);
      // An earlier attempt's tool problem does not name a later failure of another kind (a
      // timeout after a repair is a timeout). A stop keeps its name when the fallback move is
      // refused too: whoever reads the row must not send a stopped call again.
      const err = (response.status === 'stopped' && !applied?.ok ? 'stopped' : applied?.error) ?? (toolFailure ? task.repairError : null) ?? response.status;
      // Marked only once the step's repairs were spent: an answer recovered after a lost reply
      // (attempt below the step's repair count) has not had its repair yet, and a retry sends it.
      const toolError = toolFailure && !applied?.ok && attempt >= repairCount(step) ? toolFailure : null;
      const reason = platformReason(response);
      note(task, { ...row(task, offset, applied?.ok ? 'fallback' : 'failed', response.charged, true, err),
        ...(reason ? { reason } : {}), ...(toolError ? { toolError } : {}) });
      if (!applied?.ok) {
        // The platform's reason is kept with the failure, so a reload names the same error.
        task.failedAt ??= { offset, error: err, channel: 'context', ...(reason ? { reason } : {}), ...(toolError ? { toolError } : {}) };
        return 'blocked';
      }
      return 'done';
    }
    return 'stopped';
  }

  async function waitForMainReply(before, operation, text, signal, send) {
    const seen = new Set(before?.items.map(({ id }) => id));
    let observed = send ? 0 : 1;
    let nextCheck = 0;
    let reading = false;
    let confirmed;
    let submission = send ? undefined : { sent: true };
    let wake;
    let idleSince = Date.now();
    const poke = () => wake?.();
    function nextTick(delay) {
      return new Promise((resolve) => {
        const timer = setTimeout(done, delay);
        function done() {
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          wake = undefined;
          resolve();
        }
        wake = done;
        signal.addEventListener('abort', done, { once: true });
      });
    }
    wakeMainPhase = poke;
    wakeMain = (event) => {
      if (event?.role === 'ai' && !seen.has(event.serverId)) {
        observed++;
        nextCheck = 0;
        poke();
      }
    };
    if (send) {
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return send();
      }).then(
        () => { submission = { sent: true }; },
        (error) => { submission = { sent: false, error }; },
      ).finally(poke);
    }
    try {
      while (!signal.aborted) {
        if (submission?.sent === false) return { sendError: submission.error, error: 'send_failed' };
        if (confirmed?.observed === observed) return { match: confirmed.match };
        if (submission?.sent && observed && before && !reading && Date.now() >= nextCheck) {
          const sequence = observed;
          reading = true;
          nextCheck = Date.now() + 500;
          void readHistory(sdk, true).then((history) => {
            const match = mainReply(history, operation, (user) => user.content === text);
            if (match && (!operation.userId || match.user.id === operation.userId)) {
              confirmed = { observed: sequence, match };
            }
          }).catch(() => {}).finally(() => { reading = false; poke(); });
        }
        const phase = sdk.generation?.get().phase;
        if (phase && phase !== 'idle') idleSince = null;
        else idleSince ??= Date.now();
        const remaining = idleSince === null ? mainReplyTimeoutMs : mainReplyTimeoutMs - (Date.now() - idleSince);
        if (remaining <= 0) return { error: 'confirmation_timeout' };
        await nextTick(Math.min(100, remaining));
      }
      return { error: 'confirmation_unavailable' };
    } finally {
      wakeMain = undefined;
      wakeMainPhase = undefined;
    }
  }

  function finishMainStep(task, step, item, offset, match, recovering = false) {
    const applied = step.tool ? adoptModel(step, match.reply) : { ok: true };
    if (!applied.ok && recovering) return 'unknown';
    const backup = applied.ok ? null : fallback(step, item);
    task.admitted = true;
    task.position.message = match.reply.id;
    task.position.mainReceipt = match.reply.id;
    task.position.mainReceiptRevision = match.revision;
    saves.adoptPosition(task.position);
    task.inFlight = null;
    task.stopReason = 'main_charge_unknown';
    // The durable message proves the reply, but the main channel never exposes its charge here.
    note(task, row(task, offset, applied.ok ? 'applied' : backup?.ok ? 'fallback' : 'failed', null, null,
      applied.error));
    if (!applied.ok && !backup?.ok) {
      task.failedAt ??= { offset, error: applied.error ?? 'failed', channel: 'main' };
      return 'blocked';
    }
    return 'done';
  }

  async function recoverMain(task, step, item, offset, epoch) {
    const operation = task.inFlight;
    if (!operation.userId) return 'unknown';
    const history = await readHistory(sdk, true).catch(() => null);
    if (epoch !== runtime.epoch || controller.signal.aborted) return 'unknown';
    const match = knownMainReply(history, operation);
    if (!match) return 'unknown';
    const now = await saves.capture({ scopes: taskScopes(task) });
    if (epoch !== runtime.epoch || controller.signal.aborted || !saves.positionMatches(task.position, now)) return 'unknown';
    if (hasLaterAdmission(task, now)) return 'stale';
    return finishMainStep(task, step, item, offset, match, true);
  }

  async function mainStep(task, step, item, offset, epoch) {
    const signal = controller.signal;
    if (signal.aborted) return 'stopped';
    if (stopping()) return stoppedBeforeSend(task, offset, 'main');
    const rendered = step.text?.(clone(runtime.machine.state), clone(item.input));
    const text = typeof rendered === 'string' ? rendered.trim() : '';
    if (!text) {
      note(task, row(task, offset, 'failed', 0, true, 'invalid_main_text'));
      return 'blocked';
    }
    const before = await readHistory(sdk).catch(() => null);
    if (signal.aborted) return 'stopped';
    if (stopping()) return stoppedBeforeSend(task, offset, 'main');
    task.inFlight = { channel: 'main', conversationKey: before?.conversationKey ?? null,
      historyRevision: before?.revision ?? null, historyTail: before?.items.at(-1)?.id ?? null };
    await persistBeforeSend(task, epoch);
    if (signal.aborted) return 'stopped';
    const options = { ...(task.batch ? { batch: task.batch } : {}), ...(step.tool ? { tool: step.tool } : {}) };
    // Until the message goes out a stop holds it back; from then on the chat's own stop button does.
    let sent = false;
    const send = () => {
      if (stopping()) throw abortError('Stopped');
      sent = true;
      return sdk.message.send(text, options);
    };
    const link = follow(signal, stopControl?.signal);
    let result = await metered(() => waitForMainReply(before, task.inFlight, text, signal, send), link.signal).catch((error) => {
      if (!link.signal.aborted) throw error;
      return { error: 'confirmation_unavailable' };
    }).finally(link.release);
    if (epoch !== runtime.epoch) return 'unknown';
    if (!sent && stopping() && !signal.aborted) {
      task.inFlight = null;
      return stoppedBeforeSend(task, offset, 'main');
    }
    if (result.match) {
      task.inFlight.userId = result.match.user.id;
      if (!task.compact) await persist(task, epoch);
      if (signal.aborted || epoch !== runtime.epoch) return 'unknown';
      // Persisting may wait for the save budget. Verify the pairing again after that wait.
      result = await waitForMainReply(before, task.inFlight, text, signal);
      if (epoch !== runtime.epoch) return 'unknown';
      if (result.match) return finishMainStep(task, step, item, offset, result.match);
    }
    if (result.error === 'send_failed') {
      const after = await readHistory(sdk).catch(() => null);
      if (epoch !== runtime.epoch) return 'unknown';
      if (before && after?.conversationKey === before.conversationKey && after.revision === before.revision &&
          sdk.generation?.get().phase === 'idle' && deniedBeforeSend.has(code(result.sendError))) {
        task.inFlight = null;
        unsent = { item: clone(item), epoch };
        task.failedAt ??= { offset, error: 'main_not_sent', channel: 'main' };
        note(task, { ...row(task, offset, 'failed', 0, true, 'main_not_sent'), ...waitHint(result.sendError) });
        return 'blocked';
      }
    }
    Object.assign(task.inFlight, { error: result.error, ...waitHint(result.sendError) });
    if (signal.reason === USER_CANCEL) task.cancelledPending = true;
    await persist(task, epoch);
    return 'unknown';
  }

  // The failed step's own charge: a turn of several seats charges the seats applied before it,
  // which is not a charge of the step that failed. A step that repeats in the turn counts all
  // of its rows, which can only say more was charged.
  function stepChargeOf(task, offset) {
    const step = task.steps[offset]?.step;
    const rows = (Array.isArray(task.rows) ? task.rows : []).filter((r) => r?.step === step);
    if (rows.some((r) => Number.isFinite(r.charged) && r.charged > 0)) return 'some';
    if (rows.length > 0 && rows.every((r) => r.charged === 0 && r.settled === true)) return 'none';
    return 'unknown';
  }

  // The step a not-sent error stopped at, with its own earlier attempts' charge ('none' when it
  // had none: nothing of it went out).
  function notSentStep(task) {
    const step = task.steps[task.offset]?.step;
    if (!step) return null;
    const own = (Array.isArray(task.rows) ? task.rows : []).some((r) => r?.step === step);
    // stepIndex: its place among the steps this run was given (seats may share a step name).
    return { step, stepIndex: task.offset, stepCharge: own ? stepChargeOf(task, task.offset) : 'none' };
  }

  function retryChargeOf(task) {
    const rows = Array.isArray(task.rows) ? task.rows : [];
    if (task.spent > 0 || rows.some((r) => Number.isFinite(r?.charged) && r.charged > 0)) return 'some';
    if (rows.length > 0 && rows.every((r) => r?.charged === 0 && r?.settled === true)) return 'none';
    return 'unknown';
  }

  function buildRetryMeta(task) {
    if (!task.failedAt || task.stopReason === 'cancelled' || task.cancelledPending || controller?.signal?.reason === USER_CANCEL) {
      return null;
    }
    const start = task.failedAt.offset;
    const remaining = task.steps.slice(start);
    if (!remaining.length) return null;
    const prevRetryCount = Number.isSafeInteger(task.retryCount) && task.retryCount > 0 ? task.retryCount : 0;
    // A key that was refused as another request, or whose answer left the list, answers nothing any more.
    const advanceRetry = prevRetryCount === 0 || ['CONFLICT', 'discarded'].includes(task.failedAt.error) || Boolean(task.admitted || task.batchOpened || task.batch);
    return {
      execution: task.execution,
      turn: task.turn,
      failedOffset: start,
      steps: clone(remaining),
      baseOffset: (task.baseOffset ?? 0) + start,
      // The same request again is not another attempt.
      retryCount: advanceRetry && !task.failedAt.resend && !(task.failedAt.unsent && task.maxCharge == null) ? prevRetryCount + 1 : prevRetryCount,
      ...(task.failedAt.resend ? { resend: clone(task.failedAt.resend) } : {}),
      ...(task.failedAt.unsent ? { unsent: true } : {}),
      maxCharge: task.maxCharge == null ? null : Math.max(0, task.maxCharge - task.spent),
      error: task.failedAt.error ?? null,
      ...(task.failedAt.reason ? { reason: task.failedAt.reason } : {}),
      ...(task.failedAt.toolError ? { toolError: task.failedAt.toolError } : {}),
      channel: task.failedAt.channel ?? getStep(remaining[0].step)?.channel ?? 'context',
      charge: retryChargeOf(task),
      stepCharge: stepChargeOf(task, start),
    };
  }

  function compactRetryMeta(retryMeta) {
    if (!retryMeta) return null;
    const { steps: _omit, ...rest } = retryMeta;
    return rest;
  }

  async function finish(task, epoch) {
    if (unsaved?.epoch === epoch) unsaved = null;
    syncTaskState(task);
    const retryMeta = buildRetryMeta(task);
    if (retryMeta) task.retryable = compactRetryMeta(retryMeta);
    else delete task.retryable;
    const hasMain = task.steps.some((item) => getStep(item.step)?.channel === 'main');
    const needsCompactPersist = runtime.epoch === epoch && task.compact && (
      task.batch ||
      task.admitted ||
      task.commands.length > 0 ||
      Boolean(retryMeta) ||
      saves.pending(task.position)?.execution === task.execution
    );
    const canCoalesce = needsCompactPersist &&
      task.maxCharge == null &&
      !task.batch &&
      !task.retryCount &&
      !resending &&
      !hasMain &&
      !inFlightWasPersisted &&
      !retryMeta &&
      !task.failedAt &&
      !task.stopReason &&
      !task.inFlight &&
      !task.contextAdmissionError;
    try {
      if (needsCompactPersist) {
        // The terminal record also serves as the automatic checkpoint.
        task.completed = true;
        if (canCoalesce) {
          await saves.schedulePending(task, epoch);
        } else {
          try { await persist(task, epoch); } catch (error) {
            if (TRANSIENT.has(error?.code) && !error.progressResult && epoch === runtime.epoch) {
              // The turn itself is over; save it again in the background instead of losing
              // its retry and its result. The next turn's save carries it too.
              console.error('[game-core] Saving the finished turn failed; trying again shortly.', error.code);
              try { await saves.schedulePending(task, epoch); } catch { /* the next save carries it */ }
            } else {
              if (task.contextAdmissionError && epoch === runtime.epoch && !task.commands.length && task.frame.machine.g === 0) {
                await saves.clearPending();
              }
              throw error;
            }
          }
        }
      } else if (runtime.epoch === epoch && !task.compact) {
        // Retain a durable snapshot after a turn before removing its journal.
        const saved = await saves.checkpoint(undefined, { execution: task.execution, turn: task.turn }, undefined, retryMeta);
        if (saved.ok && runtime.epoch === epoch) await saves.clearPending();
      }
      if (runtime.epoch === epoch) {
        retryState = retryMeta ? { ...retryMeta, epoch: runtime.epoch, revision: runtime.revision } : null;
      }
    } finally {
      if (task.batch) {
        try { await sdk.batch.close(task.batch); } catch { /* each usable context terminal is already settled */ }
      }
    }
    const result = resultOf(task);
    emit('turn:done', { result });
    return result;
  }

  function unresolvedResult(task) {
    const provisional = {
      ...row(task, task.offset, 'unknown', null, null, task.inFlight?.error ?? 'confirmation_unavailable'),
      ...(task.inFlight?.retryAfter ? { retryAfter: task.inFlight.retryAfter } : {}),
    };
    emit('turn:needs-attention', { ...provisional });
    return resultOf({ ...task, rows: [...task.rows, provisional] });
  }

  function newerProgress(task) {
    return lockProgress('newer_progress', task);
  }

  function lockProgress(reason, task) {
    if (runtime.progressLock) return reportProgressLock();
    saves.discardDirty();
    saves.abortEpochWaits();
    runtime.routeReady = false;
    runtime.missingSave = null;
    runtime.epoch++;
    abortActiveNarration('cancelled');
    proposed = undefined;
    unsent = undefined;
    retryState = null;
    const step = task?.steps[task.offset]?.step ?? task?.steps.at(-1)?.step ?? 'turn';
    const channel = getStep(step)?.channel;
    const record = { step, ...(channel ? { channel } : {}), status: 'unknown', charged: null,
      settled: null, error: reason };
    runtime.progressLock = resultOf({ rows: [...(task?.rows ?? []), record] });
    return reportProgressLock();
  }

  function reportProgressLock() {
    emit('turn:needs-attention', runtime.progressLock.rows.at(-1));
    return clone(runtime.progressLock);
  }

  async function captureAgainIfUnavailable(epoch, scopes) {
    const position = await saves.capture({ scopes });
    if (position || epoch !== runtime.epoch) return position;
    return saves.capture({ scopes });
  }

  async function keepUnresolved(task, epoch) {
    if (controller.signal.reason === USER_CANCEL && !task.cancelledPending) {
      const now = await captureAgainIfUnavailable(epoch, taskScopes(task));
      if (epoch !== runtime.epoch) return unresolvedResult(task);
      if (now) {
        if (!saves.positionMatches(task.position, now)) return unresolvedResult(task);
        if (hasLaterAdmission(task, now)) return newerProgress(task);
        task.cancelledPending = true;
        await persist(task, epoch);
        persistedInFlightKey = task.inFlight?.key ?? '__main__';
        inFlightWasPersisted = true;
        return unresolvedResult(task);
      }
      // Transiently offline (now === null): cannot mark cancelledPending safely,
      // but fall through so an unpersisted unbatched inFlight is still saved.
    }
    const flightKey = task.inFlight ? (task.inFlight.key ?? '__main__') : null;
    if (flightKey && persistedInFlightKey !== flightKey) {
      await persist(task, epoch);
      persistedInFlightKey = flightKey;
      inFlightWasPersisted = true;
    }
    if (unsaved?.epoch === epoch) unsaved = null;
    return unresolvedResult(task);
  }

  function unsavedTask(epoch = runtime.epoch) {
    return unsaved && unsaved.epoch === epoch && unsaved.epoch === runtime.epoch ? unsaved.task : null;
  }

  // A save failed with a transient error after this turn sent something. An unknown outcome
  // stays pending in memory, to be checked with resume() on the same key; a step that was not
  // sent stops the turn there, and retry() sends it and the rest. Returns null to rethrow.
  async function keepAfterSaveFailure(task, epoch, error) {
    if (!TRANSIENT.has(error?.code) || error.progressResult || epoch !== runtime.epoch) return null;
    if (task.inFlight && error.sent !== false) {
      unsaved = { task: clone(task), epoch };
      console.error('[game-core] Turn outcome unknown and not saved; it can be checked again.', error.code);
      return unresolvedResult(task);
    }
    // Nothing of this turn happened yet: the caller sees the error with sent: false.
    if (!task.rows.length && !task.admitted) {
      markNotSent(error, chargedSoFar(task), notSentStep(task));
      return null;
    }
    task.inFlight = null;
    if (task.offset < task.steps.length) {
      const offset = task.offset;
      task.failedAt ??= { offset, error: error.code, channel: getStep(task.steps[offset].step)?.channel ?? 'context' };
      note(task, row(task, offset, 'stopped', 0, true, error.code));
      task.offset = offset + 1;
      task.repairError = null;
      task.attempt = 0;
      task.stopReason ??= 'previous_step_stopped';
    }
    return finishRemaining(task, epoch);
  }

  function finishStep(task, status) {
    const cancelled = controller.signal.aborted;
    if (status === 'stopped') note(task, row(task, task.offset, 'stopped', 0, true, 'cancelled'));
    task.offset++;
    task.repairError = null;
    task.attempt = 0;
    if (status !== 'done') task.stopReason = cancelled ? 'cancelled' : 'previous_step_stopped';
  }

  async function finishRemaining(task, epoch) {
    task.stopReason ??= controller.signal.aborted ? 'cancelled' : null;
    for (let offset = task.offset; offset < task.steps.length; offset++) {
      note(task, row(task, offset, 'stopped', 0, true, task.stopReason ?? 'previous_step_stopped'));
    }
    task.offset = task.steps.length;
    runtime.slots?.turnSettled();
    if (!task.compact) {
      try { await persist(task, epoch); } catch (error) {
        if (!TRANSIENT.has(error?.code) || error.progressResult || epoch !== runtime.epoch) throw error;
      }
    }
    return finish(task, epoch);
  }

  async function openBatch(task, epoch) {
    await saves.guardStateWrite(task);
    if (task.maxCharge == null || task.batch || task.stopReason || task.offset >= task.steps.length || controller.signal.aborted) return;
    if (task.offset === 0 && !task.inFlight) {
      let opened;
      try {
        opened = await sdk.batch.open({ maxCharge: task.maxCharge, idempotencyKey: key(task, 'batch', 0) });
      } catch (error) {
        if (epoch === runtime.epoch && admissionRefusals.has(code(error))) {
          const err = code(error);
          task.batchOpenDenied = true;
          note(task, { ...row(task, task.offset, 'stopped', 0, true, err), ...waitHint(error) });
          if (!task.compact) {
            try { await persist(task, epoch); } finally {
              if (epoch === runtime.epoch) await saves.clearPending();
            }
          }
          if (epoch === runtime.epoch) {
            retryState = {
              epoch: runtime.epoch,
              revision: runtime.revision,
              execution: task.execution,
              turn: task.turn,
              steps: clone(task.steps),
              baseOffset: task.baseOffset ?? 0,
              retryCount: err === 'BATCH_CLOSED' ? (task.retryCount ?? 0) + 1 : (task.retryCount > 0 ? task.retryCount : 1),
              maxCharge: task.maxCharge,
              error: err,
              channel: getStep(task.steps[0].step)?.channel ?? 'context',
              charge: 'none',
            };
          }
        }
        throw error;
      }
      task.batch = opened.batchId;
      task.batchOpened = true;
      if (!task.compact) await persist(task, epoch);
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
    } else {
      throw turnError('invalid_plan', 'Pending turn has no batch');
    }
  }

  async function advance(task, epoch) {
    if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
    liveTurn = { task, epoch };
    // Nothing reaches the model before the batch is open and its journal saved, so a failure
    // here (refused or failed batch open, the save after it) was not sent and charged nothing.
    try {
      await openBatch(task, epoch);
    } catch (error) {
      throw markNotSent(error, chargedSoFar(task), notSentStep(task));
    }
    runtime.machine.turn = task.turn;
    try {
      return await advanceSteps(task, epoch);
    } catch (error) {
      const kept = await keepAfterSaveFailure(task, epoch, error);
      if (kept) return kept;
      throw error;
    }
  }

  async function advanceSteps(task, epoch) {
    while (!task.stopReason && task.offset < task.steps.length && !controller.signal.aborted) {
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      const offset = task.offset;
      const item = task.steps[offset];
      const step = getStep(item.step);
      const status = step.channel === 'main' ? await mainStep(task, step, item, offset, epoch) :
        await contextStep(task, step, item, offset, epoch);
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (status === 'stale') return newerProgress(task);
      if (status === 'unknown') return keepUnresolved(task, epoch);
      finishStep(task, status);
      const nextStep = task.offset < task.steps.length ? getStep(task.steps[task.offset].step) : null;
      const coalesceNext = task.compact && !task.stopReason && task.maxCharge == null &&
        nextStep?.channel === 'context' && !controller.signal.aborted;
      if (!coalesceNext && (!task.compact || !task.stopReason && task.offset < task.steps.length)) {
        await persist(task, epoch);
      }
    }
    return finishRemaining(task, epoch);
  }

  /** Wait for work that goes on by itself, until it is done or the player stops the turn. */
  function orStopped(work) {
    const signals = [controller.signal, stopControl?.signal].filter(Boolean);
    if (signals.some((signal) => signal.aborted)) return undefined;
    return Promise.race([work, ...signals.map((signal) => new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true });
    }))]);
  }

  async function exclusive(operation) {
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    const epoch = runtime.epoch;
    runtime.busy = true;
    const leave = runtime.presence.playing();
    runtime.turns++;
    saves.opened();
    persistedInFlightKey = null;
    persistedLiveToken = null;
    inFlightWasPersisted = false;
    saves.pauseCoalesce();
    resending = false;
    controller = new AbortController();
    abortActiveNarration('turn');
    try {
      await lastNarrationPacket;
      // A new game being written, or the stream following it. Stop does not wait for them.
      await orStopped(Promise.all([runtime.replacing, runtime.channel?.idle()]));
      await saves.awaitCoalescedFlush();
      if (runtime.progressLock) return reportProgressLock();
      if (runtime.epoch !== epoch) throw turnError('conversation_changed', 'Conversation changed');
      return await operation(epoch);
    } catch (error) {
      if (error?.progressResult) return error.progressResult;
      const task = liveTurn?.task;
      if (task && code(error) === 'newer_progress') return newerProgress(task);
      if (task && code(error) === 'progress_unverified') return lockProgress('progress_unverified', task);
      if (task && code(error) === 'settled_pending') return unresolvedResult(task);
      throw error;
    } finally {
      controller = undefined;
      liveTurn = undefined;
      keeping = null;
      persistedInFlightKey = null;
      persistedLiveToken = null;
      inFlightWasPersisted = false;
      runtime.busy = false;
      leave();
      if (epoch === runtime.epoch && !runtime.disposed && !pending()) runtime.presence.own.clear();
      saves.resumeCoalesce();
      runtime.afterTurn?.();
    }
  }

  function transientOfflineResult(steps, execution, turn, baseOffset, retryCount, maxCharge, epoch, code = 'NETWORK', resend = null, neverSent = false) {
    const rows = steps.map((item, idx) => {
      const channel = getStep(item.step)?.channel ?? 'context';
      return {
        step: item.step,
        channel,
        status: 'stopped',
        charged: 0,
        settled: true,
        error: idx === 0 ? code : 'previous_step_stopped',
      };
    });
    for (const record of rows) emit('turn:step', { ...record });
    if (epoch === runtime.epoch) {
      retryState = {
        epoch: runtime.epoch,
        revision: runtime.revision,
        execution,
        turn,
        steps: clone(steps),
        baseOffset,
        retryCount: retryCount > 0 || resend || neverSent ? retryCount : 1,
        ...(resend ? { resend } : {}),
        ...(neverSent ? { unsent: true } : {}),
        maxCharge,
        error: code,
        channel: rows[0]?.channel ?? 'context',
        charge: resend ? 'unknown' : 'none',
      };
    }
    const result = { rows: clone(rows), charged: 0 };
    emit('turn:done', { result });
    return result;
  }

  // Errors thrown before a turn reaches the model say so (sent: false, charged: 0); once the
  // first step is under way, persistBeforeSend marks its own refusals with what was charged.
  async function run(quoteOrSteps, options = {}) {
    const sending = { started: false };
    try { return await runTurn(quoteOrSteps, options, sending); }
    catch (error) { throw sending.started ? error : markNotSent(error, 0); }
  }

  async function runTurn(quoteOrSteps, options, sending) {
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    let steps;
    let maxCharge = null;
    if (Array.isArray(quoteOrSteps)) {
      if (!runtime.routeReady) throw turnError('not_ready', 'Restore or start a new game first');
      if (quoteOrSteps.length < 1 || quoteOrSteps.length > MAX_STEPS) throw turnError('invalid_plan', 'Plan requires 1–16 steps');
      const startEpoch = runtime.epoch;
      const startRevision = runtime.revision;
      await runtime.probe();
      if (runtime.busy) throw busyError('A turn is already running');
      if (runtime.epoch !== startEpoch || runtime.revision !== startRevision || !runtime.routeReady) {
        throw turnError('conversation_changed', 'Conversation changed');
      }
      if (runtime.restoring) throw busyError('A restore is in progress');
      steps = quoteOrSteps.map(({ step, input, instance }) => {
        const defStep = getStep(step);
        if (!defStep) throw turnError('invalid_plan', 'Unknown step');
        const missing = requiredCapability(defStep);
        if (missing) {
          emit('capability:missing', { capability: missing, step });
          throw turnError('capability_missing', 'Missing step capability', { capability: missing });
        }
        return { step, version: defStep.version, input: clone(input ?? null), ...(instance === undefined ? {} : { instance }) };
      });
      if (options?.maxCharge !== undefined && options?.maxCharge !== null) {
        if (!Number.isSafeInteger(options.maxCharge) || options.maxCharge < 1) {
          throw turnError('invalid_plan', 'Turn requires a positive charge limit');
        }
        maxCharge = options.maxCharge;
      }
    } else {
      const agreed = proposed;
      const hasLimit = options != null && options.maxCharge !== undefined && options.maxCharge !== null;
      if (!agreed || canonical(quoteOrSteps) !== canonical(agreed.quote) || agreed.revision !== runtime.revision ||
          agreed.epoch !== runtime.epoch || (hasLimit && agreed.quote.expiresAt && Date.parse(agreed.quote.expiresAt) <= Date.now())) {
        throw turnError('quote_stale', 'Turn quote is stale');
      }
      if (hasLimit) {
        if (!Number.isSafeInteger(options.maxCharge) || options.maxCharge < 1 || !agreed.quote.steps.every((step) => step.ok)) {
          throw turnError('invalid_plan', 'Turn requires an accepted quote and positive charge limit');
        }
        maxCharge = options.maxCharge;
      } else if (agreed.quote.steps.some((step) => step.code === 'capability_missing')) {
        throw turnError('capability_missing', 'Missing step capability');
      }
      steps = agreed.steps;
    }
    proposed = undefined;
    unsent = undefined;
    retryState = null;
    return exclusive(async (epoch) => {
      if (!runtime.capabilities().saves) {
        emit('capability:missing', { capability: 'saves' });
        throw turnError('capability_missing', 'A paid turn requires durable pending storage', { capability: 'saves' });
      }
      // A game started before its chat could be read: nothing is sent until it can.
      if (!await saves.place()) {
        if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
        return controller.signal.aborted ? cancelledRetryResult(steps)
          : transientOfflineResult(steps, runtime.execution, runtime.machine.turn + 1, 0, 1, maxCharge, epoch);
      }
      // With save slots, a conversation with no slot of its own and no free key could play
      // but never save: refuse before anything is sent.
      if (runtime.slots && !runtime.slots.canWrite()) throw turnError('slots_full', 'No free save slot');
      const { observed: start, transientNetwork, transientCode } = await saves.captureOutcome({ scopes: taskScopes({ steps }), signal: controller.signal });
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (controller.signal.aborted) {
        return cancelledRetryResult(steps);
      }
      if (!start) {
        if (transientNetwork) {
          return transientOfflineResult(steps, runtime.execution, runtime.machine.turn + 1, 0, 1, maxCharge, epoch, transientCode);
        }
        return lockProgress('progress_unverified', { steps, offset: 0, rows: [] });
      }
      if (unsavedTask(epoch)) throw turnError('not_ready', 'Resume the unfinished turn first');
      if (adoptUnsavedProgress(start)) return adoptedResult(steps);
      const unresolved = saves.pending(start.position);
      if (unresolved) {
        if (saves.positionMatches(unresolved.position, start)) throw turnError('not_ready', 'Resume the unfinished turn first');
        await saves.clearPending(start.position);
      }
      const position = saves.representedPosition(start.position);
      const frame = await saves.turnFrame(position);
      const task = {
        version: 1, compact: true, game: def.id, execution: runtime.execution, turn: runtime.machine.turn + 1,
        baseOffset: 0, retryCount: 0,
        position, frame, startG: runtime.machine.g,
        steps, maxCharge, spent: 0, batch: null, offset: 0, attempt: 0,
        inFlight: null, rows: [], repairError: null, stopReason: null,
      };
      sending.started = true;
      return advance(task, epoch);
    });
  }

  // Paid calls of this game that its save does not hold yet are taken from the platform's
  // records before anything new is sent; the steps asked for were planned on the older state,
  // so they are not sent: the card plans again from the state it now sees.
  function adoptUnsavedProgress(start) {
    if (unsavedTask() || saves.pending(start.position)) return false;
    const adopted = saves.adoptPaidContinuation(start);
    if (adopted === 'own') {
      throw turnError('unsaved_progress', 'Paid turns after the save cannot be restored; continue from the save or reload');
    }
    return Boolean(adopted);
  }
  function adoptedResult(steps) {
    const rows = steps.map((item) => ({
      step: item.step,
      channel: getStep(item.step)?.channel ?? 'context',
      status: 'stopped',
      charged: 0,
      settled: true,
      error: 'progress_adopted',
    }));
    for (const record of rows) emit('turn:step', { ...record });
    const result = { rows: clone(rows), charged: 0 };
    emit('turn:done', { result });
    return result;
  }

  function cancelledRetryResult(steps) {
    const rows = steps.map((item) => ({
      step: item.step,
      channel: getStep(item.step)?.channel ?? 'context',
      status: 'stopped',
      charged: 0,
      settled: true,
      error: 'cancelled',
    }));
    for (const record of rows) emit('turn:step', { ...record });
    const result = { rows: clone(rows), charged: 0 };
    emit('turn:done', { result });
    return result;
  }

  async function retry(options = {}) {
    const sending = { started: false };
    try { return await retryTurn(options, sending); }
    catch (error) { throw sending.started ? error : markNotSent(error, 0); }
  }

  async function retryTurn(options, sending) {
    if (runtime.disposed) throw turnError('disposed', 'Game disposed');
    if (runtime.progressLock) return reportProgressLock();
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    if (!runtime.routeReady) throw turnError('not_ready', 'Restore or start a new game first');
    if (pending()) throw turnError('not_ready', 'Resume the unfinished turn first');
    const saved = currentRetryState();
    if (!saved) throw turnError('nothing_to_retry', 'No failed turn to retry');
    for (const item of saved.steps) {
      const defStep = getStep(item.step);
      if (!defStep || defStep.version !== item.version) {
        retryState = null;
        throw turnError('step_version_changed', 'Retry step definition changed');
      }
    }
    let maxCharge = saved.maxCharge;
    if (options?.maxCharge !== undefined) {
      if (options.maxCharge === null) {
        maxCharge = null;
      } else if (!Number.isSafeInteger(options.maxCharge) || options.maxCharge < 1) {
        throw turnError('invalid_plan', 'Turn requires a positive charge limit');
      } else {
        maxCharge = options.maxCharge;
      }
    } else if (maxCharge !== null && maxCharge < 1) {
      throw turnError('invalid_plan', 'Turn requires a positive charge limit');
    }
    // With a limit the request goes through a batch, which the first one did not: another request.
    const resend = maxCharge === null ? saved.resend ?? null : null;
    const neverSent = maxCharge === null && saved.maxCharge === null && saved.unsent === true;
    const retryCount = (saved.resend && !resend) || (saved.unsent && saved.maxCharge === null && !neverSent) ? saved.retryCount + 1 : saved.retryCount;
    const myCancel = cancelToken;
    const startEpoch = runtime.epoch;
    const startRevision = runtime.revision;
    await runtime.probe();
    if (runtime.disposed) throw turnError('disposed', 'Game disposed');
    if (runtime.progressLock) return reportProgressLock();
    if (myCancel !== cancelToken) return cancelledRetryResult(saved.steps);
    if (runtime.epoch !== startEpoch || runtime.revision !== startRevision || !runtime.routeReady) {
      throw turnError('conversation_changed', 'Conversation changed');
    }
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    if (retryState !== saved) throw turnError('nothing_to_retry', 'No failed turn to retry');
    for (const item of saved.steps) {
      const defStep = getStep(item.step);
      const missing = requiredCapability(defStep);
      if (missing) {
        emit('capability:missing', { capability: missing, step: item.step });
        throw turnError('capability_missing', 'Missing step capability', { capability: missing });
      }
    }
    proposed = undefined;
    unsent = undefined;
    return exclusive(async (epoch) => {
      if (myCancel !== cancelToken || controller.signal.aborted) {
        return cancelledRetryResult(saved.steps);
      }
      if (retryState !== saved) throw turnError('nothing_to_retry', 'No failed turn to retry');
      if (!runtime.capabilities().saves) {
        emit('capability:missing', { capability: 'saves' });
        throw turnError('capability_missing', 'A paid turn requires durable pending storage', { capability: 'saves' });
      }
      if (!await saves.place()) {
        if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
        return myCancel !== cancelToken || controller.signal.aborted ? cancelledRetryResult(saved.steps)
          : transientOfflineResult(saved.steps, saved.execution, saved.turn, saved.baseOffset, retryCount, maxCharge, epoch, 'NETWORK', resend, neverSent);
      }
      // With save slots, a conversation with no slot of its own and no free key could play
      // but never save: refuse before anything is sent.
      if (runtime.slots && !runtime.slots.canWrite()) throw turnError('slots_full', 'No free save slot');
      const { observed: start, transientNetwork, transientCode } = await saves.captureOutcome({ scopes: taskScopes({ steps: saved.steps }), signal: controller.signal });
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (myCancel !== cancelToken || controller.signal.aborted) {
        return cancelledRetryResult(saved.steps);
      }
      if (!start) {
        if (transientNetwork) {
          return transientOfflineResult(saved.steps, saved.execution, saved.turn, saved.baseOffset, retryCount, maxCharge, epoch, transientCode, resend, neverSent);
        }
        return lockProgress('progress_unverified', { steps: saved.steps, offset: 0, rows: [] });
      }
      if (adoptUnsavedProgress(start)) return adoptedResult(saved.steps);
      const unresolved = saves.pending(start.position);
      if (unresolved) {
        if (saves.positionMatches(unresolved.position, start)) throw turnError('not_ready', 'Resume the unfinished turn first');
        await saves.clearPending(start.position);
      }
      const position = saves.representedPosition(start.position);
      const frame = await saves.turnFrame(position);
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (myCancel !== cancelToken || controller.signal.aborted) {
        return cancelledRetryResult(saved.steps);
      }
      const task = {
        version: 1, compact: true, game: def.id, execution: saved.execution, turn: saved.turn,
        baseOffset: saved.baseOffset, retryCount,
        position, frame, startG: runtime.machine.g,
        steps: clone(saved.steps), maxCharge, spent: 0, batch: null, offset: 0, attempt: 0,
        inFlight: null, rows: [], repairError: null, stopReason: null,
      };
      sending.started = true;
      // Saved before the turn is reported as over, as any retry is.
      resending = neverSent;
      if (resend) {
        // The very request again. The seats count as they were when it was first sent: a call that
        // has arrived since is this one.
        task.inFlight = clone(resend.operation);
        task.position = { ...task.position, contexts: clone(resend.contexts) };
        task.attempt = task.inFlight.attempt;
        liveTurn = { task, epoch };
        resending = true;
        runtime.machine.turn = task.turn;
        if (contextAdmission(task, start) === 'missing') await persistBeforeSend(task, epoch);
        // Not saved yet, whatever the record holds: an outcome still unknown is.
        try {
          return await reconcile(task, start, epoch, true, true);
        } catch (error) {
          const kept = await keepAfterSaveFailure(task, epoch, error);
          if (kept) return kept;
          throw error;
        }
      }
      return advance(task, epoch);
    });
  }

  // What a closed batch charged beyond the steps this turn already accounts for: the charge of a
  // call that ran and then left the record (another tab went back to an earlier save). 0 when
  // the platform did not say.
  function chargedOffRecord(task, closed) {
    const known = chargedSoFar(task);
    if (closed?.settled !== true || !Number.isSafeInteger(closed.charged) || known === null) return 0;
    return Math.max(0, closed.charged - known);
  }

  async function closeForReconciliation(task, now, epoch) {
    if (!task.batch) return now;
    let closed;
    try { closed = await sdk.batch.close(task.batch); } catch { return null; }
    if (epoch !== runtime.epoch) return null;
    const fresh = await saves.capture({ scopes: taskScopes(task) });
    if (epoch !== runtime.epoch || !saves.positionMatches(task.position, fresh)) return null;
    task.batchOpened = true;
    task.batch = null;
    batchReceipt = closed;
    return fresh;
  }

  function hasLaterAdmission(task, now) {
    return mainHistoryContinued(task, now) || saves.paidConflict(task.position, task.inFlight, true) === 'newer_progress';
  }

  function mainHistoryContinued(task, now) {
    const tail = task.position.message;
    if (now.position.message === tail) return false;
    const operation = task.inFlight;
    if (operation?.channel !== 'main' || !operation.userId || !now.history) return true;
    const items = now.history.items;
    const index = tail === null ? -1 : items.findIndex(item => item.id === tail);
    if (tail !== null && index === -1) return true;
    const appended = items.slice(index + 1);
    const [user, reply] = appended;
    return appended.length > 2 || user?.role !== 'user' || user.id !== operation.userId ||
      Boolean(reply && (reply.role !== 'ai' || reply.replyTo !== user.id));
  }

  async function reconcile(task, now, epoch, fromMemory = false, askedAgain = false) {
    batchReceipt = null;
    liveTurn = { task, epoch };
    // A turn checked from memory was never saved: an outcome still unknown saves it now.
    inFlightWasPersisted = !fromMemory;
    persistedInFlightKey = task.inFlight && !fromMemory ? (task.inFlight.key ?? '__main__') : null;
    const operation = task.inFlight;
    const offset = task.offset;
    const closing = task.batch;
    if (!operation && offset < task.steps.length && task.batch) {
      const fresh = await closeForReconciliation(task, now, epoch);
      if (!fresh) return unresolvedResult(task);
      if (hasLaterAdmission(task, fresh)) return newerProgress(task);
    }
    if (operation && offset < task.steps.length && !task.stopReason) {
      const item = task.steps[offset];
      const step = getStep(item.step);
      let status;
      if (operation.channel === 'main') {
        status = await recoverMain(task, step, item, offset, epoch);
      } else {
        let admission = operation.admissionError ? 'denied' : contextAdmission(task, now);
        if (operation.recoveryRefused && admission !== 'accepted') return unresolvedResult(task);
        const mayHaveMoreWork = task.batch && (offset + 1 < task.steps.length || operation.attempt < repairCount(step));
        if (admission === 'missing' || (admission === 'accepted' && mayHaveMoreWork)) {
          // Fence further admissions on the older page, then account for any that already happened.
          const fresh = await closeForReconciliation(task, now, epoch);
          if (!fresh) return unresolvedResult(task);
          if (hasLaterAdmission(task, fresh)) return newerProgress(task);
          admission = contextAdmission(task, fresh);
        }
        if (admission === 'ambiguous' || saves.ambiguousOperation(task.position, operation)) {
          return keepUnresolved(task, epoch);
        }
        if (admission === 'missing' && batchReceipt?.settled === false) {
          // Something the batch admitted is still running, so the call that left the record may yet
          // be charged. Closing again answers once it has settled; until then nothing is offered again.
          task.batch = closing;
          return keepUnresolved(task, epoch);
        }
        const lost = admission === 'missing' ? chargedOffRecord(task, batchReceipt) || (operation.charged ?? 0) : 0;
        if (lost > 0) {
          // It was charged, but its answer belongs to a record this game is no longer on: name
          // the charge, so sending the step again is a choice to pay again.
          task.inFlight = null;
          task.spent += lost;
          task.stopReason = 'previous_step_stopped';
          task.failedAt ??= { offset, error: 'discarded', channel: 'context' };
          note(task, row(task, offset, 'failed', lost, true, 'discarded'));
          status = 'done';
        } else if (admission === 'missing' && !askedAgain && keeping === task) {
          // Nobody asked for this check: the record may only be late, so the turn stays as it is.
          task.batch = closing;
          return unresolvedResult(task);
        } else if (admission === 'missing' && !askedAgain) {
          // The saved intent predates dispatch. Without proof of admission, request a new confirmation.
          task.inFlight = null;
          task.stopReason = 'confirmation_required';
          // Never answered, it may still be on its way, and outside a batch nothing holds it off:
          // the confirmed retry sends this very request, so whichever arrives first is the only
          // one charged.
          const resend = task.maxCharge == null && !operation.batch && operation.charged === undefined;
          task.failedAt ??= { offset, error: task.stopReason, channel: 'context', ...(resend ? { resend: resendOf(operation, task) } : {}) };
          note(task, row(task, offset, 'stopped', null, null, task.stopReason));
          status = 'done';
        } else {
          status = await contextStep(task, step, item, offset, epoch, operation, askedAgain);
        }
      }
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (status === 'stale') return newerProgress(task);
      if (status === 'unknown') return keepUnresolved(task, epoch);
      finishStep(task, status);
      // The player has confirmed this turn already, so its remaining steps follow.
      if (askedAgain && !task.stopReason && status !== 'blocked' && status !== 'stopped') return advance(task, epoch);
    }
    if (task.offset < task.steps.length) {
      task.stopReason ??= 'confirmation_required';
      task.failedAt ??= {
        offset: task.offset,
        error: task.stopReason,
        channel: getStep(task.steps[task.offset].step)?.channel ?? 'context',
        // This page never sent it, but another page of the game may, or a page that is gone may have
        // with its record lost on the way: the step keeps its key, so it is charged once whoever
        // asks. Under a limit the closed batch refuses the others. A step waiting to put a wrong
        // answer right was sent already.
        ...(task.stopReason === 'confirmation_required' && !task.attempt ? { unsent: true } : {}),
      };
    }
    return finishRemaining(task, epoch);
  }

  async function resumeTask(task, now, epoch, fromMemory = false) {
    if (hasLaterAdmission(task, now)) return keeping === task ? unresolvedResult(task) : newerProgress(task);
    if (!saves.positionMatches(task.position, now)) {
      if (!fromMemory) await saves.clearPending();
      return null;
    }
    if (task.batchOpenDenied) {
      if (!fromMemory) await saves.clearPending();
      return null;
    }
    if (task.version !== 1 || task.game !== def.id ||
        task.steps.some((item) => getStep(item.step)?.version !== item.version)) {
      const failed = { step: task.steps[task.offset]?.step ?? 'turn', status: 'failed', charged: null,
        settled: null, error: 'step_version_changed' };
      if (task.batch) {
        try { await sdk.batch.close(task.batch); } catch { /* no new invocation is needed */ }
      }
      if (epoch !== runtime.epoch) return null;
      await saves.clearPending();
      emit('turn:step', failed);
      return { rows: [failed], charged: null };
    }
    if (epoch !== runtime.epoch) return null;
    if (task.offset === task.steps.length && await saves.completed(task, now, epoch)) {
      await saves.clearPending();
      return resultOf(task);
    }
    if (!await saves.pendingBase(task, now, epoch, { recovery: true })) return null;
    try {
      return await reconcile(task, now, epoch, fromMemory);
    } catch (error) {
      const kept = await keepAfterSaveFailure(task, epoch, error);
      if (kept) return kept;
      throw error;
    }
  }

  async function resume({ manual = false, keep = false } = {}) {
    if (runtime.progressLock) return reportProgressLock();
    if (!runtime.capabilities().saves) return null;
    if (manual !== true) {
      if (runtime.restoring) return null;
      const pending = unsavedTask() ?? saves.pending();
      return pending?.version === 1 && pending.steps[pending.offset] ? unresolvedResult(pending) : null;
    }
    return exclusive(async (epoch) => {
      const now = await saves.capture();
      if (!now || epoch !== runtime.epoch) return null;
      const memory = unsavedTask(epoch);
      const saved = memory && saves.positionMatches(memory.position, now) ? memory : saves.pending(now.position);
      if (!saved) return null;
      const task = clone(saved);
      if (keep) keeping = task;
      liveTurn = { task, epoch };
      if (saved === memory) {
        // Checked from memory: the journal was never saved, so it is marked as not persisted
        // and the next unknown outcome tries to save it again.
        persistedInFlightKey = null;
        inFlightWasPersisted = false;
        const kept = unsaved;
        const out = await resumeTask(task, now, epoch, true);
        if (unsaved !== kept) return out;
        unsaved = null;
        // Still unknown: the check may have ended without writing the turn. Write it now, or keep
        // it in memory while saves still fail, so it can be checked again.
        if (out?.rows?.at(-1)?.status === 'unknown' && !runtime.progressLock && epoch === runtime.epoch && task.inFlight) {
          try {
            await persist(task, epoch);
            persistedInFlightKey = task.inFlight.key ?? '__main__';
            inFlightWasPersisted = true;
          } catch (error) {
            if (!TRANSIENT.has(error?.code)) throw error;
            unsaved = { task: clone(task), epoch };
          }
        }
        return out;
      }
      return resumeTask(task, now, epoch);
    });
  }

  async function cancel({ discardPending = true } = {}) {
    cancelToken += 1;
    retryState = null;
    if (discardPending && !controller) unsaved = null;
    if (discardPending) runtime.presence.own.clear();
    if (controller) {
      controller.abort(discardPending ? USER_CANCEL : undefined);
      return;
    }
    if (activeNarration) {
      abortActiveNarration('cancelled');
      return;
    }
    if (!discardPending) return;
    if (runtime.progressLock) {
      reportProgressLock();
      return;
    }
    if (!runtime.capabilities().saves) return;
    await exclusive(async (epoch) => {
      const now = await saves.capture();
      if (!now || epoch !== runtime.epoch) return;
      const saved = saves.pending(now.position);
      if (!saved) return;
      const task = clone(saved);
      liveTurn = { task, epoch };
      inFlightWasPersisted = true;
      persistedInFlightKey = task.inFlight ? (task.inFlight.key ?? '__main__') : null;
      if (hasLaterAdmission(task, now)) {
        newerProgress(task);
        return;
      }
      if (!saves.positionMatches(task.position, now)) return;
      const fresh = await closeForReconciliation(task, now, epoch);
      if (!fresh) {
        const checked = await saves.capture({ scopes: taskScopes(task) });
        if (epoch !== runtime.epoch) return;
        if (checked && hasLaterAdmission(task, checked)) newerProgress(task);
        else if (task.offset < task.steps.length) unresolvedResult(task);
        return;
      }
      if (hasLaterAdmission(task, fresh)) {
        newerProgress(task);
        return;
      }
      if (!await saves.pendingBase(task, fresh, epoch, { recovery: true })) return;
      const beforeWrite = await saves.capture({ scopes: taskScopes(task) });
      if (epoch !== runtime.epoch || !saves.positionMatches(task.position, beforeWrite)) return;
      if (hasLaterAdmission(task, beforeWrite)) {
        newerProgress(task);
        return;
      }
      if (task.inFlight?.channel === 'context' && contextAdmission(task, beforeWrite) === 'accepted') {
        task.cancelledPending = true;
        await persist(task, epoch);
        unresolvedResult(task);
        return;
      }
      if (task.inFlight) {
        note(task, row(task, task.offset, 'unknown', null, null, task.inFlight.error ?? 'confirmation_unavailable'));
        task.offset++;
      }
      for (; task.offset < task.steps.length; task.offset++) {
        note(task, row(task, task.offset, 'stopped', 0, true, 'cancelled'));
      }
      task.inFlight = null;
      if (!task.compact) await persist(task, epoch);
      await finish(task, epoch);
    });
  }

  async function call(stepName, input, options = {}) {
    const step = getStep(stepName);
    if (runtime.restoring) throw busyError('A restore is in progress');
    if (!step || step.channel !== 'context' || runtime.busy || !runtime.routeReady) {
      throw turnError('not_ready', 'Cannot run direct context step right now');
    }
    return exclusive(async (epoch) => {
      if (requiredCapability(step)) throw turnError('capability_missing', 'Missing step capability', { capability: requiredCapability(step) });
      const unsent = (error) => ({ step: stepName, status: 'stopped', charged: 0, settled: true, error });
      if (!await saves.place() || !await saves.leavesNothing()) return unsent('NETWORK');
      if (epoch !== runtime.epoch) return unsent('conversation_changed');
      notElsewhere();
      if (step.replay === 'none') {
        const saved = await saves.checkpoint();
        if (!saved.ok || epoch !== runtime.epoch) throw turnError('save_unavailable', 'Cannot store private replay baseline');
        runtime.base = saves.baseline(saved.record);
        runtime.sentThrough = saved.record.machine.g;
      }
      await orStopped(runtime.channel?.flush(clone(runtime.machine.state)));
      if (epoch !== runtime.epoch) return { step: stepName, status: 'unknown', charged: null, settled: null };
      const { variables } = await vars(step, input ?? null, { allowCheckpoint: true });
      const routeSignal = controller.signal;
      const signal = options.signal ? AbortSignal.any([routeSignal, options.signal]) : routeSignal;
      if (epoch !== runtime.epoch) return { step: stepName, status: 'unknown', charged: null, settled: null };
      const request = {
        context: step.context, vars: variables,
        ...(options.batch ? { batch: options.batch } : {}),
        tool: step.tool,
        instance: options.instance, key: ['hg', def.id, runtime.execution, executionId()].join(':'),
      };
      const { op: operation, reply, recovery } = await direct.start('call', stepName,
        [step.version ?? null, input ?? null], request, epoch);
      const response = reply ?? await invokeContext(recovery ? { ...operation, recovery } : operation, signal, null, {}, recovery);
      if (response?.settled) direct.finish(operation);
      if (epoch !== runtime.epoch || !response) return { step: stepName, status: 'unknown', charged: null, settled: null };
      if (response.status === 'receipt_unavailable' || response.status === 'admission_denied') {
        return { step: stepName, status: response.settled ? 'stopped' : 'unknown', charged: response.charged,
          settled: response.settled, error: response.error, ...waitHint(response),
          ...(runtime.channel?.full(response.error, runtime.machine.state) ? { reason: 'context_full' } : {}) };
      }
      if (response.status !== 'admission_denied' && Number.isSafeInteger(operation.vars.hg?.through)) {
        runtime.sentThrough = operation.vars.hg.through;
      }
      const applied = response.status === 'complete' && adoptModel(step, response);
      return {
        step: stepName,
        status: applied?.ok ? 'applied' : 'failed',
        charged: response.charged,
        settled: true,
        ...(applied && !applied.ok && applied.error ? { error: applied.error } : {}),
      };
    });
  }

  // Before the card stream is moved: that would delete what the other page's game is remembered by.
  function notElsewhere() {
    if (!saves.playedElsewhere()) return;
    lockProgress('newer_progress');
    throw turnError('not_ready', 'Restore or start a new game first');
  }

  async function narrate(id, variables, options = {}) {
    if (runtime.disposed) throw abortError('Game disposed');
    if (runtime.busy) throw busyError('A turn is already running');
    if (runtime.restoring) throw busyError('A restore is in progress');
    if (!runtime.routeReady) throw turnError('not_ready', 'Restore or start a new game first');
    if (!runtime.capabilities().contexts) throw turnError('capability_missing', 'Missing contexts capability', { capability: 'contexts' });
    if (options.signal?.aborted) throw abortError('Narration aborted');

    abortActiveNarration('superseded');
    const epoch = runtime.epoch;
    const localController = new AbortController();
    const signal = options.signal ? AbortSignal.any([localController.signal, options.signal]) : localController.signal;
    let finishPacket;
    const packetDone = new Promise((resolve) => { finishPacket = resolve; });
    const entry = { controller: localController, epoch, reason: null, packetDone, stop: new AbortController() };
    // A stop leaves the reply to the platform, which settles it and hands over what was written.
    const link = follow(signal, entry.stop.signal);
    let sent = false;
    activeNarration = entry;
    const prevPacket = lastNarrationPacket;
    lastNarrationPacket = Promise.all([prevPacket, packetDone]).then(() => {});

    const toAbortError = () => {
      if (entry.reason === 'conversation_changed') return turnError('conversation_changed', 'Conversation changed');
      if (entry.reason === null && epoch !== runtime.epoch) return turnError('conversation_changed', 'Conversation changed');
      return abortError('Narration aborted');
    };

    try {
      let packet;
      try {
        if (!await raceAbort(saves.place(), link.signal, toAbortError) || !await raceAbort(saves.leavesNothing(), link.signal, toAbortError)) {
          // The platform's own code for a line that fails.
          throw Object.assign(new Error('The conversation cannot be read'), { code: 'NETWORK' });
        }
        notElsewhere();
        await raceAbort(Promise.resolve(runtime.channel?.flush(clone(runtime.machine.state))), link.signal, toAbortError);
        packet = await saves.packet(true, undefined, signal, undefined, 'text');
      } finally {
        finishPacket();
      }
      if (link.signal.aborted) throw toAbortError();
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      const baseKey = !packet.broken && packet.base ? canonical(packet.base) : null;
      const { op, reply } = await direct.start('narrate', id, variables ?? null,
        { context: id, key: ['hg', def.id, runtime.execution, executionId()].join(':'), vars: clone({ ...variables, hg: packet }) }, epoch);
      if (signal.aborted) throw toAbortError();
      const onDelta = typeof options.onDelta === 'function'
        ? (...deltaArgs) => {
          if (signal.aborted || epoch !== runtime.epoch) return;
          options.onDelta(...deltaArgs);
        }
        : undefined;
      const response = reply ?? await raceAbort(
        metered(() => {
          sent = true;
          return sdk.context.run(id, clone(op.vars), { idempotencyKey: op.key, onDelta, signal: link.signal });
        }, link.signal).catch((error) => { throw !sent && entry.stop.signal.aborted ? toAbortError() : error; }),
        signal,
        toAbortError,
      );
      if (signal.aborted) throw toAbortError();
      if (epoch !== runtime.epoch) throw turnError('conversation_changed', 'Conversation changed');
      if (response.settled) direct.finish(op);
      if (response.settled && !packet.broken && baseKey !== null &&
          Number.isSafeInteger(packet.through) && canonical(runtime.base) === baseKey) {
        runtime.sentThrough = Math.max(runtime.sentThrough, packet.through);
      }
      return { text: response.settled ? response.text : '', charged: response.charged, settled: response.settled };
    } finally {
      link.release();
      finishPacket();
      if (activeNarration === entry) activeNarration = null;
    }
  }

  async function retryQuote() {
    if (!unsent || unsent.epoch !== runtime.epoch) throw turnError('nothing_to_retry', 'No step was confirmed as unsent');
    return plan([unsent.item]);
  }

  function pending() {
    if (!runtime.routeReady || !runtime.capabilities().saves) return null;
    const task = liveTurn?.epoch === runtime.epoch ? liveTurn.task : unsavedTask() ?? saves.pending();
    if (!task || task.version !== 1 || task.game !== def.id || task.batchOpenDenied) return null;
    const step = task.steps[task.offset]?.step ?? task.steps.at(-1)?.step;
    const channel = getStep(step)?.channel;
    if (!channel) return null;
    const state = task.stopReason || task.inFlight?.admissionError || task.offset >= task.steps.length ? 'finished' :
      task.inFlight ? 'in-flight' : 'not-sent';
    // own: this browser sent it, no page of it has seen the turn end, and the player did not stop it.
    return { step, channel, state, ...(!task.cancelledPending && runtime.presence.own.has(callsOf(task)) ? { own: true } : {}) };
  }
  /** Runs job() once no restore is running and while no other page of this browser plays a turn of
   * this game. Resolves to whether it ran: false also when the browser cannot tell. */
  async function alone(job) {
    await runtime.restored();
    return runtime.presence.alone(job);
  }

  runtime.flushLiveTurn = ({ sync = true } = {}) => {
    // A turn kept in memory because its save failed is written when the page hides or closes.
    const active = liveTurn ?? (unsaved?.epoch === runtime.epoch ? unsaved : null);
    if (!active || active.epoch !== runtime.epoch || !active.task) return false;
    const task = active.task;
    if (task.inFlight) {
      const flightKey = task.inFlight.key ?? '__main__';
      if (persistedInFlightKey !== flightKey) {
        syncTaskState(task);
        persistedInFlightKey = flightKey;
        inFlightWasPersisted = true;
        void saves.flushTaskNow(task, active.epoch, { sync });
      }
      return true;
    }
    const hasProgress = Boolean(task.admitted || runtime.rows.some((c) => c.g > task.startG));
    if (hasProgress) {
      const token = `${task.offset}:${runtime.machine.g}:${task.rows.length}`;
      if (persistedLiveToken !== token) {
        syncTaskState(task);
        persistedLiveToken = token;
        inFlightWasPersisted = true;
        void saves.flushTaskNow(task, active.epoch, { sync });
      }
      return true;
    }
    return false;
  };
  runtime.lockProgress = reason => lockProgress(reason, liveTurn?.task);
  /** What the keys of the running turn's calls start with, while one runs. */
  const callsOf = (task) => `${['hg', def.id, task.execution, task.turn].join(':')}:`;
  runtime.callsOfTurn = () => (liveTurn?.epoch === runtime.epoch ? callsOf(liveTurn.task) : null);
  return { turn: { plan, run: stoppable(run), retry: stoppable(retry), retryable, resume: stoppable(resume), pending, alone, playing: () => runtime.presence.playing(), cancel, stop, retryQuote },
    ai: { call: stoppable(call), narrate } };
}
