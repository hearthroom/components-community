// A long game's turn journal holds the whole game state twice over (the state at the turn's
// start plus where each AI context stands). Measured on the owner's 12-seat wolf6 save
// (2026-12-19 21:24): 64,719 B of plain JSON against the 65,536 B limit, while the slot that
// holds it stored as 31 KB. The budget must count what is stored, so a turn that fits once
// compressed is never refused as a full save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame } from '../src/index.mjs';
import { definition, fixture, model } from '../conformance/fixture.mjs';

const MAX = 64 * 1024;
const CHARS = '的一是不了人我在有他這中大來上個國到說們為子和你地出道也時年得就那要下以生會自著去之過家學對可她裡後小麼心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長知民樣現分將外但身些與高意進把法此實回二理美點月明其種聲全工己話兒者向情部正名定女問力機給等幾很業最間新什打便位因重被走電四第門相次東政海口使教西再平真聽世氣信北少關并內加化由卻代軍產入先山五太水萬市眼體別處總才場師書比住員九笑性通目華報立馬命張活難神數件安表原車白應路期叫死常提感金何更反合放做系計或司利受光王果親界及今京務制解各任至清物台象記邊共風戰干接它許八特覺望直服毛林題建南度統色字請交愛讓認算論百吃義科怎元社術結六功指思非流每青管夫連遠資隊跟帶花快條院變聯言權往展該領傳近留紅治決周保達辦運武半候七必城父強步完革深區即求品士轉量空甚眾技輕程告江語英基派滿式李息寫呢識極令黃德收臉錢黨倒未持取設始版雙歷越史商千片容研像找友孩站廣改議形委早房音火際則首單據導影失拿網香似斯專石若兵弟誰校讀志飛觀爭究包組造落視濟喜離';
// Speech-like text: varied common characters, about 3 bytes each as JSON.
function speech(n, seed) {
  let out = '';
  let x = seed >>> 0;
  while (out.length < n) { x = (x * 1103515245 + 12345) >>> 0; out += CHARS[x % CHARS.length]; }
  return out;
}

// A table game whose state is close to the platform's value limit, like a 12-seat table at its cap.
function bigGame(replay) {
  const def = definition({
    initial: (seed) => ({ seed, value: 0, lines: Array.from({ length: 63 }, (_, i) => speech(330, i + 1)) }),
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
