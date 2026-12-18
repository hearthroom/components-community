import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_MAX_BYTES,
  DEFAULT_SAVE_KEY,
  FORBIDDEN_PRIVATE_KEYS,
  applyStateOps,
  canonicalJson,
  cloneJson,
  computeChainHashes,
  createChatStateSync,
  createRpgSheetAdapter,
  createSnapshotStore,
  defineOwnership,
  digestIdentity,
  extractVariablesData,
  hashString,
  isCompleteItem,
  normalizeContent,
  parseStatusBlock,
  readHistorySnapshot,
  unwrapMvuValue,
  utf8Bytes,
} from '../src/index.mjs';

function makeMockSdk(opts = {}) {
  const listeners = new Map();
  const historyListeners = new Set();
  const saves = new Map(Object.entries(opts.initialSaves || {}));
  const cache = new Map();
  let saveSetCount = 0;
  let saveErrorQueue = [...(opts.saveErrors || [])];
  let saveBlocked = !!opts.saveDenied;
  let stateData = structuredClone(opts.initialState || {});
  const stateByMsg = new Map(Object.entries(opts.stateByMsg || {}));
  const stateSetCalls = [];
  let stateSetError = opts.stateSetError || null;
  let contextsCap = opts.contextsCap !== false;

  const conversations = new Map();
  for (const [k, items] of Object.entries(opts.conversations || { 'conv-1': [] })) {
    conversations.set(k, {
      revision: 1,
      items: items.map((item, idx) => ({
        id: item.id || `m-${idx + 1}`,
        order: String(item.order ?? idx + 1),
        role: item.role || 'ai',
        kind: item.kind || 'message',
        state: item.state || 'complete',
        complete: item.complete !== false,
        contentVersion: String(item.contentVersion ?? 1),
        replyTo: item.replyTo ?? null,
        content: item.content ?? '',
      })),
    });
  }
  let currentConv = opts.initialConv || Object.keys(opts.conversations || { 'conv-1': [] })[0];
  let historyAvailable = opts.historyAvailable !== false;
  let listInterceptor = opts.listInterceptor || null;
  let pendingSaveGate = null;

  function emit(name, payload) {
    for (const fn of [...(listeners.get(name) || [])]) fn(payload);
  }
  function emitHistory(ev) {
    for (const fn of [...historyListeners]) fn(ev);
  }

  const sdk = {
    capabilities: () => ({ contexts: contextsCap, saves: true, archive: true }),
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => { listeners.get(event)?.delete(fn); };
    },
    state: {
      get: () => structuredClone(stateData),
      of: (msgId) => (stateByMsg.has(msgId) ? structuredClone(stateByMsg.get(msgId)) : null),
      async set(patch) {
        if (!contextsCap) {
          const e = new Error('NOT_SUPPORTED');
          e.code = 'NOT_SUPPORTED';
          throw e;
        }
        if (stateSetError) throw stateSetError;
        stateSetCalls.push(structuredClone(patch));
        stateData = { ...stateData, ...structuredClone(patch) };
      },
    },
    save: {
      get(key) {
        if (saveBlocked) {
          const e = new Error('HOST_DENIED');
          e.code = 'HOST_DENIED';
          throw e;
        }
        return saves.has(key) ? structuredClone(saves.get(key)) : null;
      },
      async set(key, value) {
        saveSetCount += 1;
        if (pendingSaveGate) {
          const gate = pendingSaveGate;
          pendingSaveGate = null;
          await gate;
        }
        if (saveBlocked) {
          const e = new Error('HOST_DENIED');
          e.code = 'HOST_DENIED';
          throw e;
        }
        if (saveErrorQueue.length > 0) {
          throw saveErrorQueue.shift();
        }
        const bytes = utf8Bytes(JSON.stringify(value));
        if (bytes > 65536) {
          const e = new Error('INVALID_ARGS');
          e.code = 'INVALID_ARGS';
          throw e;
        }
        saves.set(key, structuredClone(value));
      },
      remove(key) { saves.delete(key); },
      keys() {
        if (saveBlocked) {
          const e = new Error('HOST_DENIED');
          e.code = 'HOST_DENIED';
          throw e;
        }
        return [...saves.keys()];
      },
    },
    cache: {
      get: (key) => (cache.has(key) ? structuredClone(cache.get(key)) : null),
      set: (key, val) => { cache.set(key, structuredClone(val)); },
    },
    history: {
      capabilities: () => ({ available: historyAvailable }),
      async list(options = {}) {
        if (listInterceptor) {
          const res = await listInterceptor(options, { currentConv, conversations });
          if (res !== undefined) return res;
        }
        if (!historyAvailable) {
          const e = new Error('HISTORY_UNAVAILABLE');
          e.code = 'HISTORY_UNAVAILABLE';
          throw e;
        }
        const conv = conversations.get(currentConv) || { revision: 1, items: [] };
        if (options.revision != null && String(options.revision) !== String(conv.revision)) {
          const e = new Error('HISTORY_STALE');
          e.code = 'HISTORY_STALE';
          throw e;
        }
        const limit = Math.max(1, Math.min(200, options.limit || 200));
        const start = options.cursor ? Number(options.cursor) : 0;
        const slice = conv.items.slice(start, start + limit);
        const complete = start + slice.length >= conv.items.length;
        return {
          conversationKey: currentConv,
          revision: String(conv.revision),
          items: structuredClone(slice),
          complete,
          cursor: complete ? null : String(start + slice.length),
        };
      },
      onChange(fn) {
        historyListeners.add(fn);
        return () => { historyListeners.delete(fn); };
      },
    },
    // Test helpers
    _helpers: {
      emit,
      emitHistory,
      saves,
      cache,
      stateSetCalls,
      getSaveSetCount: () => saveSetCount,
      setSaveGate(promise) { pendingSaveGate = promise; },
      setSaveDenied(flag) { saveBlocked = flag; },
      pushSaveError(err) { saveErrorQueue.push(err); },
      setStateData(next, msgId = null, changes = []) {
        stateData = structuredClone(next);
        if (msgId) stateByMsg.set(msgId, structuredClone(next));
        emit('state:change', { messageId: msgId, data: structuredClone(stateData), changes });
      },
      setHistoryAvailable(avail) { historyAvailable = avail; },
      setListInterceptor(fn) { listInterceptor = fn; },
      appendMessage(convKey, msg) {
        const conv = conversations.get(convKey);
        const prevRev = String(conv.revision);
        conv.revision += 1;
        const item = {
          id: msg.id || `m-${conv.items.length + 1}`,
          order: String(msg.order ?? (conv.items.length > 0 ? Number(conv.items[conv.items.length - 1].order) + 1 : 1)),
          role: msg.role || 'ai',
          kind: msg.kind || 'message',
          state: msg.state || 'complete',
          complete: msg.complete !== false,
          contentVersion: String(msg.contentVersion ?? 1),
          replyTo: msg.replyTo ?? null,
          content: msg.content ?? '',
        };
        conv.items.push(item);
        if (convKey === currentConv) {
          emitHistory({
            conversationKey: convKey,
            previousRevision: prevRev,
            revision: String(conv.revision),
            kind: 'append',
            changes: [{ op: 'add', id: item.id, replyTo: item.replyTo }],
            part: 0,
            final: true,
          });
        }
        return item;
      },
      rewindTo(convKey, keepCount) {
        const conv = conversations.get(convKey);
        const prevRev = String(conv.revision);
        const removed = conv.items.splice(keepCount);
        conv.revision += 1;
        if (convKey === currentConv) {
          emitHistory({
            conversationKey: convKey,
            previousRevision: prevRev,
            revision: String(conv.revision),
            kind: 'truncate',
            changes: removed.map((r) => ({ op: 'remove', id: r.id, replyTo: null })),
            part: 0,
            final: true,
          });
        }
      },
      replaceLast(convKey, newContent, options = {}) {
        const conv = conversations.get(convKey);
        const prevRev = String(conv.revision);
        const last = conv.items[conv.items.length - 1];
        conv.revision += 1;
        if (options.newId) {
          last.id = options.newId;
        }
        last.content = newContent;
        last.contentVersion = String(Number(last.contentVersion) + 1);
        if (convKey === currentConv) {
          emitHistory({
            conversationKey: convKey,
            previousRevision: prevRev,
            revision: String(conv.revision),
            kind: 'replace',
            changes: [{ op: 'update', id: last.id, replyTo: last.replyTo }],
            part: 0,
            final: true,
          });
        }
      },
      forkTo(newConvKey, sourceConvKey, upToCount) {
        const src = conversations.get(sourceConvKey);
        const copied = src.items.slice(0, upToCount).map((item, idx) => ({
          ...structuredClone(item),
          id: `${newConvKey}-copy-${idx + 1}`,
          contentVersion: '1',
        }));
        conversations.set(newConvKey, { revision: 1, items: copied });
      },
      switchConversation(nextConvKey, { emitTwoStepReset = true } = {}) {
        if (!conversations.has(nextConvKey)) {
          conversations.set(nextConvKey, { revision: 1, items: [] });
        }
        const prev = currentConv;
        if (emitTwoStepReset) {
          historyAvailable = false;
          emitHistory({
            conversationKey: prev,
            previousRevision: null,
            revision: null,
            kind: 'reset',
            changes: [],
            part: 0,
            final: true,
          });
        }
        currentConv = nextConvKey;
        emit('conversation:switch', { conversationId: nextConvKey });
        historyAvailable = true;
        emitHistory({
          conversationKey: nextConvKey,
          previousRevision: null,
          revision: String(conversations.get(nextConvKey).revision),
          kind: 'reset',
          changes: [],
          part: 0,
          final: true,
        });
      },
    },
  };

  return sdk;
}

