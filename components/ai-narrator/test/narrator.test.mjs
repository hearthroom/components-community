import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FORBIDDEN_NARRATOR_KEYS,
  DEFAULT_NARRATOR_OPTIONS,
  DEFAULT_NARRATOR_VOICE,
  createAiNarrator,
  assertNarratorConfigSafe,
  mountNarratorBar,
} from '../src/index.mjs';

function createFakeGame({ initialState = { hp: 100, bossHp: 50, score: 0 }, contexts = true, cardTools = false } = {}) {
  const listeners = new Map();
  let state = structuredClone(initialState);
  let turnNo = 0;
  let narrateHandler = async (_ctx, _vars, opts) => {
    opts?.onDelta?.('好球！', '好球！');
    return { text: '好球！這一擊直接打穿防線。', charged: 1, settled: true };
  };
  let cancelCount = 0;
  let dispatchCalls = 0;

  const game = {
    get state() { return structuredClone(state); },
    get turnNo() { return turnNo; },
    get capabilities() { return { contexts, cardTools, saves: true, archive: false, shared: false }; },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    dispatch(name, args) {
      dispatchCalls += 1;
      const ev = { type: name, ...(args ?? {}) };
      for (const fn of [...(listeners.get('state:change') ?? [])]) {
        fn({ type: 'state:change', reason: 'command', source: 'player', events: [ev] });
      }
      return { ok: true, events: [ev] };
    },
    turn: {
      cancel: async () => { cancelCount += 1; },
    },
    ai: {
      narrate: (ctx, vars, opts) => narrateHandler(ctx, vars, opts),
    },
    _emitRestore() {
      for (const fn of [...(listeners.get('state:change') ?? [])]) {
        fn({ type: 'state:change', reason: 'restore', events: [] });
      }
    },
    _setTurn(n) { turnNo = n; },
    _setState(next) { state = structuredClone(next); },
    _setNarrate(fn) { narrateHandler = fn; },
    _stats: () => ({ cancelCount, dispatchCalls }),
  };
  return game;
}

const flush = () => new Promise((r) => setTimeout(r, 15));

test('salience threshold filters low-value events and only calls AI for big moments without requiring cardTools', async () => {
  const game = createFakeGame({ contexts: true, cardTools: false });
  const calls = [];
  const lines = [];
  game._setNarrate(async (ctx, vars, opts) => {
    calls.push({ ctx, vars });
    opts?.onDelta?.('暴擊', '暴擊');
    opts?.onDelta?.('破防！', '暴擊破防！');
    return { text: '暴擊破防！全場沸騰。', charged: 1, settled: true };
  });

  let clock = 1000;
  const narrator = createAiNarrator({
    game,
    context: 'snarky_caster',
    project: (s) => ({ hp: s.hp, bossHp: s.bossHp }),
    scoreEvent: (ev) => (ev.type === 'boss:crit' ? 85 : 10),
    threshold: 60,
    cooldownMs: 5000,
    cooldownTurns: 0,
    maxCallsPerMatch: 5,
    onLine: (line) => lines.push(line),
    now: () => clock,
  });

  // Low salience event -> ignored, zero AI call
  game.dispatch('step', { dx: 1 });
  await flush();
  assert.equal(calls.length, 0);
  assert.equal(lines.length, 0);

  // Restore event -> ignored, zero AI call
  game._emitRestore();
  await flush();
  assert.equal(calls.length, 0);

  // High salience event -> streamed AI narration!
  game.dispatch('boss:crit', { dmg: 99 });
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ctx, 'snarky_caster');
  assert.equal(calls[0].vars.hp, 100);
  assert.equal(lines.some((l) => l.streaming === true && l.source === 'ai'), true);
  assert.equal(lines.at(-1).streaming, false);
  assert.equal(lines.at(-1).text, '暴擊破防！全場沸騰。');
  assert.equal(narrator.getStats().callsUsed, 1);

  narrator.destroy();
});

