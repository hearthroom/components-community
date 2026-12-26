// The outbox: lines leave in the order they were written, a line sent too fast goes out by itself
// once, and a line that cannot be sent is handed back whole. The room here is a small stand-in that
// answers the way the platform does, because the shared local room has no text rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomChat } from '../src/index.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (code, data) => Object.assign(new Error(code), { code, ...(data && { data }) });
const soon = (ms = 30) => err('RATE_LIMITED', { retryAfterMs: ms });

/** `answers` holds one entry per attempt: an error to throw, or nothing for "sent". */
function room() {
  const x = { tried: [], got: [], answers: [], hold: null, state: 'online' }, on = new Map();
  let seq = 0;
  x.emit = (name, p) => { for (const fn of on.get(name) ?? []) fn(p); };
  x.sdk = {
    on: (name, fn) => { on.set(name, [...(on.get(name) ?? []), fn]); return () => on.set(name, on.get(name).filter((f) => f !== fn)); },
    room: {
      info: () => ({ code: 'ABC234', self: 'm1', host: 'm1' }), members: () => [{ id: 'm1', name: 'A' }], lead: { get: () => ({ id: 'm1', self: true }) }, connection: () => x.state,
      messages: async () => ({ items: [], more: false }),
      async send(o) {
        x.tried.push(o.text);
        const a = x.answers.shift();
        if (x.hold) await x.hold;
        if (a) throw a;
        const m = { seq: ++seq, from: 'm1', name: 'A', lead: false, to: o.to, text: o.text, data: o.data, at: 1 };
        x.got.push(m); x.emit('room:message', m);
        return { seq: m.seq };
      },
    },
  };
  x.line = (s) => { x.state = s; x.emit('room:change', { connection: s }); };
  x.chat = createRoomChat({ sdk: x.sdk, persist: false });
  x.out = () => x.chat.snapshot().outbox.map((o) => [o.text, o.state]);
  return x;
}

test('lines leave one at a time, in the order they were written, and nothing is added to them', async () => {
  const x = room(); let open; x.hold = new Promise((r) => { open = r; });
  const all = ['one', 'two', 'three'].map((t) => x.chat.post(t));
  await wait(5);
  assert.deepEqual(x.tried, ['one'], 'the second waits for the answer to the first');
  assert.deepEqual(x.out(), [['one', 'sending'], ['two', 'queued'], ['three', 'queued']]);
  open(); assert.deepEqual((await Promise.all(all)).map((r) => r.seq), [1, 2, 3]);
  assert.deepEqual(x.got.map((m) => m.text), ['one', 'two', 'three']); assert.deepEqual(x.out(), []);
  assert.ok(x.got.every((m) => m.data === undefined), 'plain talk stays plain: the platform counts repeats only there');
});

test('a line sent too fast goes out by itself, and what was written after it stays behind it', async () => {
  const x = room(); x.answers = [soon(500)];
  const first = x.chat.post('one'); await wait(5);
  const [o] = x.chat.snapshot().outbox;
  assert.equal(o.state, 'waiting'); assert.ok(o.sendAt > Date.now() && o.sendAt <= Date.now() + 500);
  const second = x.chat.post('two'); await wait(5);
  assert.deepEqual(x.tried, ['one']); assert.deepEqual(x.out(), [['one', 'waiting'], ['two', 'queued']]);
  await Promise.all([first, second]); assert.deepEqual(x.got.map((m) => m.text), ['one', 'two']);
});

test('it goes out by itself once; the second time it stays, and holds the lines behind it', async () => {
  const x = room(); x.answers = [soon(10), soon(10)];
  const first = x.chat.post('one'), second = x.chat.post('two');
  await assert.rejects(first, { code: 'RATE_LIMITED' }); await wait(60);
  assert.deepEqual(x.tried, ['one', 'one']); assert.deepEqual(x.out(), [['one', 'failed'], ['two', 'queued']]);
  await x.chat.resend(x.chat.snapshot().outbox[0].id); await second;
  assert.deepEqual(x.got.map((m) => m.text), ['one', 'two']);
});