// ---------------------------------------------------------------------------
// 1. Hashing & UTF-8 byte sizing
// ---------------------------------------------------------------------------
test('utf8Bytes counts ASCII, CJK, and surrogate pairs accurately', () => {
  assert.equal(utf8Bytes('abc'), 3);
  assert.equal(utf8Bytes('修仙'), 6);
  assert.equal(utf8Bytes('🔑'), 4);
});

test('digestIdentity hashes raw identifiers deterministically without leaking raw text', () => {
  const raw = 'conv-secret-user-99123';
  const d1 = digestIdentity(raw, 'c');
  const d2 = digestIdentity(raw, 'c');
  assert.equal(d1, d2);
  assert.match(d1, /^c_[0-9a-f]{16}$/);
  assert.ok(!d1.includes('99123'));
  assert.notEqual(d1, digestIdentity('conv-secret-user-99124', 'c'));
});

test('computeChainHashes matches across forks with identical content prefix and diverges after edit', () => {
  const a = [
    { id: 'orig-1', role: 'ai', kind: 'opening', content: '雨夜古董店開門。' },
    { id: 'orig-2', role: 'user', kind: 'message', content: '我推門進去。' },
    { id: 'orig-3', role: 'ai', kind: 'message', content: '掌櫃抬頭看你。' },
  ];
  const fork = [
    { id: 'fork-1', role: 'ai', kind: 'opening', content: '雨夜古董店開門。' },
    { id: 'fork-2', role: 'user', kind: 'message', content: '我推門進去。' },
    { id: 'fork-3', role: 'ai', kind: 'message', content: '掌櫃抬頭看你。' },
    { id: 'fork-4', role: 'user', kind: 'message', content: '我直接走向地窖。' },
  ];
  const regen = [
    { id: 'orig-1', role: 'ai', kind: 'opening', content: '雨夜古董店開門。' },
    { id: 'orig-2', role: 'user', kind: 'message', content: '我推門進去。' },
    { id: 'orig-3', role: 'ai', kind: 'message', content: '掌櫃冷笑一聲。' },
  ];

  const ha = computeChainHashes(a);
  const hf = computeChainHashes(fork);
  const hr = computeChainHashes(regen);

  assert.equal(ha[0], hf[0]);
  assert.equal(ha[2], hf[2]);
  assert.notEqual(ha[2], hr[2]);
  assert.equal(ha[1], hr[1]);
});

// ---------------------------------------------------------------------------
// 2. Ownership schema, whitelist, anti-theft, MVU & [status] compatibility
// ---------------------------------------------------------------------------
test('defineOwnership enforces valid owners, unique aliases, and rejects forbidden private keys', () => {
  const ownership = defineOwnership({
    hp: { owner: 'code', initial: 20, min: 0, max: 20, syncToState: true, aliases: ['體力', '体力'] },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
  });

  assert.equal(ownership.ownerOf('hp'), 'code');
  assert.equal(ownership.ownerOf('體力'), 'code');
  assert.equal(ownership.resolveKey('心情'), 'mood');

  // Code cannot write model field; model cannot write code field; undeclared rejected
  const codeRes = ownership.filterCodePatch({ hp: 25, mood: '憤怒', secret: 1 });
  assert.deepEqual(codeRes.accepted, { hp: 20 });
  assert.equal(codeRes.rejected.length, 2);
  assert.equal(codeRes.rejected[0].reason, 'owned_by_model');
  assert.equal(codeRes.rejected[1].reason, 'undeclared');

  const modelRes = ownership.filterModelPatch({ hp: 99, 心情: '緊張', unknown: 'x' });
  assert.deepEqual(modelRes.accepted, { mood: '緊張' });
  assert.equal(modelRes.rejected.length, 2);
  assert.equal(modelRes.rejected[0].reason, 'owned_by_code');

  // Forbidden private keys rejected at declaration time
  for (const forbidden of ['definition', 'lorebook', 'worldbook', 'systemPrompt', '__proto__']) {
    assert.ok(FORBIDDEN_PRIVATE_KEYS.includes(forbidden) || forbidden === '__proto__');
    assert.throws(() => defineOwnership({ [forbidden]: { owner: 'code', initial: '' } }));
  }
  // Invalid owner rejected
  assert.throws(() => defineOwnership({ hp: { owner: 'both', initial: 10 } }));
  // Duplicate alias across two fields rejected
  assert.throws(() => defineOwnership({
    hp: { owner: 'code', initial: 10, aliases: ['狀態'] },
    mp: { owner: 'code', initial: 10, aliases: ['狀態'] },
  }));
});

test('extractVariablesData unwraps both plain and MVU variables.json and ignores $meta', () => {
  const mvu = {
    $meta: { extensible: false, required: ['hp'] },
    hp: [18, '0..20'],
    mood: ['警覺', 'single word'],
    bag: [['銅鑰匙', '手電筒'], 'items'],
    nested: {
      $meta: { extensible: true },
      trust: [55, '0..100'],
    },
  };
  const plain = extractVariablesData(mvu);
  assert.deepEqual(plain, {
    hp: 18,
    mood: '警覺',
    bag: ['銅鑰匙', '手電筒'],
    nested: { trust: 55 },
  });
});

test('parseStatusBlock parses sandbox-kit [status] blocks with full-width punctuation, ratios, percentages, and lists', () => {
  const reply = [
    '雨越下越大，油燈忽明忽暗。',
    '[status]',
    '體力：14／20',
    '理智: 62%',
    '心情：警覺',
    '標籤：潮濕、疲憊',
    '[/status]',
    '[choices]',
    '1. 打開地窖門',
    '[/choices]',
  ].join('\n');

  const parsed = parseStatusBlock(reply);
  assert.equal(parsed.found, true);
  assert.deepEqual(parsed.fields['體力'], { kind: 'ratio', value: 14, max: 20, raw: '14/20' });
  assert.deepEqual(parsed.fields['理智'], { kind: 'percent', value: 62, raw: '62%' });
  assert.equal(parsed.fields['心情'].value, '警覺');
  assert.deepEqual(parsed.fields['標籤'].value, ['潮濕', '疲憊']);

  // Single-line key::value;;key::value and unclosed block before [choices]
  const inline = '[status]hp::12/20;;mood::calm[choices]\n1. go';
  const parsed2 = parseStatusBlock(inline);
  assert.equal(parsed2.found, true);
  assert.equal(parsed2.fields.hp.value, 12);
  assert.equal(parsed2.fields.mood.value, 'calm');
});

// ---------------------------------------------------------------------------
// 3. applyStateOps & createRpgSheetAdapter
// ---------------------------------------------------------------------------
test('applyStateOps executes atomic ops on code-owned fields and rolls back on violation', () => {
  const ownership = defineOwnership({
    hp: { owner: 'code', initial: 15, min: 0, max: 20 },
    clues: { owner: 'code', initial: ['銅鑰匙'] },
    flags: { owner: 'code', initial: { door: false } },
    mood: { owner: 'model', initial: '平靜' },
  });

  const okRes = applyStateOps({ hp: 15, clues: ['銅鑰匙'], flags: { door: false } }, ownership, [
    { op: 'add', path: 'hp', delta: -4 },
    { op: 'push', path: 'clues', value: '帳本', unique: true },
    { op: 'push', path: 'clues', value: '帳本', unique: true },
    { op: 'merge', path: 'flags', value: { door: true, cellar: 1 } },
  ]);
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.state, {
    hp: 11,
    clues: ['銅鑰匙', '帳本'],
    flags: { door: true, cellar: 1 },
  });

  // Atomic rollback when an op targets a model-owned field or prototype key
  const failRes = applyStateOps({ hp: 15, clues: ['銅鑰匙'], flags: { door: false } }, ownership, [
    { op: 'add', path: 'hp', delta: -5 },
    { op: 'set', path: 'mood', value: '駭客篡改' },
  ]);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.state.hp, 15);
  assert.equal(failRes.rejected[0].reason, 'owned_by_model');

  const protoRes = applyStateOps({ hp: 15, clues: [], flags: {} }, ownership, [
    { op: 'set', path: 'flags.__proto__.polluted', value: true },
  ]);
  assert.equal(protoRes.ok, false);
  assert.equal(({}).polluted, undefined);
});