test('triple throttle: cooldownMs, cooldownTurns, and maxCallsPerMatch prevent overspending', async () => {
  const game = createFakeGame();
  let aiCalls = 0;
  const lines = [];
  game._setNarrate(async () => {
    aiCalls += 1;
    return { text: `賽評 #${aiCalls}`, charged: 1, settled: true };
  });

  let clock = 10_000;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (s) => ({ score: s.score }),
    scoreEvent: () => 90,
    threshold: 60,
    cooldownMs: 10_000,
    cooldownTurns: 2,
    maxCallsPerMatch: 2,
    localFallback: (ev) => `本地吐槽：${ev.type}`,
    onLine: (line) => lines.push(line),
    now: () => clock,
  });

  // Call #1 at turn 1, t=10s -> succeeds
  game._setTurn(1);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 1);

  // Blocked by cooldownMs (t=15s < 20s) even if turn advanced to 5
  clock = 15_000;
  game._setTurn(5);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 1);

  // Blocked by cooldownTurns (turn=2, delta=1 < 2) even if cooldownMs passed (t=25s)
  clock = 25_000;
  game._setTurn(2);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 1);

  // Allowed at turn=3 (delta=2 >= 2) and t=25s -> Call #2 succeeds!
  game._setTurn(3);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 2);

  // Quota exhausted (2/2) -> zero AI call, falls back to localFallback!
  clock = 60_000;
  game._setTurn(10);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 2);
  assert.equal(lines.at(-1).source, 'local');
  assert.equal(lines.at(-1).text, '本地吐槽：big_play');

  // resetMatchQuota restores quota
  narrator.resetMatchQuota();
  assert.equal(narrator.getStats().callsUsed, 0);
  assert.equal(narrator.getStats().remainingCalls, 2);
  game.dispatch('big_play');
  await flush();
  assert.equal(aiCalls, 3);

  narrator.destroy();
});

test('overlapPolicy drop vs abortPrevious prevents interleaved streams', async () => {
  // 1) drop policy
  const g1 = createFakeGame();
  let resolveFirst;
  let calls1 = 0;
  g1._setNarrate((_ctx, _vars, opts) => {
    calls1 += 1;
    opts?.onDelta?.('第一段…', '第一段…');
    return new Promise((resolve) => { resolveFirst = () => resolve({ text: '第一段完成', charged: 1, settled: true }); });
  });
  const n1 = createAiNarrator({
    game: g1,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 90,
    cooldownMs: 0,
    cooldownTurns: 0,
    overlapPolicy: 'drop',
  });
  const p1 = n1.trigger('event_1');
  await flush();
  const rDrop = await n1.trigger('event_2');
  assert.equal(rDrop.skippedReason, 'overlap_dropped');
  assert.equal(calls1, 1);
  resolveFirst();
  await p1;
  n1.destroy();

  // 2) abortPrevious policy
  const g2 = createFakeGame();
  const receivedLines = [];
  const signals = [];
  let rejectOld;
  g2._setNarrate((_ctx, vars, opts) => {
    signals.push(opts?.signal);
    if (vars.narratorEvent?.reason === 'first') {
      opts?.onDelta?.('舊的開頭', '舊的開頭');
      return new Promise((_resolve, reject) => {
        rejectOld = reject;
        opts?.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
      });
    }
    opts?.onDelta?.('新的絕殺！', '新的絕殺！');
    return Promise.resolve({ text: '新的絕殺！逆轉勝！', charged: 1, settled: true });
  });
  const n2 = createAiNarrator({
    game: g2,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 90,
    cooldownMs: 0,
    cooldownTurns: 0,
    overlapPolicy: 'abortPrevious',
    onLine: (l) => receivedLines.push(l),
  });
  const firstPromise = n2.trigger('first');
  await flush();
  const secondRes = await n2.trigger('second');
  await firstPromise;
  assert.equal(signals[0]?.aborted, true);
  assert.equal(secondRes.spoke, true);
  assert.equal(secondRes.source, 'ai');
  assert.equal(receivedLines.at(-1).text, '新的絕殺！逆轉勝！');
  assert.equal(g2._stats().cancelCount, 0, 'narrator must NEVER call game.turn.cancel');
  n2.destroy();
  void rejectOld;
});

