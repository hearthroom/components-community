import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoster, createRosterCore, rosterLocale, rosterCopy, rosterView, modelMenuView, ROSTER_TEXT } from '../src/index.mjs';

const slots = () => [
  { seatId: 'seat_1', contextId: 'bot_1', allowHuman: true },
  { seatId: 'seat_2', contextId: 'bot_2' },
  { seatId: 'seat_3', contextId: 'bot_3' },
  { seatId: 'seat_4', contextId: 'bot_4' },
];
const personas = [{ id: 'counter', label: 'Card counter', hint: 'Plays the odds', promptVars: { secret: 'SYSTEM-PROMPT-TEXT' } }, { id: 'gambler', label: 'Gambler' }];
const sdk = (name = 'Card default') => ({ model: { get: () => ({ name }) } });
function setup(extra = {}) {
  const copy = rosterCopy('en');
  const core = createRosterCore({ sdk: sdk(), slots: slots(), minPlayers: 2, maxPlayers: 4, personas, humanName: copy.you, ...extra });
  const view = () => rosterView(core.getState(), { copy, personas, minPlayers: extra.minPlayers ?? 2, maxPlayers: 4, slotIds: ['seat_1'],
    botSeats: new Set(slots().map((s) => s.seatId)) });
  return { core, view, copy };
}

test('host locales map onto the five copy tables', () => {
  assert.equal(rosterLocale('zh-TW'), 'zh-Hant');
  assert.equal(rosterLocale('zh-CN'), 'zh-Hans');
  assert.equal(rosterLocale('zh_Hans_SG'), 'zh-Hans');
  assert.equal(rosterLocale('ja-JP'), 'ja');
  assert.equal(rosterLocale('ko'), 'ko');
  assert.equal(rosterLocale('fr-FR'), 'en');
  assert.equal(rosterLocale(undefined), 'en');
});

test('every locale has every key, and card overrides replace only known keys', () => {
  const keys = Object.keys(ROSTER_TEXT.en).sort();
  for (const lang of Object.keys(ROSTER_TEXT)) assert.deepEqual(Object.keys(ROSTER_TEXT[lang]).sort(), keys, lang);
  const c = rosterCopy('ko', { add: 'Bot +', nope: 'x', title: 42 });
  assert.equal(c.add, 'Bot +');
  assert.equal(c.title, ROSTER_TEXT.ko.title);
  assert.ok(!('nope' in c));
});

test('the copy carries none of the forbidden pricing words', () => {
  const all = JSON.stringify(ROSTER_TEXT);
  for (const word of ['預估', '上限', '最多扣', '免費', '不扣積分', '预估', '免费']) assert.ok(!all.includes(word), word);
});

test('a following seat shows the real model name with the follow tag; a picked one shows no tag', async () => {
  let chosen = null;
  const { core, view, copy } = setup({ sdk: { model: { get: () => ({ name: 'Host model' }) },
    context: { models: async () => ({ models: [{ id: 'm-b', name: 'Model B' }], selected: chosen }), setModel: async (_, id) => { chosen = id || null; return { selected: chosen }; } } } });
  let bot = view().rows.find((r) => r.kind === 'bot');
  assert.deepEqual([bot.modelName, bot.following], [copy.modelLoading, false], 'not read yet: neither a model nor follow');
  await core.syncFromHost();
  bot = view().rows.find((r) => r.kind === 'bot');
  assert.equal(bot.modelName, 'Host model');
  assert.equal(bot.following, true);
  await core.setSeatModel(bot.seatId, 'm-b');
  bot = view().rows.find((r) => r.kind === 'bot');
  assert.equal(bot.modelName, 'Model B');
  assert.equal(bot.following, false);
});

test('an unsupported seat carries the reason sentence; a healthy one none', () => {
  const { core, view, copy } = setup();
  assert.equal(view().rows.find((r) => r.kind === 'bot').error, '');
  core.markSeatError('seat_2', 'MODEL_UNSUPPORTED');
  assert.equal(view().rows.find((r) => r.seatId === 'seat_2').error, copy.unsupported);
});

