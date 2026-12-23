// Error codes: every way a turn can fail maps to one named code, one sentence in each
// locale, and a copyable report that carries no game content.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, TURN_ERROR_CODES } from '../../game-core/src/index.mjs';
import { definition, fixture, model, tool } from '../../game-core/conformance/fixture.mjs';
import { createTurnUxCore } from '../src/core.mjs';
import { createTurnUx, VERSION } from '../src/index.mjs';
import { TURN_TEXT, FORBIDDEN, sentence } from '../src/copy.mjs';
import { TURN_ERRORS, KNOWN_CODES, keyOfRow, keyOfThrown, errorCode, errorReport, clip } from '../src/errors.mjs';
import { noise } from '../../game-core/test/stored-noise.mjs';

const LOCALES = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
// Keys that reuse a status sentence the bar already had (no e_<key> of their own).
const STATUS_WORDED = new Set(['not_sent', 'result_unknown',
  'newer_progress', 'progress_unverified', 'other']);

function fakeDom({ clipboard, execCommand } = {}) {
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      hidden: false,
      lang: '',
      id: '',
      textContent: '',
      innerHTML: '',
      dataset: {},
      attributes: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) {
        for (const n of nodes) {
          n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) {
        this.append(n);
        return n;
      },
      prepend(...nodes) {
        for (const n of nodes.reverse()) {
          n.parentNode = this;
          this.children.unshift(n);
        }
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn();
      },
      findAll(pred) {
        const out = [];
        const walk = (node) => {
          if (pred(node)) out.push(node);
          for (const c of node.children) walk(c);
        };
        walk(this);
        return out;
      },
    };
    return el;
  };
  const head = makeEl('head');
  const selection = { ranges: [], removeAllRanges() { this.ranges = []; }, addRange(r) { this.ranges.push(r); } };
  const doc = {
    head,
    defaultView: { navigator: clipboard ? { clipboard } : {}, getSelection: () => selection },
    createRange: () => ({ node: null, selectNodeContents(n) { this.node = n; } }),
    execCommand: (cmd) => (execCommand ? execCommand(cmd) : false),
    selection,
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  head.ownerDocument = doc;
  const container = doc.createElement('div');
  return { doc, container };
}

function defNoFallback() {
  const base = definition();
  return { ...base, steps: { ...base.steps, resolve: { version: 1, channel: 'context', context: 'turn', tool, purpose: 'resolve' } } };
}
async function newGame(f, def = defNoFallback()) {
  const game = createGame(def, f.sdk, { seed: 'errors' });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  return game;
}
const flush = () => new Promise((r) => setImmediate(r));
// Waits in real time for what a test checks next, not a fixed number of event-loop turns:
// game-core hashes the state with WebCrypto, which finishes on another thread, so a busy
// machine (CI runs many test files at once) needs more turns than a quiet one.
async function until(cond, label = 'the condition', ms = 10_000) {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setImmediate(r));
  }
}

// The whole mapping, written out: a change to any code is a visible change to this list.
const EXPECTED = {
  save_over_budget: 'SAVE-FULL', save_unavailable: 'SAVE-OFF', not_ready: 'NOT-READY', nothing_to_retry: 'NOT-READY',
  disposed: 'NOT-READY', BUSY: 'BUSY', conversation_changed: 'SWITCHED', invalid_plan: 'CARD-ERROR',
  slots_full: 'SLOTS-FULL', slot_busy: 'SLOT-BUSY', slot_conflict: 'SLOT-CHANGED', slot_unreadable: 'SLOT-UNREADABLE', slot_invalid: 'SLOT-UNREADABLE', unsaved_progress: 'UNSAVED',
  quote_stale: 'CARD-ERROR', step_version_changed: 'CARD-UPDATED',
  INSUFFICIENT: 'NO-CREDITS', CHARGE_LIMIT: 'STEP-COST', budget_exceeded: 'STEP-COST', LIMIT_REACHED: 'CHATS-FULL',
  RATE_LIMITED: 'RATE', PAUSED: 'RATE', MODEL_UNSUPPORTED: 'MODEL-TOOLS', tool_mode_unsupported: 'MODEL-TOOLS',
  CONTEXT_UNAVAILABLE: 'AI-UNAVAILABLE', CONFLICT: 'CONFLICT', BATCH_CLOSED: 'EXPIRED', UNAUTHORIZED: 'SIGNED-OUT',
  INVALID_ARGS: 'CARD-ERROR', NOT_SUPPORTED: 'CARD-ERROR', HOST_DENIED: 'CARD-ERROR', UNKNOWN_CAPABILITY: 'CARD-ERROR',
  invalid_main_text: 'CARD-ERROR', send_failed: 'UNKNOWN', main_not_sent: 'MSG-NOT-SENT',
  forced_tool_missing: 'AI-NO-MOVE', tool_missing: 'AI-NO-MOVE', wrong_tool: 'AI-BAD-MOVE', invalid_tool_args: 'AI-BAD-MOVE',
  command_rejected: 'AI-BAD-MOVE', output_limit: 'AI-TOO-LONG', service_unavailable: 'LINE-DOWN', failed: 'AI-FAILED',
  interrupted: 'AI-CUT-OFF', stopped: 'AI-STOPPED', discarded: 'NO-RECORD', moderated: 'AI-BLOCKED', confirmation_required: 'NO-RECORD',
  confirmation_unavailable: 'UNKNOWN', confirmation_timeout: 'UNKNOWN', NETWORK: 'NETWORK',
  newer_progress: 'NEWER-SAVE', progress_unverified: 'SAVE-UNCHECKED', context_full: 'CONTEXT-FULL',
};

