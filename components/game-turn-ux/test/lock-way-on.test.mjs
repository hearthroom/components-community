// A locked game with save slots: the bar says what the player can do and opens the save panel,
// and the panel replaces the game without offering to save it first. On the real game-core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { offline, platform, sleep, step } from '../../game-core/test/support/tabs.mjs';
import { createTurnUx, SLOT_TEXT, TURN_TEXT } from '../src/index.mjs';
import { page } from './support/page.mjs';

const LANGS = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
const ZH = { ...TURN_TEXT['zh-Hant'], ...SLOT_TEXT['zh-Hant'] };
const COPY = 'hg-s5';
const find = (root, action) => root.findAll((n) => n.dataset?.action === action);
const text = (root, className) => root.findAll((n) => n.className === className)[0]?.textContent;
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await sleep(5); assert.ok(ok()); };
const longAfter = (t) => { const { now } = Date; t.mock.method(Date, 'now', () => now() + 180_000); };

/** A game at 3 whose page was lost with a paid call it could not store, opened again, with its bar
 * and save panel; locked by the next turn unless told otherwise. */
async function lost({ copy = true, locked = true, panel = true } = {}) {
  const p = platform();
  const [A, a] = await p.begin();
  if (copy) await a.slots.saveAs(COPY);
  A.fail = offline;
  const { call } = await p.running(A, a);
  call.settle(7);
  await sleep(20);
  const tab = p.open();
  const game = await p.play(tab);
  const { container: saves } = page();
  const ux = createTurnUx({ game, sdk: tab.sdk, locale: 'zh-Hant', ...(panel ? { onOpenSlots: () => ux.renderSlots(saves) } : {}) });
  const { container: bar } = page();
  ux.renderBanner(bar);
  if (locked) { await ux.execute([step].flat()); assert.ok(game.locked); }
  return { p, game, ux, bar, saves };
}
const loadCopy = (saves) => find(saves.findAll((n) => n.dataset?.key === COPY)[0], 'load')[0].click();

test('locked with another save: View saves opens the panel, the save is loaded, and the game goes on', async () => {
  const { p, game, ux, bar, saves } = await lost();
  assert.deepEqual([ux.getState().status, ux.getState().otherSaves], ['locked', true]);
  assert.equal(text(bar, 'hr-turn-text'), ZH.locked_saves);
  const [button] = find(bar, 'open-slots');
  assert.equal(button.textContent, '查看存檔');
  button.click();
  const playing = saves.findAll((n) => n.dataset?.kind === 'playing')[0];
  assert.equal(find(playing, 'load').length, 0, 'the game being played cannot be loaded');
  const sent = p.sends;
  loadCopy(saves);
  assert.deepEqual(['save-then', 'confirm', 'cancel'].map((a) => find(saves, a)[0]?.textContent), [undefined, '載入', '取消']);
  find(saves, 'confirm')[0].click();
  await until(() => ux.getState().status === 'ready');
  assert.deepEqual([game.locked, game.state.value, p.sends], [null, 3, sent]);
  await ux.execute([step].flat());
  assert.deepEqual([ux.getState().status, game.state.value], ['ready', 6]);
});

test('locked: a new game from the panel is asked about without offering to save first', async () => {
  const { game, ux, saves } = await lost();
  ux.renderSlots(saves);
  assert.equal(find(saves, 'save-new')[0].disabled, true, 'a locked game cannot be saved');
  find(saves, 'new-game')[0].click();
  assert.deepEqual(['save-then', 'confirm', 'cancel'].map((a) => find(saves, a)[0]?.textContent), [undefined, '開新局', '取消']);
  find(saves, 'confirm')[0].click();
  await until(() => ux.getState().status === 'ready');
  assert.deepEqual([game.locked, game.state.value], [null, 0]);
  await until(() => find(saves, 'save-new')[0]?.disabled === false);
});

test('locked: the safe choice has the focus', async () => {
  const { ux, saves } = await lost();
  ux.renderSlots(saves);
  for (const open of [() => loadCopy(saves), () => find(saves, 'new-game')[0].click()]) {
    open();
    const { activeElement } = saves.ownerDocument;
    assert.equal(activeElement?.dataset.action, 'cancel');
    activeElement.click();
  }
});

test('locked with nothing saved elsewhere: no button, and the text says to start a new game', async () => {
  const { ux, bar } = await lost({ copy: false });
  assert.deepEqual([ux.getState().status, ux.getState().otherSaves], ['locked', false]);
  assert.equal(find(bar, 'open-slots').length, 0);
  assert.equal(text(bar, 'hr-turn-text'), ZH.locked_new);
});

