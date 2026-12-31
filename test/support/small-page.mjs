// A page just big enough to run a DOM card in Node: elements, markup, selectors, clicks. Nothing is
// laid out: every box is a phone wide and has no height of its own.
const VOID = new Set(['img', 'input', 'br', 'hr', 'path', 'use']);
const decode = (s) => s.replace(/&(lt|gt|quot|amp|#39);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', amp: '&', '#39': "'" })[k]);

/** Splits at `ch` outside brackets and quotes. */
function cut(text, ch) {
  const out = ['']; let depth = 0, quote = '';
  for (const c of text) {
    if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if ('(['.includes(c)) depth++; else if (')]'.includes(c)) depth--;
    if (!depth && !quote && c === ch) out.push(''); else out[out.length - 1] += c;
  }
  return out;
}
function one(el, part) {
  for (const [, id, cls, attr, value, pseudo, inner, tag] of part.matchAll(/#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]|:([\w-]+)(?:\(((?:[^()]|\([^()]*\))*)\))?|(\*|[\w-]+)/g)) {
    if (id && el.id !== id) return false;
    if (cls && !el.classList.contains(cls)) return false;
    if (attr && (!el.hasAttribute(attr) || (value !== undefined && el.getAttribute(attr) !== value))) return false;
    if (tag && tag !== '*' && el.localName !== tag) return false;
    if (pseudo === 'not' && el.matches(inner)) return false;
    if (pseudo === 'disabled' && !el.disabled) return false;
    if (pseudo && !['not', 'disabled'].includes(pseudo)) throw new Error(`small-page: :${pseudo}`);
  }
  return true;
}
function fits(el, selector) {
  const parts = cut(selector.trim().replace(/\s*>\s*/g, ' >'), ' ').filter(Boolean);
  const up = (e, i) => {
    const direct = parts[i].startsWith('>');
    if (!one(e, direct ? parts[i].slice(1) : parts[i])) return false;
    if (!i) return true;
    for (let p = e.parentElement; p; p = p.parentElement) { if (up(p, i - 1)) return true; if (direct) return false; }
    return false;
  };
  return up(el, parts.length - 1);
}

class Node extends EventTarget {
  parentElement = null;
  get parentNode() { return this.parentElement; }
  get isConnected() { return Boolean(this.parentElement?.isConnected); }
  get ownerDocument() { return globalThis.document; }
  remove() { const p = this.parentElement; if (p) p.childNodes = p.childNodes.filter((x) => x !== this); this.parentElement = null; }
}
class Text extends Node { constructor(data) { super(); this.data = String(data); } get textContent() { return this.data; } }
export class Element extends Node {
  childNodes = []; attrs = new Map(); scrollTop = 0; scrollLeft = 0; clientWidth = 390; clientHeight = 760; offsetWidth = 390; offsetHeight = 0; scrollHeight = 0; scrollWidth = 390;
  constructor(tag) { super(); this.localName = tag; this.tagName = tag.toUpperCase(); this.typed = null; const props = {}; this.style = Object.assign(props, { setProperty(k, v) { props[k] = v; }, removeProperty(k) { delete props[k]; } }); }
  getAttribute(k) { return this.attrs.get(k) ?? null; } setAttribute(k, v) { this.attrs.set(k, String(v)); } hasAttribute(k) { return this.attrs.has(k); } removeAttribute(k) { this.attrs.delete(k); }
  toggleAttribute(k, on = !this.attrs.has(k)) { if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }
  get dataset() { const el = this, key = (k) => 'data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()); return new Proxy({}, { get: (_, k) => el.attrs.get(key(k)), set: (_, k, v) => { el.attrs.set(key(k), String(v)); return true; }, deleteProperty: (_, k) => el.attrs.delete(key(k)) || true, has: (_, k) => el.attrs.has(key(k)) }); }
  get classList() { const el = this, all = () => el.className.split(/\s+/).filter(Boolean); return { contains: (c) => all().includes(c), add: (...c) => { el.className = [...new Set([...all(), ...c])].join(' '); }, remove: (...c) => { el.className = all().filter((x) => !c.includes(x)).join(' '); }, toggle(c, on = !this.contains(c)) { if (on) this.add(c); else this.remove(c); return on; } }; }
  get children() { return this.childNodes.filter((x) => x instanceof Element); }
  get firstElementChild() { return this.children[0] ?? null; } get lastElementChild() { return this.children.at(-1) ?? null; } get firstChild() { return this.childNodes[0] ?? null; }
  get content() { return this; }
  put(list, at = this.childNodes.length) { const nodes = list.map((x) => (x instanceof Node ? x : new Text(x))); for (const n of nodes) { n.remove(); n.parentElement = this; } this.childNodes.splice(at, 0, ...nodes); }
  append(...x) { this.put(x); } prepend(...x) { this.put(x, 0); } appendChild(x) { this.put([x]); return x; }
  insertBefore(x, y) { x.remove(); this.put([x], y ? this.childNodes.indexOf(y) : undefined); return x; }
  before(...x) { const p = this.parentElement; p.put(x, p.childNodes.indexOf(this)); } after(...x) { const p = this.parentElement; p.put(x, p.childNodes.indexOf(this) + 1); }
  replaceChildren(...x) { for (const n of this.childNodes) n.parentElement = null; this.childNodes = []; this.put(x); }
  replaceWith(...x) { this.before(...x); this.remove(); }
  get textContent() { return this.childNodes.map((x) => x.textContent).join(''); } set textContent(v) { this.replaceChildren(...(v === '' || v == null ? [] : [String(v)])); }
  get innerText() { return this.textContent; }
  set innerHTML(html) {
    this.replaceChildren(); let at = this;
    for (const [, end, tag, attrs, self, text] of String(html).matchAll(/<(\/)?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/)?>|([^<]+)/g)) {
      if (text !== undefined) { at.append(decode(text)); continue; }
      if (end) { for (let p = at; p && p !== this.parentElement; p = p.parentElement) if (p !== this && p.localName === tag.toLowerCase()) { at = p.parentElement; break; } continue; }
      const el = new Element(tag.toLowerCase());
      for (const [, k, a, b, c] of attrs.matchAll(/([^\s=]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) el.setAttribute(k, decode(a ?? b ?? c ?? ''));
      at.append(el); if (!self && !VOID.has(el.localName)) at = el;
    }
  }
  get outerHTML() { return `<${this.localName}${[...this.attrs].map(([k, v]) => ` ${k}="${v}"`).join('')}>${this.childNodes.map((x) => x.outerHTML ?? x.data).join('')}</${this.localName}>`; }
  matches(s) { return cut(s, ',').some((x) => fits(this, x)); }
  closest(s) { for (let e = this; e; e = e.parentElement) if (e.matches(s)) return e; return null; }
  contains(x) { for (let e = x; e; e = e.parentElement) if (e === this) return true; return false; }
  querySelectorAll(s) { return this.children.flatMap((c) => [...(c.matches(s) ? [c] : []), ...c.querySelectorAll(s)]); }
  querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 0, width: 390, height: 0 }; }
  getClientRects() { return []; } animate() { return { finished: Promise.resolve(), cancel() {} }; } scrollIntoView() {} scrollTo() {} setPointerCapture() {} setSelectionRange() {}
  focus() { document.activeElement = this; } blur() { if (document.activeElement === this) document.activeElement = document.body; }
  get value() { return this.typed ?? this.getAttribute('value') ?? ''; } set value(v) { this.typed = String(v); }
  /** A tap as the page sees it: every parent hears it. A button that is off, or in what is inert, hears nothing. */
  click() { if (this.disabled || this.closest('[inert]')) return; const e = new Event('click', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'target', { value: this }); for (let p = this; p; p = p.parentElement) p.dispatchEvent(e); }
  dispatchEvent(e) { if (!Object.hasOwn(e, 'target')) Object.defineProperty(e, 'target', { value: this }); for (const f of [...(this.heard?.[e.type] ?? [])]) f.call(this, e); return !e.defaultPrevented; }
  addEventListener(type, f) { ((this.heard ??= {})[type] ??= new Set()).add(f); }
  removeEventListener(type, f) { this.heard?.[type]?.delete(f); }
}
for (const [prop, attr] of [['id', 'id'], ['className', 'class'], ['lang', 'lang'], ['title', 'title'], ['src', 'src'], ['type', 'type'], ['placeholder', 'placeholder']]) Object.defineProperty(Element.prototype, prop, { get() { return this.getAttribute(attr) ?? ''; }, set(v) { this.setAttribute(attr, v); } });
for (const k of ['hidden', 'disabled', 'inert']) Object.defineProperty(Element.prototype, k, { get() { return this.hasAttribute(k); }, set(v) { this.toggleAttribute(k, Boolean(v)); } });

/** Puts the page in place of the globals a card uses; `undo()` takes it away again. saved: what the
 * browser keeps, to open a second page of the same player. */
export function smallPage(saved = new Map()) {
  const html = new Element('html'), head = new Element('head'), body = new Element('body'), kept = new Map(), timers = new Set();
  Object.defineProperty(html, 'isConnected', { value: true }); html.append(head, body);
  const doc = Object.assign(new EventTarget(), { documentElement: html, head, body, activeElement: body, hidden: false, visibilityState: 'visible', createElement: (t) => new Element(t), createElementNS: (_, t) => new Element(t), createTextNode: (t) => new Text(t), querySelector: (s) => html.querySelector(s), querySelectorAll: (s) => html.querySelectorAll(s), getElementById: (id) => html.querySelector('#' + id) });
  class Watch { observe() {} unobserve() {} disconnect() {} }
  const every = globalThis.setInterval, set = {
    document: doc, HTMLElement: Element, Element, Node, ResizeObserver: Watch, MutationObserver: Watch, IntersectionObserver: Watch, CSS: { escape: (x) => x },
    localStorage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k) },
    getComputedStyle: () => new Proxy({}, { get: (_, k) => (k === 'getPropertyValue' ? () => '' : '0px') }), matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    requestAnimationFrame: (f) => setTimeout(() => f(Date.now()), 0), cancelAnimationFrame: clearTimeout, innerWidth: 390, innerHeight: 760, devicePixelRatio: 2, getSelection: () => null,
    setInterval: (...a) => { const t = every(...a); timers.add(t); return t; },
  };
  set.window = Object.assign(new EventTarget(), set); doc.defaultView = set.window; set.visualViewport = undefined;
  for (const [k, value] of Object.entries(set)) { kept.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); }
  return { body, undo() { for (const t of timers) clearInterval(t); for (const [k, d] of kept) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } };
}