test('every known code maps to its named code, and the list is complete', () => {
  assert.deepEqual([...KNOWN_CODES].sort(), Object.keys(EXPECTED).sort());
  for (const [code, id] of Object.entries(EXPECTED)) {
    assert.equal(errorCode(keyOfRow({ error: code })), `HR-${id}`, code);
  }
  assert.equal(errorCode(keyOfRow({ status: 'unknown' })), 'HR-UNKNOWN');
  // A row whose outcome is unknown is never named after a refusal, whatever its error says.
  assert.equal(errorCode(keyOfRow({ status: 'unknown', error: 'NETWORK' })), 'HR-NETWORK', 'the server not answering has its own code');
  assert.equal(errorCode(keyOfThrown(Object.assign(new Error('x'), { code: 'NETWORK' }))), 'HR-NETWORK');
  assert.equal(keyOfThrown(Object.assign(new Error('x'), { code: 'NETWORK', sent: false })), 'save_write', 'before the send it is a save that did not land');
  for (const error of ['send_failed', 'main_not_sent', 'INSUFFICIENT', 'confirmation_timeout']) {
    assert.equal(keyOfRow({ status: 'unknown', error, charged: null, settled: null }), 'result_unknown', error);
  }
  assert.equal(keyOfRow({ status: 'unknown', error: 'newer_progress' }), 'newer_progress');
  assert.equal(keyOfRow({ status: 'unknown', error: 'progress_unverified' }), 'progress_unverified');
  assert.equal(errorCode(keyOfRow({ status: 'failed', error: 'something new' })), 'HR-OTHER', 'a cause nobody reported is not guessed');
  assert.equal(errorCode(keyOfRow({ status: 'failed' })), 'HR-AI-FAILED', 'the status alone still names it');
  assert.equal(errorCode(keyOfRow({ error: 'something new' })), 'HR-OTHER');
  assert.equal(new Set(Object.values(TURN_ERRORS).map((e) => e.id)).size, Object.keys(TURN_ERRORS).length, 'ids are unique');
});

test('the platform reason wins over the row status', () => {
  assert.equal(keyOfRow({ status: 'failed', error: 'failed', reason: 'output_limit' }), 'ai_too_long');
  assert.equal(keyOfRow({ status: 'failed', error: 'failed', reason: 'forced_tool_missing' }), 'ai_no_action');
});

