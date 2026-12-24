import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONTEXT_KIT_VERSION,
  PRESET_SCHEMA_VERSION,
  TEMPLATE_IDS,
  TEMPLATES,
  VALID_VOICES,
  VOICE_SLOT_MACRO,
  WRITING_STYLE_SLOT_MACRO,
  WARNING_CODES,
  createContext,
  createContexts,
  lintContext,
  assertContextSafe,
  getTemplateSpec,
  listTemplates,
} from '../src/index.mjs';
import { assertContextConfig } from '../../multi-context-table/src/index.mjs';

const PRIVATE_VOICE_LEAK_MARKERS = [
  '[台詞文風]',
  '[台词文风]',
  '[Dialogue voice]',
  '[セリフ文体]',
  '[대사 문체]',
  '一定要萌',
  '夠 ACG',
  '够 ACG',
];

test('exports five distinct standard templates matching platform defaults', () => {
  assert.equal(CONTEXT_KIT_VERSION, '1.0.3');
  assert.equal(PRESET_SCHEMA_VERSION, 'hearthroom.st-preset.v1');
  assert.deepEqual([...TEMPLATE_IDS], ['seat-speaker', 'npc-chat', 'judge', 'narrator', 'compute']);
  assert.deepEqual([...VALID_VOICES], ['dialogue', 'narrative', 'none']);
  assert.equal(VOICE_SLOT_MACRO, '{{voiceSlot}}');
  assert.equal(WRITING_STYLE_SLOT_MACRO, '{{writingStyleSlot}}');
  assert.equal(listTemplates().length, 5);

  assert.equal(TEMPLATES['seat-speaker'].voice, 'dialogue');
  assert.equal(TEMPLATES['seat-speaker'].history, 'none');
  assert.equal(TEMPLATES['seat-speaker'].thinking, 'off');
  assert.equal(TEMPLATES['seat-speaker'].stream, false);
  assert.equal(TEMPLATES['seat-speaker'].playerPersona, 'omit');

  assert.equal(TEMPLATES['npc-chat'].voice, 'dialogue');
  assert.equal(TEMPLATES['npc-chat'].history, 'append');
  assert.equal(TEMPLATES['npc-chat'].thinking, 'off');
  assert.equal(TEMPLATES['npc-chat'].stream, true);
  assert.equal(TEMPLATES['npc-chat'].playerPersona, 'include');
  assert.ok(TEMPLATES['npc-chat'].contextBudget >= 8000);

  assert.equal(TEMPLATES.judge.voice, 'dialogue');
  assert.equal(TEMPLATES.judge.history, 'none');
  assert.equal(TEMPLATES.judge.thinking, 'off');
  assert.equal(TEMPLATES.judge.stream, false);
  assert.equal(TEMPLATES.judge.playerPersona, 'omit');

  assert.equal(TEMPLATES.narrator.voice, 'narrative');
  assert.equal(TEMPLATES.narrator.history, 'none');
  assert.equal(TEMPLATES.narrator.stream, true);
  assert.equal(TEMPLATES.narrator.playerPersona, 'include');

  assert.equal(TEMPLATES.compute.voice, 'none');
  assert.equal(TEMPLATES.compute.history, 'none');
  assert.equal(TEMPLATES.compute.thinking, 'off');
  assert.equal(TEMPLATES.compute.stream, false);
  assert.equal(TEMPLATES.compute.playerPersona, 'omit');

  assert.throws(() => getTemplateSpec('unknown-tpl'), /template/i);
});

