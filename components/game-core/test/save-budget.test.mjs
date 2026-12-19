// A long game's turn journal holds the whole game state twice over (the state at the turn's
// start plus where each AI context stands). Measured on the owner's 12-seat wolf6 save
// (2026-12-19 21:24): 64,719 B of plain JSON against the 65,536 B limit, while the slot that
// holds it stored as 31 KB. The budget must count what is stored, so a turn that fits once
// compressed is never refused as a full save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, model } from '../conformance/fixture.mjs';
import { decodeSlot } from '../src/slot-codec.mjs';
import { noise } from './stored-noise.mjs';

const MAX = 64 * 1024;
const CHARS = '的一是不了人我在有他這中大來上個國到說們為子和你地出道也時年得就那要下以生會自著去之過家學對可她裡後小麼心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長知民樣現分將外但身些與高意進把法此實回二理美點月明其種聲全工己話兒者向情部正名定女問力機給等幾很業最間新什打便位因重被走電四第門相次東政海口使教西再平真聽世氣信北少關并內加化由卻代軍產入先山五太水萬市眼體別處總才場師書比住員九笑性通目華報立馬命張活難神數件安表原車白應路期叫死常提感金何更反合放做系計或司利受光王果親界及今京務制解各任至清物台象記邊共風戰干接它許八特覺望直服毛林題建南度統色字請交愛讓認算論百吃義科怎元社術結六功指思非流每青管夫連遠資隊跟帶花快條院變聯言權往展該領傳近留紅治決周保達辦運武半候七必城父強步完革深區即求品士轉量空甚眾技輕程告江語英基派滿式李息寫呢識極令黃德收臉錢黨倒未持取設始版雙歷越史商千片容研像找友孩站廣改議形委早房音火際則首單據導影失拿網香似斯專石若兵弟誰校讀志飛觀爭究包組造落視濟喜離';
// Speech-like text: words drawn from a small vocabulary, common ones more often, with
// punctuation. It compresses to about a third, like players' and AI seats' lines (the owner's
// whole slot, structure included, stored at 25.5% of its plain size).
let x = 7;
const random = () => (x = (x * 1103515245 + 12345) >>> 0) / 4294967296;
const VOCAB = Array.from({ length: 300 }, () =>
  Array.from({ length: 2 + Math.floor(random() * 3) }, () => CHARS[Math.floor(random() * CHARS.length)]).join(''));
function speech(n, seed) {
  let y = seed >>> 0;
  const r = () => (y = (y * 1664525 + 1013904223) >>> 0) / 4294967296;
  let out = '';
  while (out.length < n) {
    out += VOCAB[Math.floor(VOCAB.length * r() ** 2)];
    if (r() < 0.12) out += '，';
    if (r() < 0.04) out += '。';
  }
  return out.slice(0, n);
}

// A table game whose state is close to the platform's value limit, like a 12-seat table at its cap.
function bigGame(replay, lines = 63) {
  const def = definition({
    initial: (seed) => ({ seed, value: 0, lines: Array.from({ length: lines }, (_, i) => speech(330, i + 1)) }),
  });
  const { fallback: _f, ...resolve } = def.steps.resolve;
  return { ...def, steps: { ...def.steps, resolve: { ...resolve, ...(replay ? { replay } : {}) } } };
}

function platform() {
  const f = fixture();
  const set = f.sdk.save.set;
  // The stage refuses a value over 64 KB, measured as the stored JSON.
  f.sdk.save.set = async (key, value) => {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
    if (bytes > MAX) throw Object.assign(new Error('save value is too large'), { code: 'INVALID_ARGS' });
    return set(key, value);
  };
  f.sdk.context.run = async (_id, vars) => {
    const callId = f.admit(vars);
    f.transcript.contexts.push({ role: 'assistant', seq: f.transcript.contexts.length + 1, callId, settled: true, status: 'complete', charged: 2 });
    return { ...model(3), callId };
  };
  return f;
}

