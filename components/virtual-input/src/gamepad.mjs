import { shapeStick } from './core.mjs';

// Standard indices denote positions. A generic "Wireless Controller" is ambiguous.
export function padFamily(id = '') {
  if (/\b(?:dualsense|dualshock|playstation|054c)\b/i.test(id)) return 'playstation';
  if (/\b(?:nintendo|switch pro|057e)\b/i.test(id) || /^Pro Controller$/i.test(id)) return 'nintendo';
  if (/\b(?:xbox|xinput|045e)\b/i.test(id)) return 'xbox';
  return 'generic';
}

const faces = {
  xbox: ['A','B','X','Y','LB','RB','LT','RT','View','Menu','LS','RS'],
  playstation: ['×','○','□','△','L1','R1','L2','R2','Share','Options','L3','R3'],
  nintendo: ['B','A','Y','X','L','R','ZL','ZR','−','+','LS','RS'],
  generic: ['↓','→','←','↑','L1','R1','L2','R2','Select','Start','L3','R3'],
};
const icons = { A:'Ⓐ', B:'Ⓑ', X:'Ⓧ', Y:'Ⓨ', '↓':'⇩', '→':'⇨', '←':'⇦', '↑':'⇧' };
export function padButton(family, index) {
  const label = (faces[family] ?? faces.generic)[index];
  return label ? { index, label, icon: icons[label] ?? (index < 4 ? label : '〔' + label + '〕') } : null;
}

// Menus have digital steps even on an analog stick. Do not replay missed frames.
export function menuStep() {
  let held = null, next = 0;
  return (x, y, time) => {
    if (Math.max(Math.abs(x), Math.abs(y)) < (held ? .3 : .5)) return held = null;
    const dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down');
    if (held === dir && time < next) return null;
    next = time + (held === dir ? 130 : 350);
    return held = dir;
  };
}

const valid = i => Number.isInteger(i) && i >= 0 && i < 12;
const idle = { x:0, y:0, bits:0 };
function read(pad, zone) {
  const down = i => !!pad.buttons[i]?.pressed;
  let x = +down(15) - down(14), y = +down(13) - down(12);
  if (!x && !y) ({ x, y } = shapeStick(pad.axes[0], pad.axes[1], zone));
  else ({ x, y } = shapeStick(x, y, 0));
  let bits = 0;
  for (let i = 0; i < 12; i++) if (down(i)) bits |= 1 << i;
  return { id:pad.id, index:pad.index, x, y, bits };
}