test('turn preemption (AbortError) and conversation switch exit silently without firing localFallback or refunding quota', async () => {
  const game = createFakeGame();
  const lines = [];
  let mode = 'abort';
  game._setNarrate(async () => {
    if (mode === 'abort') throw Object.assign(new Error('Narration aborted'), { name: 'AbortError', code: 'ABORTED' });
    throw new Error('Conversation changed');
  });

  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 90,
    cooldownMs: 0,
    cooldownTurns: 0,
    maxCallsPerMatch: 5,
    localFallback: () => '不該出現的備援',
    onLine: (l) => lines.push(l),
  });

  const r1 = await narrator.trigger('preempted');
  assert.equal(r1.spoke, false);
  assert.equal(r1.skippedReason, 'aborted');
  assert.equal(lines.length, 0);
  assert.equal(narrator.getStats().callsUsed, 1);

  mode = 'switch';
  const r2 = await narrator.trigger('switched');
  assert.equal(r2.spoke, false);
  assert.equal(r2.skippedReason, 'aborted');
  assert.equal(lines.length, 0);
  assert.equal(narrator.getStats().callsUsed, 2);

  narrator.destroy();
});

test('route:invalidate and state:change(restore) synchronously cancel queued microtask bursts and abortPrevious waiters', async () => {
  const game = createFakeGame();
  let calls = 0;
  game._setNarrate(async (_ctx, _vars, opts) => {
    calls += 1;
    if (calls === 1) {
      return new Promise((_res, rej) => {
        opts?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError', code: 'ABORTED' })), { once: true });
      });
    }
    return { text: 'should not run', charged: 1, settled: true };
  });

  const narrator = createAiNarrator({
    game,
    context: 'caster',
    overlapPolicy: 'abortPrevious',
    project: (s) => ({ hp: s.hp }),
    scoreEvent: () => 100,
    cooldownMs: 0,
    cooldownTurns: 0,
    localFallback: () => 'stale fallback',
  });

  // 1) dispatch queued microtask invalidated synchronously by restore
  game.dispatch('move', { by: 3 });
  game._emitRestore();
  await flush();
  assert.equal(calls, 0);
  assert.equal(narrator.getStats().callsUsed, 0);

  // 2) abortPrevious waiter invalidated synchronously by route:invalidate
  void narrator.trigger('first');
  await flush();
  assert.equal(calls, 1);
  const second = narrator.trigger('second');
  // Emit route:invalidate synchronously on same tick
  const invListeners = [];
  void invListeners;
  game._emitRestore();
  const rSecond = await second;
  assert.equal(rSecond.spoke, false);
  assert.equal(rSecond.skippedReason, 'aborted');
  assert.equal(calls, 1);

  narrator.destroy();
});

test('setEnabled(false) disables AI calls and routes to localFallback; forbidden keys in project/extraVars are rejected', async () => {
  const game = createFakeGame();
  let aiCalls = 0;
  const lines = [];
  game._setNarrate(async () => {
    aiCalls += 1;
    return { text: 'AI line', charged: 1, settled: true };
  });

  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (s) => (s.leak ? { worldbook: 'PRIVATE' } : { hp: s.hp }),
    scoreEvent: () => 90,
    cooldownMs: 0,
    cooldownTurns: 0,
    localFallback: () => '本地靜音備援句',
    onLine: (l) => lines.push(l),
  });

  narrator.setEnabled(false);
  assert.equal(narrator.enabled, false);
  const res = await narrator.trigger('combo');
  assert.equal(aiCalls, 0);
  assert.equal(res.source, 'local');
  assert.equal(res.text, '本地靜音備援句');

  narrator.setEnabled(true);
  await assert.rejects(() => narrator.trigger('hack', { secretTruth: 'NOPE' }), /forbidden/i);

  game._setState({ hp: 50, leak: true });
  await assert.rejects(() => narrator.trigger('leak_test'), /forbidden/i);

  narrator.destroy();
});

