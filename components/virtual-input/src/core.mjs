// Headless core of official/virtual-input: the action map, key bindings and their
// persistence, axis maths, text-field suppression and control-scheme switching.
// No DOM is touched here; the UI layer feeds it key codes, stick vectors and
// pointer kinds, and reads actions back. Keys are KeyboardEvent.code values
// ('KeyW', 'Space', 'ArrowUp'), so bindings follow the physical key on any layout.

const DIRS = ['up', 'down', 'left', 'right'];
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const CODE = /^[A-Za-z][A-Za-z0-9]{0,31}$/;
const SAVE_VERSION = 1;

const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const fail = (msg) => { throw new TypeError('virtual-input: ' + msg); };

function checkActions(actions) {
  if (!object(actions) || !Object.keys(actions).length) fail('actions must name at least one action');
  const out = {};
  for (const [name, def] of Object.entries(actions)) {
    if (!NAME.test(name)) fail(`action name "${name}"`);
    if (!object(def) || typeof def.label !== 'string') fail(`action "${name}" needs a type and a label`);
    if (def.hint !== undefined && (!object(def.hint) || (def.hint.group !== undefined && !NAME.test(def.hint.group)))) fail(`action "${name}" hint must be { group?, hidden? }`);
    if (def.type === 'axis2d') {
      for (const set of [def.keys, def.altKeys]) {
        if (set !== undefined && (!object(set) || !DIRS.every((d) => set[d] === null || CODE.test(set[d])))) fail(`action "${name}" keys need up, down, left and right`);
      }
    } else if (def.type === 'button') {
      if (!Array.isArray(def.keys) || !def.keys.every((k) => CODE.test(k))) fail(`action "${name}" keys must be a list of key codes`);
    } else if (def.type !== 'pointer2d' && def.type !== 'swipe4') fail(`action "${name}" type "${def.type}"`);
    out[name] = def;
  }
  return out;
}

// Default bindings: button -> [codes]; axis -> {up:[a,b], down:[...], ...} (primary and alternate key).
function defaultBindings(actions) {
  const b = {};
  for (const [name, def] of Object.entries(actions)) {
    // A mouse button binds like a key: Mouse0 is the left button, Mouse2 the right.
    if (def.type === 'button') b[name] = [...def.keys, ...(def.mouse === 'left' ? ['Mouse0'] : def.mouse === 'right' ? ['Mouse2'] : [])];
    if (def.type === 'axis2d') {
      b[name] = {};
      for (const d of DIRS) b[name][d] = [def.keys?.[d] ?? null, def.altKeys?.[d] ?? null];
    }
  }
  return b;
}

const clone = (x) => JSON.parse(JSON.stringify(x));

