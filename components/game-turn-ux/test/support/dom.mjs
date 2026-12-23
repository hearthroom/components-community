// The few DOM calls the bar makes, without a browser.
export function fakeDom({ clipboard, execCommand } = {}) {
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      hidden: false,
      lang: '',
      id: '',
      textContent: '',
      innerHTML: '',
      dataset: {},
      attributes: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      append(...nodes) {
        for (const n of nodes) {
          n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) {
        this.append(n);
        return n;
      },
      prepend(...nodes) {
        for (const n of nodes.reverse()) {
          n.parentNode = this;
          this.children.unshift(n);
        }
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn();
      },
      findAll(pred) {
        const out = [];
        const walk = (node) => {
          if (pred(node)) out.push(node);
          for (const c of node.children) walk(c);
        };
        walk(this);
        return out;
      },
    };
    return el;
  };
  const head = makeEl('head');
  const selection = { ranges: [], removeAllRanges() { this.ranges = []; }, addRange(r) { this.ranges.push(r); } };
  const doc = {
    head,
    defaultView: { navigator: clipboard ? { clipboard } : {}, getSelection: () => selection },
    createRange: () => ({ node: null, selectNodeContents(n) { this.node = n; } }),
    execCommand: (cmd) => (execCommand ? execCommand(cmd) : false),
    selection,
    getElementById: (id) => head.children.find((c) => c.id === id) || null,
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  head.ownerDocument = doc;
  const container = doc.createElement('div');
  return { doc, container };
}