test('without a time to wait for, or with any other error, nothing is sent again by itself', async () => {
  for (const e of [err('RATE_LIMITED'), err('NETWORK'), err('NOT_ALLOWED')]) {
    const x = room(); x.answers = [e];
    await assert.rejects(x.chat.post('one'), { code: e.code }); await wait(30);
    assert.equal(x.tried.length, 1); assert.deepEqual(x.out(), [['one', 'failed']]); assert.equal(x.chat.snapshot().outbox[0].code, e.code);
  }
});

test('blocked: never sent again by itself, says why, and lets the lines behind it go', async () => {
  const x = room(); x.answers = [err('CONTENT_BLOCKED', { reason: 'repeat', retryAfterMs: 5 })];
  const first = x.chat.post('one', { data: { show: 'film' } }), second = x.chat.post('two');
  await assert.rejects(first, { code: 'CONTENT_BLOCKED' }); await second; await wait(30);
  assert.deepEqual(x.tried, ['one', 'two']);
  const [o] = x.chat.snapshot().outbox; assert.deepEqual([o.state, o.code, o.detail.reason], ['blocked', 'CONTENT_BLOCKED', 'repeat']);
  assert.deepEqual(x.chat.cancel(o.id), { text: 'one', to: 'everyone', seatId: null, data: { show: 'film' } }); assert.deepEqual(x.out(), []);
});

test('blocked only after it waited: the words are still there to take back', async () => {
  const x = room(); x.answers = [soon(10), err('CONTENT_BLOCKED', { reason: 'link', maxExternalLinks: 1 })];
  await assert.rejects(x.chat.post('one'), { code: 'CONTENT_BLOCKED' });
  const [o] = x.chat.snapshot().outbox; assert.deepEqual([o.state, o.detail.maxExternalLinks], ['blocked', 1]); assert.equal(x.chat.cancel(o.id).text, 'one');
});

test('taking a line back: it is never sent, and the next one goes', async () => {
  const x = room(); x.answers = [soon(500)];
  const first = x.chat.post('one'), second = x.chat.post('two'); await wait(5);
  const gone = assert.rejects(first, { code: 'CANCELLED' });
  assert.equal(x.chat.cancel(x.chat.snapshot().outbox[0].id).text, 'one'); await gone; await second; await wait(550);
  assert.deepEqual(x.tried, ['one', 'two']); assert.deepEqual(x.got.map((m) => m.text), ['two']);
});

test('a line already on its way cannot be taken back', async () => {
  const x = room(); let open; x.hold = new Promise((r) => { open = r; });
  const first = x.chat.post('one'); await wait(5);
  assert.equal(x.chat.cancel(x.chat.snapshot().outbox[0].id), null); open(); await first; assert.equal(x.got.length, 1);
});

test('offline nothing is tried, so it can still be taken back; online again it goes on in order', async () => {
  const x = room(); x.answers = [soon(500)];
  const first = x.chat.post('one'); await wait(5); x.line('reconnecting');
  const second = x.chat.post('two'); await wait(550); assert.deepEqual(x.tried, ['one']);
  x.line('online'); await Promise.all([first, second]); assert.deepEqual(x.got.map((m) => m.text), ['one', 'two']);
});

test('the line is shown once: gone from the outbox as soon as it is in the log', async () => {
  const x = room(), both = []; x.chat.subscribe((s) => { if (s.messages.some((m) => m.text === 'one') && s.outbox.length) both.push(1); });
  await x.chat.post('one'); assert.equal(both.length, 0);
});

test('nothing goes out after the room ended or the page let go of it', async () => {
  for (const stop of [(x) => x.emit('room:end', { reason: 'ended' }), (x) => x.chat.destroy()]) {
    const x = room(); x.answers = [soon(500)];
    const all = [x.chat.post('one'), x.chat.post('two')].map((p) => assert.rejects(p, { code: 'CANCELLED' }));
    await wait(5); stop(x); await Promise.all(all); await wait(550); assert.deepEqual(x.tried, ['one']);
    await assert.rejects(x.chat.post('late'), { code: 'CANCELLED' });
  }
});

test('an empty line or one for the lead is refused, as with send()', async () => {
  const x = room(); await assert.rejects(x.chat.post(' '), { code: 'INVALID_ARGS' }); await assert.rejects(x.chat.post('a', { to: 'lead' }), { code: 'INVALID_ARGS' }); assert.deepEqual(x.out(), []);
});