test('empty seats are add rows only while there is room', () => {
  const { core, view } = setup();
  assert.equal(view().rows.filter((r) => r.kind === 'empty').length, 2);
  core.addBot(); core.addBot();
  assert.equal(view().rows.filter((r) => r.kind === 'empty').length, 0);
  assert.equal(view().count, '4/4');
});

test('at the minimum the remove button is disabled and the note shows', () => {
  const { core, view, copy } = setup();
  let v = view();
  assert.equal(v.rows.find((r) => r.kind === 'bot').removable, false);
  assert.equal(v.atMinimum, true);
  assert.equal(v.minimumNote, copy.minPlayers.replace('{n}', '2'));
  core.addBot();
  v = view();
  assert.ok(v.rows.filter((r) => r.kind === 'bot').every((r) => r.removable));
  assert.equal(v.atMinimum, false);
});

test('spectating turns seat 1 into a bot that cannot be removed', () => {
  const { core, view } = setup();
  core.setSpectating(true);
  const v = view();
  assert.equal(v.spectating, true);
  assert.equal(v.rows[0].kind, 'bot');
  assert.equal(v.rows[0].removable, false);
});

test('promptVars never reach the view model', () => {
  const { core, view } = setup();
  core.addBot();
  const v = view();
  assert.ok(!JSON.stringify(v).includes('SYSTEM-PROMPT-TEXT'));
  assert.equal(v.rows.find((r) => r.kind === 'bot').personaLabel, 'Card counter');
  assert.equal(v.rows.find((r) => r.kind === 'bot').personaHint, 'Plays the odds');
});

test('the model menu starts with the follow row and carries no prices', () => {
  const copy = rosterCopy('en');
  const v = modelMenuView({ groups: [{ series: 'A', models: [{ id: 'a1', name: 'A one', lane: 'fast', disabled: false, cost: 3 }] }] },
    { copy, selected: null, followName: 'Host model' });
  assert.deepEqual(v.follow, { label: copy.followAbove, current: 'Host model', selected: true });
  assert.deepEqual(v.groups[0].entries[0], { name: 'A one', selected: false, disabled: false, lanes: [{ id: 'a1', lane: 'fast', selected: false, disabled: false }] });
  const picked = modelMenuView({ groups: [{ series: '', models: [{ id: 'a1', name: 'A one' }] }] }, { copy, selected: 'a1', followName: null });
  assert.equal(picked.follow.selected, false);
  assert.equal(picked.follow.current, copy.unknownModel);
  assert.equal(picked.groups[0].entries[0].lanes[0].lane, '');
});

test('the lanes of one model sit under it as one entry, in the platform order', () => {
  const copy = rosterCopy('zh-Hant');
  const v = modelMenuView({ groups: [{ series: 'DeepSeek', models: [
    { id: 'd1', name: 'DeepSeek Flash', lane: 'L1' }, { id: 'p1', name: 'DeepSeek Pro', lane: '' },
    { id: 'd2', name: 'DeepSeek Flash', lane: 'L2', disabled: true }, { id: 'd3', name: 'DeepSeek Flash', lane: 'L3' },
  ] }] }, { copy, selected: 'd3', followName: null });
  const [flash, pro] = v.groups[0].entries;
  assert.deepEqual(flash.lanes.map((l) => [l.id, l.lane, l.selected, l.disabled]), [['d1', 'L1', false, false], ['d2', 'L2', false, true], ['d3', 'L3', true, false]]);
  assert.equal(flash.selected, true);
  assert.equal(flash.disabled, false);
  assert.deepEqual(pro.lanes.map((l) => l.id), ['p1']);
  const allOff = modelMenuView({ groups: [{ series: '', models: [{ id: 'x', name: 'X', disabled: true }, { id: 'y', name: 'X', disabled: true }] }] }, { copy, selected: null });
  assert.equal(allOff.groups[0].entries[0].disabled, true);
});

test('createRoster builds in Node without a document and mount refuses a non-element', async () => {
  const roster = createRoster({ sdk: sdk(), slots: slots(), minPlayers: 2, maxPlayers: 4, personas, locale: 'ja' });
  assert.equal(roster.getState().seats[0].name, ROSTER_TEXT.ja.you);
  assert.equal(roster.getState().seats[1].name, 'AI 1');
  await assert.rejects(roster.mount({}), /mount needs an element/);
  roster.unmount();
});