test('createRpgSheetAdapter bridges rpg-sheet-kit snapshots and atomic applyOps', () => {
  // Duck-typed rpg-sheet-kit sheet matching components/rpg-sheet-kit/src/sheet.mjs
  let stats = [{ id: 'hp', label: '體力', value: 18, min: 0, max: 20 }];
  let items = [{ id: 'tonic', name: '鎮靜劑', qty: 2 }];
  let trust = 50;
  let questStep = 0;

  const mockSheet = {
    setStat(id, value) {
      const s = stats.find((x) => x.id === id);
      if (!s) return { ok: false, reason: 'not_found' };
      s.value = Math.max(s.min, Math.min(s.max, value));
      return { ok: true, current: s.value };
    },
    adjustStat(id, delta) {
      const s = stats.find((x) => x.id === id);
      if (!s) return { ok: false, reason: 'not_found' };
      return this.setStat(id, s.value + delta);
    },
    inventory: {
      consume(id, qty = 1) {
        const it = items.find((x) => x.id === id);
        if (!it || it.qty < qty) return { ok: false, reason: 'insufficient' };
        it.qty -= qty;
        return { ok: true, remaining: it.qty };
      },
      add(item) {
        const it = items.find((x) => x.id === item.id);
        if (it) it.qty += item.qty || 1;
        else items.push({ ...item, qty: item.qty || 1 });
        return { ok: true };
      },
    },
    relations: {
      adjust(_charId, _axisId, delta) {
        trust += delta;
        return { ok: true, value: trust };
      },
    },
    quests: {
      advanceStep(_questId) {
        questStep += 1;
        return { ok: true, step: questStep };
      },
    },
    getSnapshot: () => ({
      schemaVersion: 1,
      stats: structuredClone(stats),
      inventory: { items: structuredClone(items) },
      relations: { trust },
      quests: { step: questStep },
    }),
    loadSnapshot(snap) {
      stats = structuredClone(snap.stats);
      items = structuredClone(snap.inventory.items);
      trust = snap.relations.trust;
      questStep = snap.quests.step;
    },
    getPublicSummary: () => ({
      stats: structuredClone(stats),
      relations: { lin: { trustBand: trust >= 60 ? '交心' : '觀望' } },
    }),
  };

  const adapter = createRpgSheetAdapter(mockSheet, { field: 'sheet' });
  const r1 = adapter.applyOps([
    { op: 'item.consume', id: 'tonic', qty: 1 },
    { op: 'stat.adjust', id: 'hp', delta: -5 },
    { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 15 },
    { op: 'quest.advance', questId: 'cellar' },
  ]);
  assert.equal(r1.ok, true);
  assert.equal(mockSheet.getSnapshot().stats[0].value, 13);
  assert.equal(mockSheet.getSnapshot().inventory.items[0].qty, 1);
  assert.equal(mockSheet.getPublicSummary().relations.lin.trustBand, '交心');

  // Atomic rollback if a later op fails (consuming more than remaining)
  const r2 = adapter.applyOps([
    { op: 'stat.adjust', id: 'hp', delta: -3 },
    { op: 'item.consume', id: 'tonic', qty: 9 },
  ]);
  assert.equal(r2.ok, false);
  assert.equal(mockSheet.getSnapshot().stats[0].value, 13);
  assert.equal(mockSheet.getSnapshot().inventory.items[0].qty, 1);
});

// ---------------------------------------------------------------------------
// 4. Revision-pinned paginated readHistorySnapshot
// ---------------------------------------------------------------------------
test('readHistorySnapshot pins revision across pages, revalidates head, and retries once on HISTORY_STALE', async () => {
  const items = Array.from({ length: 5 }, (_, i) => ({
    id: `m-${i + 1}`,
    order: String(i + 1),
    role: i % 2 === 0 ? 'ai' : 'user',
    kind: i === 0 ? 'opening' : 'message',
    state: 'complete',
    complete: true,
    contentVersion: '1',
    replyTo: null,
    content: `msg-${i + 1}`,
  }));

  let staleInjected = false;
  const sdk = makeMockSdk({
    conversations: { 'conv-1': items },
    listInterceptor: async (options, ctx) => {
      const conv = ctx.conversations.get(ctx.currentConv);
      if (!staleInjected && options.cursor === '2') {
        staleInjected = true;
        conv.revision += 1;
        const e = new Error('HISTORY_STALE');
        e.code = 'HISTORY_STALE';
        throw e;
      }
      const limit = Math.min(options.limit || 200, 2);
      const start = options.cursor ? Number(options.cursor) : 0;
      const slice = conv.items.slice(start, start + limit);
      const complete = start + slice.length >= conv.items.length;
      return {
        conversationKey: ctx.currentConv,
        revision: String(conv.revision),
        items: structuredClone(slice),
        complete,
        cursor: complete ? null : String(start + slice.length),
      };
    },
  });

  const res = await readHistorySnapshot(sdk.history);
  assert.equal(res.ok, true);
  assert.equal(staleInjected, true);
  assert.equal(res.snapshot.items.length, 5);
  assert.equal(res.snapshot.revision, '2');
  assert.equal(res.snapshot.annotated.length, 5);
  assert.match(res.snapshot.convHash, /^c_[0-9a-f]{16}$/);
});

test('readHistorySnapshot accepts synthetic preview numeric order/contentVersion and state=done', async () => {
  const history = {
    capabilities: () => ({ available: true }),
    async list() {
      return {
        conversationKey: 'local-1',
        revision: '1',
        items: [
          { id: 'u1', order: 1, role: 'user', kind: 'message', state: 'done', complete: true, contentVersion: 1, content: 'hi' },
          { id: 'a1', order: 2, role: 'ai', kind: 'message', state: 'done', complete: true, contentVersion: 1, content: 'hello' },
        ],
        complete: true,
        cursor: null,
      };
    },
  };
  const res = await readHistorySnapshot(history);
  assert.equal(res.ok, true);
  assert.equal(res.snapshot.items.length, 2);
});

test('readHistorySnapshot aborts with SCOPE_CHANGED if fence turns false mid-read', async () => {
  let alive = true;
  const history = {
    capabilities: () => ({ available: true }),
    async list() {
      alive = false;
      return {
        conversationKey: 'c1',
        revision: '1',
        items: [],
        complete: true,
        cursor: null,
      };
    },
  };
  const res = await readHistorySnapshot(history, { isCurrent: () => alive });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'SCOPE_CHANGED');
});

test('readHistorySnapshot retries with smaller page limit on HISTORY_LIMIT and rejects cursor loops', async () => {
  const seenLimits = [];
  const history = {
    capabilities: () => ({ available: true }),
    async list(opts) {
      seenLimits.push(opts.limit);
      if (opts.limit > 50) {
        const e = new Error('HISTORY_LIMIT');
        e.code = 'HISTORY_LIMIT';
        throw e;
      }
      return {
        conversationKey: 'c1',
        revision: '1',
        items: [],
        complete: true,
        cursor: null,
      };
    },
  };
  const res = await readHistorySnapshot(history);
  assert.equal(res.ok, true);
  assert.deepEqual(seenLimits, [200, 50, 1]);

  const loopHistory = {
    capabilities: () => ({ available: true }),
    async list() {
      return {
        conversationKey: 'c1',
        revision: '1',
        items: [],
        complete: false,
        cursor: 'same-cursor',
      };
    },
  };
  const loopRes = await readHistorySnapshot(loopHistory);
  assert.equal(loopRes.ok, false);
  assert.equal(loopRes.code, 'HISTORY_CURSOR_INVALID');
});

// ---------------------------------------------------------------------------
// 5. 64 KiB Snapshot Store + Rolling Eviction + Remount Drain
// ---------------------------------------------------------------------------
test('createSnapshotStore stays strictly within byte budget, evicts LRU runs first, and never stores raw IDs', async () => {
  const sdk = makeMockSdk();
  const warnings = [];
  const store = createSnapshotStore({
    save: sdk.save,
    cache: sdk.cache,
    saveKey: DEFAULT_SAVE_KEY,
    maxBytes: 2400,
    debounceMs: 0,
    onWarn: (w) => warnings.push(w),
  });

  const oldRun = digestIdentity('secret-conv-old', 'c');
  const activeRun = digestIdentity('secret-conv-active', 'c');

  for (let i = 1; i <= 5; i++) {
    store.putCheckpoint(oldRun, {
      mk: digestIdentity(`old-${i}`, 'm'),
      ch: digestIdentity(`ch-old-${i}`, 'ch'),
      ord: String(i),
      t: 1000 + i,
      code: { hp: 20 - i, note: 'A'.repeat(220) },
      model: { mood: 'ok' },
    });
  }
  for (let i = 1; i <= 5; i++) {
    store.putCheckpoint(activeRun, {
      mk: digestIdentity(`act-${i}`, 'm'),
      ch: digestIdentity(`ch-act-${i}`, 'ch'),
      ord: String(i),
      t: 5000 + i,
      code: { hp: 20 - i, note: 'B'.repeat(220) },
      model: { mood: 'alert' },
    });
  }

  await store.flush();
  const saved = sdk.save.get(DEFAULT_SAVE_KEY);
  assert.ok(saved);
  const rawJson = JSON.stringify(saved);
  assert.ok(utf8Bytes(rawJson) <= 2400, `Expected <= 2400 bytes, got ${utf8Bytes(rawJson)}`);
  assert.ok(!rawJson.includes('secret-conv-old'));
  assert.ok(!rawJson.includes('secret-conv-active'));
  // Active run's latest checkpoint MUST survive eviction
  const latest = store.findByMsgKey(activeRun, digestIdentity('act-5', 'm'));
  assert.ok(latest);
  assert.equal(latest.code.hp, 15);
  assert.equal(warnings.length, 0);
});

