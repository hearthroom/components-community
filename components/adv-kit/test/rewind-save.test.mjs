import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRewindHost, startIdentitySeed, createViewSync, createArchiveSession, createHistoryReader,
  precedingUserText, logRows, latestOf, createSlotMeta, createShardStore, createReadPosition, sha256Hex
} from '../src/rewind-save.mjs';
import { createGallery } from '../src/gallery.mjs';

const settle = () => new Promise((r) => setImmediate(r));

// An sdk-like event source with no unsubscribe.
function bus() {
  const map = new Map();
  return { on: (n, cb) => { map.set(n, cb); }, emit: (n, p) => { const cb = map.get(n); if (cb) cb(p); } };
}
function hostRig(extra) {
  const b = bus();
  const core = createRewindHost(Object.assign({ on: b.on, isAllowed: (id, actor) => id === 'item-a' && actor === 'actor-1' }, extra));
  const view = (over, content = 'reply text') => core.producer.setView({ current: JSON.stringify(Object.assign({ id: 'row-2', replyKey: 'rk-1', step: 0, steps: 3, serverId: 'srv-2' }, over)), content, stableReplyKey: 'reply-sha256:' + 'a'.repeat(64) });
  return { b, core, view };
}
function image() {
  const handlers = new Map();
  return { isConnected: true, addEventListener: (n, f) => handlers.set(n, f), removeEventListener: (n, f) => { if (handlers.get(n) === f) handlers.delete(n); }, fire: (n) => handlers.get(n) && handlers.get(n)(), handlers };
}

test('a page is done only after the same AI row finished with the same content', () => {
  const { b, core, view } = hostRig();
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  view({});
  assert.equal(core.host.getContext().page.done, false);
  b.emit('message:done', { id: 'row-2', role: 'ai', content: 'reply text', serverId: 'srv-2' });
  assert.equal(core.host.getContext().page.done, true);
  b.emit('message:mount', { id: 'row-2', role: 'ai', content: 'reply text', serverId: 'srv-2' });
  assert.equal(core.host.getContext().page.done, true);
  b.emit('message:stream', { id: 'row-2', role: 'ai', content: 'reply text', serverId: 'srv-2' });
  assert.equal(core.host.getContext().page.done, false);
  b.emit('message:done', { id: 'row-2', role: 'ai', content: 'other text', serverId: 'srv-2' });
  assert.equal(core.host.getContext().page.done, false);
});

test('performed fires once for a loaded, visible effect on the finished page', () => {
  const { b, core, view } = hostRig();
  const seen = [];
  core.host.on('performed', (e) => seen.push(e));
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  view({});
  const beat = core.producer.captureBeat();
  const img = image();
  assert.equal(core.producer.watch(beat, { image: img, actor: 'actor-1', itemId: 'item-b', isVisible: () => true }), false);
  assert.equal(core.producer.watch(beat, { image: img, actor: 'actor-1', itemId: 'item-a', isVisible: () => true }), true);
  img.fire('load');
  assert.equal(seen.length, 0);
  b.emit('message:done', { id: 'row-2', role: 'ai', content: 'reply text', serverId: 'srv-2' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].replayKey, 'reply-sha256:' + 'a'.repeat(64) + ':0:actor-1:item-a');
  assert.equal(img.handlers.size, 0);
});

test('moving to another beat or conversation invalidates captured beats', () => {
  const { b, core, view } = hostRig();
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  view({});
  const beat = core.producer.captureBeat();
  view({ step: 1 });
  assert.equal(core.producer.watch(beat, { image: image(), actor: 'actor-1', itemId: 'item-a', isVisible: () => true }), false);
  const gen = core.host.getContext().generation;
  b.emit('conversation:switch', { conversationId: 'conv-2' });
  assert.equal(core.host.getContext().generation, gen + 1);
  assert.equal(core.host.getContext().page, null);
  view({}, 'reply text');
  core.producer.setOverlay('panel');
  assert.equal(core.producer.captureBeat(), null);
});

test('events after dispose are ignored even without an unsubscribe', () => {
  const { b, core } = hostRig();
  const ctx = [];
  core.host.on('context', (c) => ctx.push(c));
  core.dispose();
  b.emit('conversation:switch', { conversationId: 'conv-9' });
  b.emit('message:done', { id: 'row-1', role: 'ai', content: 'x' });
  assert.equal(ctx.length, 0);
  assert.equal(core.host.getContext().conversationId, null);
});

