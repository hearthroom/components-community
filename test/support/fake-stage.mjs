// The parts of the play page's shell that the engines' "Back to game" entry touches: a small DOM,
// and a stage that tells the card things in the same order as the real shell.
class El extends EventTarget {
  constructor(tag = 'div') { super(); this.tag = tag; this.childNodes = []; this.parentNode = null; this.attrs = {}; this.className = ''; this.style = {}; this.clientWidth = 360; this.clientHeight = 640; this.own = ''; }
  get children() { return this.childNodes; }
  set children(list) { this.childNodes = list; }
  get firstElementChild() { return this.childNodes[0] ?? null; }
  get textContent() { return this.own + this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.own = String(v); }
  set innerHTML(v) { this.childNodes = []; const c = new El('svg'); c.html = v; this.append(c); }
  set outerHTML(v) { this.html = v; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  append(...nodes) { for (const n of nodes) { const c = typeof n === 'string' ? Object.assign(new El('#text'), { own: n }) : n; c.parentNode?.removeChild?.(c); c.parentNode = this; this.childNodes.push(c); } }
  appendChild(n) { this.append(n); return n; }
  before(n) { n.parentNode?.removeChild(n); n.parentNode = this.parentNode; this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 0, n); }
  removeChild(n) { this.childNodes = this.childNodes.filter((c) => c !== n); n.parentNode = null; return n; }
  remove() { this.parentNode?.removeChild(this); }
  contains(n) { for (let at = n; at; at = at.parentNode) if (at === this) return true; return false; }
  focus() { globalThis.document.activeElement = this; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  *all() { for (const c of this.childNodes) { yield c; yield* c.all(); } }
  querySelector(sel) {
    const match = (n) => sel.startsWith('[data-chat=') ? n.attrs['data-chat'] === sel.slice(12, -2) : sel.startsWith('.') ? n.className.split(' ').includes(sel.slice(1)) : n.tag === sel;
    for (const n of this.all()) if (match(n)) return n;
    return null;
  }
}

/** Call after installDom(). */
export function fakeStage({ locale = 'en' } = {}) {
  const doc = globalThis.document, body = new El('body'), head = new El('head');
  const chat = new El(), composer = new El(), box = new El();
  chat.setAttribute('data-chat', 'root'); composer.setAttribute('data-chat', 'composer');
  body.append(chat, box); chat.append(composer);
  Object.assign(doc, {
    body, head, documentElement: body, activeElement: null,
    createElement: (tag) => new El(tag),
    getElementById: (id) => { for (const root of [head, body]) for (const n of root.all()) if (n.id === id) return n; return null; },
    querySelector: (sel) => body.querySelector(sel),
  });
  const handlers = {};
  let state = 'closed';
  const set = (next) => { state = next; box.setAttribute('data-stage', next); };
  const emit = (name, payload) => { for (const cb of (handlers[name] || []).slice()) cb(payload); };
  set('closed');
  const sdk = {
    on(name, cb) { (handlers[name] ||= []).push(cb); },
    emit,
    user: { get: () => ({ locale }) },
    stage: { opened: [], open(mode = 'content') { sdk.stage.opened.push(mode); set(mode); }, close() { set('closed'); }, el: () => box, visible: () => state !== 'closed' },
  };
  const root = new El();
  box.append(root);
  const entries = () => [...body.all()].filter((n) => n.className.split(' ').includes('hr-game-resume'));
  return {
    sdk, box, root, chat, composer, head, entries,
    listeners: () => Object.values(handlers).flat().length,
    button: () => entries()[0]?.querySelector('button') ?? null,
    // The player's back button, and turning to another chat, as the shell does them.
    back() { sdk.stage.close(); emit('stage:close'); },
    switchChat() { if (state !== 'closed') { sdk.stage.close(); emit('stage:close'); } emit('conversation:switch', { conversationId: 'c2' }); },
    // What any published game-barrier leaves in the page once a card creates one.
    barrier() { const s = new El('style'); s.id = 'hr-game-barrier-css'; head.append(s); },
  };
}

export const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