test('createSnapshotStore serializes writes and drains in-flight save on owner detach without letting old owner clobber new owner', async () => {
  const sdk = makeMockSdk();
  let releaseFirstSave;
  const gate = new Promise((r) => { releaseFirstSave = r; });
  sdk._helpers.setSaveGate(gate);

  const store = createSnapshotStore({
    save: sdk.save,
    saveKey: 'sync_drain_test',
    debounceMs: 0,
  });

  const runA = digestIdentity('conv-A', 'c');
  const runB = digestIdentity('conv-B', 'c');

  const owner1 = Symbol('owner1');
  store.attach(owner1);
  store.putCheckpoint(runA, { mk: 'm_1', ch: 'ch_1', ord: '1', t: 10, code: { hp: 10 }, model: {} });
  const p1 = store.flush(owner1);

  // Detach owner1 while its write is still in flight, attach owner2 and write new state
  const owner2 = Symbol('owner2');
  store.attach(owner2);
  store.putCheckpoint(runB, { mk: 'm_2', ch: 'ch_2', ord: '1', t: 20, code: { hp: 99 }, model: {} });
  const p2 = store.flush(owner2);

  // Release first in-flight save
  releaseFirstSave();
  await Promise.all([p1, p2]);

  const persisted = sdk.save.get('sync_drain_test');
  assert.ok(persisted.runs[runB]);
  assert.equal(persisted.runs[runB].cps[0].code.hp, 99);
});

test('createSnapshotStore degrades gracefully on HOST_DENIED and retries on RATE_LIMITED / INVALID_ARGS', async () => {
  const warnings = [];
  const sdkDenied = makeMockSdk({ saveDenied: true });
  const storeDenied = createSnapshotStore({
    save: sdkDenied.save,
    cache: sdkDenied.cache,
    debounceMs: 0,
    onWarn: (w) => warnings.push(w),
  });
  storeDenied.putCheckpoint('c_1', { mk: 'm_1', ch: 'ch_1', ord: '1', t: 1, code: { hp: 10 }, model: {} });
  await storeDenied.flush();
  assert.ok(warnings.some((w) => w.code === 'HOST_DENIED'));
  // Fell back to sdk.cache
  assert.ok(sdkDenied.cache.get(DEFAULT_SAVE_KEY));

  // RATE_LIMITED retry with fast fake timer
  const timers = [];
  const rlErr = Object.assign(new Error('RATE_LIMITED'), { code: 'RATE_LIMITED', retryAfterMs: 50 });
  const sdkRl = makeMockSdk({ saveErrors: [rlErr] });
  const storeRl = createSnapshotStore({
    save: sdkRl.save,
    debounceMs: 0,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  });
  storeRl.putCheckpoint('c_2', { mk: 'm_2', ch: 'ch_2', ord: '1', t: 2, code: { hp: 12 }, model: {} });
  await storeRl.flush();
  assert.equal(sdkRl.save.get(DEFAULT_SAVE_KEY), null);
  assert.equal(timers.length, 1);
  // Trigger retry
  timers[0]();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(sdkRl.save.get(DEFAULT_SAVE_KEY));
});

// ---------------------------------------------------------------------------
// 6. Full End-to-End createChatStateSync: Rewind, Fork, Regenerate, Switch, Idempotency
// ---------------------------------------------------------------------------
test('createChatStateSync end-to-end: ownership, applyOps, rewind, fork, regenerate, and switch', async () => {
  const sdk = makeMockSdk({
    initialState: { hp: [20, '0..20'], mood: ['平靜', 'text'], location: ['大廳', 'text'] },
    conversations: {
      'conv-1': [
        { id: 'm1', order: '1', role: 'ai', kind: 'opening', content: '你踏入古董店。\n[status]\n心情：平靜\n地點：大廳\n[/status]' },
      ],
    },
  });

  const schema = {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, syncToState: true, aliases: ['體力'] },
    san: { owner: 'code', initial: 64, min: 0, max: 99, syncToState: true, aliases: ['理智'] },
    clues: { owner: 'code', initial: [] },
    mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    location: { owner: 'model', initial: '古董店', aliases: ['地點'] },
  };

  const events = [];
  const sync = createChatStateSync({
    sdk,
    schema,
    debounceMs: 0,
    onWarn: (w) => events.push({ kind: 'warn', ...w }),
  });
  sync.onChange((ev) => events.push(ev));

  await sync.start();
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getState().mood, '平靜');
  assert.equal(sync.getState().location, '大廳');

  // Turn 2: Player acts, AI replies and tries to illegally overwrite code-owned 體力 (hp) via [status]
  sdk._helpers.appendMessage('conv-1', { id: 'm2', role: 'user', content: '我打開抽屜搜尋。' });
  sdk._helpers.appendMessage('conv-1', {
    id: 'm3',
    role: 'ai',
    replyTo: 'm2',
    content: '你找到銅鑰匙，但被生鏽鐵釘劃傷。\n[status]\n體力：99/20\n心情：緊張\n地點：櫃台後\n[/status]',
  });
  await sync.syncNow();

  // Model's illegal overwrite of hp MUST be blocked; model-owned fields updated
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getState().mood, '緊張');
  assert.equal(sync.getState().location, '櫃台後');

  // Code rule applies deterministic ops with idempotencyKey
  const opRes = sync.applyOps([
    { op: 'add', path: 'hp', delta: -4 },
    { op: 'push', path: 'clues', value: '銅鑰匙', unique: true },
  ], { idempotencyKey: 'turn-m3-trap' });
  assert.equal(opRes.ok, true);
  assert.equal(sync.getState().hp, 16);
  assert.deepEqual(sync.getState().clues, ['銅鑰匙']);

  // Duplicate idempotencyKey must be ignored (no double damage!)
  const dupRes = sync.applyOps([
    { op: 'add', path: 'hp', delta: -4 },
  ], { idempotencyKey: 'turn-m3-trap' });
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.skippedDuplicate, true);
  assert.equal(sync.getState().hp, 16);

  // Turn 3: Deeper into cellar, take more damage
  sdk._helpers.appendMessage('conv-1', { id: 'm4', role: 'user', content: '我走進地窖。' });
  sdk._helpers.appendMessage('conv-1', {
    id: 'm5',
    role: 'ai',
    replyTo: 'm4',
    content: '地窖傳來低語。\n[status]\n心情：恐懼\n地點：地窖\n[/status]',
  });
  await sync.syncNow();
  sync.applyOps([
    { op: 'add', path: 'san', delta: -10 },
    { op: 'push', path: 'clues', value: '血字日記', unique: true },
  ], { idempotencyKey: 'turn-m5-san' });
  await sync.flush();

  assert.equal(sync.getState().san, 54);
  assert.deepEqual(sync.getState().clues, ['銅鑰匙', '血字日記']);

  // --- TEST REGENERATE (重生) on m5 ---
  sdk._helpers.replaceLast(
    'conv-1',
    '地窖一片寂靜，只見一盞熄滅的油燈。\n[status]\n心情：謹慎\n地點：地窖階梯\n[/status]',
  );
  await sync.syncNow();
  // Code state MUST roll back to m3's checkpoint (undoing m5's -10 SAN and '血字日記'!),
  // while model state reflects the regenerated m5!
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getState().san, 64);
  assert.deepEqual(sync.getState().clues, ['銅鑰匙']);
  assert.equal(sync.getState().mood, '謹慎');
  assert.equal(sync.getState().location, '地窖階梯');
  assert.equal(sync.getMeta().transition, 'regenerate');

  // Re-apply a lighter op on regenerated m5
  sync.applyOps([{ op: 'add', path: 'san', delta: -3 }], { idempotencyKey: 'turn-m5-v2' });
  await sync.flush();
  assert.equal(sync.getState().san, 61);

  // --- TEST FORK (分支) from conv-1 at message 3 (m1, m2, m3) ---
  sdk._helpers.forkTo('conv-fork', 'conv-1', 3);
  sdk._helpers.switchConversation('conv-fork');
  await sync.syncNow();
  // Forked conversation MUST inherit m3's checkpoint via chainHash!
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getState().san, 64);
  assert.deepEqual(sync.getState().clues, ['銅鑰匙']);
  assert.equal(sync.getState().mood, '緊張');
  assert.equal(sync.getMeta().transition, 'fork');

  // Mutate the fork independently
  sync.applyOps([{ op: 'push', path: 'clues', value: '分支密信', unique: true }]);
  await sync.flush();
  assert.deepEqual(sync.getState().clues, ['銅鑰匙', '分支密信']);

  // --- TEST SWITCH BACK TO conv-1 (換局) ---
  sdk._helpers.switchConversation('conv-1');
  await sync.syncNow();
  // conv-1 MUST still have its own m5-v2 state (san=61, no '分支密信')!
  assert.equal(sync.getState().san, 61);
  assert.deepEqual(sync.getState().clues, ['銅鑰匙']);

  // --- TEST REWIND (回溯) back to opening m1 ---
  sdk._helpers.rewindTo('conv-1', 1);
  sdk._helpers.setStateData({ hp: [20, '0..20'], mood: ['平靜', 'text'], location: ['大廳', 'text'] }, 'm1');
  await sync.syncNow();
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getState().san, 64);
  assert.deepEqual(sync.getState().clues, []);
  assert.equal(sync.getState().mood, '平靜');
  assert.equal(sync.getMeta().transition, 'rewind');

  // --- TEST SWITCH TO BRAND NEW CONVERSATION (換新局) ---
  sdk._helpers.switchConversation('conv-fresh');
  sdk._helpers.setStateData({}, null);
  await sync.syncNow();
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getState().san, 64);
  assert.deepEqual(sync.getState().clues, []);
  assert.equal(sync.getState().mood, '平靜');

  // Verify meta and public state NEVER leak raw conversation keys or message IDs
  const metaJson = JSON.stringify(sync.getMeta());
  const pubJson = JSON.stringify(sync.getPublicState());
  assert.ok(!metaJson.includes('conv-1'));
  assert.ok(!metaJson.includes('conv-fork'));
  assert.ok(!pubJson.includes('conv-fresh'));

  sync.dispose();
  assert.equal(sync.getMeta().disposed, true);
});