test('snapshots pass only through the injected validator and matching source', () => {
  const { b, core } = hostRig({ copySnapshot: (s) => (s && Number.isFinite(s.score) ? { score: s.score } : null) });
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  const current = JSON.stringify({ id: 'row-2', replyKey: 'rk-1', step: 0, steps: 1, serverId: 'srv-2' });
  core.producer.setView({ current, content: 'c', snapshot: { score: 4, extra: 1 }, stateSource: { mode: 'verified-mounted', replyKey: 'rk-1', serverId: 'srv-2' } });
  assert.deepEqual(core.host.getContext().snapshot, { score: 4 });
  core.producer.setView({ current, content: 'c', snapshot: { score: 4 }, stateSource: { mode: 'verified-mounted', replyKey: 'rk-other', serverId: 'srv-2' } });
  assert.equal(core.host.getContext().snapshot, null);
});

test('identity seed accepts exactly one current archive entry', async () => {
  const one = hostRig();
  const seeded = await startIdentitySeed({ archive: { list: async () => ({ items: [{ id: 'conv-5', isCurrent: true }, { id: 'conv-6' }] }) }, producer: one.core.producer, host: one.core.host }).settled;
  assert.equal(seeded.status, 'seeded');
  assert.equal(one.core.host.getContext().conversationId, 'conv-5');
  const two = hostRig();
  const out = await startIdentitySeed({ archive: { list: async () => ({ items: [{ id: 'a', isCurrent: true }, { id: 'b', isCurrent: true }] }) }, producer: two.core.producer, host: two.core.host }).settled;
  assert.equal(out.status, 'unavailable');
  const late = hostRig();
  let release;
  const pending = startIdentitySeed({ archive: { list: () => new Promise((r) => { release = r; }) }, producer: late.core.producer, host: late.core.host });
  late.b.emit('conversation:switch', { conversationId: 'conv-7' });
  release({ items: [{ id: 'conv-5', isCurrent: true }] });
  assert.equal((await pending.settled).status, 'ignored');
  assert.equal(late.core.host.getContext().conversationId, 'conv-7');
});

test('view sync keys replies by digest and drops a capture when the view moved', async () => {
  const { b, core } = hostRig();
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  let shown = { current: JSON.stringify({ id: 'row-2', replyKey: 'rk-1', step: 0, steps: 2, serverId: 'srv-2' }), content: 'reply text', visible: true };
  const sync = createViewSync({ read: () => shown, producer: core.producer, getContext: core.host.getContext });
  const beat = await sync.captureBeat();
  assert.equal(beat.replayBase, 'reply-sha256:' + await sha256Hex('srv-2\u0000reply text'));
  const moving = sync.captureBeat();
  shown = Object.assign({}, shown, { content: 'edited' });
  assert.equal(await moving, null);
});

test('an opening without a server id needs the expected digest', async () => {
  const { b, core } = hostRig();
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  const shown = { current: JSON.stringify({ id: 'row-1', replyKey: 'rk-0', step: 0, steps: 1, serverId: null }), content: ' opening\r\n', visible: true };
  const wrong = createViewSync({ read: () => shown, producer: core.producer, getContext: core.host.getContext, openingSHA256: 'b'.repeat(64) });
  assert.equal(await wrong.captureBeat(), null);
  const right = createViewSync({ read: () => shown, producer: core.producer, getContext: core.host.getContext, openingSHA256: await sha256Hex('opening') });
  assert.match((await right.captureBeat()).replayBase, /^opening-sha256:/);
});

function archiveRig() {
  let ctx = { conversationId: 'conv-1', generation: 1, busy: false, page: { done: true, serverId: 'srv-2', replyKey: 'rk', beatIndex: 0 } };
  const calls = [];
  const archive = {
    list: async () => ({ items: [{ id: 'slot-1' }] }),
    save: (...a) => { calls.push(['save', ...a]); return new Promise(() => {}); },
    rename: async (...a) => { calls.push(['rename', ...a]); return 'renamed'; },
    fork: async (...a) => { calls.push(['fork', ...a]); ctx = Object.assign({}, ctx, { generation: 2 }); return 'forked'; },
    remove: async () => { throw { code: 'BUSY' }; }
  };
  const host = { getContext: () => ctx, archive };
  return { host, calls, scope: { isActive: () => true }, set: (c) => { ctx = Object.assign({}, ctx, c); } };
}

test('archive confirm calls the archive synchronously, once per ticket', () => {
  const r = archiveRig();
  const s = createArchiveSession(r.host, r.scope);
  const ready = s.prepare('save', '  Slot name ');
  s.confirm(ready.ticket);
  assert.deepEqual(r.calls, [['save', 'Slot name']]);
  return s.confirm(ready.ticket).then((out) => assert.equal(out.code, 'INVALID_TICKET'));
});