test('every code game-core throws has a key, and refusals before sending are named as such', () => {
  for (const code of TURN_ERROR_CODES) {
    const key = keyOfThrown(Object.assign(new Error('x'), { code, sent: false, ...(code === 'capability_missing' ? { data: { capability: 'contexts' } } : {}) }));
    assert.notEqual(key, 'other', code);
    assert.notEqual(key, 'not_sent', `${code} needs its own key, not the generic one`);
    assert.ok(TURN_ERRORS[key], code);
  }
  assert.equal(keyOfThrown(Object.assign(new Error('x'), { code: 'capability_missing', sent: false, data: { capability: 'saves' } })), 'saves_missing');
  assert.equal(keyOfThrown(Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS', sent: false })), 'save_full');
  // No key left: deleting a save helps, so Retry must stay (save_full offers none). The website's
  // own message says keys or space without telling which.
  for (const message of ['too many save keys', 'saves are full: 10 keys or 1 MB in total']) {
    assert.equal(keyOfThrown(Object.assign(new Error(message), { code: 'INVALID_ARGS', sent: false })), 'slots_full', message);
    // Without sent: false the step may have gone out; slots_full would say it was not sent.
    assert.equal(keyOfThrown(Object.assign(new Error(message), { code: 'INVALID_ARGS' })), 'save_full', message);
  }
  assert.equal(keyOfThrown(Object.assign(new Error('save key is not valid'), { code: 'INVALID_ARGS', sent: false })), 'card_error');
  // A stage with a total across every key (1 MB since 2026-12-20) refuses with this message.
  assert.equal(keyOfThrown(Object.assign(new Error('save quota exceeded'), { code: 'INVALID_ARGS', sent: false })), 'save_full');
  assert.equal(keyOfThrown(Object.assign(new Error('slow down'), { code: 'RATE_LIMITED', sent: false })), 'save_write');
  assert.equal(keyOfThrown(Object.assign(new Error('x'), { sent: false })), 'not_sent');
  assert.equal(keyOfThrown(new Error('x')), 'result_unknown', 'no sent: false means it may have gone out');
  assert.equal(keyOfThrown(Object.assign(new Error('x'), { code: 'conversation_changed' })), 'result_unknown');
});

test('every row error game-core writes has a key', () => {
  const src = readFileSync(new URL('../../game-core/src/turn.mjs', import.meta.url), 'utf8');
  const written = new Set([...src.matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]));
  const ignored = new Set(['cancelled', 'previous_step_stopped', 'progress_adopted']); // the bar returns to ready for these
  for (const code of written) {
    if (ignored.has(code)) continue;
    assert.notEqual(keyOfRow({ error: code }), 'other', code);
  }
});

test('every named failure has its own sentence in every locale, with no forbidden word', () => {
  for (const lang of LOCALES) {
    const t = TURN_TEXT[lang];
    for (const key of Object.keys(TURN_ERRORS)) {
      if (STATUS_WORDED.has(key)) continue;
      assert.ok(typeof t['e_' + key] === 'string' && t['e_' + key].length > 4, `${lang} e_${key}`);
    }
    for (const k of ['charge_none', 'charge_some', 'charge_unknown', 'errorCode', 'copyReport', 'copied', 'copyFailed']) {
      assert.ok(t[k], `${lang} ${k}`);
    }
    assert.ok(t.errorCode.includes('{code}'), lang);
    for (const [k, v] of Object.entries(t)) {
      for (const word of FORBIDDEN) assert.ok(!v.toLowerCase().includes(word.toLowerCase()), `${lang} ${k}: ${word}`);
    }
  }
});

test('the bar sentence is the reason followed by what was charged', () => {
  for (const lang of LOCALES) {
    const t = TURN_TEXT[lang];
    const base = { status: 'failed_charged', error: { key: 'ai_too_long' } };
    assert.equal(sentence({ ...base, charge: 'some' }, t), t.e_ai_too_long + (lang.startsWith('zh') || lang === 'ja' ? '' : ' ') + t.charge_some, lang);
    assert.ok(sentence({ ...base, charge: 'unknown' }, t).endsWith(t.charge_unknown), lang);
    assert.ok(sentence({ status: 'failed_uncharged', charge: 'none', error: { key: 'save_full' } }, t).endsWith(t.charge_none), lang);
    assert.equal(sentence({ status: 'failed_uncharged', charge: 'none', error: { key: 'other' } }, t), t.failed_uncharged, `${lang}: unknown codes keep the plain sentence`);
  }
});

test('a custom prefix is used when valid, HR otherwise', () => {
  assert.equal(errorCode('save_full', 'WG'), 'WG-SAVE-FULL');
  assert.equal(errorCode('save_full', 'wg'), 'HR-SAVE-FULL');
  assert.equal(errorCode('save_full', 'TOOLONGPREFIX'), 'HR-SAVE-FULL');
  assert.equal(errorCode('nope'), 'HR-OTHER');
});

test('the report names the failure without game content', () => {
  const text = errorReport({ key: 'save_full', step: 'night_act', actorLabel: 'Seat 3', raw: 'save_over_budget', sent: false,
    name: 'Error', message: 'Pending turn exceeds the storage budget\nsecret line two', status: 'failed_uncharged', charge: 'none', attempts: 2 },
  { prefix: 'HR', version: '1.4.0', locale: 'en', model: 'Model A', now: new Date('2026-12-19T10:00:00Z') });
  assert.equal(text, [
    'HR-SAVE-FULL',
    'time: 2026-12-19T10:00:00.000Z',
    'step: night_act (Seat 3)',
    'outcome: status failed_uncharged, charge none, retries 2',
    'error: save_over_budget, not sent',
    'exception: Error: Pending turn exceeds the storage budget secret line two',
    'chat model: Model A',
    'component: game-turn-ux 1.4.0, en',
  ].join('\n'));
  assert.equal(clip('x'.repeat(500)).length, 160);
  assert.equal(clip('a\u0000b\nc'), 'a b c');
});

test('VERSION matches the manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, manifest.version);
});

test('a model reply with no move shows HR-AI-NO-MOVE, its sentence and what was charged', async () => {
  const f = fixture();
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.at(-1).seq + 1, callId, status: 'failed', settled: true, charged: 1 });
    return { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' };
  };
  const game = await newGame(f);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await ux.execute([{ step: 'resolve', actorLabel: 'Seat 4' }]);
  const st = ux.getState();
  assert.deepEqual([st.status, st.charge, st.error.code, st.error.step, st.error.actorLabel, st.error.reason, st.canRetry],
    ['failed_charged', 'some', 'HR-AI-NO-MOVE', 'resolve', 'Seat 4', 'forced_tool_missing', true]);
  assert.equal(sentence(st, TURN_TEXT['zh-Hant']), TURN_TEXT['zh-Hant'].e_ai_no_action + TURN_TEXT['zh-Hant'].charge_some);
  ux.dispose();
});