test('all five templates generate valid declaration + 3-part cache-friendly preset with zero warnings and zero private voice text', () => {
  const cases = [
    {
      template: 'seat-speaker',
      id: 'seat_2',
      name: '2 號席',
      rules: '6 人狼人殺白天發言，依局面找出狼人並表態懷疑目標。',
      persona: '毒舌、愛反嗆、心虛時會先咬別人',
      tools: ['day_speak'],
    },
    {
      template: 'npc-chat',
      id: 'tavern_keeper',
      name: '酒館老闆娘',
      persona: '嘴硬心軟的深夜酒館老闆娘，愛吐槽常客但總會多倒半杯熱茶',
    },
    {
      template: 'judge',
      id: 'soup_host',
      name: '海龜湯主持人',
      rules: '隱藏真相：客人是失明後剛復明的人，遇停電誤以為再度失明。只判是非並給簡短點評。',
      persona: '冷面毒舌的推理主持',
      tools: ['judge_soup'],
    },
    {
      template: 'narrator',
      id: 'arena_caster',
      name: '競技場旁白',
      rules: '依輸入的戰鬥事件播報 2 到 3 句臨場畫面，不代寫玩家決定。',
      persona: '暗黑奇幻地下角鬥場，緊湊壓迫感',
    },
    {
      template: 'compute',
      id: 'turn_settle',
      name: '回合結算器',
      rules: '依輸入的血量、護甲與傷害公式計算結算數值。',
      tools: ['apply_settlement'],
    },
  ];

  for (const cfg of cases) {
    const res = createContext(cfg);
    assert.equal(res.id, cfg.id);
    assert.equal(res.template, cfg.template);
    assert.deepEqual(res.warnings, [], `${cfg.template} should have zero warnings: ${JSON.stringify(res.warnings)}`);
    assert.doesNotThrow(() => assertContextSafe(res, { failOnWarn: true }));

    // Declaration checks matching server cardcontext.Context
    const d = res.declaration;
    assert.equal(d.id, cfg.id);
    assert.equal(d.name, cfg.name);
    assert.equal(d.preset, `contexts/${cfg.id}.preset.json`);
    assert.equal(d.assembly, 'platform');
    assert.equal(d.playerLore, 'deny');
    assert.equal(d.voice, TEMPLATES[cfg.template].voice);
    assert.ok(d.contextBudget >= d.maxOutputTokens);
    assert.equal(d.input.schema.type, 'object');
    assert.ok(d.input.maxBytes >= 1 && d.input.maxBytes <= 65536);

    // Preset checks matching hearthroom.st-preset.v1 minimal 3-part layout
    const p = res.preset;
    assert.equal(p.schemaVersion, PRESET_SCHEMA_VERSION);
    assert.equal(p.st.prompts.length, 3);
    assert.deepEqual(
      p.st.prompts.map((x) => x.identifier),
      ['main', 'chatHistory', 'input'],
    );
    assert.equal(p.st.prompts[0].role, 'system');
    assert.equal(p.st.prompts[1].marker, true);
    assert.equal(p.st.prompts[2].role, 'user');
    assert.equal(p.st.prompts[2].content, '{{lastUserMessage}}');
    assert.deepEqual(p.st.prompt_order[0].order, [
      { identifier: 'main', enabled: true },
      { identifier: 'chatHistory', enabled: true },
      { identifier: 'input', enabled: true },
    ]);

    // Must never embed {{writingStyleSlot}} or platform private voice copy
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes('{{writingStyleSlot}}'), false, 'must not contain {{writingStyleSlot}}');
    assert.equal(serialized.includes('{{voiceSlot}}'), false, 'default skeleton omits {{voiceSlot}}');
    for (const marker of PRIVATE_VOICE_LEAK_MARKERS) {
      assert.equal(serialized.includes(marker), false, `must not contain platform private copy: ${marker}`);
    }

    // Emitted files round-trip cleanly as formatted JSON
    const declPath = `contexts/${cfg.id}.json`;
    const presetPath = `contexts/${cfg.id}.preset.json`;
    assert.deepEqual(JSON.parse(res.files[declPath]), d);
    assert.deepEqual(JSON.parse(res.files[presetPath]), p);
  }
});

test('supports opt-in {{voiceSlot}} placement without warnings for dialogue/narrative, warns on voice:none', () => {
  const withSlot = createContext({
    template: 'seat-speaker',
    id: 'seat_slot',
    name: '3 號席',
    rules: '依回合表態並指出破綻。',
    persona: '急躁但直覺準',
    voiceSlot: 'after-persona',
  });
  const mainContent = withSlot.preset.st.prompts[0].content;
  assert.ok(mainContent.includes('{{voiceSlot}}'));
  assert.ok(mainContent.indexOf('急躁但直覺準') < mainContent.indexOf('{{voiceSlot}}'));
  assert.ok(mainContent.indexOf('{{voiceSlot}}') < mainContent.indexOf('【輸出約束】'));
  assert.deepEqual(withSlot.warnings, []);

  const noneWithSlot = createContext({
    template: 'compute',
    id: 'calc_slot',
    name: '計算器',
    rules: '回傳數值結算。',
    voiceSlot: true,
  });
  assert.ok(noneWithSlot.warnings.some((w) => w.code === WARNING_CODES.VOICE_SLOT_WITH_NONE));
});