for (const [label, options, replay] of [
  ['save slots, seat steps without replay (wolf6)', { slots: true }, 'none'],
  ['save slots', { slots: true }, undefined],
  ['no save slots, seat steps without replay', {}, 'none'],
]) {
  test(`a turn whose journal passes 64 KB as plain JSON but fits compressed is played, and a reopened page goes on (${label})`, async () => {
    const f = platform();
    const def = bigGame(replay);
    const game = createGame(def, f.sdk, { seed: 'big', ...options });
    await game.save.restore();
    assert.equal(game.save.startNew('big'), true);
    assert.ok(new TextEncoder().encode(JSON.stringify(game.state)).length > 60 * 1024, 'the state is near the limit');
    let over = null;
    game.on?.('save:over-budget', (event) => { over = event; });
    const first = await game.turn.run([{ step: 'resolve' }]);
    assert.deepEqual(first.rows.map((r) => [r.status, r.error ?? null]), [['applied', null]], JSON.stringify(first.rows));
    assert.equal(over, null);
    const second = await game.turn.run([{ step: 'resolve' }]);
    assert.equal(second.rows.at(-1).status, 'applied', JSON.stringify(second.rows));
    assert.equal(game.state.value, 6);
    await game.save.checkpoint();
    for (const [key, value] of f.stored) {
      assert.ok(new TextEncoder().encode(JSON.stringify(value)).length <= MAX, `${key} fits the stage limit`);
    }

    const again = createGame(def, f.sdk, { seed: 'other', ...options });
    assert.equal(await again.save.restore(), true);
    assert.equal(again.state.value, 6);
    assert.equal(again.locked, null);
    const third = await again.turn.run([{ step: 'resolve' }]);
    assert.equal(third.rows.at(-1).status, 'applied', JSON.stringify(third.rows));
    assert.equal(again.state.value, 9);
  });
}

// In a save slot the compressed journal is kept plain (the slot is compressed as a whole), so the
// slot still sees a finished turn as settled: the player can save a copy or switch games.
test('a slot holding a journal past 64 KB plain still counts its finished turn as settled', async () => {
  const f = platform();
  const def = bigGame('none', 66);
  let game = createGame(def, f.sdk, { seed: 'big', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew('big'), true);
  // A paid plan (the wolves' night batch) writes its journal at once.
  const first = await game.turn.run([{ step: 'resolve' }, { step: 'resolve' }], { maxCharge: 9 });
  assert.equal(first.rows.at(-1).status, 'applied', JSON.stringify(first.rows));
  // The page closes with the finished turn's journal in the slot, as on the owner's save.
  f.emit('dispose');
  const slot = [...f.stored.keys()].find((key) => /^hg-s\d$/.test(key));
  assert.ok(decodeSlot(f.stored.get(slot)).body.keys['hg-pending'], 'the journal is in the slot');
  game = createGame(def, f.sdk, { seed: 'reopen', slots: true });
  assert.equal(await game.save.restore(), true);
  assert.equal(game.state.value, 6);
  assert.equal(await game.slots.saveAs('hg-s1', { label: 'copy' }), 'hg-s1');
  assert.equal((await game.turn.run([{ step: 'resolve' }])).rows.at(-1).status, 'applied');
  assert.equal(game.state.value, 9);
  await game.slots.load('hg-s1');
  assert.equal(game.state.value, 6, 'the copy plays from where it was saved');
  assert.equal((await game.turn.run([{ step: 'resolve' }])).rows.at(-1).status, 'applied');
  assert.equal(game.state.value, 9);
  await game.slots.startNew({ seed: 'next' });
  assert.equal(game.state.value, 0);
});

// In a save slot the stage limits the whole slot. A turn whose journal fits on its own (even as
// plain JSON) but not in the slot beside the game's checkpoint is refused before anything is sent.
for (const [label, options] of [['a paid plan', { maxCharge: 9 }], ['a single step', undefined]]) {
  test(`with a slot near full, ${label} that would not fit is refused before it is sent`, async () => {
    const f = platform();
    let sent = 0;
    const run = f.sdk.context.run;
    f.sdk.context.run = async (...args) => { sent += 1; return run(...args); };
    const def = definition({ initial: (seed) => ({ seed, value: 0, data: noise(30000, 21) }) });
    const game = createGame(def, f.sdk, { seed: 'full', slots: true });
    await game.save.restore();
    assert.equal(game.save.startNew('full'), true);
    await game.save.checkpoint();
    const steps = [{ step: 'resolve', input: { extra: noise(30000, 22) } }];
    const outcome = await game.turn.run(steps, options).then((r) => r.rows.at(-1)?.error ?? r.rows.at(-1)?.status, (e) => e?.code);
    assert.equal(outcome, 'save_over_budget');
    assert.equal(sent, 0, 'nothing was sent');
    for (const [key, value] of f.stored) assert.ok(new TextEncoder().encode(JSON.stringify(value)).length <= MAX, key);
  });
}