test('a later step refused before sending asks for a progress check and still names the cause', async () => {
  const f = fixture();
  const def = { ...defNoFallback(), project: (state) => ({ before: state.value, extra: state.value > 0 ? noise(70000, 6) : '' }) };
  f.sdk.context.run = async (_id, vars) => ({ ...model(), callId: f.admit(vars) });
  const game = await newGame(f, def);
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  const plain = game.turn.run;
  game.turn.run = (steps) => plain(steps, { maxCharge: 9 });
  await assert.rejects(ux.execute([{ step: 'resolve' }, { step: 'resolve' }]));
  const st = ux.getState();
  // Step one was charged and its journal is kept, so the turn is checked first; the code still names the cause.
  assert.deepEqual([st.status, st.error.code, st.error.sent], ['needs_reconcile', 'HR-SAVE-FULL', false]);
  ux.dispose();
});

test('a custom prefix reaches the state', async () => {
  const f = fixture();
  f.sdk.context.run = async () => { throw Object.assign(new Error('x'), { code: 'CONTEXT_UNAVAILABLE' }); };
  const game = await newGame(f);
  const ux = createTurnUxCore({ game, autoRetry: 0, errorPrefix: 'WG' });
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().error.code, 'WG-AI-UNAVAILABLE');
  ux.dispose();
});

async function failedBanner(dom) {
  const f = fixture();
  f.sdk.context.run = async () => { throw Object.assign(new Error('Unavailable'), { code: 'CONTEXT_UNAVAILABLE' }); };
  f.sdk.model = { get: () => ({ name: 'Model B', cost: '1', capabilities: {} }) };
  const game = await newGame(f);
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 0 });
  ux.renderBanner(dom.container);
  await ux.execute([{ step: 'resolve', actorLabel: 'Seat 1' }]);
  const details = dom.container.findAll((n) => n.className === 'hr-turn-error')[0];
  return { ux, details, report: details?.children.find((n) => n.tagName === 'PRE'), copy: details && details.findAll((n) => n.dataset?.action === 'copy-report')[0],
    note: details && details.findAll((n) => n.className === 'hr-turn-copied')[0] };
}

test('the bar shows the code, and the details hold the report with a copy button', async () => {
  let copied = '';
  const dom = fakeDom({ clipboard: { async writeText(v) { copied = v; } } });
  const { ux, details, report, copy, note } = await failedBanner(dom);
  assert.equal(details.tagName, 'DETAILS');
  assert.equal(copy.className, 'hr-turn-report-btn', 'not counted with the recovery buttons');
  assert.equal(details.children[0].textContent, 'Error code HR-AI-UNAVAILABLE');
  assert.ok(report.textContent.startsWith('HR-AI-UNAVAILABLE\n'));
  assert.match(report.textContent, /step: resolve \(Seat 1\)/);
  assert.match(report.textContent, /chat model: Model B/);
  // One reportText() call: two calls a millisecond apart carry different times.
  const fresh = ux.reportText();
  assert.equal(fresh, report.textContent.replace(/time: .*/, fresh.match(/time: .*/)[0]));
  copy.click();
  await flush();
  assert.equal(copied, report.textContent);
  assert.equal(note.textContent, 'Copied');
  ux.dismiss();
  assert.equal(dom.container.findAll((n) => n.className === 'hr-turn-error').length, 0, 'gone once the failure is closed');
  ux.dispose();
});

test('a refused clipboard falls back to selection, then to asking the player to select', async () => {
  const blocked = { async writeText() { throw new Error('NotAllowedError'); } };
  const viaSelection = fakeDom({ clipboard: blocked, execCommand: () => true });
  const a = await failedBanner(viaSelection);
  a.copy.click();
  await flush();
  assert.equal(a.note.textContent, 'Copied');
  assert.equal(viaSelection.doc.selection.ranges[0].node, a.report);
  a.ux.dispose();

  const nothing = fakeDom({ clipboard: blocked, execCommand: () => false });
  const b = await failedBanner(nothing);
  b.copy.click();
  await flush();
  assert.equal(b.note.textContent, "Couldn't copy automatically. Select the text above.");
  assert.equal(nothing.doc.selection.ranges[0].node, b.report, 'the report is left selected');
  b.ux.dispose();
});