test('createChatStateSync handles unavailable history on cold start and syncs automatically when reset arrives', async () => {
  const sdk = makeMockSdk({
    historyAvailable: false,
    conversations: {
      'conv-cold': [
        { id: 'c1', order: '1', role: 'ai', kind: 'opening', content: '開場。\n[status]\n心情：期待\n[/status]' },
      ],
    },
  });

  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20 },
      mood: { owner: 'model', initial: '未知', aliases: ['心情'] },
    },
    debounceMs: 0,
  });

  await sync.start();
  assert.equal(sync.getMeta().historyAvailable, false);
  assert.equal(sync.getMeta().status, 'waiting_history');

  // Host settles initial history with a revision-bearing reset
  sdk._helpers.setHistoryAvailable(true);
  sdk._helpers.emitHistory({
    conversationKey: 'conv-cold',
    previousRevision: null,
    revision: '1',
    kind: 'reset',
    changes: [],
    part: 0,
    final: true,
  });

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(sync.getMeta().historyAvailable, true);
  assert.equal(sync.getMeta().status, 'ready');
  assert.equal(sync.getState().mood, '期待');
  sync.dispose();
});

test('createChatStateSync ignores streaming/incomplete tail messages until complete and handles missing contexts capability', async () => {
  const sdk = makeMockSdk({
    contextsCap: false,
    conversations: {
      'conv-stream': [
        { id: 's1', order: '1', role: 'ai', kind: 'opening', content: '[status]\n心情：平靜\n[/status]' },
        { id: 's2', order: '2', role: 'user', content: '探索' },
        { id: 's3', order: '3', role: 'ai', state: 'streaming', complete: false, content: '[status]\n心情：未完成\n[/status]' },
      ],
    },
  });

  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, syncToState: true },
      mood: { owner: 'model', initial: '初始', aliases: ['心情'] },
    },
    debounceMs: 0,
  });

  await sync.start();
  // Must NOT adopt incomplete streaming message s3
  assert.equal(sync.getState().mood, '平靜');
  assert.equal(sync.getMeta().streaming, true);

  // Applying code patch does NOT throw even though sdk.capabilities().contexts === false
  const res = sync.applyCodePatch({ hp: 17 });
  assert.equal(res.ok, true);
  assert.equal(sync.getState().hp, 17);
  assert.equal(sdk._helpers.stateSetCalls.length, 0);
  sync.dispose();
});