test('static guard 1: warns when maxOutputTokens <= 300 and thinking !== off', () => {
  const res = createContext({
    template: 'seat-speaker',
    id: 'seat_think',
    name: '思考過長席',
    rules: '簡短嘴砲發言。',
    maxOutputTokens: 200,
    thinking: 'default',
  });
  const w = res.warnings.find((x) => x.code === WARNING_CODES.THINKING_BUDGET_RISK);
  assert.ok(w, 'expected thinking-budget-risk warning');
  assert.equal(w.severity, 'warn');
  assert.throws(() => assertContextSafe(res, { failOnWarn: true }), /thinking-budget-risk/);
  // Without failOnWarn, warn-only does not throw
  assert.doesNotThrow(() => assertContextSafe(res));

  // Raising maxOutputTokens > 300 clears the warning
  const okRes = createContext({
    template: 'seat-speaker',
    id: 'seat_big',
    name: '長額度席',
    rules: '簡短嘴砲發言。',
    maxOutputTokens: 400,
    thinking: 'default',
  });
  assert.equal(okRes.warnings.some((x) => x.code === WARNING_CODES.THINKING_BUDGET_RISK), false);
});

test('static guard 2: warns on hardcoded English seat/player address codes like Seat 1 or Player A', () => {
  const res = createContext({
    template: 'seat-speaker',
    id: 'wolf_bad',
    name: '狼人席',
    rules: 'Debate the table, calling seats Seat 1 to Seat 6 and accusing suspicious players.',
    locale: 'en',
  });
  const w = res.warnings.find((x) => x.code === WARNING_CODES.HARDCODED_SEAT_ADDRESS);
  assert.ok(w, 'expected hardcoded-seat-address warning');
  assert.equal(w.severity, 'warn');

  const resPlayer = createContext({
    template: 'judge',
    id: 'judge_bad',
    name: '裁判',
    rules: 'Evaluate Player 1 and Player A against the rubric.',
  });
  assert.ok(resPlayer.warnings.some((x) => x.code === WARNING_CODES.HARDCODED_SEAT_ADDRESS));

  // Natural phrasing in English (including "Seats take turns" and "Seat a player") has zero warnings
  const cleanEn = createContext({
    template: 'seat-speaker',
    id: 'wolf_good',
    name: 'Wolf Seat',
    rules: 'Seats take turns debating. Seat a player in the chair and accuse suspicious players using natural names in the active language.',
    locale: 'en',
    tools: ['day_speak'],
  });
  assert.deepEqual(cleanEn.warnings, []);

  // Multi-digit and lowercase hardcoded labels are caught
  for (const badRule of ['Call Seat 10 to vote.', 'Accuse seat 1 now.', 'Evaluate Player 10.', 'Target player 2.']) {
    const r = createContext({ template: 'seat-speaker', id: 'wolf_num', name: 'Seat', rules: badRule, locale: 'en' });
    assert.ok(r.warnings.some((x) => x.code === WARNING_CODES.HARDCODED_SEAT_ADDRESS), `expected warning for: ${badRule}`);
  }
});

test('static guard 3: warns when {{writingStyleSlot}} is placed in rules or custom preset', () => {
  const fromRules = createContext({
    template: 'narrator',
    id: 'nar_bad',
    name: '誤用槽位旁白',
    rules: '請照 {{writingStyleSlot}} 風格描寫場景。',
  });
  assert.ok(fromRules.warnings.some((x) => x.code === WARNING_CODES.WRITING_STYLE_SLOT_CONFLICT));

  const customPreset = {
    schemaVersion: PRESET_SCHEMA_VERSION,
    st: {
      prompts: [
        { identifier: 'main', role: 'system', content: 'Custom system {{writingStyleSlot}}' },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'input', role: 'user', content: '{{lastUserMessage}}' },
      ],
      prompt_order: [{ character_id: 0, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }, { identifier: 'input', enabled: true }] }],
    },
  };
  const warnings = lintContext({
    declaration: { id: 'custom_1', name: '自訂', voice: 'dialogue', history: 'none', thinking: 'off', maxOutputTokens: 240, contextBudget: 8000 },
    preset: customPreset,
  });
  assert.ok(warnings.some((x) => x.code === WARNING_CODES.WRITING_STYLE_SLOT_CONFLICT));
});