test('an error marked not sent with an earlier charge shows that charge, not "nothing charged"', async () => {
  const thrown = Object.assign(new Error('Pending turn exceeds the storage budget'), { code: 'save_over_budget', sent: false, charged: 2 });
  const game = { turn: { run: async () => { throw thrown; }, pending: () => null }, on: () => () => {} };
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  await assert.rejects(ux.execute([{ step: 'a' }, { step: 'b' }]));
  const st = ux.getState();
  // Without err.stepCharge the turn's charge is all that is known: it may be this step's.
  assert.deepEqual([st.status, st.charge, st.error.code, st.error.sent], ['failed_charged', 'some', 'HR-SAVE-FULL', false]);
  assert.ok(sentence(st, TURN_TEXT.en).endsWith(TURN_TEXT.en.charge_some));
  const unknown = Object.assign(new Error('x'), { code: 'save_over_budget', sent: false, charged: null });
  const ux2 = createTurnUxCore({ game: { ...game, turn: { ...game.turn, run: async () => { throw unknown; } } }, autoRetry: 0 });
  await assert.rejects(ux2.execute([{ step: 'a' }]));
  assert.equal(ux2.getState().charge, 'unknown');
  // game-core 1.5.1 names the step and its own charge: a seat refused before its first send
  // after other seats were charged was charged nothing itself; one refused before its repair
  // keeps the charge of its first attempt.
  for (const [stepCharge, expected] of [['none', ['failed_uncharged', 'none', 'some', 'Seat 2']], ['some', ['failed_charged', 'some', undefined, 'Seat 2']]]) {
    const err = Object.assign(new Error('x'), { code: 'save_over_budget', sent: false, charged: 2, step: 'b', stepCharge });
    const ux3 = createTurnUxCore({ game: { ...game, turn: { ...game.turn, run: async () => { throw err; } } }, autoRetry: 0 });
    await assert.rejects(ux3.execute([{ step: 'a', actorLabel: 'Seat 1' }, { step: 'b', actorLabel: 'Seat 2' }]));
    const s3 = ux3.getState();
    assert.deepEqual([s3.status, s3.charge, s3.turnCharge, s3.error.actorLabel], expected);
  }
});

test('slots full: the bar offers the save panel and Retry, not another model or Skip, and retries once a slot is freed', async () => {
  const stored = new Map([['hg-meta', { version: 1, entries: [] }], ...Array.from({ length: 9 }, (_, i) => ['hg-' + i, 'x'])]);
  const f = fixture({ stored });
  const game = createGame(defNoFallback(), f.sdk, { seed: 'full', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew(), true);
  let opened = 0;
  const dom = fakeDom();
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 0,
    onOpenSlots: () => { opened++; }, onSkip: () => {}, onSwitchModel: () => {} });
  ux.renderBanner(dom.container);
  await ux.execute([{ step: 'resolve' }]).catch(() => {});
  assert.equal(ux.getState().error?.key, 'slots_full');
  const actions = () => dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action) ?? [];
  assert.deepEqual(actions(), ['open-slots', 'retry', 'dismiss'], 'another model or skipping cannot free a slot');
  dom.container.findAll((n) => n.dataset?.action === 'open-slots')[0].click();
  assert.equal(opened, 1);
  const runs = () => f.calls.filter(([kind]) => kind === 'run').length;
  assert.equal(runs(), 0, 'nothing was sent');
  await game.slots.remove('legacy');
  await until(() => ux.getState().status === 'ready', 'the freed slot to retry the turn');
  assert.equal(ux.getState().status, 'ready', 'freeing a slot retries the stopped turn once');
  assert.equal(runs(), 1);
  ux.dispose();
});

test('save over budget: no other model and no Retry, but Skip and the save panel, even when the bar cannot be closed', async () => {
  const f = fixture();
  const game = await newGame(f);
  let opened = 0;
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 0, barrier: true, dismissible: false,
    onSkip: () => {}, onSwitchModel: () => {}, onOpenSlots: () => { opened++; } });
  const dom = fakeDom();
  ux.renderBanner(dom.container);
  game.turn.run = async () => { throw Object.assign(new Error('over'), { code: 'save_over_budget', sent: false, charged: 0 }); };
  await ux.execute([{ step: 'resolve' }]).catch(() => {});
  assert.equal(ux.getState().error?.key, 'save_full');
  const actions = dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action) ?? [];
  // 1.6.1: Skip shows. The card's own move is usually smaller than the step that did not fit;
  // before, a bar that cannot be closed had no button at all and the game stopped.
  assert.deepEqual(actions, ['open-slots', 'skip'], 'the same step does not fit again, another model cannot help');
  dom.container.findAll((n) => n.dataset?.action === 'open-slots')[0].click();
  assert.equal(opened, 1);
  ux.dispose();
});

test('a full save after the step may have gone out: Continue and the save panel, never Skip', async () => {
  const f = fixture();
  const game = await newGame(f);
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 0, barrier: true, dismissible: false,
    onSkip: () => {}, onSwitchModel: () => {}, onOpenSlots: () => {} });
  const dom = fakeDom();
  ux.renderBanner(dom.container);
  game.turn.run = async () => { throw Object.assign(new Error('Save value is too large'), { code: 'INVALID_ARGS' }); };
  await ux.execute([{ step: 'resolve' }]).catch(() => {});
  assert.equal(ux.getState().error?.key, 'save_full');
  const buttons = dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children ?? [];
  assert.deepEqual(buttons.map((b) => b.dataset.action), ['recheck', 'open-slots']);
  assert.equal(buttons[0].textContent, 'Continue');
  ux.dispose();
});

test('a save that did not go through before the send: Retry, no other model', async () => {
  const f = fixture();
  const game = await newGame(f);
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 0, onSkip: () => {}, onSwitchModel: () => {} });
  const dom = fakeDom();
  ux.renderBanner(dom.container);
  game.turn.run = async () => { throw Object.assign(new Error('busy'), { code: 'RATE_LIMITED', sent: false, charged: 0 }); };
  await ux.execute([{ step: 'resolve' }]).catch(() => {});
  assert.equal(ux.getState().error?.key, 'save_write');
  const actions = dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action) ?? [];
  assert.deepEqual(actions, ['retry', 'skip', 'dismiss']);
  ux.dispose();
});