test('createChatStateSync waits for multi-part history.onChange final=true before syncing', async () => {
  let listCount = 0;
  const sdk = makeMockSdk({
    conversations: {
      'conv-parts': [
        { id: 'p1', order: '1', role: 'ai', kind: 'opening', content: '[status]\n心情：初見\n[/status]' },
      ],
    },
    listInterceptor: async () => {
      listCount += 1;
      return undefined;
    },
  });

  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20 },
      mood: { owner: 'model', initial: '無', aliases: ['心情'] },
    },
    debounceMs: 0,
  });
  await sync.start();
  const afterStart = listCount;

  // Part 0 with final: false should invalidate/mark changing without re-reading yet
  sdk._helpers.emitHistory({
    conversationKey: 'conv-parts',
    previousRevision: '1',
    revision: '2',
    kind: 'append',
    changes: [{ op: 'add', id: 'p2', replyTo: null }],
    part: 0,
    final: false,
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(listCount, afterStart);
  assert.equal(sync.getMeta().status, 'changing');

  // Part 1 with final: true triggers the authoritative re-read
  sdk._helpers.emitHistory({
    conversationKey: 'conv-parts',
    previousRevision: '1',
    revision: '2',
    kind: 'append',
    changes: [{ op: 'add', id: 'p3', replyTo: 'p2' }],
    part: 1,
    final: true,
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(listCount > afterStart);
  sync.dispose();
});

test('createChatStateSync persists across reload via sdk.save and keeps DEFAULT_MAX_BYTES within 64 KiB', async () => {
  assert.ok(DEFAULT_MAX_BYTES <= 64000);
  const sharedSaves = {};
  const sdk1 = makeMockSdk({
    initialSaves: sharedSaves,
    conversations: {
      'conv-persist': [
        { id: 'r1', order: '1', role: 'ai', kind: 'opening', content: '[status]\n心情：開局\n[/status]' },
      ],
    },
  });
  const schema = {
    hp: { owner: 'code', initial: 20, min: 0, max: 20 },
    mood: { owner: 'model', initial: '未知', aliases: ['心情'] },
  };
  const sync1 = createChatStateSync({ sdk: sdk1, schema, debounceMs: 0 });
  await sync1.start();
  sync1.applyOps([{ op: 'add', path: 'hp', delta: -7 }]);
  await sync1.flush();
  sync1.dispose();

  // Simulate full page reload with the persisted sdk.save bucket
  const persistedBucket = sdk1.save.get(DEFAULT_SAVE_KEY);
  const sdk2 = makeMockSdk({
    initialSaves: { [DEFAULT_SAVE_KEY]: persistedBucket },
    conversations: {
      'conv-persist': [
        { id: 'r1', order: '1', role: 'ai', kind: 'opening', content: '[status]\n心情：開局\n[/status]' },
      ],
    },
  });
  const sync2 = createChatStateSync({ sdk: sdk2, schema, debounceMs: 0 });
  await sync2.start();
  assert.equal(sync2.getState().hp, 13);
  assert.equal(sync2.getState().mood, '開局');
  sync2.dispose();
});

// ---------------------------------------------------------------------------
// 7. Complete public-export & edge-case coverage
// ---------------------------------------------------------------------------
test('hashString, canonicalJson, cloneJson, normalizeContent, and isCompleteItem cover edge cases', () => {
  assert.match(hashString('hello'), /^[0-9a-f]{16}$/);
  assert.notEqual(hashString('hello'), hashString('hellp'));
  assert.equal(canonicalJson({ b: 1, a: [2, undefined, { d: 4, c: 3 }] }), '{"a":[2,null,{"c":3,"d":4}],"b":1}');

  const orig = { nested: [1, 2] };
  const cloned = cloneJson(orig);
  cloned.nested.push(3);
  assert.deepEqual(orig.nested, [1, 2]);
  assert.equal(cloneJson(undefined), undefined);

  assert.equal(normalizeContent('a\r\nb\r\n'), 'a\nb\n');
  assert.equal(normalizeContent(null), '');
  assert.deepEqual(computeChainHashes(null), []);
  assert.match(digestIdentity('x', 'bad prefix!'), /^id_[0-9a-f]{16}$/);

  assert.equal(isCompleteItem({ complete: true, state: 'complete' }), true);
  assert.equal(isCompleteItem({ complete: false, state: 'complete' }), false);
  assert.equal(isCompleteItem({ complete: true, state: 'partial' }), false);
  assert.equal(isCompleteItem({ complete: true, state: 'failed' }), false);
  assert.equal(isCompleteItem({ complete: true, state: 'streaming' }), false);
  assert.equal(isCompleteItem(null), false);
});

test('unwrapMvuValue, plain 2-item string arrays, and status block variants behave accurately', () => {
  // Plain object with a 2-item string array MUST NOT be falsely unwrapped when convention='plain'
  const plainObj = { bag: ['銅鑰匙', '手電筒'], mood: '冷靜' };
  assert.deepEqual(extractVariablesData(plainObj, { convention: 'plain' }), {
    bag: ['銅鑰匙', '手電筒'],
    mood: '冷靜',
  });
  // Direct unwrapMvuValue strips $meta and unsafe keys
  assert.deepEqual(unwrapMvuValue({ $meta: { extensible: true }, ok: 1 }), { ok: 1 });

  // Angle / CJK brackets, latest block wins, custom blockName
  const multi = '前段<status>mood: 緊張</status>\n後段【status】mood：放鬆【/status】';
  const p1 = parseStatusBlock(multi);
  assert.equal(p1.found, true);
  assert.equal(p1.values.mood, '放鬆');

  const custom = '[sheet]stage: 夜半[/sheet]';
  assert.equal(parseStatusBlock(custom, 'sheet').values.stage, '夜半');
  assert.equal(parseStatusBlock('[status]   [/status]').found, false);
});

test('applyStateOps supports remove, delete, custom opHandlers, and non-atomic mode', () => {
  const ownership = defineOwnership({
    hp: { owner: 'code', initial: 10, min: 0, max: 20 },
    tags: { owner: 'code', initial: ['a', 'b'] },
    flags: { owner: 'code', initial: { temp: 1, keep: 2 } },
    mood: { owner: 'model', initial: 'ok' },
  });

  const res = applyStateOps(
    { hp: 10, tags: ['a', 'b'], flags: { temp: 1, keep: 2 } },
    ownership,
    [
      { op: 'remove', path: 'tags', value: 'a' },
      { op: 'delete', path: 'flags.temp' },
      { op: 'heal_double', amount: 3 },
    ],
    {
      opHandlers: {
        heal_double(draft, op) {
          draft.hp = Math.min(20, draft.hp + op.amount * 2);
          return { ok: true };
        },
      },
    },
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.state, { hp: 16, tags: ['b'], flags: { keep: 2 } });

  // Non-atomic mode applies valid ops and reports rejected ones
  const partial = applyStateOps(
    { hp: 10, tags: [], flags: {} },
    ownership,
    [
      { op: 'add', path: 'hp', delta: 5 },
      { op: 'set', path: 'mood', value: 'forbidden' },
    ],
    { atomic: false },
  );
  assert.equal(partial.ok, false);
  assert.equal(partial.state.hp, 15);
  assert.equal(partial.rejected.length, 1);
});

test('createChatStateSync + createRpgSheetAdapter integrates mixed applyOps, rollback, rewind, and spoiler-safe getPublicState', async () => {
  let hp = 20;
  let secretTrust = 58;
  const mockSheet = {
    adjustStat(_id, delta) {
      hp = Math.max(0, Math.min(20, hp + delta));
      return { ok: true, current: hp };
    },
    relations: {
      adjust(_c, _a, delta) {
        if (delta > 50) return { ok: false, reason: 'too_large' };
        secretTrust += delta;
        return { ok: true, value: secretTrust };
      },
    },
    getSnapshot: () => ({ schemaVersion: 1, hp, secretTrust }),
    loadSnapshot(snap) {
      hp = snap.hp;
      secretTrust = snap.secretTrust;
    },
    getPublicSummary: () => ({
      hp,
      trustBand: secretTrust >= 70 ? '交心' : '觀望',
    }),
  };

  const adapter = createRpgSheetAdapter(mockSheet, { field: 'sheet' });
  const sdk = makeMockSdk({
    conversations: {
      'conv-rpg': [
        { id: 'r1', order: '1', role: 'ai', kind: 'opening', content: '[status]\n心情：平靜\n[/status]' },
      ],
    },
  });

  const sync = createChatStateSync({
    sdk,
    adapter,
    debounceMs: 0,
    schema: {
      sheet: { owner: 'code', initial: () => mockSheet.getSnapshot() },
      turnCount: { owner: 'code', initial: 0, syncToState: true },
      hiddenRollSeed: { owner: 'code', initial: 42, private: true },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    },
  });

  await sync.start();

  // Turn 2 + mixed RPG & regular ops
  sdk._helpers.appendMessage('conv-rpg', { id: 'r2', role: 'user', content: '交談' });
  sdk._helpers.appendMessage('conv-rpg', { id: 'r3', role: 'ai', replyTo: 'r2', content: '[status]\n心情：信任\n[/status]' });
  await sync.syncNow();

  const ok = sync.applyOps([
    { op: 'stat.adjust', id: 'hp', delta: -3 },
    { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 15 },
    { op: 'add', path: 'turnCount', delta: 1 },
  ], { idempotencyKey: 'rpg-turn-2' });
  assert.equal(ok.ok, true);
  assert.equal(mockSheet.getSnapshot().hp, 17);
  assert.equal(mockSheet.getSnapshot().secretTrust, 73);
  assert.equal(sync.getState().turnCount, 1);

  // Public state MUST use adapter.getPublicSummary() and omit private fields
  const pub = sync.getPublicState();
  assert.equal(pub.sheet.trustBand, '交心');
  assert.equal(pub.sheet.secretTrust, undefined);
  assert.equal(pub.hiddenRollSeed, undefined);

  // Mixed atomic rollback: first op mutates sheet, second op fails -> BOTH sheet and turnCount roll back!
  const rolled = sync.applyOps([
    { op: 'stat.adjust', id: 'hp', delta: -5 },
    { op: 'add', path: 'turnCount', delta: 1 },
    { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 999 },
  ]);
  assert.equal(rolled.ok, false);
  assert.equal(mockSheet.getSnapshot().hp, 17);
  assert.equal(sync.getState().turnCount, 1);

  // Rewind back to r1 MUST restore mockSheet via adapter.loadSnapshot()!
  sdk._helpers.rewindTo('conv-rpg', 1);
  await sync.syncNow();
  assert.equal(mockSheet.getSnapshot().hp, 20);
  assert.equal(mockSheet.getSnapshot().secretTrust, 58);
  assert.equal(sync.getState().turnCount, 0);

  // Verify sdk.state.set pushback happened for syncToState: true field (turnCount)
  assert.ok(sdk._helpers.stateSetCalls.some((p) => p.turnCount === 1));
  sync.dispose();
});

test('readHistorySnapshot rejects duplicate IDs, non-increasing orders, and commit-boundary drift', async () => {
  const dupHist = {
    capabilities: () => ({ available: true }),
    async list() {
      return {
        conversationKey: 'c',
        revision: '1',
        items: [
          { id: 'x', order: '1', role: 'user', kind: 'message', state: 'complete', complete: true, contentVersion: '1' },
          { id: 'x', order: '2', role: 'ai', kind: 'message', state: 'complete', complete: true, contentVersion: '1' },
        ],
        complete: true,
        cursor: null,
      };
    },
  };
  assert.equal((await readHistorySnapshot(dupHist)).code, 'HISTORY_INVALID');

  const badOrder = {
    capabilities: () => ({ available: true }),
    async list() {
      return {
        conversationKey: 'c',
        revision: '1',
        items: [
          { id: 'a', order: '10', role: 'user', kind: 'message', state: 'complete', complete: true, contentVersion: '1' },
          { id: 'b', order: '9', role: 'ai', kind: 'message', state: 'complete', complete: true, contentVersion: '1' },
        ],
        complete: true,
        cursor: null,
      };
    },
  };
  assert.equal((await readHistorySnapshot(badOrder)).code, 'HISTORY_INVALID');

  const unavail = { capabilities: () => ({ available: false }), async list() { throw new Error('unused'); } };
  assert.equal((await readHistorySnapshot(unavail)).code, 'HISTORY_UNAVAILABLE');
});

test('createSnapshotStore rejects invalid saveKey, reports SNAPSHOT_TOO_LARGE, and tightens on INVALID_ARGS', async () => {
  assert.throws(() => createSnapshotStore({ saveKey: 'bad key!' }));

  const warnings = [];
  const sdk = makeMockSdk();
  const tiny = createSnapshotStore({
    save: sdk.save,
    maxBytes: 120,
    debounceMs: 0,
    onWarn: (w) => warnings.push(w),
  });
  tiny.putCheckpoint('c_1', { mk: 'm_1', ch: 'ch_1', ord: '1', t: 1, code: { big: 'X'.repeat(300) }, model: {} });
  const res = await tiny.flush();
  assert.equal(res.ok, false);
  assert.equal(res.code, 'SNAPSHOT_TOO_LARGE');
  assert.ok(warnings.some((w) => w.code === 'SNAPSHOT_TOO_LARGE'));

  // INVALID_ARGS tightening
  const timers = [];
  const invErr = Object.assign(new Error('INVALID_ARGS'), { code: 'INVALID_ARGS' });
  const sdk2 = makeMockSdk({ saveErrors: [invErr] });
  const store2 = createSnapshotStore({
    save: sdk2.save,
    maxBytes: 40000,
    debounceMs: 0,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  });
  store2.putCheckpoint('c_2', { mk: 'm_2', ch: 'ch_2', ord: '1', t: 1, code: { hp: 10 }, model: {} });
  const r2 = await store2.flush();
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'INVALID_ARGS');
  assert.equal(store2.stats().maxBytes, 40000 - 8192);
});

test('createChatStateSync supports ingestModelState, checkpoint, getCodeState/getModelState, back flush, and dispose silence', async () => {
  const sdk = makeMockSdk({
    conversations: {
      'conv-misc': [
        { id: 'm1', order: '1', role: 'ai', kind: 'opening', content: '開場。' },
      ],
    },
  });
  const sync = createChatStateSync({
    sdk,
    debounceMs: 5000,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    },
  });
  try {
    await sync.start();

    const ing1 = sync.ingestModelState('[status]\n心情：警戒\nhp: 99\n[/status]');
    assert.equal(ing1.ok, false); // hp blocked
    assert.equal(sync.getModelState().mood, '警戒');
    assert.equal(sync.getCodeState().hp, 20);

    const ing2 = sync.ingestModelState({ mood: ['釋懷', 'rule'] });
    assert.equal(ing2.ok, true);
    assert.equal(sync.getModelState().mood, '釋懷');

    assert.equal(sync.checkpoint().ok, true);

    // Back event flushes immediately even with long debounceMs
    sdk._helpers.emit('back');
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(sdk.save.get(DEFAULT_SAVE_KEY));

    let afterDisposeCalls = 0;
    sync.onChange(() => { afterDisposeCalls += 1; });
    sync.dispose();
    sdk._helpers.setStateData({ mood: '不會觸發' });
    assert.equal(afterDisposeCalls, 0);
    assert.equal(sync.applyCodePatch({ hp: 1 }).ok, false);
  } finally {
    sync.dispose();
  }
});

