// What a player can count on after "back" in a card that uses an engine and nothing else. The four
// engines run the same cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle } from './fake-stage.mjs';

/**
 * @param {string} name
 * @param {(o?: object) => { page: object, game: object, adapter: object, live: () => boolean, mounts: () => number, silent: () => boolean, failNext: () => void }} setup
 */
export function returnEntryCases(name, setup) {
  const start = async (o) => { const t = setup(o); t.page.sdk.stage.open('full'); await t.adapter.mount(t.page.root, t.game); return t; };
  const press = async (t) => { t.page.button().click(); await settle(); };

  test(`${name}: after back there is a way into the game, and it works again and again`, async () => {
    const t = await start();
    assert.equal(t.page.entries().length, 0);
    for (let round = 1; round <= 3; round++) {
      t.page.back(); await settle();
      assert.equal(t.live(), false);
      assert.equal(t.page.entries().length, 1);
      assert.equal(t.page.button().textContent, 'Back to game');
      assert.equal(t.page.chat.childNodes.indexOf(t.page.entries()[0]) + 1, t.page.chat.childNodes.indexOf(t.page.composer), 'right above the composer');
      await press(t);
      assert.equal(t.page.entries().length, 0);
      assert.equal(t.page.sdk.stage.visible(), true);
      assert.equal(t.page.sdk.stage.opened.at(-1), 'full');
      assert.equal(t.live(), true);
      assert.equal(t.mounts(), round + 1);
    }
  });

  test(`${name}: what the player muted stays muted after coming back`, async () => {
    const t = await start();
    t.adapter.setMuted(true);
    assert.equal(t.silent(), true);
    for (let round = 1; round <= 2; round++) {
      t.page.back(); await settle();
      await press(t);
      assert.equal(t.adapter.muted, true);
      assert.equal(t.silent(), true);
    }
    t.adapter.setMuted(false);
    t.page.back(); await settle();
    await press(t);
    assert.equal(t.silent(), false);
  });

  test(`${name}: muted before the first mount starts muted`, async () => {
    const t = setup();
    t.adapter.setMuted(true);
    t.page.sdk.stage.open('full'); await t.adapter.mount(t.page.root, t.game);
    assert.equal(t.silent(), true);
  });

  test(`${name}: coming back adds no more listeners to the platform`, async () => {
    const t = await start(), before = t.page.listeners();
    for (let round = 1; round <= 3; round++) { t.page.back(); await settle(); await press(t); }
    assert.equal(t.page.listeners(), before);
    t.page.sdk.stage.close(); t.page.sdk.emit('dispose');
    assert.equal(t.live(), false);
  });

  test(`${name}: a card that plays under the page header comes back under it`, async () => {
    const t = setup();
    t.page.sdk.stage.open('content'); await t.adapter.mount(t.page.root, t.game);
    t.page.back(); await settle();
    await press(t);
    assert.equal(t.page.sdk.stage.opened.at(-1), 'content');
    assert.equal(t.live(), true);
  });

  test(`${name}: with a game-barrier in the card, the barrier's entry stays the only one`, async () => {
    const t = setup(); t.page.barrier();
    t.page.sdk.stage.open('full'); await t.adapter.mount(t.page.root, t.game);
    t.page.back(); await settle();
    assert.equal(t.live(), false);
    assert.equal(t.page.entries().length, 0);
  });

  test(`${name}: turning to another chat leaves no entry, with the stage open or already closed`, async () => {
    const open = await start();
    open.page.switchChat(); await settle();
    assert.equal(open.page.entries().length, 0);
    const closed = await start();
    closed.page.back(); await settle();
    closed.page.switchChat(); await settle();
    assert.equal(closed.page.entries().length, 0);
  });

  test(`${name}: a card that puts the engine away or mounts it itself gets no entry over its own`, async () => {
    const first = setup(); // its listener was there before the engine's
    first.page.sdk.on('stage:close', () => first.adapter.unmount());
    first.page.sdk.stage.open('full'); await first.adapter.mount(first.page.root, first.game);
    first.page.back(); await settle();
    assert.equal(first.page.entries().length, 0);
    const later = await start();
    later.page.sdk.on('stage:close', () => later.adapter.unmount());
    later.page.back(); await settle();
    assert.equal(later.page.entries().length, 0);
    const own = await start();
    own.page.back(); await settle();
    own.page.sdk.stage.open('full'); await own.adapter.mount(own.page.root, own.game);
    assert.equal(own.page.entries().length, 0);
    assert.equal(own.live(), true);
  });

  test(`${name}: returnEntry false, a stage without the game, and dispose leave no entry`, async () => {
    const off = await start({ returnEntry: false });
    off.page.back(); await settle();
    assert.equal(off.live(), false);
    assert.equal(off.page.entries().length, 0);
    const gone = await start();
    gone.page.root.remove();
    gone.page.back(); await settle();
    assert.equal(gone.page.entries().length, 0);
    const late = await start(); // cleared by a listener that runs after the engine's
    late.page.sdk.on('stage:close', () => late.page.root.remove());
    late.page.back(); await settle();
    assert.equal(late.page.entries().length, 0);
    const over = await start();
    over.page.back(); await settle();
    over.page.sdk.emit('dispose');
    assert.equal(over.page.entries().length, 0);
  });

  test(`${name}: when the game does not come back, the player is told and can press again`, async () => {
    const t = await start();
    t.page.back(); await settle();
    t.failNext();
    await press(t);
    assert.equal(t.page.sdk.stage.visible(), false);
    assert.equal(t.page.entries().length, 1);
    assert.match(t.page.entries()[0].textContent, /Couldn't get back to the game/);
    await press(t);
    assert.equal(t.page.entries().length, 0);
    assert.equal(t.live(), true);
  });

  test(`${name}: back while the game is still coming back leaves one entry, and it works`, async () => {
    const t = await start();
    t.page.back(); await settle();
    t.page.button().click();
    t.page.back(); await settle();
    assert.equal(t.page.entries().length, 1);
    assert.equal(t.live(), false);
    await press(t);
    assert.equal(t.page.entries().length, 0);
    assert.equal(t.live(), true);
  });

  test(`${name}: a return the player walked away from does not report its failure afterwards`, async () => {
    const t = await start();
    t.page.back(); await settle();
    t.failNext();
    t.page.button().click();
    t.page.back(); await settle();
    assert.equal(t.page.entries().length, 1);
    assert.equal(t.page.entries()[0].textContent, 'Back to game');
  });

  test(`${name}: back before the first screen is ready still leaves a way in`, async () => {
    const t = setup();
    t.page.sdk.stage.open('full');
    const mounting = Promise.resolve(t.adapter.mount(t.page.root, t.game)).catch(() => {});
    t.page.back(); await settle();
    await mounting;
    assert.equal(t.live(), false);
    assert.equal(t.page.entries().length, 1);
    await press(t);
    assert.equal(t.live(), true);
  });

  test(`${name}: switching chat discards a failed return, including a failure still in flight`, async () => {
    for (const waited of [true, false]) {
      const t = await start();
      t.page.back(); await settle();
      t.failNext();
      t.page.button().click();
      if (waited) await settle();
      t.page.switchChat(); await settle();
      assert.equal(t.page.entries().length, 0);
      assert.equal(t.live(), false);
    }
  });

  test(`${name}: closing the old mount cannot tear down a replacement opened by an earlier listener`, async () => {
    for (const returnEntry of [true, false]) {
      const t = setup({ returnEntry });
      let pending;
      t.page.sdk.on('stage:close', () => {
        t.adapter.unmount();
        t.page.sdk.stage.open('full');
        pending = t.adapter.mount(t.page.root, t.game);
      });
      t.page.sdk.stage.open('full');
      await t.adapter.mount(t.page.root, t.game);
      t.page.back(); await pending; await settle();
      assert.equal(t.live(), true);
      assert.equal(t.page.entries().length, 0);
      t.page.sdk.emit('dispose'); await settle();
      assert.equal(t.live(), false);
    }
  });
}