// Every way a turn stops leaves a way on: the buttons the bar draws for the server not
// answering and for paid turns past the save that cannot be brought back.
function stubGame({ run, pending = () => null, resume = async () => null, continueFromSave }) {
  return { locked: null, turn: { run, pending, resume, retryable: () => null, retry: async () => null },
    save: continueFromSave ? { continueFromSave } : {}, on: () => () => {} };
}
const buttons = (dom) => dom.container.findAll((n) => n.className?.startsWith?.('hr-turn-btn')).map((n) => n.dataset.action);

test('the server not answering: HR-NETWORK, and the only button is Retry', async () => {
  const dom = fakeDom();
  const task = { channel: 'context' };
  let open = false;
  const game = stubGame({
    run: async () => { open = true; return { rows: [{ step: 'resolve', status: 'unknown', error: 'NETWORK', charged: null, settled: null }] }; },
    pending: () => (open ? task : null),
  });
  const ux = createTurnUx({ game, locale: 'zh-Hant', onSkip: () => true, onSwitchModel: () => {}, autoRetry: 0 });
  ux.renderBanner(dom.container);
  await ux.execute([{ step: 'resolve' }]);
  assert.equal(ux.getState().status, 'needs_reconcile');
  assert.equal(ux.getState().error.code, 'HR-NETWORK');
  assert.deepEqual(buttons(dom), ['retry']);
  ux.dispose();
});

test('paid turns past the save cannot be brought back: HR-UNSAVED, and the only button continues from the save', async () => {
  const dom = fakeDom();
  let goOn = false;
  const game = stubGame({
    run: async () => {
      if (goOn) return { rows: [{ step: 'resolve', status: 'applied', charged: 2, settled: true }] };
      throw Object.assign(new Error('Paid turns after the save cannot be restored'), { code: 'unsaved_progress', sent: false, charged: 0 });
    },
    continueFromSave: () => { goOn = true; return true; },
  });
  const ux = createTurnUx({ game, locale: 'zh-Hant', onSkip: () => true, onSwitchModel: () => {}, autoRetry: 0, dismissible: false });
  ux.renderBanner(dom.container);
  await ux.execute([{ step: 'resolve' }]).catch(() => null);
  assert.equal(ux.getState().error.code, 'HR-UNSAVED');
  assert.deepEqual(buttons(dom), ['continue-from-save']);
  dom.container.findAll((n) => n.dataset?.action === 'continue-from-save')[0].click();
  await until(() => ux.getState().status === 'ready', 'the game to go on from the save');
  assert.equal(ux.getState().status, 'ready');
  ux.dispose();
});

test('a seat whose record is past what the model reads: another model, the save panel and Skip, never Retry', async () => {
  // game-core marks LIMIT_REACHED from a channel-history seat as reason context_full: the
  // same step is refused again, so retrying cannot help.
  assert.equal(keyOfRow({ status: 'stopped', error: 'LIMIT_REACHED', reason: 'context_full' }), 'context_full');
  assert.equal(keyOfRow({ status: 'stopped', error: 'LIMIT_REACHED' }), 'conversations_full', 'without the reason it stays the chat limit');
  assert.equal(errorCode('context_full'), 'HR-CONTEXT-FULL');
  const f = fixture();
  const game = await newGame(f);
  let opened = 0;
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en', autoRetry: 2,
    onSkip: () => {}, onSwitchModel: () => {}, onOpenSlots: () => { opened++; } });
  const dom = fakeDom();
  ux.renderBanner(dom.container);
  let runs = 0;
  game.turn.run = async () => { runs++; return { rows: [{ step: 'resolve', channel: 'context', status: 'stopped', charged: 0, settled: true, error: 'LIMIT_REACHED', reason: 'context_full' }], charged: 0 }; };
  await ux.execute([{ step: 'resolve' }]).catch(() => {});
  const st = ux.getState();
  assert.deepEqual([st.status, st.error?.key, st.error?.code, st.charge], ['failed_uncharged', 'context_full', 'HR-CONTEXT-FULL', 'none']);
  assert.equal(runs, 1, 'not retried on its own');
  const actions = dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action) ?? [];
  assert.deepEqual(actions, ['switch-model', 'open-slots', 'skip', 'dismiss']);
  dom.container.findAll((n) => n.dataset?.action === 'open-slots')[0].click();
  assert.equal(opened, 1);
  assert.match(sentence(st, TURN_TEXT.en), /longer than the current model can read/);
  ux.dispose();
});

test("the report tells the failed step's charge from the turn's", () => {
  const text = errorReport({ key: 'ai_no_action', status: 'failed_uncharged', charge: 'none', turnCharge: 'some' }, { now: new Date(0) });
  assert.match(text, /outcome: status failed_uncharged, charge none, turn some/);
  assert.doesNotMatch(errorReport({ key: 'ai_no_action', status: 'failed_charged', charge: 'some' }, { now: new Date(0) }), /turn /);
});