test('model menu mounts inside [data-chat="author-stage"] above stage overlays and switches seat model', async () => {
  function fakeNode(tag, doc) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      children,
      isConnected: true,
      textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        [Symbol.iterator]: () => classes[Symbol.iterator](),
      },
      set innerHTML(_v) {},
      insertAdjacentHTML() {},
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      dispatchClick() { for (const fn of listeners.get('click') || []) fn({ target: node }); },
      focus() {},
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') continue;
          n.parentNode = node;
          children.push(n);
        }
      },
      appendChild(n) { node.append(n); return n; },
      replaceChildren(...nodes) { children.length = 0; node.append(...nodes); },
      remove() {
        if (!node.parentNode) return;
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
        node.parentNode = null;
      },
      contains(target) {
        if (target === node) return true;
        return children.some((c) => c.contains?.(target));
      },
      matches(sel) {
        if (sel === '[data-chat="author-stage"]') return attrs.get('data-chat') === 'author-stage';
        if (sel === '[data-chat="root"]') return attrs.get('data-chat') === 'root';
        if (sel === '[lang]') return attrs.has('lang');
        if (sel === '[aria-checked="true"]') return attrs.get('aria-checked') === 'true';
        if (sel === 'button') return node.tagName === 'BUTTON';
        if (sel === 'p') return node.tagName === 'P';
        if (sel.startsWith('.')) return classes.has(sel.slice(1));
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches?.(sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }

  const byId = new Map();
  const doc = {
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) { return fakeNode(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
  };
  doc.head = fakeNode('head', doc);
  doc.body = fakeNode('body', doc);
  const origAppend = doc.head.appendChild.bind(doc.head);
  doc.head.appendChild = (n) => { if (n.id) byId.set(n.id, n); return origAppend(n); };

  const stage = fakeNode('div', doc);
  stage.setAttribute('data-chat', 'author-stage');
  const host = fakeNode('div', doc);
  stage.append(host);
  doc.body.append(stage);

  let picked = null;
  const roster = createRoster({
    sdk: {
      model: { get: () => ({ name: 'Preview Fast' }) },
      context: {
        models: async () => ({
          models: [
            { id: 'fast', name: 'Preview Fast', series: 'Mock' },
            { id: 'pro', name: 'Preview Pro', series: 'Mock' },
          ],
          selected: null,
        }),
        setModel: async (_ctx, modelId) => { picked = modelId; return { selected: modelId }; },
      },
    },
    slots: slots(), minPlayers: 2, maxPlayers: 4, personas, locale: 'zh-Hant',
  });

  await roster.mount(host);
  const styleText = byId.get('hr-comp-ai-player-roster-css')?.textContent || '';
  assert.match(styleText, /\.hr-ro-menu\{[^}]*z-index:4000\b/);

  const chip = host.querySelector('.hr-ro__chip--model');
  assert.ok(chip);
  chip.dispatchClick();
  await new Promise((r) => setTimeout(r, 0));

  const menu = stage.querySelector('.hr-ro-menu');
  assert.ok(menu, 'menu must mount inside [data-chat="author-stage"] so stage z-index:3000 cannot cover it');
  assert.equal(menu.parentNode, stage);

  const rows = menu.querySelectorAll('.hr-ro-menu__row');
  const proRow = rows.find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Preview Pro');
  assert.ok(proRow);
  proRow.dispatchClick();
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(picked, 'pro');
  assert.equal(roster.getState().seats[1].modelId, 'pro');
  assert.equal(stage.querySelector('.hr-ro-menu'), null);
  roster.unmount();
});