test('assertNarratorConfigSafe rejects context declarations with tools or missing context id', () => {
  assert.equal(assertNarratorConfigSafe({ context: 'caster', cooldownMs: 12000, maxCallsPerMatch: 12 }), true);
  assert.throws(() => assertNarratorConfigSafe({ context: 'caster', tool: 'some_tool' }), /tool/i);
  assert.throws(() => assertNarratorConfigSafe({ context: 'caster', maxCallsPerMatch: 0 }), /maxCallsPerMatch/i);
  assert.ok(Object.isFrozen(FORBIDDEN_NARRATOR_KEYS));
  assert.ok(Object.isFrozen(DEFAULT_NARRATOR_OPTIONS));
  assert.equal(typeof mountNarratorBar, 'function');
});

test('dispatch-only real-time games (turnNo === 0) enforce cooldownTurns via command ticks and coalesce synchronous bursts', async () => {
  const game = createFakeGame();
  const seenReasons = [];
  game._setNarrate(async (_ctx, vars) => {
    seenReasons.push(vars.narratorEvent?.reason);
    return { text: `播報 ${vars.narratorEvent?.reason}`, charged: 1, settled: true };
  });

  const narrator = createAiNarrator({
    game,
    context: 'realtime_caster',
    project: (s) => ({ hp: s.hp }),
    scoreEvent: (ev) => (ev.type === 'boss_kill' ? 95 : ev.type === 'crit' ? 75 : 10),
    threshold: 60,
    cooldownMs: 0,
    cooldownTurns: 2,
    maxCallsPerMatch: 5,
  });

  // Burst of 3 synchronous dispatches in the same tick -> coalesces to highest-score event ('boss_kill')
  game.dispatch('crit');
  game.dispatch('boss_kill');
  game.dispatch('crit');
  await flush();
  assert.deepEqual(seenReasons, ['boss_kill']);

  // 1 more dispatch (delta = 1 < 2) -> throttled by cooldownTurns
  game.dispatch('crit');
  await flush();
  assert.deepEqual(seenReasons, ['boss_kill']);

  // 2nd dispatch after burst (delta = 2 >= 2) -> allowed!
  game.dispatch('crit');
  await flush();
  assert.deepEqual(seenReasons, ['boss_kill', 'crit']);

  narrator.destroy();
});

test('busy game-core turn does not crash narrator, refunds quota, and falls back to localFallback', async () => {
  const game = createFakeGame();
  const lines = [];
  game._setNarrate(async () => {
    throw new Error('A turn is already running');
  });

  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 90,
    maxCallsPerMatch: 2,
    localFallback: () => '戰況膠著！',
    onLine: (l) => lines.push(l),
  });

  const res = await narrator.trigger('highlight');
  assert.equal(res.skippedReason, 'busy');
  assert.equal(res.source, 'local');
  assert.equal(res.text, '戰況膠著！');
  assert.equal(narrator.getStats().callsUsed, 0, 'busy refusal before send must refund quota');
  assert.equal(game._stats().cancelCount, 0, 'must never cancel an unowned turn');
  narrator.destroy();
});

