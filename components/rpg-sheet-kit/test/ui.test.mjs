import test from 'node:test';
import assert from 'node:assert/strict';
import { createRpgSheet, createRpgSheetPanel, SHEET_TEXT, sheetLocale, SHEET_CSS_VARS } from '../src/index.mjs';

function makeStubDom() {
  function makeCollection(arr) {
    // Non-Array HTMLCollection-like object (no .find()/.some() methods, matching real browser DOM)
    return {
      get length() { return arr.length; },
      [Symbol.iterator]() { return arr[Symbol.iterator](); },
      item(i) { return arr[i] ?? null; },
    };
  }
  class El {
    constructor(tag, doc) {
      this.tagName = String(tag).toUpperCase();
      this.ownerDocument = doc;
      this._children = [];
      this.children = makeCollection(this._children);
      this.attributes = new Map();
      this.dataset = {};
      this.style = {
        _map: new Map(),
        setProperty(k, v) { this._map.set(k, String(v)); },
        getPropertyValue(k) { return this._map.get(k) || ''; },
      };
      this.className = '';
      this._text = '';
      this._html = '';
      this.hidden = false;
      this.open = false;
      this.tabIndex = 0;
      this.type = '';
      this.lang = '';
      this.id = '';
      this.parentNode = null;
      this._listeners = new Map();
      this.classList = {
        _el: this,
        add(...cls) {
          const set = new Set(this._el.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.add(c);
          this._el.className = [...set].join(' ');
        },
        remove(...cls) {
          const set = new Set(this._el.className.split(/\s+/).filter(Boolean));
          for (const c of cls) set.delete(c);
          this._el.className = [...set].join(' ');
        },
        toggle(c, force) {
          const has = this._el.className.split(/\s+/).includes(c);
          const on = force === undefined ? !has : !!force;
          if (on) this.add(c); else this.remove(c);
          return on;
        },
        contains(c) { return this._el.className.split(/\s+/).includes(c); },
      };
    }
    set textContent(v) { this._text = String(v ?? ''); this._children.length = 0; }
    get textContent() {
      return this._text + this._children.map((c) => c.textContent).join('');
    }
    set innerHTML(v) { this._html = String(v ?? ''); this._children.length = 0; }
    get innerHTML() { return this._html; }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[key] = String(v);
      }
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    removeAttribute(k) { this.attributes.delete(k); }
    append(...nodes) {
      for (const n of nodes) {
        if (n == null) continue;
        if (typeof n === 'string') {
          const t = new El('#text', this.ownerDocument);
          t._text = n;
          t.parentNode = this;
          this._children.push(t);
        } else {
          if (n.parentNode) n.remove();
          n.parentNode = this;
          this._children.push(n);
        }
      }
    }
    appendChild(n) { this.append(n); return n; }
    replaceChildren(...nodes) {
      for (const c of this._children) c.parentNode = null;
      this._children.length = 0;
      this._text = '';
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode._children.indexOf(this);
      if (idx !== -1) this.parentNode._children.splice(idx, 1);
      this.parentNode = null;
    }
    addEventListener(ev, fn) {
      if (!this._listeners.has(ev)) this._listeners.set(ev, new Set());
      this._listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) {
      this._listeners.get(ev)?.delete(fn);
    }
    dispatchEvent(ev) {
      const event = { target: this, currentTarget: this, preventDefault() {}, ...ev };
      for (const fn of [...(this._listeners.get(ev.type) || [])]) fn(event);
    }
    click() { this.dispatchEvent({ type: 'click' }); }
    focus() { this.ownerDocument.activeElement = this; }
    querySelectorAll(pred) {
      const out = [];
      const walk = (n) => {
        for (const c of n._children) {
          if (pred(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    serializeAll() {
      const attrs = [...this.attributes.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
      const styles = [...this.style._map.entries()].map(([k, v]) => `${k}:${v}`).join(';');
      return `<${this.tagName} ${attrs} style="${styles}">${this._text}${this._children.map((c) => c.serializeAll()).join('')}</${this.tagName}>`;
    }
  }
  const doc = {
    head: null,
    activeElement: null,
    createElement(tag) { return new El(tag, doc); },
    getElementById(id) {
      return doc.head._children.find((c) => c.id === id) || null;
    },
  };
  doc.head = new El('head', doc);
  const container = new El('div', doc);
  return { doc, container };
}

test('five locales have identical keys and zero credit/estimate/free copy', () => {
  const keys = Object.keys(SHEET_TEXT.en).sort();
  for (const lang of ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']) {
    assert.deepEqual(Object.keys(SHEET_TEXT[lang]).sort(), keys, lang);
  }
  const all = JSON.stringify(SHEET_TEXT);
  for (const forbidden of ['積分', '积分', '點數', '点数', 'credit', '免費', '免费', 'free', '無料', '무료', '預估', '预估']) {
    assert.equal(all.toLowerCase().includes(forbidden.toLowerCase()), false, `forbidden word: ${forbidden}`);
  }
  assert.equal(sheetLocale('zh-TW'), 'zh-Hant');
  assert.equal(sheetLocale('zh-CN'), 'zh-Hans');
  assert.equal(sheetLocale('ja-JP'), 'ja');
  assert.equal(sheetLocale('ko-KR'), 'ko');
  assert.equal(sheetLocale('de'), 'en');
  assert.equal(sheetLocale('toString'), 'en', 'prototype property names must not match locales');
  assert.equal(sheetLocale('constructor'), 'en');
  assert.ok(SHEET_CSS_VARS.includes('--hr-sheet-accent'));
});

test('panel renders inventory, inserts draft via sdk.input without calling message.send, and equips items', () => {
  const { container } = makeStubDom();
  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: '體力', value: 18, min: 0, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: '銅鑰匙', qty: 1, category: 'key', actionDraft: '我用{name}試探鎖孔。' },
        { id: 'coat', name: '長大衣', qty: 1, category: 'gear', slot: 'armor', modifiers: { def: 3 } },
        { id: 'pill', name: '安神丹', qty: 2, category: 'consumable', consumable: true, actionDraft: '我服下一顆{name}。' },
      ],
    },
  });

  let inputText = '';
  let focused = 0;
  let sendCalled = 0;
  const sdk = {
    user: { get: () => ({ locale: 'zh-Hant' }) },
    input: {
      set: (t) => { inputText = t; },
      focus: () => { focused += 1; },
    },
    message: {
      send: () => { sendCalled += 1; },
    },
  };

  const panel = createRpgSheetPanel({ container, sheet, sdk });
  assert.equal(panel.getTab(), 'inventory');

  // Click "insert draft" on key item
  const draftBtns = container.querySelectorAll((n) => n.dataset.action === 'draft' && n.dataset.itemId === 'key');
  assert.equal(draftBtns.length, 1);
  draftBtns[0].click();
  assert.equal(inputText, '我用銅鑰匙試探鎖孔。');
  assert.equal(focused, 1);
  assert.equal(sendCalled, 0, 'tapping item must never auto-send a message');

  // Click equip on coat
  const equipBtns = container.querySelectorAll((n) => n.dataset.action === 'equip' && n.dataset.itemId === 'coat');
  assert.equal(equipBtns.length, 1);
  equipBtns[0].click();
  assert.equal(sheet.inventory.isEquipped('coat'), true);
  assert.ok(container.textContent.includes('def +3'));

  // Click use on consumable pill
  const useBtns = container.querySelectorAll((n) => n.dataset.action === 'use' && n.dataset.itemId === 'pill');
  assert.equal(useBtns.length, 1);
  useBtns[0].click();
  assert.equal(sheet.inventory.get('pill').qty, 1);
  assert.equal(inputText, '我服下一顆安神丹。');

  panel.destroy();
  assert.equal(container.children.length, 0);
});

test('relations tab hides exact values in band and fuzzy DOM and renders crossing-meter', () => {
  const { container } = makeStubDom();
  const sheet = createRpgSheet({
    relations: {
      axes: [
        { id: 'trust', label: '信任', min: 0, max: 100, display: 'band', bands: [{ min: 0, max: 49, label: '起疑' }, { min: 50, max: 100, label: '交心' }] },
        { id: 'favor', label: '揣測好感', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
      ],
      characters: [
        { id: 'qi', name: '沈姑娘', role: '同門師姐', values: { trust: 79, favor: 63 } },
      ],
      meters: [
        { id: 'stance', title: '朝堂勢力', segments: [{ id: 'a', label: '皇后', value: 40, tone: 'positive' }, { id: 'b', label: '貴妃', value: 60, tone: 'danger' }] },
      ],
    },
  });

  const panel = createRpgSheetPanel({ container, sheet, locale: 'zh-Hant', initialTab: 'relations' });
  const domDump = container.serializeAll();
  assert.ok(domDump.includes('交心'));
  assert.ok(domDump.includes('朝堂勢力'));
  assert.equal(domDump.includes('79'), false, 'band exact value 79 must never appear in DOM');
  assert.equal(domDump.includes('63'), false, 'fuzzy exact value 63 must never appear in DOM');
  panel.destroy();
});

test('quests tab renders day-track timeline, active quests, countdowns, and switches tabs by keyboard', () => {
  const { container } = makeStubDom();
  const sheet = createRpgSheet({
    quests: {
      timeline: {
        title: '守城四日',
        currentIndex: 1,
        nodes: [{ id: 'd1', label: '第一日' }, { id: 'd2', label: '第二日' }, { id: 'd3', label: '第三日' }],
      },
      quests: [
        {
          id: 'q1',
          title: '尋回密函',
          priority: 'urgent',
          steps: [{ id: 's1', label: '問茶館夥計', status: 'past' }, { id: 's2', label: '搜查書房', status: 'now' }],
          countdown: { remaining: 2, total: 4, unit: '回合' },
        },
      ],
    },
  });

  const panel = createRpgSheetPanel({ container, sheet, locale: 'zh-Hant' });
  const tabs = container.querySelectorAll((n) => n.getAttribute('role') === 'tab');
  assert.equal(tabs.length, 3);
  tabs[0].dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  assert.equal(panel.getTab(), 'quests');

  const dump = container.serializeAll();
  assert.ok(dump.includes('守城四日'));
  assert.ok(dump.includes('尋回密函'));
  assert.ok(dump.includes('搜查書房'));
  assert.ok(dump.includes('剩 2 回合'));

  panel.destroy();
});

test('panel handles empty states, standalone renderers, invalid args, and IME draft feedback safely', async () => {
  const { renderCrossingMeter, renderTimelineTrack } = await import('../src/index.mjs');
  const { doc, container } = makeStubDom();
  const emptySheet = createRpgSheet();

  assert.throws(() => createRpgSheetPanel({ sheet: emptySheet }), TypeError);
  assert.throws(() => createRpgSheetPanel({ container }), TypeError);

  const panel = createRpgSheetPanel({ container, sheet: emptySheet, locale: 'en' });
  assert.ok(container.textContent.includes('Your bag is empty'));
  panel.setTab('relations');
  assert.ok(container.textContent.includes('No characters tracked yet'));
  panel.setTab('quests');
  assert.ok(container.textContent.includes('No active quests'));
  panel.setFeedback('Draft ready');
  assert.ok(container.textContent.includes('Draft ready'));
  panel.destroy();

  const meterEl = renderCrossingMeter(doc, { title: 'Balance', segments: [{ label: 'Order', value: 2 }, { label: 'Chaos', value: 2 }] });
  assert.ok(meterEl.serializeAll().includes('50%'));

  const tlEl = renderTimelineTrack(doc, { title: 'Days', nodes: [{ label: 'D1', state: 'past' }, { label: 'D2', state: 'now' }] });
  assert.ok(tlEl.serializeAll().includes('aria-current=step'));
});

test('panel formats equipped slots via slotLabels and keeps demo bundle synced with dist', async () => {
  const { readFileSync } = await import('node:fs');
  const { container } = makeStubDom();
  const sheet = createRpgSheet({
    inventory: {
      items: [{ id: 'coat', name: '長大衣', slot: 'armor' }],
      equipped: { armor: 'coat' },
    },
  });
  const panel = createRpgSheetPanel({ container, sheet, locale: 'zh-Hant', slotLabels: { armor: '防具' } });
  assert.ok(container.textContent.includes('防具: 長大衣'));
  assert.equal(container.textContent.includes('armor: 長大衣'), false);
  panel.destroy();

  const distBuf = readFileSync(new URL('../dist/index.mjs', import.meta.url));
  const demoBuf = readFileSync(new URL('../demo/assets/rpg-sheet-kit.mjs', import.meta.url));
  assert.equal(Buffer.compare(distBuf, demoBuf), 0, 'demo/assets/rpg-sheet-kit.mjs must match dist/index.mjs');
});

test('panel resets inventory filter when last equipped item is unequipped and respects hidden CSS', () => {
  const { doc, container } = makeStubDom();
  const sheet = createRpgSheet({
    inventory: {
      items: [
        { id: 'coat', name: '大衣', category: '裝備', slot: 'armor' },
        { id: 'key', name: '鑰匙', category: '裝備' },
      ],
      equipped: { armor: 'coat' },
    },
  });
  const panel = createRpgSheetPanel({ container, sheet, locale: 'zh-Hant', tabs: ['inventory'] });
  // Switch filter to "Equipped"
  const eqFilter = container.querySelectorAll((n) => n.className === 'hr-sheet__chip' && n.textContent === '裝備中');
  assert.equal(eqFilter.length, 1);
  eqFilter[0].click();
  assert.equal(container.textContent.includes('鑰匙'), false);

  // Unequip last equipped item -> filter bar vanishes, filter MUST reset to All so bag is not falsely empty
  const unequipBtn = container.querySelectorAll((n) => n.dataset.action === 'unequip');
  unequipBtn[0].click();
  assert.ok(container.textContent.includes('大衣'));
  assert.ok(container.textContent.includes('鑰匙'));
  assert.equal(container.textContent.includes('背包裡還沒有物品'), false);

  // Verify [hidden] CSS rules exist for stats and tabs
  const styleText = doc.head.textContent;
  assert.ok(styleText.includes('.hr-sheet__stats[hidden],.hr-sheet__tabs[hidden]{display:none}'));
  panel.destroy();
});