test('archive gates on busy, known ids and the live conversation', async () => {
  const r = archiveRig();
  const s = createArchiveSession(r.host, r.scope);
  assert.equal(s.prepare('rename', { id: 'slot-1', title: 'x' }).code, 'INVALID_TARGET');
  assert.equal((await s.list()).status, 'ok');
  const ren = s.prepare('rename', { id: 'slot-1', title: 'New' });
  assert.deepEqual(await s.confirm(ren.ticket), { status: 'ok', operation: 'rename', issued: true, value: 'renamed' });
  assert.equal((await s.confirm(s.prepare('remove', 'slot-1').ticket)).code, 'BUSY');
  const fork = await s.confirm(s.prepare('fork').ticket);
  assert.deepEqual([fork.status, fork.settled, fork.value], ['stale', 'resolved', 'forked']);
  const r2 = archiveRig();
  r2.set({ busy: true });
  assert.equal(createArchiveSession(r2.host, r2.scope).prepare('save').code, 'BUSY');
});

function historyRig(pages, extra) {
  const calls = [];
  let i = 0;
  const history = { capabilities: () => ({ available: true }), list: async (o) => { calls.push(o); return pages[Math.min(i++, pages.length - 1)]; } };
  const reader = createHistoryReader(Object.assign({ history, reduce: (snap) => ({ mode: 'ready', count: snap.items.length }) }, extra));
  return { reader, calls, push: (p) => pages.push(p) };
}
const row = (id, role, content) => ({ id, role, content, complete: true });

test('history reader pins one revision across pages and retries once when it moves', async () => {
  const pages = [
    { conversationKey: 'c', revision: '1', complete: false, cursor: 'p2', items: [row('1', 'user', 'a')] },
    { conversationKey: 'c', revision: '2', complete: true, cursor: null, items: [] },
    { conversationKey: 'c', revision: '2', complete: false, cursor: 'p2', items: [row('1', 'user', 'a')] },
    { conversationKey: 'c', revision: '2', complete: true, cursor: null, items: [row('2', 'ai', 'b')] }
  ];
  const { reader, calls } = historyRig(pages);
  const state = await reader.refresh();
  assert.deepEqual(state, { mode: 'ready', count: 2 });
  assert.equal(calls[1].revision, '1');
  assert.equal(calls[3].revision, '2');
});

test('history reader rejects a cursor loop', async () => {
  const loop = { conversationKey: 'c', revision: '1', complete: false, cursor: 'p1', items: [] };
  const { reader } = historyRig([loop]);
  assert.equal((await reader.refresh()).mode, 'unknown');
});

test('a reserved send settles as stored once its payload appears', async () => {
  const base = { conversationKey: 'c', revision: '1', complete: true, cursor: null, items: [row('1', 'ai', 'hello')] };
  const pages = [base];
  const { reader, push } = historyRig(pages);
  await reader.refresh();
  assert.throws(() => reader.reserve({ epoch: 0, conversationKey: 'c', revision: '1' }, 'go'), /PAGE_NOT_READY/);
  const ticket = reader.reserve(reader.bind(), 'go');
  assert.throws(() => reader.reserve(reader.bind(), 'again'), /PAGE_NOT_READY/);
  push({ conversationKey: 'c', revision: '2', complete: true, cursor: null, items: [row('1', 'ai', 'hello'), row('2', 'user', 'go')] });
  assert.deepEqual(await reader.settle(ticket, true), { kind: 'stored' });
  assert.equal(reader.pending(), false);
});

test('a failed send restores the last state', async () => {
  const pages = [{ conversationKey: 'c', revision: '1', complete: true, cursor: null, items: [row('1', 'ai', 'hello')] }];
  const { reader } = historyRig(pages);
  await reader.refresh();
  const ticket = reader.reserve(reader.bind(), 'go');
  assert.deepEqual(await reader.settle(ticket, false), { kind: 'failed' });
  assert.equal(reader.state().mode, 'ready');
});