// Review of 1.9.0, with real game-core: the first call fails as forced_tool_missing and is
// charged 2; before the repair goes out, the save has no room left, so the repair is not sent.
// The step was charged, and the bar must say so.
test('a repair refused before sending keeps the charge of the first attempt', async () => {
  const { noise } = await import('../../game-core/test/stored-noise.mjs');
  const MB = 1024 * 1024;
  const bytesOf = (v) => new TextEncoder().encode(JSON.stringify(v) ?? '').length;
  const limits = { maxKeys: 10, maxValueBytes: MB, maxTotalBytes: MB };
  const f = fixture();
  const set = f.sdk.save.set;
  f.sdk.save.limits = () => ({ ...limits });
  f.sdk.save.set = async (key, value) => {
    let others = 0;
    for (const [k, v] of f.stored) if (k !== key) others += bytesOf(v);
    if (others + bytesOf(value) > limits.maxTotalBytes) throw Object.assign(new Error('save quota exceeded'), { code: 'INVALID_ARGS' });
    return set(key, value);
  };
  const base = definition();
  const game = createGame({ ...base, steps: { ...base.steps, resolve: { version: 1, channel: 'context', context: 'turn', tool: 'move', purpose: 'resolve' } } }, f.sdk, { seed: 's' });
  await game.save.restore();
  game.save.startNew('s');
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true, status: 'failed', charged: 2 });
    f.stored.set('notes', noise(MB - 2000, 5)); // something else the card keeps fills the room
    return { callId, status: 'failed', text: '', charged: 2, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' };
  };
  const ux = createTurnUxCore({ game, autoRetry: 0 });
  const thrown = await ux.execute([{ step: 'resolve', actorLabel: 'Seat 1' }]).then(() => null, (e) => e);
  assert.equal(calls, 1);
  assert.deepEqual([thrown?.sent, thrown?.charged, thrown?.step, thrown?.stepIndex, thrown?.stepCharge], [false, 2, 'resolve', 0, 'some']);
  const st = ux.getState();
  assert.deepEqual([st.status, st.charge], ['failed_charged', 'some']);
});

// 1.10.0, with real game-core: an AI that keeps answering without its move. Every try is
// charged, so the bar stops after the repairs instead of trying again on its own; the second
// stop on the same step puts Switch model first and says how many times it failed.
test('an AI without its move stops on the bar; the second stop leads with Switch model', async () => {
  const f = fixture();
  let calls = 0;
  f.sdk.context.run = async (_id, vars) => {
    calls += 1;
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, status: 'failed', settled: true, charged: 1 });
    return { callId, status: 'failed', text: '', charged: 1, settled: true, toolCall: null, reasonCode: 'forced_tool_missing' };
  };
  const game = await newGame(f);
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'zh-Hant', onSkip: () => {}, onSwitchModel: () => {} });
  const dom = fakeDom();
  ux.renderBanner(dom.container);
  const actions = () => dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action) ?? [];
  await ux.execute([{ step: 'resolve', actorLabel: '3 號' }]);
  let st = ux.getState();
  assert.equal(calls, 2, 'the call and its repair, no automatic try');
  assert.deepEqual([st.status, st.error.key, st.charge, st.failedStops], ['failed_charged', 'ai_no_action', 'some', undefined]);
  assert.deepEqual(actions().slice(0, 2), ['retry', 'switch-model']);
  assert.equal(sentence(st, TURN_TEXT['zh-Hant']), TURN_TEXT['zh-Hant'].e_ai_no_action + TURN_TEXT['zh-Hant'].charge_some);
  await ux.retry();
  st = ux.getState();
  assert.equal(calls, 4, 'the player\'s Retry: the call and its repair');
  assert.deepEqual([st.status, st.error.key, st.failedStops], ['failed_charged', 'ai_no_action', 2]);
  assert.deepEqual(actions().slice(0, 2), ['switch-model', 'retry']);
  assert.ok(sentence(st, TURN_TEXT['zh-Hant']).startsWith('AI 在這一步已經連續 2 次'), sentence(st, TURN_TEXT['zh-Hant']));
  for (const lang of Object.keys(TURN_TEXT)) assert.ok(TURN_TEXT[lang].e_ai_repeat.includes('{n}'), lang);
  ux.dispose();
});