test('pickModel opens full series-grouped catalog for one seat without mounting lobby, sets only that seat context, and supports cancel and custom title', async () => {
  function fakeNode(tag, doc) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      children,
      isConnected: true,
      textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c),
        [Symbol.iterator]: () => classes[Symbol.iterator](),
      },
      set innerHTML(_v) {},
      insertAdjacentHTML() {},
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      dispatchClick(target = node) { for (const fn of listeners.get('click') || []) fn({ target }); },
      dispatchKey(key) { for (const fn of listeners.get('keydown') || []) fn({ key, stopPropagation() {}, preventDefault() {} }); },
      focus() {},
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') continue;
          n.parentNode = node;
          children.push(n);
        }
      },
      appendChild(n) { node.append(n); return n; },
      replaceChildren(...nodes) { children.length = 0; node.append(...nodes); },
      remove() {
        if (!node.parentNode) return;
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
        node.parentNode = null;
      },
      contains(target) {
        if (target === node) return true;
        return children.some((c) => c.contains?.(target));
      },
      matches(sel) {
        if (sel === '[data-chat="author-stage"]') return attrs.get('data-chat') === 'author-stage';
        if (sel === '[data-chat="root"]') return attrs.get('data-chat') === 'root';
        if (sel === '[lang]') return attrs.has('lang');
        if (sel === '[aria-checked="true"]') return attrs.get('aria-checked') === 'true';
        if (sel === 'button') return node.tagName === 'BUTTON';
        if (sel === 'p') return node.tagName === 'P';
        if (sel.startsWith('.')) return classes.has(sel.slice(1));
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (cur.matches?.(sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.matches?.(sel)) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }

  const byId = new Map();
  const doc = {
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) { return fakeNode(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
  };
  doc.head = fakeNode('head', doc);
  doc.body = fakeNode('body', doc);
  const origAppend = doc.head.appendChild.bind(doc.head);
  doc.head.appendChild = (n) => { if (n.id) byId.set(n.id, n); return origAppend(n); };

  const stage = fakeNode('div', doc);
  stage.setAttribute('data-chat', 'author-stage');
  const cardRoot = fakeNode('div', doc);
  cardRoot.setAttribute('lang', 'zh-Hant');
  stage.append(cardRoot);
  doc.body.append(stage);

  const selectedByCtx = new Map([['bot_2', 'm-alpha'], ['bot_3', 'm-beta']]);
  const setCalls = [];
  const listCalls = [];
  const roster = createRoster({
    sdk: {
      model: { get: () => ({ name: 'Card Default' }) },
      context: {
        models: async (ctx) => {
          listCalls.push(ctx);
          return {
            models: [
              { id: 'm-alpha', name: 'Alpha Fast', series: 'Alpha', lane: 'fast' },
              { id: 'm-notools', name: 'Alpha Chat Only', series: 'Alpha', supportsTools: false },
              { id: 'm-beta', name: 'Beta Pro', series: 'Beta', lane: 'steady' },
            ],
            selected: selectedByCtx.get(ctx) ?? null,
          };
        },
        setModel: async (ctx, modelId) => {
          setCalls.push([ctx, modelId]);
          if (modelId) selectedByCtx.set(ctx, modelId); else selectedByCtx.delete(ctx);
          return { selected: selectedByCtx.get(ctx) ?? null };
        },
      },
    },
    container: cardRoot,
    requiresTools: true,
    defaultActiveBots: 2,
    slots: slots(),
    minPlayers: 2,
    maxPlayers: 4,
    personas: [],
    locale: 'zh-Hant',
  });

  // 1. Open picker for seat_2 (without calling mount), verify series groups & live checkmark, select Beta Pro.
  const pick1 = roster.pickModel('seat_2', { title: '替 2 號換模型' });
  await new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(listCalls, ['bot_2']);
  const menu1 = stage.querySelector('.hr-ro-menu');
  assert.ok(menu1, 'pickModel mounts menu inside [data-chat="author-stage"] even without roster.mount()');
  assert.equal(menu1.querySelector('.hr-ro-menu__title')?.textContent, '替 2 號換模型');
  assert.deepEqual(menu1.querySelectorAll('.hr-ro-menu__group').map((g) => g.textContent), ['Alpha', 'Beta']);
  const rows1 = menu1.querySelectorAll('.hr-ro-menu__row');
  const alphaRow = rows1.find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Alpha Fast');
  const noToolsRow = rows1.find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Alpha Chat Only');
  const betaRow = rows1.find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Beta Pro');
  assert.equal(alphaRow?.getAttribute('aria-checked'), 'true', 'live selected model from sdk.context.models is checked');
  assert.equal(noToolsRow?.getAttribute('aria-disabled'), 'true', 'requiresTools disables non-tool model');

  betaRow.dispatchClick();
  const res1 = await pick1;
  assert.deepEqual(res1, {
    ok: true,
    cancelled: false,
    seatId: 'seat_2',
    contextId: 'bot_2',
    modelId: 'm-beta',
    modelName: 'Beta Pro',
    lane: 'steady',
  });
  assert.deepEqual(setCalls, [['bot_2', 'm-beta']], 'setModel must be called ONLY for the picked seat context');
  assert.equal(selectedByCtx.get('bot_2'), 'm-beta');
  assert.equal(selectedByCtx.get('bot_3'), 'm-beta', 'other seats must not be altered');
  assert.equal(stage.querySelector('.hr-ro-menu'), null);

  // 2. Open picker with anonymous night title and cancel via Escape -> no setModel call.
  const pick2 = roster.pickModel('seat_3', { title: '換模型' });
  await new Promise((r) => setTimeout(r, 0));
  const menu2 = stage.querySelector('.hr-ro-menu');
  assert.ok(menu2);
  assert.equal(menu2.querySelector('.hr-ro-menu__title')?.textContent, '換模型');
  menu2.dispatchKey('Escape');
  const res2 = await pick2;
  assert.deepEqual(res2, { ok: false, cancelled: true, seatId: 'seat_3', contextId: 'bot_3' });
  assert.equal(setCalls.length, 1, 'cancelling pickModel must not call setModel');
  assert.equal(stage.querySelector('.hr-ro-menu'), null);

  // 3. Cancel via close button and backdrop click.
  const pick3 = roster.pickModel('seat_3');
  await new Promise((r) => setTimeout(r, 0));
  stage.querySelector('.hr-ro-menu__close').dispatchClick();
  assert.deepEqual(await pick3, { ok: false, cancelled: true, seatId: 'seat_3', contextId: 'bot_3' });
  assert.equal(setCalls.length, 1);

  const pick4 = roster.pickModel('seat_2');
  await new Promise((r) => setTimeout(r, 0));
  const menu4 = stage.querySelector('.hr-ro-menu');
  menu4.dispatchClick(menu4);
  assert.deepEqual(await pick4, { ok: false, cancelled: true, seatId: 'seat_2', contextId: 'bot_2' });
  assert.equal(setCalls.length, 1);

  // 4. Invalid / human seat refuses cleanly without opening menu.
  assert.deepEqual(await roster.pickModel('seat_1'), { ok: false, error: 'INVALID_ARGS' });
  assert.deepEqual(await roster.pickModel('unknown'), { ok: false, error: 'INVALID_ARGS' });

  // 5. Pick "Follow the model above" resets only seat_2 to '' (null).
  const pick5 = roster.pickModel('seat_2');
  await new Promise((r) => setTimeout(r, 0));
  const followRow = stage.querySelectorAll('.hr-ro-menu__row')[0];
  followRow.dispatchClick();
  const res5 = await pick5;
  assert.equal(res5.ok, true);
  assert.equal(res5.cancelled, false);
  assert.equal(res5.modelId, null);
  assert.deepEqual(setCalls, [['bot_2', 'm-beta'], ['bot_2', '']]);
  assert.equal(selectedByCtx.get('bot_3'), 'm-beta', 'other seat remains untouched');

  roster.unmount();
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, error: 'INVALID_ARGS' });
});