export function createPad(core, { axis, buttons = {}, deadzone = .2 }, route = () => false) {
  if (!(deadzone >= 0 && deadzone < 1) || (axis && core.actions[axis]?.type !== 'axis2d'))
    throw new TypeError('virtual-input: invalid gamepad axis or deadzone');
  const names = Object.keys(buttons);
  const defaults = {};
  for (const kind of Object.keys(faces)) {
    const yes = kind === 'nintendo' ? 1 : 0;
    const ids = Object.values(buttons).map(v => v === 'accept' ? yes : v === 'cancel' ? 1 - yes : v);
    if (names.some(n => core.actions[n]?.type !== 'button') || !ids.every(valid) || new Set(ids).size !== ids.length)
      throw new TypeError('virtual-input: gamepad needs unique standard buttons');
    defaults[kind] = Object.fromEntries(names.map((n,i) => [n,ids[i]]));
  }
  let family = 'generic', map, last = core.scheme, owner = null, output = idle;
  const seen = new Map(), blocked = new Set();
  const step = menuStep();
  let suspended = false, inherited = 0, waitForCenter = false, hadDevice = false;
  function saved(kind) {
    const value = core.padMaps()[kind];
    if (!value || !names.every(n => valid(value[n]) && (core.actions[n].rebindable !== false || value[n] === defaults[kind][n]))
      || new Set(names.map(n => value[n])).size !== names.length) return defaults[kind];
    return Object.fromEntries(names.map(n => [n,value[n]]));
  }
  function refresh() { map = saved(family); }
  refresh();
  core.on('bindings:change', refresh);
  function release() {
    step(0, 0, 0);
    const prev = output;
    output = idle;
    if (core.scheme !== 'gamepad') return;
    if (axis && (prev.x || prev.y)) core.releaseStick(axis);
    for (const name of names) if (prev.bits & (1 << map[name])) core.setButton(name, false);
  }
  function reset() {
    suspended = true;
    release();
  }
  function fallback() {
    owner = null;
    release();
    if (core.scheme === 'gamepad') core.noteInput(last === 'touch' ? 'touch' : 'key');
  }
  function update(pads, time = 0) {
    const live = new Map();
    let pick, alreadyDown, alreadyMoving;
    for (const p of pads) {
      if (!p?.connected || p.mapping !== 'standard') continue;
      const s = read(p, deadzone), i = s.index;
      const prev = seen.get(i);
      if (prev && prev.id !== s.id) blocked.add(i);
      if (suspended) blocked.add(i);
      if (!(s.bits || s.x || s.y)) blocked.delete(i);
      live.set(i, s);
      if (blocked.has(i)) continue;
      // A held stick on an idle controller cannot take control back.
      if ((s.bits & ~prev?.bits) || ((s.x || s.y) && !(prev?.x || prev?.y))) {
        pick = s;
        alreadyDown = prev?.bits ?? 0;
        // A reconnected device may be assigned a new index. Only a fresh
        // button may act immediately in that case, not an inherited tilt.
        alreadyMoving = prev ? !!(prev.x || prev.y) : hadDevice;
      }
    }
    suspended = false;
    if (live.size) hadDevice = true;
    for (const i of seen.keys()) if (!live.has(i)) blocked.add(i);
    if (owner !== null && live.get(owner)?.id !== seen.get(owner)?.id) fallback();
    seen.clear();
    for (const [i,s] of live) seen.set(i,s);
    if (core.scheme !== 'gamepad') {
      last = core.scheme;
      output = idle;
      owner = null;
    }
    if (core.locked) return;
    if (pick && owner !== pick.index) {
      release();
      // Taking over via a different control must never resubmit a held button.
      inherited = alreadyDown;
      waitForCenter = alreadyMoving;
      owner = pick.index;
      family = padFamily(pick.id);
      refresh();
      core.noteInput('gamepad');
    }
    if (owner === null || blocked.has(owner)) return;
    const raw = live.get(owner), prev = output;
    inherited &= raw.bits;
    if (!raw.x && !raw.y) waitForCenter = false;
    const s = { ...raw, bits:raw.bits & ~inherited };
    if (waitForCenter) s.x = s.y = 0;
    output = s;
    const edges = s.bits & ~prev.bits;
    const dir = step(s.x, s.y, time);
    if (route({ edges, family, map, dir }) || !core.enabled || suspended) return;
    if (axis && (prev.x !== s.x || prev.y !== s.y)) core.setStick(axis, s.x, s.y, 0);
    for (const name of names) {
      if (suspended || !core.enabled || core.scheme !== 'gamepad') break;
      const mask = 1 << map[name];
      if ((s.bits ^ prev.bits) & mask) core.setButton(name, !!(s.bits & mask));
    }
  }
  function bind(name, index) {
    if (!names.includes(name) || !valid(index) || core.actions[name].rebindable === false) return false;
    const other = names.find(n => map[n] === index);
    if (other && core.actions[other].rebindable === false) return false;
    const next = { ...map, [name]:index };
    if (other) next[other] = map[name];
    reset();
    core.savePadMap(family, names.some(n => next[n] !== defaults[family][n]) ? next : null);
    return true;
  }
  return {
    get family() { return family; },
    hint: name => name === axis && axis ? { label:'L', icon:'✥' } : padButton(family, map[name]),
    bindings: () => ({ ...map }), bind, reset, update, fallback,
    customized: () => Object.keys(faces).some(k => { const m = saved(k); return names.some(n => m[n] !== defaults[k][n]); }),
  };
}