test('the last other save is deleted while locked: the bar follows', async () => {
  const { game, bar } = await lost();
  await game.slots.remove(COPY);
  await until(() => text(bar, 'hr-turn-text') === ZH.locked_new);
  assert.equal(find(bar, 'open-slots').length, 0);
});

test('without onOpenSlots the text still names the save, with no button', async () => {
  const { bar } = await lost({ panel: false });
  assert.deepEqual([text(bar, 'hr-turn-text'), find(bar, 'open-slots').length], [ZH.locked_saves, 0]);
});

test('only saves the player can load and made on purpose count', () => {
  const rows = [{ key: 'a', current: true }, { key: 'b', conversation: 'B' }, { key: 'c', newer: true }, { key: 'd', unsettled: true }, { key: 'legacy', legacy: true }];
  const state = (list) => createTurnUx({ locale: 'en', game: { locked: 'newer_progress', on: () => () => {}, slots: { list },
    turn: { run: async () => {}, pending: () => null, retryable: () => null } } }).getState().otherSaves;
  assert.equal(state(() => rows), false);
  assert.equal(state(() => [...rows, { key: 'e' }]), true);
  assert.equal(state(() => { throw new Error('host gone'); }), false);
});

test('a game without save slots only asks for a reload', () => {
  const ux = createTurnUx({ locale: 'en', game: { locked: 'progress_unverified', on: () => () => {}, turn: { run: async () => {}, pending: () => null, retryable: () => null } } });
  const { container } = page();
  ux.renderBanner(container);
  assert.deepEqual([ux.getState().status, 'otherSaves' in ux.getState()], ['locked', false]);
  assert.equal(text(container, 'hr-turn-text'), TURN_TEXT.en.progress_unverified);
});

for (const locked of [true, false]) for (const what of ['load', 'new-game']) {
  test(`${what} on a page open for long, ${locked ? 'locked' : 'not locked yet'}: the panel asks for one more reload`, async (t) => {
    const { game, ux, saves } = await lost({ locked });
    longAfter(t);
    ux.renderSlots(saves);
    if (what === 'load') loadCopy(saves); else find(saves, 'new-game')[0].click();
    find(saves, 'confirm')[0].click();
    await until(() => text(saves, 'hr-slots-error'));
    assert.equal(text(saves, 'hr-slots-error'), ZH.failReload);
    assert.equal(Boolean(game.locked), locked);
  });
}

for (const what of ['load', 'new-game']) {
  test(`opened again and not locked yet: saving first fails, and ${what} is asked about again without it`, async () => {
    const { game, ux, saves } = await lost({ locked: false });
    ux.renderSlots(saves);
    const ask = () => { if (what === 'load') loadCopy(saves); else find(saves, 'new-game')[0].click(); };
    ask();
    find(saves, 'save-then')[0].click();
    await until(() => text(saves, 'hr-slots-error') === ZH.failSave);
    assert.equal(game.slots.list().length, 2, 'nothing is replaced');
    ask();
    assert.deepEqual(['save-then', 'confirm', 'cancel'].map((a) => find(saves, a)[0]?.textContent), [undefined, what === 'load' ? '載入' : '開新局', '取消']);
    find(saves, 'confirm')[0].click();
    await until(() => !text(saves, 'hr-slots-error') && find(saves, 'new-game')[0]?.disabled === false);
    const at = what === 'load' ? 3 : 0;
    assert.equal(game.state.value, at);
    await ux.execute([step].flat());
    assert.deepEqual([ux.getState().status, game.state.value], ['ready', at + 3]);
    ask();
    assert.equal(find(saves, 'save-then').length, 0, 'until something is saved');
    find(saves, 'cancel')[0].click();
    find(saves, 'save-new')[0].click();
    await until(() => game.slots.list().length === 3 && find(saves, 'new-game')[0]?.disabled === false);
    ask();
    assert.equal(find(saves, 'save-then').length, 1);
  });
}

test('five languages have every new sentence, and the waiting one names the button beside it', () => {
  for (const lang of LANGS) {
    for (const key of ['locked_saves', 'locked_new']) assert.ok(TURN_TEXT[lang][key], `${lang} ${key}`);
    assert.ok(SLOT_TEXT[lang].failReload, lang);
    assert.ok(TURN_TEXT[lang].needs_reconcile.includes(TURN_TEXT[lang].retry), lang);
  }
});