test('pickModel cancels a previous open picker when called again and surfaces setModel errors without throwing', async () => {
  function fakeNode(tag, doc) {
    const attrs = new Map(), listeners = new Map(), classes = new Set(), children = [];
    const node = {
      tagName: tag.toUpperCase(), ownerDocument: doc, parentNode: null, children, isConnected: true, textContent: '',
      get id() { return attrs.get('id') || ''; }, set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      classList: { add: (...cs) => cs.forEach((c) => classes.add(c)), remove: (...cs) => cs.forEach((c) => classes.delete(c)), contains: (c) => classes.has(c) },
      set innerHTML(_v) {}, insertAdjacentHTML() {},
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; }, removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      dispatchClick(target = node) { for (const fn of listeners.get('click') || []) fn({ target }); },
      focus() {},
      append(...nodes) { for (const n of nodes) { if (typeof n === 'string') continue; n.parentNode = node; children.push(n); } },
      appendChild(n) { node.append(n); return n; },
      replaceChildren(...nodes) { children.length = 0; node.append(...nodes); },
      remove() { if (!node.parentNode) return; const idx = node.parentNode.children.indexOf(node); if (idx >= 0) node.parentNode.children.splice(idx, 1); node.parentNode = null; },
      matches(sel) {
        if (sel === '[data-chat="author-stage"]') return attrs.get('data-chat') === 'author-stage';
        if (sel === '[data-chat="root"]') return attrs.get('data-chat') === 'root';
        if (sel === '[lang]') return attrs.has('lang');
        if (sel === '[aria-checked="true"]') return attrs.get('aria-checked') === 'true';
        if (sel === 'button') return node.tagName === 'BUTTON';
        if (sel === 'p') return node.tagName === 'P';
        if (sel.startsWith('.')) return classes.has(sel.slice(1));
        return false;
      },
      closest(sel) { let cur = node; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentNode; } return null; },
      querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(node); return out; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }
  const byId = new Map();
  const doc = {
    activeElement: null, head: null, body: null,
    createElement(tag) { return fakeNode(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
  };
  doc.head = fakeNode('head', doc);
  doc.body = fakeNode('body', doc);
  const origAppend = doc.head.appendChild.bind(doc.head);
  doc.head.appendChild = (n) => { if (n.id) byId.set(n.id, n); return origAppend(n); };
  const stage = fakeNode('div', doc);
  stage.setAttribute('data-chat', 'author-stage');
  doc.body.append(stage);

  const roster = createRoster({
    sdk: {
      model: { get: () => ({ name: 'Default' }) },
      context: {
        models: async () => ({ models: [{ id: 'bad', name: 'Bad Model', series: 'X' }], selected: null }),
        setModel: async () => { throw Object.assign(new Error('nope'), { code: 'MODEL_UNSUPPORTED' }); },
      },
    },
    container: stage,
    defaultActiveBots: 2,
    slots: slots(),
    minPlayers: 2,
    maxPlayers: 4,
    personas: [],
  });

  const first = roster.pickModel('seat_2');
  const second = roster.pickModel('seat_3');
  assert.deepEqual(await first, { ok: false, cancelled: true, seatId: 'seat_2', contextId: 'bot_2' });
  await new Promise((r) => setTimeout(r, 0));

  const badRow = stage.querySelectorAll('.hr-ro-menu__row').find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Bad Model');
  badRow.dispatchClick();
  assert.deepEqual(await second, { ok: false, cancelled: false, seatId: 'seat_3', contextId: 'bot_3', error: 'MODEL_UNSUPPORTED' });
  assert.equal(roster.getState().seats[2].error, 'MODEL_UNSUPPORTED');
  roster.unmount();
});

test('pickModel distinguishes GET context/models failures (shows error + retry, never empty list) from a truly empty model list', async () => {
  function fakeNode(tag, doc) {
    const attrs = new Map(), listeners = new Map(), classes = new Set(), children = [];
    const node = {
      tagName: tag.toUpperCase(), ownerDocument: doc, parentNode: null, children, isConnected: true, textContent: '',
      get id() { return attrs.get('id') || ''; }, set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      classList: { add: (...cs) => cs.forEach((c) => classes.add(c)), remove: (...cs) => cs.forEach((c) => classes.delete(c)), contains: (c) => classes.has(c) },
      set innerHTML(_v) {}, insertAdjacentHTML() {},
      setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; }, removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      dispatchClick(target = node) { for (const fn of listeners.get('click') || []) fn({ target }); },
      focus() {},
      append(...nodes) { for (const n of nodes) { if (typeof n === 'string') continue; n.parentNode = node; children.push(n); } },
      appendChild(n) { node.append(n); return n; },
      replaceChildren(...nodes) { children.length = 0; node.append(...nodes); },
      remove() { if (!node.parentNode) return; const idx = node.parentNode.children.indexOf(node); if (idx >= 0) node.parentNode.children.splice(idx, 1); node.parentNode = null; },
      matches(sel) {
        if (sel === '[data-chat="author-stage"]') return attrs.get('data-chat') === 'author-stage';
        if (sel === '[data-chat="root"]') return attrs.get('data-chat') === 'root';
        if (sel === '[lang]') return attrs.has('lang');
        if (sel === '[aria-checked="true"]') return attrs.get('aria-checked') === 'true';
        if (sel === 'button') return node.tagName === 'BUTTON';
        if (sel === 'p') return node.tagName === 'P';
        if (sel.startsWith('.')) return classes.has(sel.slice(1));
        return false;
      },
      closest(sel) { let cur = node; while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentNode; } return null; },
      querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } }; walk(node); return out; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    return node;
  }
  const byId = new Map();
  const doc = {
    activeElement: null, head: null, body: null,
    createElement(tag) { return fakeNode(tag, doc); },
    getElementById(id) { return byId.get(id) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
  };
  doc.head = fakeNode('head', doc);
  doc.body = fakeNode('body', doc);
  const origAppend = doc.head.appendChild.bind(doc.head);
  doc.head.appendChild = (n) => { if (n.id) byId.set(n.id, n); return origAppend(n); };
  const stage = fakeNode('div', doc);
  stage.setAttribute('data-chat', 'author-stage');
  doc.body.append(stage);

  // 1. GET context/models fails (network / guard / server error) -> shows loadFailed + Retry, never empty list; Retry recovers.
  let mode = 'network';
  const setCalls = [];
  const roster = createRoster({
    sdk: {
      model: { get: () => ({ name: 'Card Default' }) },
      context: {
        models: async () => {
          if (mode === 'network') throw Object.assign(new Error('Network down'), { code: 'NETWORK' });
          if (mode === 'guard') throw Object.assign(new Error('Blocked'), { code: 'FORBIDDEN' });
          if (mode === 'server') return { error: 'SERVER_ERROR' };
          if (mode === 'empty') return { models: [], selected: null };
          return { models: [{ id: 'm-ok', name: 'Steady Model', series: 'Alpha' }], selected: null };
        },
        setModel: async (ctx, modelId) => { setCalls.push([ctx, modelId]); return { selected: modelId || null }; },
      },
    },
    container: stage,
    defaultActiveBots: 2,
    slots: slots(),
    minPlayers: 2,
    maxPlayers: 4,
    personas: [],
    locale: 'zh-Hant',
  });

  const pickFail = roster.pickModel('seat_2');
  await new Promise((r) => setTimeout(r, 0));
  let failBox = stage.querySelector('.hr-ro-menu__fail');
  assert.ok(failBox, 'network error must show failure panel');
  assert.equal(failBox.querySelector('p')?.textContent, '模型清單載入失敗');
  assert.equal(failBox.querySelector('.hr-ro-menu__btn')?.textContent, '重試');
  assert.equal(stage.querySelector('.hr-ro-menu__empty'), null, 'load failure must not display empty-list message');

  // Guard failure on retry still shows error + retry, never empty list.
  mode = 'guard';
  failBox.querySelector('.hr-ro-menu__btn').dispatchClick();
  await new Promise((r) => setTimeout(r, 0));
  failBox = stage.querySelector('.hr-ro-menu__fail');
  assert.ok(failBox, 'guard error must show failure panel');
  assert.equal(stage.querySelector('.hr-ro-menu__empty'), null);

  // Server malformed/error response on retry still shows error + retry, never empty list.
  mode = 'server';
  failBox.querySelector('.hr-ro-menu__btn').dispatchClick();
  await new Promise((r) => setTimeout(r, 0));
  failBox = stage.querySelector('.hr-ro-menu__fail');
  assert.ok(failBox, 'server error payload must show failure panel');
  assert.equal(stage.querySelector('.hr-ro-menu__empty'), null);

  // Succeed on next retry and select Steady Model.
  mode = 'ok';
  failBox.querySelector('.hr-ro-menu__btn').dispatchClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(stage.querySelector('.hr-ro-menu__fail'), null);
  const okRow = stage.querySelectorAll('.hr-ro-menu__row').find((r) => r.querySelector('.hr-ro-menu__name')?.textContent === 'Steady Model');
  assert.ok(okRow);
  okRow.dispatchClick();
  const resOk = await pickFail;
  assert.equal(resOk.ok, true);
  assert.equal(resOk.modelId, 'm-ok');
  assert.deepEqual(setCalls, [['bot_2', 'm-ok']]);

  // 2. Truly zero models -> shows empty-list message, no failure panel or retry button.
  mode = 'empty';
  const pickEmpty = roster.pickModel('seat_3');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(stage.querySelector('.hr-ro-menu__fail'), null, 'zero models must not show load failure panel');
  const emptyMsg = stage.querySelector('.hr-ro-menu__empty');
  assert.ok(emptyMsg, 'zero models must show explicit empty-list message');
  assert.equal(emptyMsg.textContent, '目前沒有可選的模型');
  stage.querySelector('.hr-ro-menu__close').dispatchClick();
  assert.deepEqual(await pickEmpty, { ok: false, cancelled: true, seatId: 'seat_3', contextId: 'bot_3' });
  roster.unmount();
});

