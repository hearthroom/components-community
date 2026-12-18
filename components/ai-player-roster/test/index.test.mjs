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
  const { core, view } = setup({ sdk: { model: { get: () => ({ name: 'Host model' }) },
    context: { models: async () => ({ models: [{ id: 'm-b', name: 'Model B' }], selected: 'm-b' }), setModel: async () => ({ selected: 'm-b' }) } } });
  let bot = view().rows.find((r) => r.kind === 'bot');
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
  assert.deepEqual(v.groups[0].models[0], { id: 'a1', name: 'A one', lane: 'fast', selected: false, disabled: false });
  const picked = modelMenuView({ groups: [{ series: '', models: [{ id: 'a1', name: 'A one' }] }] }, { copy, selected: 'a1', followName: null });
  assert.equal(picked.follow.selected, false);
  assert.equal(picked.follow.current, copy.unknownModel);
  assert.equal(picked.groups[0].models[0].lane, '');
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