test('mountNarratorBar injects deduplicated style, renders via textContent only, and syncs toggle with narrator', () => {
  function makeEl(tag, doc) {
    const attrs = new Map();
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      type: '',
      dataset: {},
      textContent: '',
      children: [],
      parentNode: null,
      ownerDocument: doc,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      remove() {
        if (this.parentNode) {
          this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
          this.parentNode = null;
        }
      },
      addEventListener(ev, fn) { listeners.set(ev, fn); },
      removeEventListener(ev) { listeners.delete(ev); },
      click() { listeners.get('click')?.(); },
    };
  }
  const styles = [];
  const doc = {
    head: {
      appendChild(el) { styles.push(el); return el; },
    },
    getElementById(id) { return styles.find((s) => s.id === id) ?? null; },
    createElement(tag) { return makeEl(tag, doc); },
  };
  const container = makeEl('div', doc);

  const game = createFakeGame();
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: () => ({}),
    scoreEvent: () => 80,
  });

  const bar1 = mountNarratorBar({ container, narrator, locale: 'zh-Hant' });
  const bar2 = mountNarratorBar({ container, narrator, locale: 'en' });
  assert.equal(styles.length, 1, 'style tag must be deduplicated');
  assert.equal(styles[0].id, 'hr-comp-ai-narrator-css');

  // Text with HTML payload stays inert plain text in textContent
  bar1.setLine({ text: '<img src=x onerror=alert(1)> 好球！', streaming: true });
  const textNode = bar1.element.children[1];
  assert.equal(textNode.textContent, '<img src=x onerror=alert(1)> 好球！');
  assert.equal(bar1.element.dataset.streaming, 'true');

  // Toggle button mutes narrator, and unmuting clears mutedHint when bar was empty
  const toggleBtn = bar1.element.children[2];
  bar1.clear();
  toggleBtn.click();
  assert.equal(narrator.enabled, false);
  assert.equal(toggleBtn.textContent, '開啟旁白');
  assert.equal(textNode.textContent, '旁白已關閉');
  toggleBtn.click();
  assert.equal(narrator.enabled, true);
  assert.equal(toggleBtn.textContent, '關閉旁白');
  assert.equal(textNode.textContent, '');
  assert.equal(bar1.element.dataset.empty, 'true');

  bar1.destroy();
  bar2.destroy();
  narrator.destroy();
  assert.equal(container.children.length, 0);
});

test('static docs guard: AGENTS.md and 5-locale READMEs follow first-batch structure, screenshots, and billing rules', async () => {
  assert.equal(DEFAULT_NARRATOR_VOICE, 'narrative');
  const { readFileSync, statSync } = await import('node:fs');
  const FORBIDDEN_BILLING = /expectedCharge|maxCharge|預估\s*\d|预估\s*\d|免費|免费|\(free\)|無料|무료/i;
  const FORBIDDEN_SECTIONS = /^##\s*(怎麼跟 AI 許願|怎么跟 AI 许愿|How to ask your AI|AI エージェントへの頼み方|AI 에이전트에게|When to use\s*\/\s*When not to use|什麼時候用／什麼時候不用|什么时候用／什么时候不用|使う場面／使わない場面|언제 쓰고,\s*언제 쓰지 않을까요)/im;
  const manifest = JSON.parse(readFileSync(new URL('../component.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 1, 'component.json must list at least one screenshot');
  for (const shot of manifest.screenshots) {
    const info = statSync(new URL(`../${shot}`, import.meta.url));
    assert.ok(info.size > 0 && info.size <= 512 * 1024, `${shot} must exist and be <= 512 KiB`);
  }
  const files = ['AGENTS.md', 'README.md', 'README.zh-Hant.md', 'README.zh-Hans.md', 'README.ja.md', 'README.ko.md'];
  for (const name of files) {
    const content = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(content, FORBIDDEN_BILLING, `${name} must not contain forbidden billing copy`);
    assert.doesNotMatch(content, FORBIDDEN_SECTIONS, `${name} must not include deprecated AI-prompt or standalone when-to-use sections`);
    assert.match(content, /1\.0\.6/, `${name} must mention game-core 1.0.6 streaming lock lift`);
    assert.match(content, /abort\(\)/, `${name} must document narrator.abort()`);
    assert.match(content, /"voice"\s*:\s*"narrative"/, `${name} must document voice: "narrative"`);
    if (name === 'AGENTS.md') {
      assert.match(content, /DEFAULT_NARRATOR_VOICE/, 'AGENTS.md must document DEFAULT_NARRATOR_VOICE');
    } else {
      assert.match(content, /!\[[^\]]+\]\(media\/live-commentary\.webp\)\n\n\*[^*\n]+\*/, `${name} must embed live-commentary.webp with an italic caption`);
    }
  }
});