test('additional static guards catch low append budget, unknown macros, cooling phrases, and dynamic interpolation', () => {
  const lowBudget = createContext({
    template: 'npc-chat',
    id: 'npc_small',
    name: '小預算 NPC',
    persona: '酒吧調酒師',
    contextBudget: 4000,
  });
  assert.ok(lowBudget.warnings.some((x) => x.code === WARNING_CODES.APPEND_BUDGET_LOW));

  const badMacro = createContext({
    template: 'seat-speaker',
    id: 'bad_macro',
    name: '非法巨集席',
    rules: '目前第 {{round}} 回合，請發言。',
  });
  const macroErr = badMacro.warnings.find((x) => x.code === WARNING_CODES.UNKNOWN_PRESET_MACRO);
  assert.ok(macroErr);
  assert.equal(macroErr.severity, 'error');
  assert.throws(() => assertContextSafe(badMacro), /unknown-preset-macro/);

  // Whitespace-padded macros and suffix-only macros in prefix are rejected; {{trim}} and {{// note}} are allowed
  const spacedMacro = createContext({ template: 'seat-speaker', id: 'spaced', name: '空白巨集', rules: '你好 {{ char }}' });
  assert.ok(spacedMacro.warnings.some((x) => x.code === WARNING_CODES.UNKNOWN_PRESET_MACRO && x.severity === 'error'));
  const prefixSlot = createContext({ template: 'seat-speaker', id: 'pre_slot', name: '前置槽位', rules: '使用 {{toolReplySlot}}' });
  assert.ok(prefixSlot.warnings.some((x) => x.code === WARNING_CODES.UNKNOWN_PRESET_MACRO && x.severity === 'error'));
  const stStatic = createContext({ template: 'seat-speaker', id: 'st_ok', name: '靜態註解', rules: '{{// author comment}}{{trim}}只依輸入發言。' });
  assert.deepEqual(stStatic.warnings, []);

  // Hand-authored preset where st.prompts lists input before chatHistory, but prompt_order places it after chatHistory
  const reorderedPreset = {
    schemaVersion: PRESET_SCHEMA_VERSION,
    st: {
      prompts: [
        { identifier: 'input', role: 'user', content: '{{lastUserMessage}}' },
        { identifier: 'main', role: 'system', content: '依輸入自然對話。' },
        { identifier: 'chatHistory', marker: true },
      ],
      prompt_order: [{
        character_id: 0,
        order: [
          { identifier: 'main', enabled: true },
          { identifier: 'chatHistory', enabled: true },
          { identifier: 'input', enabled: true },
        ],
      }],
    },
    selection: { profileId: 0, excludedEntryIds: [], acceptedAdaptationIds: [], excludedFields: [] },
  };
  assert.deepEqual(
    lintContext({
      declaration: { id: 'reordered', name: '手寫排序', voice: 'dialogue', history: 'none', thinking: 'off', maxOutputTokens: 240, contextBudget: 8000 },
      preset: reorderedPreset,
    }),
    [],
  );

  const cooling = createContext({
    template: 'seat-speaker',
    id: 'cool_seat',
    name: '降溫席',
    rules: '請客觀冷靜地分析局勢，克制地給出結論。',
  });
  assert.ok(cooling.warnings.some((x) => x.code === WARNING_CODES.COOLING_ANALYSIS_PHRASE));

  const dynState = createContext({
    template: 'seat-speaker',
    id: 'dyn_seat',
    name: '動態拼串席',
    rules: '目前血量為 ${hp}，請根據血量發言。',
  });
  assert.ok(dynState.warnings.some((x) => x.code === WARNING_CODES.DYNAMIC_STATE_IN_STATIC_PROMPT));
});

