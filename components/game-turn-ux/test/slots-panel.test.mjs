// The save panel drawn on a small stand-in for the page: what a failed action shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../game-core/src/index.mjs';
import { definition, fixture } from '../../game-core/conformance/fixture.mjs';
import { createTurnUx } from '../src/index.mjs';

function page({ clipboard } = {}) {
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(), className: '', hidden: false, lang: '', id: '', textContent: '', innerHTML: '',
      disabled: false, type: '', open: false, style: {}, dataset: {}, attributes: {}, children: [], parentNode: null, ownerDocument: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } },
      appendChild(n) { this.append(n); return n; },
      prepend(...nodes) { for (const n of nodes.reverse()) { n.parentNode = this; this.children.unshift(n); } },
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
      remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; } },
      contains(n) { return Boolean(n) && this.findAll((x) => x === n).length > 0; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener() {},
      click() { for (const fn of listeners.get('click') || []) fn(); },
      focus() {},
      findAll(pred) { const out = []; const walk = (node) => { if (pred(node)) out.push(node); for (const c of node.children) walk(c); }; walk(this); return out; },
      querySelectorAll(sel) {
        const m = /^\[data-action="(.+)"\]$/.exec(sel);
        return this.findAll((n) => n !== this && (m ? n.dataset.action === m[1] : n.tagName === sel.toUpperCase()));
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
    };
    return el;
  };
  const head = makeEl('head');
  const selection = { ranges: [], removeAllRanges() { this.ranges = []; }, addRange(r) { this.ranges.push(r); } };
  const doc = {
    head, activeElement: null,
    defaultView: { navigator: clipboard ? { clipboard } : {}, getSelection: () => selection },
    createRange: () => ({ node: null, selectNodeContents(n) { this.node = n; } }),
    execCommand: () => false,
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    createElement(tag) { const el = makeEl(tag); el.ownerDocument = doc; return el; },
  };
  head.ownerDocument = doc;
  return { doc, container: doc.createElement('div') };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test('a save the stage refuses for its key count says the slots are full, with a report the player can copy', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'panel', slots: true });
  await game.save.restore();
  assert.equal(game.save.startNew('panel'), true);
  await game.save.checkpoint();
  // The stage holds fewer keys than the panel counts on (its own count, the card's keys).
  const set = f.sdk.save.set;
  f.sdk.save.set = async (key, value) => {
    if (!f.stored.has(key)) throw Object.assign(new Error('too many save keys'), { code: 'INVALID_ARGS' });
    return set(key, value);
  };
  let copied = '';
  const { container } = page({ clipboard: { async writeText(v) { copied = v; } } });
  const ux = createTurnUx({ game, sdk: f.sdk, locale: 'en' });
  ux.renderSlots(container);
  container.findAll((n) => n.dataset?.action === 'save-new')[0].click();
  for (let i = 0; i < 20 && !container.findAll((n) => n.className === 'hr-slots-error').length; i++) await settle();
  const said = container.findAll((n) => n.className === 'hr-slots-error')[0];
  assert.equal(said?.textContent, ux.slotsText.failFull, 'the slots are full, not a failed write');
  const details = container.findAll((n) => n.className === 'hr-turn-error')[0];
  assert.equal(details?.tagName, 'DETAILS');
  assert.equal(details.children[0].textContent, 'Error code HR-SLOTS-FULL');
  const report = details.children.find((n) => n.tagName === 'PRE');
  assert.ok(report.textContent.startsWith('HR-SLOTS-FULL\n'));
  assert.match(report.textContent, /error: INVALID_ARGS/);
  assert.match(report.textContent, /exception: Error: too many save keys/);
  assert.match(report.textContent, /component: game-turn-ux /);
  details.findAll((n) => n.dataset?.action === 'copy-report')[0].click();
  await settle();
  assert.equal(copied, report.textContent);
  assert.equal(details.findAll((n) => n.className === 'hr-turn-copied')[0].textContent, 'Copied');
  ux.dispose();
});

// QA 12-20 (picker #11): with every slot used and nothing being played, the notice says a slot
// must go to start a new game; the error line of a refused New game said the same thing about
// saving. The same action says the same sentence.
test('a new game refused because the slots are full says what the notice says: delete one to start a new game', async () => {
  const f = fixture();
  const game = createGame(definition(), f.sdk, { seed: 'panel-new', slots: true });
  await game.save.restore();
  const slots = Object.create(game.slots);
  slots.usage = () => ({ ...game.slots.usage(), freeSlots: 0, legacyKeys: 0 });
  slots.startNew = async () => { throw Object.assign(new Error('No free save slot'), { code: 'slots_full' }); };
  const shown = Object.create(game);
  Object.defineProperty(shown, 'slots', { value: slots });
  const { container } = page();
  const ux = createTurnUx({ game: shown, sdk: f.sdk, locale: 'zh-Hant' });
  ux.renderSlots(container);
  const notice = () => container.findAll((n) => n.className === 'hr-slots-note')[0]?.textContent;
  assert.equal(notice(), ux.slotsText.fullNew);
  container.findAll((n) => n.dataset?.action === 'new-game')[0].click();
  for (let i = 0; i < 20 && !container.findAll((n) => n.className === 'hr-slots-error').length; i++) await settle();
  assert.equal(container.findAll((n) => n.className === 'hr-slots-error')[0]?.textContent, ux.slotsText.fullNew);
  assert.equal(notice(), ux.slotsText.fullNew);
  ux.dispose();
});
