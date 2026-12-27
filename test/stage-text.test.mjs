import test from 'node:test';
import assert from 'node:assert/strict';
import { createStageText } from '../shared/stage-text.mjs';

function fire(target, type, fields = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  target.dispatchEvent(event);
  return event;
}

// Only emulate the DOM operations used here. The browser fixture exercises real focus and IME.
function fixture() {
  const viewport = Object.assign(new EventTarget(), { offsetTop: 0, height: 640 });
  const doc = { defaultView: { visualViewport: viewport }, documentElement: { lang: 'zh-Hant' } };
  doc.createElement = tag => {
    const node = Object.assign(new EventTarget(), {
      tag, ownerDocument: doc, style: {}, children: [], isConnected: true,
      setAttribute(key, value) { this[key] = value; },
      append(...children) {
        for (const child of children) { child.parentNode = this; this.children.push(child); }
      },
      remove() {
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
      },
      contains(target) {
        return this === target || this.children.some(child => child.contains(target));
      },
      focus() {
        const previous = doc.activeElement;
        if (previous === this) return;
        for (let el = previous; el; el = el.parentNode) fire(el, 'focusout', { relatedTarget: this });
        doc.activeElement = this;
        for (let el = this; el; el = el.parentNode) fire(el, 'focusin', { relatedTarget: previous });
      },
      getBoundingClientRect: () => ({ top: 0, bottom: 640, height: 640 }),
    });
    return node;
  };
  const root = doc.createElement('div');
  const draft = doc.createElement('input');
  draft.value = '尚未送出的草稿';
  draft.focus();
  const events = [], editing = [];
  const api = createStageText({ root, onEvent: ev => events.push(ev), onEditing: on => editing.push(on) });
  const find = (tag, node = root) => node.children.flatMap(child =>
    [...(child.tag === tag ? [child] : []), ...find(tag, child)]);
  return { api, root, doc, viewport, draft, events, editing, find };
}

test('opening is synchronous, composing Enter is native, only a separate submit sends', () => {
  const { api, doc, draft, events, editing } = fixture();
  api.open({ value: 'A', label: '姓名' });
  const field = doc.activeElement;
  assert.notEqual(field, draft);
  assert.equal(field.value, 'A');
  assert.deepEqual(editing, [true]);
  fire(field, 'compositionstart');
  field.value = 'Azhu';
  fire(field, 'input', { isComposing: true });
  assert.equal(fire(field, 'keydown', { key: 'Enter' }).defaultPrevented, false);
  field.value = 'A燈塔';
  fire(field, 'input', { isComposing: true });
  assert.deepEqual(events, []);
  fire(field, 'compositionend');
  fire(field, 'input');
  fire(field, 'keydown', { key: 'Enter', keyCode: 229 });
  assert.deepEqual(events, [{ type: 'change', value: 'A燈塔' }]);
  const submitted = fire(field, 'keydown', { key: 'Enter' });
  assert.equal(submitted.cancelBubble, true);
  fire(field, 'keydown', { key: 'Enter' });
  assert.deepEqual(events.at(-1), { type: 'submit', value: 'A燈塔' });
  assert.equal(events.length, 2);
  assert.deepEqual(editing, [true, false]);
  assert.equal(doc.activeElement, draft);
  assert.equal(draft.value, '尚未送出的草稿');
});

test('paste and dictation follow actual edits, Escape cancels to the initial value', () => {
  const { api, doc, events, root } = fixture();
  api.open({ value: '原名' });
  const field = doc.activeElement;
  for (const value of ['霧鯨', '霧鯨', '', '霧鯨']) {
    field.value = value;
    fire(field, 'input', { inputType: 'insertFromPaste' });
  }
  fire(field, 'keydown', { key: 'Escape', isComposing: true });
  assert.equal(root.contains(field), true);
  fire(field, 'keydown', { key: 'Escape' });
  assert.deepEqual(events.map(x => x.value), ['霧鯨', '', '霧鯨', '原名']);
  assert.equal(events.at(-1).type, 'cancel');
  assert.equal(root.children.length, 0);
});