test('regression: brand-new conversation sharing card opening does NOT inherit prior run state as fork', async () => {
  const opening = '雨夜古董店開門。\n[status]\n心情：平靜\n[/status]';
  const sdk = makeMockSdk({
    conversations: {
      'run-1': [{ id: 'o1', order: '1', role: 'ai', kind: 'opening', content: opening }],
      'run-fresh': [{ id: 'o2', order: '1', role: 'ai', kind: 'opening', content: opening }],
    },
  });
  const sync = createChatStateSync({
    sdk,
    debounceMs: 0,
    schema: {
      tonics: { owner: 'code', initial: 2, min: 0, max: 5 },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    },
  });
  await sync.start();
  sync.applyOps([{ op: 'add', path: 'tonics', delta: -1 }], { idempotencyKey: 'turn-1-tonic' });
  await sync.flush();
  assert.equal(sync.getState().tonics, 1);

  sdk._helpers.switchConversation('run-fresh');
  await sync.syncNow();
  assert.equal(sync.getState().tonics, 2);
  assert.equal(sync.getMeta().transition, 'switch');
  const opRes = sync.applyOps([{ op: 'add', path: 'tonics', delta: -1 }], { idempotencyKey: 'turn-1-tonic' });
  assert.equal(opRes.skippedDuplicate, false);
  assert.equal(sync.getState().tonics, 1);
  sync.dispose();
});

test('regression: post-rewind dead checkpoints are pruned and fitBudget never evicts live head or wipes runs on SNAPSHOT_TOO_LARGE', async () => {
  const sdk = makeMockSdk();
  const store = createSnapshotStore({ save: sdk.save, maxBytes: 700, debounceMs: 0 });
  store.putCheckpoint('c_live', { mk: 'm_10_dead', ch: 'ch_10', ord: '10', t: 100, code: { pad: 'X'.repeat(280) } });
  store.putCheckpoint('c_live', { mk: 'm_3_live', ch: 'ch_3', ord: '3', t: 200, code: { pad: 'Y'.repeat(280) } });
  await store.flush();
  // Active head m_3_live MUST survive while m_10_dead is evicted
  assert.ok(store.findByMsgKey('c_live', 'm_3_live'));
  assert.equal(store.findByMsgKey('c_live', 'm_10_dead'), null);

  // SNAPSHOT_TOO_LARGE on a single huge checkpoint must NOT wipe existing runs in memory
  const sdk2 = makeMockSdk();
  const store2 = createSnapshotStore({ save: sdk2.save, maxBytes: 350, debounceMs: 0 });
  store2.putCheckpoint('c_keep', { mk: 'm_1', ch: 'ch_1', ord: '1', t: 1, code: { hp: 20 } });
  await store2.flush();
  store2.putCheckpoint('c_big', { mk: 'm_big', ch: 'ch_big', ord: '1', t: 2, code: { huge: 'Z'.repeat(500) } });
  const bigRes = await store2.flush();
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.code, 'SNAPSHOT_TOO_LARGE');
  assert.ok(store2.findByMsgKey('c_keep', 'm_1'));
});

test('regression: createRpgSheetAdapter matches real rpg-sheet-kit signatures for quest.tick, timeline.advance, and item.unequip', () => {
  const calls = [];
  const realLikeSheet = {
    inventory: {
      unequip(slotOrId) { calls.push(['unequip', slotOrId]); return { ok: true }; },
    },
    quests: {
      tickCountdown(amount = 1, questIdRaw) {
        if (typeof amount !== 'number' || amount <= 0) return { ok: false, reason: 'invalid_amount' };
        calls.push(['tickCountdown', amount, questIdRaw]);
        return { ok: true };
      },
      advanceTimeline(delta = 1) {
        calls.push(['advanceTimeline', delta]);
        return { ok: true };
      },
    },
    getSnapshot: () => ({ schemaVersion: 1 }),
    loadSnapshot: () => {},
  };
  const adapter = createRpgSheetAdapter(realLikeSheet);
  const res = adapter.applyOps([
    { op: 'quest.tick', questId: 'cellar', amount: 2 },
    { op: 'quest.tick', amount: 3 },
    { op: 'timeline.advance', delta: 2 },
    { op: 'item.unequip', id: 'coat' },
  ]);
  assert.equal(res.ok, true);
  assert.deepEqual(calls, [
    ['tickCountdown', 2, 'cellar'],
    ['tickCountdown', 3, undefined],
    ['advanceTimeline', 2],
    ['unequip', 'coat'],
  ]);
});

test('regression: unwrapMvuValue, mixed nested MVU objects without $meta, hr-status bullets/markdown, and numeric min/max type check', () => {
  assert.deepEqual(
    unwrapMvuValue({ $meta: { extensible: true }, hp: [18, '0..20'], mood: ['警覺', 'rule'] }),
    { hp: 18, mood: '警覺' },
  );
  assert.equal(unwrapMvuValue([42, 'rule']), 42);

  // Mixed scalar MVU tuples + nested MVU sub-object without $meta
  const mixed = {
    hp: [20, '0..20'],
    mood: ['平靜', 'rule'],
    npc: { trust: [50, '0..100'], state: ['警戒', 'rule'] },
  };
  assert.deepEqual(extractVariablesData(mixed), {
    hp: 20,
    mood: '平靜',
    npc: { trust: 50, state: '警戒' },
  });

  // hr-status.js bullets, markdown bold keys, mixed double colons, and multi-line ;;
  const parsed = parseStatusBlock('[status]\n- **心情**：緊張\n* `體力`：：14/20;;地點：大廳\n[/status]');
  assert.equal(parsed.found, true);
  assert.equal(parsed.values['心情'], '緊張');
  assert.deepEqual(parsed.fields['體力'], { kind: 'ratio', value: 14, max: 20, raw: '14/20' });
  assert.equal(parsed.values['地點'], '大廳');

  // Numeric fields with min/max MUST reject non-number strings
  const own = defineOwnership({ affection: { owner: 'model', initial: 50, min: 0, max: 100 } });
  const bad = own.filterModelPatch({ affection: '爆表了' });
  assert.deepEqual(bad.accepted, {});
  assert.equal(bad.rejected[0].reason, 'invalid_value');
});

test('regression: state:change during switch does not corrupt outgoing checkpoint; empty->first message advances; violations deduplicated and syncToState not false-flagged', async () => {
  const warnings = [];
  const extractorHistory = [];
  const sdk = makeMockSdk({
    conversations: { 'conv-e': [] },
  });
  const sync = createChatStateSync({
    sdk,
    debounceMs: 0,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20, syncToState: true, aliases: ['體力'] },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
      turnNote: { owner: 'model', initial: '' },
    },
    extractModelState(item, running) {
      extractorHistory.push({ id: item.id, seenMood: running.mood });
      return { turnNote: `${running.mood}@${item.id}` };
    },
    onWarn: (w) => warnings.push(w),
  });

  await sync.start();
  sync.applyCodePatch({ hp: 15 });
  await sync.flush();

  // Advancing from empty conversation (order 0) to m1 preserves pre-message hp=15 and sets transition='advance'
  sdk._helpers.appendMessage('conv-e', { id: 'm1', role: 'ai', content: '[status]\n體力：99/20\n心情：警戒\n[/status]' });
  await sync.syncNow();
  assert.equal(sync.getState().hp, 15);
  assert.equal(sync.getMeta().transition, 'advance');
  assert.equal(sync.getState().turnNote, '警戒@m1');
  const violationsAfterM1 = warnings.filter((w) => w.code === 'OWNERSHIP_VIOLATION').length;
  assert.equal(violationsAfterM1, 1);

  // Append clean m2 -> m1's historical violation MUST NOT re-fire; sdk.state echoing hp=15 MUST NOT flag violation
  sdk._helpers.appendMessage('conv-e', { id: 'm2', role: 'ai', content: '[status]\n心情：冷靜\n[/status]' });
  await sync.syncNow();
  const violationsAfterM2 = warnings.filter((w) => w.code === 'OWNERSHIP_VIOLATION').length;
  assert.equal(violationsAfterM2, 1);
  assert.equal(extractorHistory.at(-1).seenMood, '冷靜');

  // Switch out and emit incoming state:change BEFORE history loads -> outgoing conv-e checkpoint stays intact!
  sdk._helpers.emit('conversation:switch', { conversationId: 'conv-other' });
  sdk._helpers.setStateData({ mood: 'conv-other-init' }, null);
  await sync.flush();
  const savedBefore = JSON.stringify(sdk.save.get(DEFAULT_SAVE_KEY));
  assert.ok(!savedBefore.includes('conv-other-init'));

  sync.dispose();
});

