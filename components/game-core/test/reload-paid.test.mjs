import assert from 'node:assert/strict';
import test from 'node:test';
import { definition } from '../conformance/fixture.mjs';
import { browser, offline, die, platform, rows, step, until } from './support/tabs.mjs';

const actions = {
  call: (game) => game.ai.call('resolve', { n: 4 }),
  narrate: (game) => game.ai.narrate('turn', { n: 4 }),
};
for (const slots of [false, true]) {
  for (const [kind, ask] of Object.entries(actions)) {
    test(`${kind} after page death retrieves the settled answer without another submission (slots=${slots})`, async () => {
      const p = platform();
      const [a, game] = await p.begin(undefined, { slots });
      a.hang = true;
      // The test platform clones request options. Streaming callbacks belong to the original page.
      const { run } = a.sdk.context;
      a.sdk.context.run = (id, vars, { onDelta, ...opts }) => run(id, vars, opts);
      void ask(game).catch(() => {});
      await until(() => p.ops.size === 2);
      die(a);
      a.close();
      p.last.settle(7, { content: 'seven', text: 'seven' });
      const b = await p.play(p.open(), undefined, { slots });
      const result = await ask(b);
      assert.equal(p.ops.size, 2, 'one setup turn and one paid step');
      assert.equal(p.sends, 2, 'read the settled answer');
      assert.equal(result.charged, 2);
      if (kind === 'call') assert.equal(b.state.value, 10);
      else assert.equal(result.text, 'seven');
    });
  }
  test(`compact turn without browser storage survives loss of all writes from dispatch (slots=${slots})`, async () => {
    const p = platform();
    const [a, game] = await p.begin(undefined, { slots });
    const { run } = a.sdk.context;
    a.travel = 60;
    a.hang = true;
    a.sdk.context.run = (...args) => { die(a); return run(...args); };
    void game.turn.run(step).catch(() => {});
    await until(() => p.ops.size === 2);
    a.close();
    p.last.settle(7);
    const b = await p.play(p.open(), undefined, { slots });
    assert.equal(b.turn.pending()?.state, 'in-flight');
    assert.deepEqual(rows(await b.turn.resume({ manual: true })), [['applied', null, 2]]);
    assert.equal(b.state.value, 10);
    assert.equal(p.ops.size, 2);
  });
}

for (const [kind, ask] of Object.entries(actions)) {
  test(`${kind} awaiting settlement: a checkpoint cannot turn a retry into a fresh debit`, async () => {
    const p = platform();
    const [a, game] = await p.begin();
    a.hang = true;
    void ask(game).catch(() => {});
    await until(() => p.ops.size === 2);
    const op = p.last;
    if (kind === 'narrate') assert.ok((await game.save.checkpoint()).ok);
    die(a);
    a.close();
    const b = await p.play(p.open());
    assert.equal((await ask(b)).settled, false);
    assert.equal(p.sends, 2);
    op.settle(6);
    assert.equal((await ask(b)).settled, true);
    assert.equal(p.sends, 2);
    await b.save.checkpoint();
    await ask(await p.play(p.open()));
    assert.equal(p.ops.size, 3, 'a new, confirmed step remains payable');
  });

  test(`${kind} resends the original request on a missing admission, including its execution`, async () => {
    const p = platform();
    const [a, game] = await p.begin();
    let sent;
    const { run } = a.sdk.context;
    a.sdk.context.run = (...args) => { sent = args; return new Promise(() => {}); };
    void ask(game).catch(() => {});
    await until(() => sent);
    die(a);
    a.close();
    const b = await p.play(p.open());
    await ask(b);
    assert.deepEqual(p.last.vars, sent[1]);
    assert.equal(p.last.opts.idempotencyKey, sent[2].idempotencyKey);
    await run(...sent);
    assert.equal(p.ops.size, 2);
  });

  test(`${kind} fails before sending when the journal cannot be written`, async () => {
    const p = platform();
    const [a, game] = await p.begin();
    a.fail = offline;
    await assert.rejects(ask(game));
    assert.equal(p.sends, 1);
  });
}

test('private inputs, another answer after the paid call and a fresh replay baseline', async () => {
  const p = platform();
  const def = definition();
  def.steps.resolve.replay = 'none';
  const [a, game] = await p.begin(def);
  await actions.call(game);
  die(a);
  a.close();
  await a.sdk.context.run('turn', { other: true }, { idempotencyKey: 'another' });
  const b = await p.play(p.open(), def);
  assert.equal((await actions.call(b)).status, 'applied');
  assert.equal(p.ops.size, 3);
  assert.equal(b.state.value, 6);
});

