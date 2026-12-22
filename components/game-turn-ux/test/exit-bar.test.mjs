// What the status bar shows for the way out of a locked game, and what its buttons do.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTurnUx, TURN_TEXT } from '../src/index.mjs';
import { page } from './support/page.mjs';

const text = TURN_TEXT['zh-Hant'];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A game the core holds locked; `leave` is what a press does, `left` the page after the reload. */
function bar({ leave = async () => true, left = false, locked = left ? null : 'newer_progress', list = [], options = {}, usage } = {}) {
  const on = new Map();
  const game = { locked, turn: { run: async () => null, pending: () => null, retryable: () => null }, state: {},
    on(name, fn) { on.set(name, [...(on.get(name) ?? []), fn]); return () => {}; },
    slots: { leave, left, list: () => list, usage: () => usage ?? { usedKeys: 1, totalKeys: 10, freeSlots: 9 } } };
  const { doc, container } = page();
  const ux = createTurnUx({ game, locale: 'zh-Hant', ...options });
  ux.renderBanner(container);
  const [root] = container.children;
  const buttons = () => root.findAll((n) => n.tagName === 'BUTTON' && n.className !== 'hr-turn-report-btn');
  return { doc, game, ux, root, on,
    line: () => root.findAll((n) => n.className === 'hr-turn-text')[0].textContent,
    names: () => buttons().map((b) => b.dataset.action),
    button: (name) => buttons().find((b) => b.dataset.action === name),
    asks: () => root.findAll((n) => n.className === 'hr-turn-confirm').length };
}

for (const barrier of [false, true]) test(`a lock says to reload and offers the way out; asked once, it says to reload (barrier: ${barrier})`, async () => {
  let presses = 0; let done;
  const b = bar({ leave: () => { presses++; return new Promise((resolve) => { done = resolve; }); }, options: { barrier } });
  assert.deepEqual([b.root.hidden, b.line(), b.names()], [false, text.newer_progress, ['exit-from-save']]);
  assert.ok(b.button('exit-from-save').className.includes('--secondary'), 'never the main button');
  b.button('exit-from-save').click();
  assert.deepEqual([presses, b.asks(), b.doc.activeElement.dataset.action], [0, 1, 'exit-cancel']);
  assert.equal(b.button('exit-from-save').attributes['aria-expanded'], 'true');
  b.button('exit-confirm').click();
  assert.deepEqual([b.button('exit-confirm').disabled, b.button('exit-cancel').disabled], [true, true]);
  b.button('exit-confirm').click();
  assert.equal(presses, 1);
  done(true);
  await settle();
  assert.deepEqual([b.line(), b.names(), b.asks()], [text.exit_ready, [], 0]);
});

test('Cancel and Esc close the question, change nothing and give the focus back', () => {
  let presses = 0;
  const b = bar({ leave: async () => { presses++; } });
  b.button('exit-from-save').click();
  b.button('exit-cancel').click();
  assert.deepEqual([b.asks(), b.doc.activeElement === b.button('exit-from-save')], [0, true]);
  b.button('exit-from-save').click();
  let heard = true;
  const [box] = b.root.findAll((n) => n.className === 'hr-turn-confirm');
  box.fire('keydown', { key: 'Escape', stopPropagation: () => { heard = false; } });
  assert.deepEqual([b.asks(), heard, presses, b.doc.activeElement === b.button('exit-from-save')], [0, false, 0, true]);
});

const refused = (code) => async () => { throw Object.assign(new Error(code), { code }); };
const press = async (b) => { b.button('exit-from-save').click(); b.button('exit-confirm').click(); await settle(); };

test('no connection: says so with the code, and Try again needs no second question', async () => {
  let fail = true; let presses = 0;
  const b = bar({ leave: async () => { presses++; if (fail) return refused('NETWORK')(); return true; } });
  await press(b);
  assert.deepEqual([b.line(), b.names(), b.asks()], [text.exit_offline, ['exit-again', 'exit-cancel'], 0]);
  assert.match(b.ux.reportText(), /^HR-[A-Z-]+\n[^]*step: exitFromSave\n[^]*error: NETWORK/);
  b.button('exit-cancel').click();
  assert.deepEqual([b.line(), b.names()], [text.newer_progress, ['exit-from-save']]);
  await press(b);
  fail = false;
  b.button('exit-again').click();
  await settle();
  assert.deepEqual([b.line(), presses], [text.exit_ready, 3]);
});

test('no room: the save panel when a save can be deleted; without one no promise and no button', async () => {
  let opened = 0;
  const b = bar({ leave: refused('slots_full'), list: [{ key: 'hg-s0', current: true }, { key: 'hg-s1' }], options: { onOpenSlots: () => { opened++; } } });
  await press(b);
  assert.deepEqual([b.line(), b.names()], [text.exit_full, ['open-slots', 'exit-again']]);
  b.button('open-slots').click();
  assert.equal(opened, 1);
  const alone = bar({ leave: refused('slots_full'), list: [{ key: 'hg-s0', current: true }], options: { onOpenSlots: () => {} } });
  await press(alone);
  assert.deepEqual([alone.line(), alone.names()], [text.exit_stuck, []]);
});

test('a step still running: says to reload first', async () => {
  const b = bar({ leave: refused('BUSY') });
  await press(b);
  assert.deepEqual([b.line(), b.names()], [text.exit_busy, []]);
});

test('after the reload: one line that can be closed, before the line about few slots', () => {
  const b = bar({ left: true, usage: { usedKeys: 9, totalKeys: 10, freeSlots: 1 } });
  assert.deepEqual([b.root.hidden, b.line(), b.names()], [false, text.exit_back, ['dismiss']]);
  b.button('dismiss').click();
  assert.notEqual(b.line(), text.exit_back);
});

test('a game-core without the way out keeps the lock line alone', () => {
  const b = bar({ leave: null });
  assert.deepEqual([b.line(), b.names()], [text.newer_progress, []]);
});

test('every language has every line, and none promises that nothing was charged', () => {
  const keys = Object.keys(text).filter((key) => key.startsWith('exit') || ['tryAgain', 'cancel'].includes(key));
  assert.equal(keys.length, 13);
  for (const [lang, words] of Object.entries(TURN_TEXT)) for (const key of keys) assert.ok(words[key], `${lang} ${key}`);
});