test('regression (QA #2): createRpgSheetAdapter accepts quest.advanceStep, item.unequip(slotOrId), quest.complete/fail(id), and delegates to sheet.applyOps when present', () => {
  // 1) Duck-typed fallback path (without sheet.applyOps)
  const calls = [];
  const fallbackSheet = {
    inventory: {
      unequip(slotOrId) { calls.push(['unequip', slotOrId]); return { ok: true }; },
    },
    quests: {
      advanceStep(id, stepId) { calls.push(['advanceStep', id, stepId]); return { ok: true }; },
      completeQuest(id) { calls.push(['completeQuest', id]); return { ok: true }; },
      failQuest(id) { calls.push(['failQuest', id]); return { ok: true }; },
      tickCountdown(amount = 1, id) { calls.push(['tickCountdown', amount, id]); return { ok: true }; },
      advanceTimeline(delta = 1) { calls.push(['advanceTimeline', delta]); return { ok: true }; },
    },
    getSnapshot: () => ({ schemaVersion: 1 }),
    loadSnapshot: () => {},
  };
  const fallbackAdapter = createRpgSheetAdapter(fallbackSheet);
  const res1 = fallbackAdapter.applyOps([
    { op: 'item.unequip', slotOrId: 'armor' },
    { op: 'quest.advanceStep', id: 'cellar', stepId: 's2' },
    { op: 'quest.complete', id: 'cellar' },
    { op: 'quest.fail', id: 'side-1' },
    { op: 'quest.tick', id: 'cellar', amount: 2 },
    { op: 'timeline.advance', delta: 1 },
  ]);
  assert.equal(res1.ok, true);
  assert.deepEqual(calls, [
    ['unequip', 'armor'],
    ['advanceStep', 'cellar', 's2'],
    ['completeQuest', 'cellar'],
    ['failQuest', 'side-1'],
    ['tickCountdown', 2, 'cellar'],
    ['advanceTimeline', 1],
  ]);

  // 2) Delegating path (sheet.applyOps present, as in official/rpg-sheet-kit) with single batched call, maxOps cap, and atomic rollback
  let hp = 20;
  const delegatedCalls = [];
  const rpgSheetWithApplyOps = {
    getSnapshot: () => ({ schemaVersion: 1, hp }),
    loadSnapshot(snap) { hp = snap.hp; },
    applyOps(ops, opts = {}) {
      delegatedCalls.push({ ops, opts });
      const maxOps = Number.isInteger(opts.maxOps) && opts.maxOps > 0 ? opts.maxOps : 32;
      const applied = [];
      const rejected = [];
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        const name = typeof op?.op === 'string' ? op.op.trim() : '';
        if (i >= maxOps) {
          rejected.push({ index: i, op: name, reason: 'too_many_ops' });
          continue;
        }
        if (name === 'stat.adjust') {
          hp += op.delta;
          applied.push({ index: i, op: name, detail: { current: hp } });
        } else {
          rejected.push({ index: i, op: name, reason: 'op_not_allowed' });
        }
      }
      return { ok: rejected.length === 0, applied, rejected };
    },
  };
  const delegatedAdapter = createRpgSheetAdapter(rpgSheetWithApplyOps, { opOptions: { maxStatDelta: 5, maxOps: 2 } });
  // Batched in ONE call to sheet.applyOps (including trimmed op name)
  const rOk = delegatedAdapter.applyOps([
    { op: ' stat.adjust ', id: 'hp', delta: -3 },
    { op: 'stat.adjust', id: 'hp', delta: -1 },
  ]);
  assert.equal(rOk.ok, true);
  assert.equal(hp, 16);
  assert.equal(delegatedCalls.length, 1);
  assert.equal(delegatedCalls[0].ops.length, 2);
  assert.deepEqual(delegatedCalls[0].opts, { maxStatDelta: 5, maxOps: 2 });

  // maxOps cap enforced across the batch and rolled back atomically
  const rCap = delegatedAdapter.applyOps([
    { op: 'stat.adjust', id: 'hp', delta: -1 },
    { op: 'stat.adjust', id: 'hp', delta: -1 },
    { op: 'stat.adjust', id: 'hp', delta: -1 },
  ]);
  assert.equal(rCap.ok, false);
  assert.equal(rCap.rejected[0].reason, 'too_many_ops');
  assert.equal(hp, 16);

  // Atomic rollback when second op fails via sheet.applyOps
  const rFail = delegatedAdapter.applyOps([
    { op: 'stat.adjust', id: 'hp', delta: -3 },
    { op: 'quest.fail', id: 'blocked' },
  ]);
  assert.equal(rFail.ok, false);
  assert.equal(rFail.rejected[0].reason, 'op_not_allowed');
  assert.equal(hp, 16);
});

test('regression (QA #4): fork does not double-count parent historical ownership violations, while fresh run still counts them', async () => {
  const opening = '雨夜古董店開門。\n[status]\n心情：平靜\n[/status]';
  const cheatReply = '你打開抽屜。\n[status]\n體力：99/20\n心情：緊張\n[/status]';
  const sdk = makeMockSdk({
    conversations: {
      'main': [
        { id: 'm1', order: '1', role: 'ai', kind: 'opening', content: opening },
      ],
      'fresh': [
        { id: 'f1', order: '1', role: 'ai', kind: 'opening', content: opening },
      ],
    },
  });
  const sync = createChatStateSync({
    sdk,
    debounceMs: 0,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['體力'] },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
    },
  });
  await sync.start();

  // Turn 1 in main triggers 1 ownership violation and modifies code-owned hp to 16
  sdk._helpers.appendMessage('main', { id: 'm2', role: 'user', content: '翻抽屜' });
  sdk._helpers.appendMessage('main', { id: 'm3', role: 'ai', replyTo: 'm2', content: cheatReply });
  await sync.syncNow();
  sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }], { idempotencyKey: 'main-t1' });
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getMeta().violationsCount, 1);

  // Fork main -> MUST inherit hp=16 and MUST NOT double-count historical Turn 1 violation!
  sdk._helpers.forkTo('fork-1', 'main', 3);
  sdk._helpers.switchConversation('fork-1');
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'fork');
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getMeta().violationsCount, 1);

  // A brand-new cheating turn inside fork-1 STILL gets caught and counted
  sdk._helpers.appendMessage('fork-1', { id: 'fk4', role: 'user', content: '繼續找' });
  sdk._helpers.appendMessage('fork-1', { id: 'fk5', role: 'ai', replyTo: 'fk4', content: '又想偷改。\n[status]\n體力：88/20\n心情：亢奮\n[/status]' });
  await sync.syncNow();
  assert.equal(sync.getMeta().violationsCount, 2);

  // Rewinding fork-1 back to Turn 1 restores checkpoint as 'rewind' without double-counting
  sdk._helpers.rewindTo('fork-1', 3);
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'rewind');
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getMeta().violationsCount, 2);

  // Fork at Turn 2 and immediately regenerate Turn 2 inside the fork ->
  // MUST classify as 'regenerate' (not 'fork'), roll back to parent Turn 1 checkpoint, and prune dead pre-regen checkpoint!
  sdk._helpers.switchConversation('main');
  await sync.syncNow();
  sdk._helpers.appendMessage('main', { id: 'm4', role: 'user', content: '進地窖' });
  sdk._helpers.appendMessage('main', { id: 'm5', role: 'ai', replyTo: 'm4', content: '你踏進地窖。\n[status]\n心情：陰沉\n[/status]' });
  await sync.syncNow();
  sync.applyOps([{ op: 'add', path: 'hp', delta: -6 }], { idempotencyKey: 'main-t2' });
  assert.equal(sync.getState().hp, 10);

  sdk._helpers.forkTo('fork-2', 'main', 5);
  sdk._helpers.switchConversation('fork-2');
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'fork');
  assert.equal(sync.getState().hp, 10);
  assert.equal(sync.getMeta().violationsCount, 2);

  sdk._helpers.replaceLast('fork-2', '重生後的地窖。\n[status]\n心情：謹慎\n[/status]');
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'regenerate');
  assert.equal(sync.getState().hp, 16);
  assert.equal(sync.getState().mood, '謹慎');
  assert.equal(sync.getMeta().violationsCount, 2);
  await sync.flush();
  const savedAfterForkRegen = sdk.save.get(DEFAULT_SAVE_KEY);
  const fork2Runs = Object.values(savedAfterForkRegen.runs).filter((r) => r.cps.some((c) => c.ord === '5'));
  // No zombie duplicate ord '5' checkpoints in fork-2
  for (const run of fork2Runs) {
    assert.equal(run.cps.filter((c) => c.ord === '5').length, 1);
  }

  // Switching to fresh run and advancing identical Turn 1 text MUST stay 'advance',
  // MUST NOT be hijacked by main's hp=16 checkpoint, and MUST count fresh run's violation!
  sdk._helpers.switchConversation('fresh');
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'switch');
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getMeta().violationsCount, 2);
  sdk._helpers.appendMessage('fresh', { id: 'f2', role: 'user', content: '翻抽屜' });
  sdk._helpers.appendMessage('fresh', { id: 'f3', role: 'ai', replyTo: 'f2', content: cheatReply });
  await sync.syncNow();
  assert.equal(sync.getMeta().transition, 'advance');
  assert.equal(sync.getState().hp, 20);
  assert.equal(sync.getMeta().violationsCount, 3);

  sync.dispose();
});

test('demo/assets/chat-state-sync.mjs matches dist/index.mjs when both exist', () => {
  const distUrl = new URL('../dist/index.mjs', import.meta.url);
  const demoUrl = new URL('../demo/assets/chat-state-sync.mjs', import.meta.url);
  let distBytes, demoBytes;
  try {
    distBytes = readFileSync(distUrl);
    demoBytes = readFileSync(demoUrl);
  } catch {
    return; // before build/demo step
  }
  assert.deepEqual(demoBytes, distBytes, 'demo/assets/chat-state-sync.mjs must stay byte-identical to dist/index.mjs');
});