test('rejects invalid identifiers, voice values, budgets, and unsafe prototype keys', () => {
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'main', name: '非法' }), /main/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'bad id!', name: '非法' }), /id/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: '   ' }), /name/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'line1\nline2' }), /name/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', voice: 'vivid' }), /voice/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', contextBudget: 200, maxOutputTokens: 300 }), /maxOutputTokens/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', presetPath: '../escape.json' }), /presetPath/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', presetPath: 'contexts/ok_1.json' }), /presetPath/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', presetPath: 'contexts/sub/ok_1.preset.json' }), /presetPath/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', declarationPath: 'contexts/other.json' }), /declarationPath/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', tools: ['dup', 'dup'] }), /tools/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', model: { prefer: ['a', 'b', 'c', 'd', 'e', 'f'] } }), /model\.prefer/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', model: { prefer: ['DeepSeek', 'deepseek'] } }), /duplicate/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', model: { prefer: ['x'.repeat(121)] } }), /120/);
  assert.throws(() => createContext({ template: 'seat-speaker', id: 'ok_1', name: 'ok', input: { schema: JSON.parse('{"type":"object","__proto__":{}}') } }), /unsafe/);

  // null rules/persona must not coerce to literal "null"
  const nullRules = createContext({ template: 'npc-chat', id: 'null_ok', name: '酒館老闆娘', rules: null, persona: null });
  assert.equal(nullRules.preset.st.prompts[0].content.includes('null'), false);
});

test('createContexts batches multiple contexts and rejects duplicate IDs', () => {
  const batch = createContexts([
    { template: 'seat-speaker', id: 'seat_2', name: '2 號席', rules: '狼人發言', tools: ['day_speak'] },
    { template: 'judge', id: 'referee', name: '裁判', rules: '給出回合點評', tools: ['judge_round'] },
  ]);
  assert.equal(batch.contexts.length, 2);
  assert.equal(Object.keys(batch.files).length, 4);
  assert.equal(batch.warnings.length, 0);

  assert.throws(() => createContexts([
    { template: 'seat-speaker', id: 'same_id', name: 'A', rules: 'r' },
    { template: 'judge', id: 'same_id', name: 'B', rules: 'r' },
  ]), /duplicate/i);
});

test('aligns cleanly with multi-context-table, ai-judge, and ai-narrator contracts', () => {
  // 1. multi-context-table seat passes assertContextConfig with zero warnings
  const seat = createContext({
    template: 'seat-speaker',
    id: 'ai_1',
    name: '預言家席',
    rules: '依自己頻道記錄推論並發言。',
    persona: '沉穩警覺',
    tools: ['night_act'],
    history: 'append',
  });
  assert.equal(seat.declaration.history, 'append');
  assert.equal(seat.declaration.voice, 'dialogue');
  assert.ok(seat.declaration.contextBudget >= 8000);
  assert.deepEqual(seat.warnings, []);
  assert.doesNotThrow(() => assertContextConfig(seat.declaration, { replay: 'none' }));

  // 2. ai-judge template matches voice/history/thinking/privacy contract with zero warnings
  const judge = createContext({
    template: 'judge',
    id: 'soup_host',
    name: '海龜湯主持人',
    tools: ['judge_soup'],
    rules: '隱藏真相：客人剛復明遇停電。依隱藏真相回傳是非判定。',
    persona: '冷面毒舌的推理主持',
  });
  assert.equal(judge.declaration.voice, 'dialogue');
  assert.equal(judge.declaration.history, 'none');
  assert.equal(judge.declaration.thinking, 'off');
  assert.equal(judge.declaration.playerLore, 'deny');
  assert.equal(judge.declaration.playerPersona, 'omit');
  assert.equal(judge.declaration.stream, false);
  assert.deepEqual(judge.declaration.tools, ['judge_soup']);
  assert.deepEqual(judge.warnings, []);

  // 3. ai-narrator alignment: voice narrative, stream true, no tools, playerLore deny
  const narrator = createContext({
    template: 'narrator',
    id: 'arena_caster',
    name: '即時賽評',
    rules: '只針對高光瞬間播報一兩句熱血賽評。',
  });
  assert.equal(narrator.declaration.voice, 'narrative');
  assert.equal(narrator.declaration.stream, true);
  assert.equal(narrator.declaration.tools, undefined);
  assert.equal(narrator.declaration.playerLore, 'deny');
  assert.deepEqual(narrator.warnings, []);
});
