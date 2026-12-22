// A small stand-in for the page: enough DOM for the status bar and the save panel.
export function page({ clipboard } = {}) {
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(), className: '', hidden: false, lang: '', id: '', textContent: '', innerHTML: '',
      disabled: false, type: '', open: false, style: {}, dataset: {}, attributes: {}, children: [], parentNode: null, ownerDocument: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } },
      appendChild(n) { this.append(n); return n; },
      insertBefore(n, before) { n.parentNode = this; this.children.splice(this.children.indexOf(before), 0, n); return n; },
      prepend(...nodes) { for (const n of nodes.reverse()) { n.parentNode = this; this.children.unshift(n); } },
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
      remove() { if (this.parentNode) { this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; } },
      contains(n) { return Boolean(n) && this.findAll((x) => x === n).length > 0; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener() {},
      click() { if (!this.disabled) this.fire('click'); },
      fire(type, event = {}) { for (const fn of listeners.get(type) || []) fn(event); },
      focus() { this.ownerDocument.activeElement = this; },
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