// The platform says the line is out of service: the same after a reload, and once it works again
// Retry goes on. Any other failure without a reply keeps Retry first.
for (const [reasonCode, key, first] of [['service_unavailable', 'line_down', ['switch-model', 'retry']], [undefined, 'ai_failed', ['retry', 'switch-model']]])
  test(`a call that ended without a reply (${reasonCode ?? 'no reason given'}): ${first[0]} comes first, also after a reload`, async () => {
    const f = fixture();
    let down = true;
    f.sdk.context.run = async (_id, vars) => {
      const callId = f.admit(vars);
      const seq = f.transcript.contexts.length + 1;
      f.transcript.contexts.push({ role: 'assistant', seq, callId, status: down ? 'failed' : 'complete', settled: true, charged: down ? 0 : 1 });
      return down ? { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null, ...(reasonCode ? { reasonCode } : {}) } : { ...model(4), callId };
    };
    const show = (game) => {
      const ux = createTurnUx({ game, sdk: f.sdk, locale: 'zh-Hant', autoRetry: 0, onSwitchModel: () => {} });
      const dom = fakeDom();
      ux.renderBanner(dom.container);
      ux.refresh();
      return { ux, buttons: () => (dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children ?? []).filter((b) => ['retry', 'switch-model'].includes(b.dataset.action)) };
    };
    const game = await newGame(f);
    const { ux, buttons } = show(game);
    await ux.execute([{ step: 'resolve', actorLabel: '3 號' }]);
    assert.deepEqual([ux.getState().error.key, ux.getState().charge, buttons().map((b) => b.dataset.action)], [key, 'none', first]);
    assert.ok(!buttons()[0].className.includes('secondary') && buttons()[1].className.includes('secondary'));
    ux.dispose();
    await game.save.checkpoint();
    const again = createGame(defNoFallback(), f.sdk);
    await again.save.restore();
    const shown = show(again);
    assert.deepEqual([shown.ux.getState().error.key, shown.buttons().map((b) => b.dataset.action)], [key, first]);
    down = false;
    await shown.ux.retry();
    assert.equal(shown.ux.getState().status, 'ready');
    shown.ux.dispose();
  });

test('a timeout after a missing move is not a tool failure: it is still retried on its own', async () => {
  const f = fixture();
  const plan = ['no-move', 'timeout', 'ok'];
  f.sdk.context.run = async (_id, vars) => {
    const next = plan.shift() ?? 'ok';
    const callId = f.admit(vars);
    const seq = f.transcript.contexts.length + 1;
    if (next === 'ok') {
      f.transcript.contexts.push({ role: 'assistant', seq, callId, status: 'complete', settled: true, charged: 1 });
      return { ...model(4), callId };
    }
    if (next === 'no-move') {
      f.transcript.contexts.push({ role: 'assistant', seq, callId, status: 'complete', settled: true, charged: 1 });
      return { callId, status: 'complete', text: 'seat 3', charged: 1, settled: true, toolCall: null };
    }
    f.transcript.contexts.push({ role: 'assistant', seq, callId, status: 'failed', settled: true, charged: 0 });
    return { callId, status: 'failed', text: '', charged: 0, settled: true, toolCall: null };
  };
  const game = await newGame(f);
  const timers = [];
  const ux = createTurnUxCore({ game, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
  const running = ux.execute([{ step: 'resolve' }]);
  await until(() => timers.length || ux.getState().status !== 'running', 'the automatic try to wait');
  assert.equal(timers.length, 1, 'retried on its own');
  timers.shift()();
  await running;
  assert.equal(ux.getState().status, 'ready');
  assert.equal(game.state.value, 4);
  ux.dispose();
});

test('a full store: the bar says the step was not sent, what to do and that nothing was charged, in every language', async () => {
  const sentence = { 'zh-Hant': '存檔已滿，這一步沒有送出。刪掉一個存檔後可以重試。', 'zh-Hans': '存档已满，这一步没有送出。删掉一个存档后可以重试。',
    en: "Save storage is full, so this step wasn't sent. Delete a save, then retry.",
    ja: 'セーブがいっぱいのため、このステップは送信されませんでした。セーブを 1 つ削除すると再試行できます。',
    ko: '저장 공간이 가득 차서 이 단계는 보내지 않았어요. 저장을 하나 삭제하면 다시 시도할 수 있어요.' };
  for (const [locale, words] of Object.entries(sentence)) {
    const f = fixture();
    const game = createGame(defNoFallback(), f.sdk, { seed: 'website-full', slots: true });
    await game.save.restore();
    game.save.startNew();
    const refused = { ...game, turn: { ...game.turn, run: async () => {
      throw Object.assign(new Error('saves are full: 10 keys or 1 MB in total'), { code: 'INVALID_ARGS', sent: false, charged: 0, step: 'resolve' }); } } };
    const dom = fakeDom();
    const ux = createTurnUx({ game: refused, sdk: f.sdk, locale, autoRetry: 0, onOpenSlots: () => {} });
    ux.renderBanner(dom.container);
    await ux.execute([{ step: 'resolve' }]).catch(() => {});
    assert.equal(ux.getState().error?.key, 'slots_full', locale);
    const shown = dom.container.findAll((n) => typeof n.textContent === 'string' && n.textContent).map((n) => n.textContent).join('\n');
    assert.ok(shown.includes(words), `${locale}: ${shown}`);
    assert.ok(shown.includes(TURN_TEXT[locale].charge_none), locale);
    const actions = dom.container.findAll((n) => n.className === 'hr-turn-actions')[0]?.children.map((b) => b.dataset.action);
    assert.deepEqual(actions?.slice(0, 2), ['open-slots', 'retry'], locale);
    ux.dispose();
  }
});