test('pickModel uses the host picker when the stage has one, and falls back to the list when it says not supported', async () => {
  const calls = [];
  let answer = { model: 'ds-2', name: 'DeepSeek Flash', lane: 'L2', thinkingDepth: 'high', thinkingDepthLabel: 'High' };
  const hostSdk = {
    capabilities: () => ({ modelPicker: true }),
    model: { get: () => ({ name: 'Card default' }) },
    context: {
      async models() { calls.push('models'); return { models: [], selected: null }; },
      async setModel() { calls.push('setModel'); return { selected: null }; },
      pickModel(ctx, opts) {
        calls.push(['pickModel', ctx, opts]);
        if (answer instanceof Error) return Promise.reject(answer);
        return Promise.resolve(answer);
      },
    },
  };
  const roster = createRoster({ sdk: hostSdk, slots: slots(), minPlayers: 2, maxPlayers: 4, personas, defaultActiveBots: 1, locale: 'en' });
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: true, cancelled: false, seatId: 'seat_2', contextId: 'bot_2',
    modelId: 'ds-2', modelName: 'DeepSeek Flash', lane: 'L2', thinkingDepth: 'high', thinkingDepthLabel: 'High' });
  assert.deepEqual(calls, [['pickModel', 'bot_2', {}]], 'the host saved the choice: no setModel, no list');
  const seat = roster.getState().seats[1];
  assert.deepEqual([seat.modelId, seat.modelLane, seat.thinkingDepth, seat.thinkingDepthLabel], ['ds-2', 'L2', 'high', 'High']);

  answer = { model: null, name: '', lane: '', thinkingDepth: '' };
  const follow = await roster.pickModel('seat_2');
  assert.equal(follow.modelId, null);
  assert.equal(roster.getState().seats[1].modelName, 'Card default');

  answer = null;
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, cancelled: true, seatId: 'seat_2', contextId: 'bot_2' });
  answer = Object.assign(new Error('busy'), { code: 'BUSY' });
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, cancelled: true, seatId: 'seat_2', contextId: 'bot_2' });
  answer = Object.assign(new Error('nope'), { code: 'UNAUTHORIZED' });
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, cancelled: false, seatId: 'seat_2', contextId: 'bot_2', error: 'UNAUTHORIZED' });
  // Not supported here (an old stage, a preview): the component's own list, which needs a page.
  answer = Object.assign(new Error('no'), { code: 'NOT_SUPPORTED' });
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, error: 'NO_DOM' });

  // Without the capability the host picker is never called.
  calls.length = 0;
  hostSdk.capabilities = () => ({ modelPicker: false });
  assert.deepEqual(await roster.pickModel('seat_2'), { ok: false, error: 'NO_DOM' });
  assert.deepEqual(calls, []);
});