test('backlog rows mark headers on change and one fork per AI message', () => {
  const parse = (text) => JSON.parse(text);
  const msgs = [
    { id: 1, role: 'user', content: 'go [tag]' },
    { id: 2, role: 'ai', serverId: 'srv-2', content: JSON.stringify({ beats: [{ t: 'head', head: { day: 1, place: 'room', time: 'day' } }, { t: 'say', who: 'a', name: 'A', text: 'hi' }, { t: 'narr', text: 'then' }] }) },
    { id: 3, role: 'ai', content: JSON.stringify({ beats: [{ t: 'head', head: { day: 1, place: 'room', time: 'day' } }, { t: 'sys', text: 'note' }] }) },
    { id: 4, role: 'ai', content: 'not json' }
  ];
  const { rows, chips } = logRows(msgs, parse, { decodeUser: (t) => t.replace(/\s*\[[^\]]*\]/g, '') });
  assert.deepEqual(rows.map((r) => r.k), ['you', 'sep', 'say', 'narr', 'sys', 'narr']);
  assert.equal(rows[0].text, 'go');
  assert.equal(rows.filter((r) => r.fork).length, 1);
  assert.deepEqual(chips.map((c) => c.kind), ['day', 'place']);
  assert.equal(precedingUserText(msgs, msgs[1]), 'go [tag]');
  assert.equal(precedingUserText(msgs, msgs[2]), '');
  assert.equal(latestOf(msgs.slice(0, 3), (t) => { const p = JSON.parse(t); p.lastHead = p.beats[0].head; return p; }).last, 'then');
  assert.throws(() => logRows(msgs, parse, {}), TypeError);
});

test('slot meta keeps the newest entries and prunes unlisted slots', () => {
  const data = {};
  const meta = createSlotMeta({ get: (k, fb) => (k in data ? data[k] : fb), set: (k, v) => { data[k] = v; } }, { key: 'slots', max: 2, isFile: (f) => /^thumb-[a-z]+$/.test(f) });
  meta.put('s1', { ts: 1, file: 'thumb-a', last: 'x'.repeat(50) });
  meta.put('s2', { ts: 3, file: 'javascript:1' });
  meta.put('s3', { ts: 2 });
  assert.deepEqual(Object.keys(meta.read()).sort(), ['s2', 's3']);
  assert.equal(meta.read().s2.file, '');
  meta.put('s4', { ts: 9, file: 'thumb-b' });
  meta.prune(['s4']);
  assert.deepEqual(Object.keys(meta.read()), ['s4']);
  assert.equal(meta.read().s4.file, 'thumb-b');
});

function shardRig(extra) {
  const saved = {}, timers = [], warns = [];
  let fail = null;
  const save = { get: (k) => saved[k], set: (k, v) => { if (fail) return Promise.reject(fail); saved[k] = JSON.parse(JSON.stringify(v)); return Promise.resolve(); } };
  const store = createShardStore(Object.assign({
    save, prefix: 'snap', hash: (s) => s.length, shards: 2,
    runOf: (k) => k.split('/')[0], turnOf: (k) => +k.split('/')[1] || 0,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
    onWarn: (c) => warns.push(c)
  }, extra));
  const run = () => { const t = timers.splice(0); t.forEach((x) => x.fn()); return t.map((x) => x.ms); };
  return { store, saved, run, warns, setFail: (f) => { fail = f; } };
}

test('shard store keeps recent turns and periodic checkpoints per run', () => {
  const { store, saved, run } = shardRig({ keep: 2, every: 10, marks: 1 });
  for (let t = 1; t <= 25; t++) store.put('run-a/' + t, { t });
  run();
  const kept = Object.keys(saved['snap' + (5 % 2)].r['run-a'].s).map((k) => +k.split('/')[1]).sort((a, b) => a - b);
  assert.deepEqual(kept, [20, 24, 25]);
  assert.deepEqual(store.get('run-a/24'), { t: 24 });
  assert.equal(store.get('run-a/3'), null);
});

test('shard store evicts the least recently played run first', () => {
  const { store, saved, run } = shardRig({ maxBytes: 260, shards: 1 });
  store.put('old/1', { pad: 'x'.repeat(60) });
  store.put('old/2', { pad: 'x'.repeat(60) });
  store.put('new/1', { pad: 'y'.repeat(60) });
  run();
  assert.ok(JSON.stringify(saved.snap0).length <= 260);
  assert.ok(saved.snap0.r.new);
  assert.ok(!saved.snap0.r.old || Object.keys(saved.snap0.r.old.s).length < 2);
});

test('shard store retries rate limits, tightens on size errors and warns once', async () => {
  const { store, run, warns, setFail } = shardRig();
  setFail({ code: 'RATE_LIMITED' });
  store.put('run-a/1', { t: 1 });
  run(); await settle();
  assert.deepEqual(run(), [5000]);
  setFail({ code: 'INVALID_ARGS' });
  await settle();
  run(); await settle();
  assert.equal(store.limit(), 52000);
  setFail({ code: 'HOST_DENIED' });
  run(); await settle();
  store.put('run-a/2', { t: 2 });
  run(); await settle();
  assert.deepEqual(warns, ['HOST_DENIED']);
});

