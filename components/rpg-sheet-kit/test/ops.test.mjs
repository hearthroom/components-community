import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import { createRpgSheet, applySheetOps, buildSheetToolSchema, parseSheetOpsBlock, SHEET_OPS } from '../src/index.mjs';

function makeSampleSheet() {
  return createRpgSheet({
    stats: [
      { id: 'hp', label: '體力', value: 18, min: 0, max: 20 },
      { id: 'san', label: '理智', value: 60, min: 0, max: 99 },
    ],
    inventory: {
      items: [
        { id: 'tonic', name: '鎮靜劑', qty: 1, consumable: true, category: '消耗品' },
        { id: 'coat', name: '長大衣', qty: 1, slot: 'armor', modifiers: { def: 2 } },
      ],
    },
    relations: {
      axes: [
        { id: 'trust', label: '信任', min: 0, max: 100, display: 'band', bands: [{ min: 0, max: 49, label: '戒備' }, { min: 50, max: 100, label: '交心' }] },
        { id: 'favor', label: '好感', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
        { id: 'debt', label: '人情', min: 0, max: 100, display: 'exact' },
      ],
      characters: [
        { id: 'lin', name: '林掌櫃', values: { trust: 45, favor: 66, debt: 20 } },
      ],
    },
    quests: {
      timeline: { title: '日程', currentIndex: 0, nodes: [{ id: 'd1', label: '第一日' }, { id: 'd2', label: '第二日' }] },
      quests: [
        {
          id: 'cellar',
          title: '查明地窖',
          priority: 'main',
          steps: [{ id: 's1', label: '找鑰匙', status: 'now' }, { id: 's2', label: '開門', status: 'future' }],
          countdown: { remaining: 2, total: 4, unit: '回合', onExpire: 'fail' },
        },
      ],
    },
  });
}

test('sheet.applyOps validates every op, applies valid changes, rejects hallucinations, and fires one batched change', () => {
  const sheet = makeSampleSheet();
  let changeEvents = 0;
  sheet.onChange(() => { changeEvents += 1; });

  const res = sheet.applyOps([
    { op: 'item.add', item: { id: 'knife', name: '鐵鏽小刀', qty: 1, slot: 'weapon', modifiers: { atk: 3 } } },
    { op: 'item.equip', id: 'knife' },
    { op: 'item.consume', id: 'tonic', qty: 1 },
    { op: 'item.consume', id: 'golden-key', qty: 1 }, // hallucinated item -> reject
    { op: 'item.consume', id: 'coat', qty: 1 }, // non-consumable -> reject
    { op: 'stat.adjust', id: 'hp', delta: 99 }, // clamped to 20
    { op: 'stat.adjust', id: 'mp', delta: -5 }, // unknown stat -> reject
    { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 12 }, // 45 -> 57 (crosses band, hides exact)
    { op: 'relation.adjust', characterId: 'ghost', axisId: 'trust', delta: 5 }, // unknown character -> reject
    { op: 'relation.adjust', characterId: 'lin', axisId: 'hate', delta: 5 }, // unknown axis -> reject
    { op: 'quest.advance', questId: 'cellar' }, // aligned with B1 chat-state-sync
    { op: 'quest.tick', amount: 1, questId: 'cellar' },
    { op: 'timeline.advance', delta: 1 },
    { op: 'unknown.op' }, // invalid op -> reject
  ]);

  assert.equal(res.ok, false, 'ok is false when any op was rejected');
  assert.equal(res.applied.length, 8);
  assert.equal(res.rejected.length, 6);
  assert.equal(changeEvents, 1, 'batch applyOps triggers exactly one sheet onChange event');

  // Verify applied state
  assert.equal(sheet.inventory.isEquipped('knife'), true);
  assert.equal(sheet.inventory.get('tonic'), null);
  assert.equal(sheet.getStats().find((s) => s.id === 'hp').value, 20);
  assert.equal(sheet.relations.getExactValue('lin', 'trust'), 57);
  assert.equal(sheet.quests.getQuest('cellar').steps[0].status, 'past');
  assert.equal(sheet.quests.getQuest('cellar').steps[1].status, 'now');
  assert.equal(sheet.quests.getQuest('cellar').countdown.remaining, 1);
  assert.equal(sheet.quests.getTimeline().currentIndex, 1);

  // Verify rejected reasons
  assert.deepEqual(
    res.rejected.map((r) => r.reason),
    ['not_found', 'not_consumable', 'unknown_stat', 'unknown_character', 'unknown_axis', 'unknown_op'],
  );

  // Anti-spoiler check: band/fuzzy relation.adjust result must NOT leak exact values 45 or 57
  const relApplied = res.applied.find((a) => a.op === 'relation.adjust');
  assert.equal(relApplied.detail.crossedBand, true);
  assert.equal('previous' in relApplied.detail, false, 'band op result must not leak exact previous');
  assert.equal('current' in relApplied.detail, false, 'band op result must not leak exact current');
  assert.equal(JSON.stringify(res).includes('57'), false);
  assert.equal(JSON.stringify(res).includes('66'), false);
});

test('fuzzy relation.adjust inside one bucket never leaks hidden integer band boundary via crossedBand', () => {
  const sheet = makeSampleSheet();
  // favor is 66 (default bands 34..66 mid / 67..100 high); +1 -> 67 crosses exact band,
  // but stays inside the exact same fuzzRadius=10 bucket (estimate 55..75).
  const res = sheet.applyOps([{ op: 'relation.adjust', characterId: 'lin', axisId: 'favor', delta: 1 }]);
  assert.equal(res.ok, true);
  assert.equal(sheet.relations.getExactValue('lin', 'favor'), 67);
  assert.equal(res.applied[0].detail.crossedBand, false, 'fuzzy crossedBand must reflect public bucket midpoint only');
  assert.equal(JSON.stringify(res).includes('67'), false);
});

test('applyOps enforces stat.set and relation.set delta caps, quest.tick id, and quest.add duplicate guard', () => {
  const sheet = makeSampleSheet();
  sheet.quests.addQuest({ id: 'other', title: '支線', countdown: { remaining: 5, total: 5 } });

  const res = sheet.applyOps([
    { op: 'stat.set', id: 'san', value: 0 }, // 60 -> capped to 40 under maxStatDelta: 20
    { op: 'relation.set', characterId: 'lin', axisId: 'debt', value: 90 }, // 20 -> capped to 35 under maxRelationDelta: 15
    { op: 'quest.tick', id: 'cellar', amount: 1 }, // targets cellar via `id`, must NOT tick `other`
    { op: 'quest.tick', id: 'hallucinated', amount: 1 }, // rejected, must NOT tick `other`
    { op: 'quest.add', quest: { id: 'cellar', title: '覆寫企圖' } }, // rejected: already_exists
    { op: 'item.setQty', id: 'tonic', qty: 3 },
  ], { maxStatDelta: 20, maxRelationDelta: 15 });

  assert.equal(res.applied.length, 4);
  assert.deepEqual(res.rejected.map((r) => r.reason), ['not_found', 'already_exists']);
  assert.equal(sheet.getStats().find((s) => s.id === 'san').value, 40);
  assert.equal(sheet.relations.getExactValue('lin', 'debt'), 35);
  assert.equal(sheet.quests.getQuest('cellar').countdown.remaining, 1);
  assert.equal(sheet.quests.getQuest('other').countdown.remaining, 5, 'other quest untouched when targeting id');
  assert.equal(sheet.quests.getQuest('cellar').title, '查明地窖', 'existing quest not overwritten');
  assert.equal(sheet.inventory.get('tonic').qty, 3);
});

test('applyOps covers item.remove, item.unequip, quest.complete/fail, quest.advanceStep alias, prototype keys, NaN, and null options', () => {
  const sheet = makeSampleSheet();
  sheet.quests.setTimeline(null);

  const res = sheet.applyOps([
    { op: 'item.remove', id: 'tonic', qty: 1 },
    { op: 'item.equip', id: 'coat' },
    { op: 'item.unequip', slot: 'armor' },
    { op: 'quest.add', quest: { id: 'side1', title: '買傘', priority: 'side' } },
    { op: 'quest.advanceStep', questId: 'cellar' }, // alias -> quest.advance
    { op: 'quest.complete', questId: 'side1' },
    { op: 'quest.fail', questId: 'cellar' },
    { op: 'timeline.advance', delta: 1 }, // rejected: no_timeline
    { op: '__proto__' },
    { op: 'stat.adjust', id: 'constructor', delta: 5 },
    { op: 'stat.adjust', id: 'hp', delta: Number.NaN },
    { op: 'stat.set', id: 'hp', value: Number.POSITIVE_INFINITY },
    { op: 'relation.adjust', characterId: '__proto__', axisId: 'trust', delta: 5 },
    { op: 'item.remove', id: 'coat', qty: Number.NaN },
    { op: 'quest.tick', amount: Number.POSITIVE_INFINITY },
  ], null);

  assert.equal(res.applied.length, 7);
  assert.equal(res.rejected.length, 8);
  assert.equal(sheet.inventory.get('tonic'), null);
  assert.equal(sheet.inventory.isEquipped('coat'), false);
  assert.equal(sheet.quests.getQuest('side1').status, 'completed');
  assert.equal(sheet.quests.getQuest('cellar').status, 'failed');

  const restricted = sheet.applyOps([{ op: 'stat.set', id: 'hp', value: 10 }], { allowedOps: ['item.add'] });
  assert.equal(restricted.ok, false);
  assert.equal(restricted.rejected[0].reason, 'op_not_allowed');
});

test('applySheetOps enforces maxOps and handles malformed inputs without throwing', () => {
  const sheet = makeSampleSheet();
  const nonArr = applySheetOps(sheet, 'bad');
  assert.equal(nonArr.ok, false);
  assert.equal(nonArr.rejected[0].reason, 'invalid_ops');

  const capped = sheet.applyOps([
    { op: 'stat.adjust', id: 'san', delta: -50 },
    { op: 'relation.adjust', characterId: 'lin', axisId: 'debt', delta: 40 },
    { op: 'stat.adjust', id: 'hp', delta: -1 },
  ], { maxOps: 2, maxStatDelta: 15, maxRelationDelta: 20 });

  assert.equal(capped.applied.length, 2);
  assert.equal(capped.rejected.length, 1);
  assert.equal(capped.rejected[0].reason, 'too_many_ops');
  assert.equal(sheet.getStats().find((s) => s.id === 'san').value, 45, 'delta -50 clamped to -15');
  assert.equal(sheet.relations.getExactValue('lin', 'debt'), 40, 'delta +40 clamped to +20');
  assert.equal(sheet.getStats().find((s) => s.id === 'hp').value, 18, '3rd op skipped due to maxOps: 2');
});

test('buildSheetToolSchema produces a valid Hearthroom card tool schema, blocks reserved names, and truncates long descriptions', () => {
  const sheet = makeSampleSheet();
  const tool = buildSheetToolSchema(sheet);

  assert.equal(tool.name, 'update_rpg_sheet');
  assert.match(tool.name, /^[A-Za-z][A-Za-z0-9_]{0,63}$/);
  assert.ok(Buffer.byteLength(tool.description, 'utf8') <= 2048);
  assert.ok(Buffer.byteLength(JSON.stringify(tool.schema), 'utf8') <= 32768);
  assert.ok(SHEET_OPS.includes('item.add'));
  assert.ok(SHEET_OPS.includes('item.setQty'));
  assert.ok(SHEET_OPS.includes('relation.set'));
  assert.ok(SHEET_OPS.includes('quest.advance'));

  // Never leaks band/fuzzy exact scores (45, 66) in schema or description
  const serialized = JSON.stringify(tool);
  assert.equal(serialized.includes('45'), false);
  assert.equal(serialized.includes('66'), false);

  // Validates real AI payload via Ajv
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(tool.schema);
  assert.equal(validate({
    ops: [
      { op: 'item.add', item: { id: 'blade', name: '短刃', qty: 1, slot: 'weapon', modifiers: { atk: 2 } } },
      { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 5 },
      { op: 'quest.advance', questId: 'cellar' },
    ],
    summary: '撿到短刃並推進地窖線索。',
  }), true, JSON.stringify(validate.errors));

  assert.equal(validate({ ops: [{ op: 'bad.op' }] }), false);
  assert.equal(validate({ ops: [], extraField: 1 }), false);
  assert.throws(() => buildSheetToolSchema(sheet, { name: '123-bad-name' }), TypeError);
  for (const reserved of ['submit_reply', 'write_draft', 'finish_preparation', 'record_format_notes']) {
    assert.throws(() => buildSheetToolSchema(sheet, { name: reserved }), TypeError);
  }
  const longTool = buildSheetToolSchema(sheet, { description: '說明文字'.repeat(600) });
  assert.ok(Buffer.byteLength(longTool.description, 'utf8') <= 2048);
});

test('parseSheetOpsBlock handles multi-line, single-line, CRLF, multi-block stripping, and malformed JSON', () => {
  const prose = [
    '林掌櫃壓低聲音，把一把鐵鑰匙塞進你手心。',
    '```rpg-ops',
    '{"ops":[{"op":"item.add","item":{"id":"iron-key","name":"鐵鑰匙","qty":1}},{"op":"relation.adjust","characterId":"lin","axisId":"trust","delta":6}]}',
    '```',
  ].join('\n');

  const parsed = parseSheetOpsBlock(prose);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.ops.length, 2);
  assert.equal(parsed.cleanText, '林掌櫃壓低聲音，把一把鐵鑰匙塞進你手心。');

  // Single-line inline fence
  const inline = parseSheetOpsBlock('前文 ```rpg-ops {"ops":[{"op":"stat.adjust","id":"hp","delta":-2}]} ``` 後文');
  assert.equal(inline.ok, true);
  assert.equal(inline.ops.length, 1);
  assert.equal(inline.cleanText, '前文  後文');

  // CRLF and multiple blocks stripped cleanly
  const multi = parseSheetOpsBlock('一段話\r\n```rpg-ops\r\n{"ops":[]}\r\n```\r\n中段\r\n```rpg-ops\r\n{"ops":[{"op":"timeline.advance","delta":1}]}\r\n```');
  assert.equal(multi.ok, true);
  assert.equal(multi.ops.length, 1);
  assert.equal(multi.cleanText.includes('rpg-ops'), false);

  assert.equal(parseSheetOpsBlock('普通回覆沒有狀態塊。').reason, 'no_block');
  assert.equal(parseSheetOpsBlock('```rpg-ops\n{broken\n```').reason, 'invalid_json');
  assert.equal(parseSheetOpsBlock('```rpg-ops\n{"summary":"only"}\n```').reason, 'missing_ops_array');
});