test('focus within the bar stays captured, leaving releases without stealing focus on teardown', () => {
  const { api, doc, events, editing, find } = fixture();
  api.open({ submitLabel: 'Choose', cancelLabel: 'Back' });
  const field = doc.activeElement;
  const button = find('button').find(el => el.textContent === 'Choose');
  button.focus();
  assert.deepEqual(editing, [true]);
  const outside = doc.createElement('button');
  outside.focus();
  assert.deepEqual(editing, [true, false]);
  field.focus();
  button.focus();
  fire(button, 'click');
  assert.deepEqual(events, [{ type: 'submit', value: '' }]);
  api.open();
  outside.focus();
  api.destroy();
  assert.equal(doc.activeElement, outside);
  assert.deepEqual(editing, [true, false, true, false, true, false]);
});

test('reopen, close and destroy discard late events and viewport listeners', () => {
  const { api, root, doc, draft, events, editing, viewport } = fixture();
  api.open();
  const stale = doc.activeElement;
  fire(stale, 'compositionstart');
  api.open({ value: 'new' });
  const fresh = doc.activeElement;
  assert.notEqual(stale, fresh);
  assert.equal(root.contains(stale), false);
  stale.value = 'late';
  fire(stale, 'compositionend');
  fire(stale, 'keydown', { key: 'Enter' });
  viewport.height = 400;
  fire(viewport, 'resize');
  const bar = root.children[0];
  assert.equal(bar.style.bottom, '240px');
  api.close();
  viewport.height = 300;
  fire(viewport, 'resize');
  assert.equal(bar.style.bottom, '240px');
  assert.equal(doc.activeElement, draft);
  api.open();
  api.destroy();
  api.destroy();
  api.open();
  api.show({ text: 'late' });
  assert.equal(root.children.length, 0);
  assert.deepEqual(events, []);
  assert.deepEqual(editing, [true, false, true, false, true, false]);
});

test('native display updates as plain text without changing input or draft', () => {
  const { api, root, doc } = fixture();
  api.show({ text: '漢字' });
  const display = root.children[0];
  api.open({ value: 'text' });
  const field = doc.activeElement;
  api.show({ text: '<b>霧鯨</b>\n한글', position: 'bottom' });
  assert.equal(display.textContent, '<b>霧鯨</b>\n한글');
  assert.equal(display.children.length, 0);
  assert.equal(doc.activeElement, field);
  api.hide();
  assert.equal(root.contains(display), false);
  assert.equal(root.contains(field), true);
  api.destroy();
  assert.equal(root.children.length, 0);
});

test('keyboard cancel also works from the action buttons, without triggering game keys', () => {
  const { api, events, find, doc, draft } = fixture();
  api.open({ value: 'initial' });
  const button = find('button')[0];
  button.focus();
  fire(button, 'keydown', { key: 'Escape' });
  assert.deepEqual(events, [{ type: 'cancel', value: 'initial' }]);
  assert.equal(doc.activeElement, draft);
});

test('focus restoration may open another editor without releasing its keys', () => {
  const { api, draft, editing, doc } = fixture();
  api.open();
  draft.addEventListener('focusin', () => api.open({ value: 'next' }), { once: true });
  api.close();
  assert.equal(doc.activeElement.value, 'next');
  assert.deepEqual(editing, [true, false, true]);
  api.destroy();
  assert.deepEqual(editing, [true, false, true, false]);
});

test('closing does not steal focus from a control selected by onEditing', () => {
  const { doc, root } = fixture();
  const outside = doc.createElement('button');
  const api = createStageText({ root, onEditing: active => { if (!active) outside.focus(); } });
  api.open();
  api.close();
  assert.equal(doc.activeElement, outside);
});
