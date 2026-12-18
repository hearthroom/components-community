// Minimal browser globals and a fake game core for adapter lifecycle tests in Node.
// The engines themselves are stubbed per test file; real rendering is covered by the
// browser replay check, not here.

export function installDom() {
  const doc = new EventTarget();
  doc.hidden = false;
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 3 };
  return {
    hide() { doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); },
    show() { doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); },
  };
}

export function fakeElement() {
  const el = new EventTarget();
  el.clientWidth = 360;
  el.clientHeight = 640;
  el.children = [];
  el.appendChild = (c) => { el.children.push(c); c.parent = el; };
  return el;
}

export function fakeSdk() {
  const handlers = {};
  return {
    on(name, cb) { (handlers[name] ||= []).push(cb); },
    emit(name, payload) { for (const cb of handlers[name] || []) cb(payload); },
    count(name) { return (handlers[name] || []).length; },
  };
}

export function fakeGame(state = { started: true }) {
  const subs = {};
  const dispatched = [];
  return {
    state,
    dispatched,
    assets: { url: (k) => 'https://assets.example/' + k, manifest: () => ({ version: 1, assets: {} }) },
    on(type, cb) { (subs[type] ||= new Set()).add(cb); return () => subs[type].delete(cb); },
    emit(type, e) { for (const cb of subs[type] || []) cb(e); },
    listeners(type) { return (subs[type] || new Set()).size; },
    dispatch(name, args, opts) { dispatched.push([name, args, opts && opts.source]); return { ok: true, events: [] }; },
  };
}