test('read position ignores inserted beats and keeps the newest entries', () => {
  const data = {}, timers = [];
  const pos = createReadPosition({ store: { get: (k, fb) => (k in data ? data[k] : fb), set: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)); } }, hash: (s) => s.length, max: 2, setTimeout: (fn) => timers.push(fn), clearTimeout: () => {} });
  pos.set('aa', 3, [{}, { extra: true }, {}, {}]);
  assert.equal(pos.get('aa'), 2);
  pos.set('bbb', 1); pos.set('cccc', 1);
  assert.equal(pos.get('aa'), 0);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.deepEqual(Object.keys(data.pos), ['p3', 'p4']);
});

test('rewind host feeds the archive session and the collection end to end', async () => {
  const b = bus(), saves = [];
  const core = createRewindHost({ on: b.on, isAllowed: (id, actor) => id === 'item-a' && actor === 'actor-1', archive: { save: async (t) => { saves.push(t); return 'slot-9'; } } });
  const data = {};
  const collection = createGallery({ get: (k, fb) => (k in data ? data[k] : fb), set: async (k, v) => { data[k] = v; } }, [{ id: 'item-a', actor: 'actor-1' }], { key: 'gallery' });
  core.host.on('performed', (e) => collection.recordPerformed(e, core.host.getContext()));
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  const current = JSON.stringify({ id: 'row-2', replyKey: 'rk-1', step: 0, steps: 1, serverId: 'srv-2', busy: false });
  core.producer.setView({ current, content: 'reply text', stableReplyKey: 'reply-sha256:' + 'c'.repeat(64) });
  b.emit('message:done', { id: 'row-2', role: 'ai', content: 'reply text', serverId: 'srv-2' });
  const img = image();
  core.producer.watch(core.producer.captureBeat(), { image: img, actor: 'actor-1', itemId: 'item-a', isVisible: () => true });
  img.fire('load');
  assert.deepEqual(collection.read().ids, ['item-a']);
  core.producer.setOverlay('save-panel');
  const session = createArchiveSession(core.host, { isActive: () => core.host.getContext().overlay === 'save-panel' });
  const out = await session.confirm(session.prepare('save', 'Slot').ticket);
  assert.deepEqual([out.status, out.value, saves], ['ok', 'slot-9', ['Slot']]);
  core.producer.setOverlay(null);
  assert.equal(session.prepare('save').status, 'stale');
});

test('a view without an explicit null server id is not treated as an opening', async () => {
  const { b, core } = hostRig();
  b.emit('conversation:switch', { conversationId: 'conv-1' });
  const shown = { current: JSON.stringify({ id: 'row-1', replyKey: 'rk-0', step: 0, steps: 1 }), content: 'opening', visible: true };
  const sync = createViewSync({ read: () => shown, producer: core.producer, getContext: core.host.getContext, openingSHA256: await sha256Hex('opening') });
  assert.equal(await sync.captureBeat(), null);
});

test('a history reader started before history is available recovers when the page sends it', async () => {
  let available = false, listener = null, reads = 0;
  const history = {
    capabilities: () => ({ available }),
    list: async () => { reads++; return { conversationKey: 'k', revision: '1', items: [], complete: true, cursor: null }; },
    onChange: (fn) => { listener = fn; return () => { listener = null; }; },
  };
  const states = [];
  const reader = createHistoryReader({ history, reduce: () => ({ mode: 'ready' }), change: (s) => states.push(s.mode) });
  await reader.start();
  assert.equal(reader.state().mode, 'unknown');
  assert.equal(typeof listener, 'function', 'subscribed even though history was unavailable');
  // The play page's order when the conversation is created after the page opened.
  listener({ kind: 'unavailable', revision: null, final: true });
  assert.equal(reader.state().mode, 'unknown');
  available = true;
  listener({ kind: 'reset', revision: null, final: true });
  listener({ kind: 'reset', revision: '1', final: true });
  for (let i = 0; i < 20 && reader.state().mode !== 'ready'; i++) await new Promise((r) => setImmediate(r));
  assert.equal(reader.state().mode, 'ready');
  assert.ok(reads >= 1, 'history was read once it became available');
  reader.dispose();
  assert.equal(listener, null, 'dispose unsubscribes');
});