const NAMED = { Space: 'Space', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', ArrowUp: '↑', ArrowDown: '↓',
  ArrowLeft: '←', ArrowRight: '→', Mouse0: 'Mouse L', Mouse1: 'Mouse M', Mouse2: 'Mouse R', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`' };
/** Display name of a KeyboardEvent.code: the QWERTY name of the physical key. It is data, not translated. */
export function keyLabel(code) {
  if (typeof code !== 'string') return '';
  if (NAMED[code]) return NAMED[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return 'Num ' + m[1];
  if ((m = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code))) return { Shift: 'Shift', Control: 'Ctrl', Alt: 'Alt', Meta: 'Meta' }[m[1]];
  return code;
}

const PREFS = { joystickMode: ['floating', 'fixed'], handedness: ['left-stick', 'right-stick'] };
const DEFAULT_PREFS = { joystickMode: 'floating', handedness: 'left-stick', seenStick: false };
function cleanPrefs(base, patch) {
  const out = { ...base };
  if (!object(patch)) return out;
  for (const [k, allowed] of Object.entries(PREFS)) if (allowed.includes(patch[k])) out[k] = patch[k];
  if (typeof patch.seenStick === 'boolean') out.seenStick = patch.seenStick;
  return out;
}

/** Applies the radial deadzone and keeps the result inside the unit circle. */
export function shapeStick(x, y, deadzone = 0.14) {
  const fx = Number.isFinite(x) ? x : 0, fy = Number.isFinite(y) ? y : 0;
  const m = Math.hypot(fx, fy);
  if (m <= deadzone || m === 0) return { x: 0, y: 0, magnitude: 0 };
  const scaled = Math.min(1, (m - deadzone) / (1 - deadzone));
  return { x: (fx / m) * scaled, y: (fy / m) * scaled, magnitude: scaled };
}

/** True when keystrokes belong to a text field rather than the game. */
export function isTextTarget(el) {
  if (!el || typeof el !== 'object') return false;
  if (el.isContentEditable) return true;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = String(el.type || 'text').toLowerCase();
  return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'color', 'file', 'image'].includes(type);
}

/**
 * @param {{actions: object, storage?: {get(key: string): unknown, set(key: string, value: unknown): unknown}, storageKey?: string,
 *   deadzone?: number, initialScheme?: 'touch' | 'kbm'}} options
 */
export function createInputCore({ actions, storage, storageKey, deadzone = 0.14, initialScheme = 'kbm' }) {
  const defs = checkActions(actions);
  if (storage !== undefined && (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function')) fail('storage needs get and set');
  if (storage && (typeof storageKey !== 'string' || !storageKey)) fail('storageKey is required with storage');
  if (!(deadzone >= 0 && deadzone < 1)) fail('deadzone must be in [0, 1)');
  const defaults = defaultBindings(defs);
  let prefs = { ...DEFAULT_PREFS }, padMaps = {};
  let bindings = clone(defaults), lock = null, scheme = initialScheme === 'touch' ? 'touch' : 'kbm', enabled = true;
  const held = new Set(), sticks = new Map(), listeners = new Map();
  let loadStatus = 'default';

  // A stored value is trusted only where it fits the current action map; anything else keeps the default.
  (function load() {
    if (!storage) return;
    let raw;
    try { raw = storage.get(storageKey); } catch { loadStatus = 'unavailable'; return; }
    if (raw == null) return;
    if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { loadStatus = 'invalid'; return; } }
    if (!object(raw) || raw.v !== SAVE_VERSION || !object(raw.bindings)) { loadStatus = 'invalid'; return; }
    for (const [name, value] of Object.entries(raw.bindings)) {
      const def = defs[name];
      if (!def || def.rebindable === false) continue;
      if (def.type === 'button' && Array.isArray(value) && value.length && value.every((k) => CODE.test(k))) bindings[name] = [...new Set(value)];
      if (def.type === 'axis2d' && object(value) && DIRS.every((d) => Array.isArray(value[d]) && value[d].length === 2 && value[d].every((k) => k === null || CODE.test(k)))) {
        bindings[name] = clone(value);
      }
    }
    if (raw.lock === 'touch' || raw.lock === 'kbm') { lock = raw.lock; scheme = lock; }
    prefs = cleanPrefs(prefs, raw.prefs);
    if (object(raw.padMaps)) padMaps = raw.padMaps;
    loadStatus = 'restored';
  })();

  function emit(event, payload) {
    for (const cb of listeners.get(event) || []) { try { cb(payload); } catch { /* a listener error never breaks input */ } }
  }
  function persist() {
    if (!storage) return;
    try {
      const result = storage.set(storageKey, JSON.stringify({ v: SAVE_VERSION, bindings, lock, prefs, padMaps }));
      if (result && typeof result.then === 'function') result.then(null, () => {});
    } catch { /* storage refused: bindings still apply for this page */ }
  }

  // Every place a key code is bound: [{action, dir|null, slot}].
  function owners(code) {
    const found = [];
    for (const [name, value] of Object.entries(bindings)) {
      if (Array.isArray(value)) value.forEach((k, slot) => { if (k === code) found.push({ action: name, dir: null, slot }); });
      else for (const d of DIRS) value[d].forEach((k, slot) => { if (k === code) found.push({ action: name, dir: d, slot }); });
    }
    return found;
  }
  function readSlot(o) { return o.dir ? bindings[o.action][o.dir][o.slot] : bindings[o.action][o.slot]; }
  function writeSlot(o, code) {
    if (o.dir) bindings[o.action][o.dir][o.slot] = code;
    else if (code === null) bindings[o.action].splice(o.slot, 1);
    else bindings[o.action][o.slot] = code;
  }

  /**
   * Binds `code` to one slot of an action. `target`: {action, dir?, slot?}; dir is required for an axis.
   * With a conflict and no `resolve`, nothing changes and the owners are returned; resolve 'swap'
   * gives them this slot's old key, 'override' unbinds the key from them.
   */
  function rebind(target, code, resolve) {
    const def = object(target) && defs[target.action];
    if (!def || (def.type !== 'button' && def.type !== 'axis2d')) return { status: 'invalid', reason: 'action' };
    if (def.rebindable === false) return { status: 'invalid', reason: 'fixed' };
    if (!CODE.test(code)) return { status: 'invalid', reason: 'key' };
    const slot = Number.isInteger(target.slot) ? target.slot : 0;
    const dir = def.type === 'axis2d' ? target.dir : null;
    if (def.type === 'axis2d' && !DIRS.includes(dir)) return { status: 'invalid', reason: 'dir' };
    if (slot < 0 || slot > (def.type === 'axis2d' ? 1 : bindings[target.action].length)) return { status: 'invalid', reason: 'slot' };
    const me = { action: target.action, dir, slot };
    const previous = slot < (dir ? 2 : bindings[me.action].length) ? readSlot(me) : null;
    if (previous === code) return { status: 'unchanged' };
    const others = owners(code).filter((o) => !(o.action === me.action && o.dir === dir && o.slot === slot));
    if (others.length && resolve !== 'swap' && resolve !== 'override') return { status: 'conflict', with: others.map((o) => ({ ...o })) };
    // Write the new key first so removals from the same button list do not shift this slot.
    if (!dir && slot === bindings[me.action].length) bindings[me.action].push(code); else writeSlot(me, code);
    const removals = [];
    for (const o of others) {
      if (resolve === 'swap' && previous !== null) writeSlot(o, previous);
      else if (o.dir) writeSlot(o, null);
      else removals.push(o);
    }
    for (const o of removals.sort((a, b) => b.slot - a.slot)) {
      const list = bindings[o.action];
      if (list.length > 1) list.splice(o.slot, 1);
      else writeSlot(o, null);
    }
    held.clear();
    persist();
    emit('bindings:change', bindingsSnapshot());
    return { status: 'ok', swapped: resolve === 'swap' ? others.map((o) => ({ ...o })) : [], cleared: resolve === 'override' ? others.map((o) => ({ ...o })) : [] };
  }

  function resetBindings() {
    bindings = clone(defaults);
    padMaps = {};
    held.clear();
    persist();
    emit('bindings:change', bindingsSnapshot());
  }

  function bindingsSnapshot() { return clone(bindings); }

  /** True when the owner of a conflicting key would still have another key after losing this one. */
  function canOverride(owner) {
    const value = object(owner) && bindings[owner.action];
    if (!value) return false;
    if (Array.isArray(value)) return value.filter((k, i) => k !== null && i !== owner.slot).length > 0;
    const slots = value[owner.dir];
    return !!slots && slots.some((k, i) => k !== null && i !== owner.slot);
  }

  function setPrefs(patch) { prefs = cleanPrefs(prefs, patch); persist(); return { ...prefs }; }

  // Rows for the key card: hidden actions left out, actions sharing hint.group merged,
  // consecutive digits shown as a range (1–6).
  function hintRows() {
    const rows = [], byGroup = new Map();
    for (const [name, def] of Object.entries(defs)) {
      if (def.hint?.hidden || (def.type !== 'button' && def.type !== 'axis2d')) continue;
      const value = bindings[name];
      const keys = Array.isArray(value) ? value.slice(0, 1) : ['up', 'left', 'down', 'right'].map((d) => value[d][0]).filter(Boolean);
      const group = def.hint?.group;
      if (group && byGroup.has(group)) { const row = byGroup.get(group); row.actions.push(name); row.raw.push(...keys); continue; }
      const row = { group: group || null, label: def.label, actions: [name], raw: [...keys] };
      if (group) byGroup.set(group, row);
      rows.push(row);
    }
    return rows.map(({ raw, ...row }) => {
      const digits = raw.map((k) => /^Digit(\d)$/.exec(k)?.[1]).map(Number);
      const range = row.group && raw.length > 1 && digits.every((d, i) => Number.isInteger(d) && (i === 0 || d === digits[i - 1] + 1));
      return { ...row, keys: range ? [`${digits[0]}–${digits.at(-1)}`] : raw.map(keyLabel) };
    });
  }

  // Key input from the UI layer. Returns the actions that changed, or [] when suppressed.
  function keyDown(code, { target = null, repeat = false } = {}) {
    noteInput('key');
    if (!enabled) return [];
    if (code !== 'Escape' && isTextTarget(target)) return [];
    if (held.has(code)) return [];
    held.add(code);
    const hit = owners(code);
    const changed = [];
    for (const o of hit) {
      if (o.dir) changed.push({ type: 'axis', action: o.action, value: axis(o.action) });
      else if (!repeat && pressedBy(o.action, code)) changed.push({ type: 'action', action: o.action, pressed: true });
    }
    for (const c of changed) emit(c.type, c);
    return changed;
  }
  function keyUp(code) {
    if (!held.delete(code)) return [];
    const changed = [];
    for (const o of owners(code)) {
      if (o.dir) changed.push({ type: 'axis', action: o.action, value: axis(o.action) });
      else if (!pressed(o.action)) changed.push({ type: 'action', action: o.action, pressed: false });
    }
    for (const c of changed) emit(c.type, c);
    return changed;
  }
  // True when `code` is the first held key of this button (so a second key does not fire twice).
  function pressedBy(action, code) { return bindings[action].filter((k) => held.has(k)).length === 1 && held.has(code); }

  /** Virtual stick from the touch layer, raw vector in [-1, 1]; screen y grows downward. */
  function setStick(action, x, y, zone = deadzone) {
    if (defs[action]?.type !== 'axis2d') return;
    sticks.set(action, shapeStick(x, y, zone));
    const c = { type: 'axis', action, value: axis(action) };
    emit('axis', c);
    return c.value;
  }
  function releaseStick(action) { return setStick(action, 0, 0); }

  /** Virtual button from the touch layer. */
  function setButton(action, down) {
    if (defs[action]?.type !== 'button') return;
    const key = '\u0000touch:' + action;
    const was = pressed(action);
    if (down) held.add(key); else held.delete(key);
    if (was !== pressed(action)) emit('action', { type: 'action', action, pressed: pressed(action) });
  }

  function axis(action) {
    const def = defs[action];
    if (def?.type !== 'axis2d') return { x: 0, y: 0, magnitude: 0 };
    const stick = sticks.get(action);
    if (stick && stick.magnitude > 0) return { ...stick };
    const on = (d) => bindings[action][d].some((k) => k !== null && held.has(k));
    const x = (on('right') ? 1 : 0) - (on('left') ? 1 : 0), y = (on('down') ? 1 : 0) - (on('up') ? 1 : 0);
    const m = Math.hypot(x, y);
    return m ? { x: x / m, y: y / m, magnitude: 1 } : { x: 0, y: 0, magnitude: 0 };
  }
  function pressed(action) {
    if (defs[action]?.type !== 'button' || !enabled) return false;
    return held.has('\u0000touch:' + action) || bindings[action].some((k) => held.has(k));
  }

  // Which device the player used last. A locked scheme stays until unlocked.
  function noteInput(kind) {
    const next = kind === 'gamepad' ? 'gamepad' : kind === 'touch' ? 'touch' : kind === 'key' || kind === 'mouse' ? 'kbm' : null;
    if (!next || lock || next === scheme) return;
    scheme = next;
    held.clear(); sticks.clear();
    emit('scheme:change', { scheme });
  }
  function lockScheme(value) {
    const next = value === 'touch' || value === 'kbm' ? value : null;
    lock = next;
    if (next && next !== scheme) { scheme = next; held.clear(); sticks.clear(); emit('scheme:change', { scheme }); }
    persist();
  }

  function setEnabled(value) {
    enabled = !!value;
    if (!enabled) { held.clear(); sticks.clear(); }
  }
  // Release everything, e.g. when the page loses focus and key-up events will never arrive.
  function releaseAll() { held.clear(); sticks.clear(); }

  function on(event, cb) {
    if (typeof cb !== 'function') fail('listener must be a function');
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(cb);
    return () => listeners.get(event)?.delete(cb);
  }

  function snapshot() {
    const axes = {}, buttons = {};
    for (const [name, def] of Object.entries(defs)) {
      if (def.type === 'axis2d') { const a = axis(name); axes[name] = { x: a.x, y: a.y }; }
      if (def.type === 'button') buttons[name] = pressed(name);
    }
    return { scheme, axes, buttons };
  }

  return Object.freeze({
    get scheme() { return scheme; },
    get locked() { return lock; },
    get enabled() { return enabled; },
    loadStatus,
    actions: defs,
    padMaps: () => clone(padMaps),
    savePadMap(family, map) {
      if (map) padMaps[family] = clone(map);
      else delete padMaps[family];
      persist();
      emit('bindings:change', bindingsSnapshot());
    },
    axis, pressed, keyDown, keyUp, setStick, releaseStick, setButton,
    bindings: bindingsSnapshot, defaults: () => clone(defaults), rebind, resetBindings, canOverride, hintRows,
    prefs: () => ({ ...prefs }), setPrefs,
    noteInput, lockScheme, setEnabled, releaseAll, on, snapshot,
  });
}