test('coalesced unbatched turn recovered from the browser without slots', async () => {
  const p = platform();
  const options = { slots: false, storage: browser() };
  const [a, game] = await p.begin(undefined, options);
  const { call } = await p.running(a, game);
  die(a);
  a.close();
  call.settle(7);
  const b = await p.play(p.open(), undefined, options);
  assert.equal(b.turn.pending()?.state, 'in-flight');
  assert.deepEqual(rows(await b.turn.resume({ manual: true })), [['applied', null, 2]]);
  assert.equal(b.state.value, 10);
  assert.equal(p.ops.size, 2);
  assert.equal(b.turn.pending(), null);
  assert.deepEqual(rows(await b.turn.run(step)), [['applied', null, 2]]);
});

for (const [kind, ask] of Object.entries(actions)) {
  test(`first ${kind} of a new game when the card has made no checkpoint yet`, async () => {
    const p = platform();
    const a = p.open();
    const game = await p.play(a);
    assert.ok(game.save.startNew('random-seed'));
    a.hang = true;
    void ask(game).catch(() => {});
    await until(() => p.ops.size === 1);
    die(a);
    a.close();
    p.last.settle(4);
    const next = await p.play(p.open());
    assert.equal(next.state.seed, 'random-seed');
    await ask(next);
    assert.equal(p.ops.size, 1);
  });
}
test('a checkpoint of a reloaded game does not forget that narration was delivered', async () => {
  const p = platform();
  const [a, game] = await p.begin();
  await actions.narrate(game);
  await game.save.checkpoint();
  a.close();
  const b = await p.play(p.open());
  await b.save.checkpoint();
  await actions.narrate(await p.play(p.open()));
  assert.equal(p.ops.size, 3);
});

for (const [kind, ask] of Object.entries(actions)) test(`replay two ${kind} steps before one checkpoint`, async () => {
  const p = platform();
  const [a, game] = await p.begin();
  await ask(game);
  a.hang = true;
  void ask(game).catch(() => {});
  await until(() => p.ops.size === 3);
  die(a);
  a.close();
  p.last.settle(7, { content: 'last' });
  const b = await p.play(p.open());
  await ask(b);
  const result = await ask(b);
  if (kind === 'call') assert.equal(b.state.value, 13);
  else assert.equal(result.text, 'last');
  assert.equal(p.sends, 3);
});

for (const slots of [false, true]) for (const kind of ['turn', 'call', 'narrate']) {
  test(`${kind} while saving before send: another tab got there first (slots=${slots})`, async () => {
    const p = platform();
    const [a, game] = await p.begin(undefined, { slots });
    const b = await p.play(p.open(), undefined, { slots });
    const ask = actions[kind] ?? (g => g.turn.run(step));
    const { set } = a.sdk.save;
    const paused = Promise.withResolvers();
    const release = Promise.withResolvers();
    a.sdk.save.set = async (...args) => { paused.resolve(); await release.promise; await set(...args); };
    const first = ask(game).catch(error => error);
    await paused.promise;
    await ask(b);
    release.resolve();
    await first;
    assert.equal(p.ops.size, 2);
    if (kind !== 'turn') {
      const c = await p.play(p.open(), undefined, { slots });
      assert.equal((await ask(c)).settled, true);
      assert.equal(p.ops.size, 2);
    }
  });
}

test('while the stage rejects a delayed write the other page paid for this turn', async () => {
  const p = platform();
  const [a, game] = await p.begin();
  const b = await p.play(p.open());
  const paused = Promise.withResolvers();
  const release = Promise.withResolvers();
  a.sdk.save.set = async () => { paused.resolve(); await release.promise; throw offline(); };
  const first = game.turn.run(step);
  await paused.promise;
  await b.turn.run(step);
  release.resolve();
  await first;
  assert.equal(p.ops.size, 2);
});

for (const [kind, ask] of Object.entries(actions)) {
  test(`${kind} after an unsaved player move restores that move and the answer`, async () => {
    const p = platform();
    const [a, game] = await p.begin();
    game.dispatch('move', { by: 2 });
    a.hang = true;
    void ask(game).catch(() => {});
    await until(() => p.ops.size === 2);
    die(a);
    a.close();
    p.last.settle(7);
    const b = await p.play(p.open());
    assert.equal(b.state.value, 5);
    await ask(b);
    assert.equal(p.ops.size, 2);
  });
  test(`${kind} can be taken back on an in-page restore`, async () => {
    const p = platform();
    const [, game] = await p.begin();
    await ask(game);
    assert.ok(await game.save.restore());
    await ask(game);
    assert.equal(p.ops.size, 2);
  });
}

test('without slots or browser storage a failed pre-send journal never reaches the model', async () => {
  const p = platform();
  const [a, game] = await p.begin(undefined, { slots: false });
  a.fail = offline;
  await assert.rejects(game.turn.run(step), { sent: false, charged: 0 });
  assert.equal(p.sends, 1, 'only the setup turn');
});
