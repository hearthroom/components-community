import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputCore, shapeStick, isTextTarget } from '../src/core.mjs';

const actions = () => ({
  move: { type: 'axis2d', label: 'Move', keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
    altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } },
  dash: { type: 'button', label: 'Dash', keys: ['Space'] },
  scan: { type: 'button', label: 'Scan', keys: ['KeyE', 'KeyQ'] },
  pause: { type: 'button', label: 'Pause', keys: ['Escape'], rebindable: false },
  aim: { type: 'pointer2d', label: 'Aim' },
});
function memory(initial) {
  const data = new Map(initial ? [['vi', initial]] : []);
  return { data, get: (k) => data.get(k), set: (k, v) => { data.set(k, v); } };
}

test('diagonal keys and sticks never exceed length 1', () => {
  const core = createInputCore({ actions: actions() });
  core.keyDown('KeyW'); core.keyDown('KeyD');
  const a = core.axis('move');
  assert.ok(Math.hypot(a.x, a.y) <= 1 + 1e-12);
  assert.ok(Math.abs(a.x - Math.SQRT1_2) < 1e-12 && Math.abs(a.y + Math.SQRT1_2) < 1e-12);
  const s = shapeStick(1, 1);
  assert.ok(Math.hypot(s.x, s.y) <= 1 + 1e-12);
});

test('the deadzone zeroes small sticks and rescales the rest from zero', () => {
  assert.deepEqual(shapeStick(0.1, 0.05), { x: 0, y: 0, magnitude: 0 });
  const just = shapeStick(0.15, 0);
  assert.ok(just.magnitude > 0 && just.magnitude < 0.02);
  assert.equal(shapeStick(1, 0).x, 1);
  assert.deepEqual(shapeStick(NaN, 0.5).x, 0);
  const core = createInputCore({ actions: actions(), deadzone: 0.2 });
  core.setStick('move', 0.1, 0.1);
  assert.equal(core.axis('move').magnitude, 0);
});

test('typing in a text field suppresses every key but Escape', () => {
  const core = createInputCore({ actions: actions() });
  const input = { tagName: 'INPUT', type: 'text' };
  assert.deepEqual(core.keyDown('Space', { target: input }), []);
  assert.equal(core.pressed('dash'), false);
  assert.equal(core.keyDown('Escape', { target: input }).length, 1);
  assert.equal(isTextTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTextTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTextTarget({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(isTextTarget({ tagName: 'CANVAS' }), false);
});

test('two keys of one button fire once and release only when both are up', () => {
  const core = createInputCore({ actions: actions() });
  const seen = [];
  core.on('action', (e) => seen.push(`${e.action}:${e.pressed}`));
  core.keyDown('KeyE'); core.keyDown('KeyQ'); core.keyDown('KeyE', { repeat: true });
  core.keyUp('KeyE');
  assert.equal(core.pressed('scan'), true);
  core.keyUp('KeyQ');
  assert.deepEqual(seen, ['scan:true', 'scan:false']);
});

test('a rebind onto a used key reports the conflict and changes nothing', () => {
  const core = createInputCore({ actions: actions() });
  const before = core.bindings();
  const r = core.rebind({ action: 'dash' }, 'KeyW');
  assert.equal(r.status, 'conflict');
  assert.deepEqual(r.with, [{ action: 'move', dir: 'up', slot: 0 }]);
  assert.deepEqual(core.bindings(), before);
});

test('swap gives the other action this slot\'s old key; no key ends up bound twice', () => {
  const core = createInputCore({ actions: actions() });
  assert.equal(core.rebind({ action: 'dash' }, 'KeyW', 'swap').status, 'ok');
  const b = core.bindings();
  assert.deepEqual(b.dash, ['KeyW']);
  assert.deepEqual(b.move.up, ['Space', 'ArrowUp']);
  const all = [...Object.values(b).flatMap((v) => (Array.isArray(v) ? v : Object.values(v).flat()))].filter(Boolean);
  assert.equal(new Set(all).size, all.length);
});

test('override unbinds the key from its old owner and keeps a button usable', () => {
  const core = createInputCore({ actions: actions() });
  assert.equal(core.rebind({ action: 'move', dir: 'up' }, 'KeyE', 'override').status, 'ok');
  const b = core.bindings();
  assert.deepEqual(b.move.up, ['KeyE', 'ArrowUp']);
  assert.deepEqual(b.scan, ['KeyQ']);
  assert.equal(core.rebind({ action: 'dash' }, 'KeyQ', 'override').status, 'ok');
  assert.deepEqual(core.bindings().scan, [], 'a button losing its last key is left unbound, not given a ghost key');
});

test('fixed and unknown actions refuse rebinding; axis rebinds need a direction', () => {
  const core = createInputCore({ actions: actions() });
  assert.equal(core.rebind({ action: 'pause' }, 'KeyP').reason, 'fixed');
  assert.equal(core.rebind({ action: 'nope' }, 'KeyP').reason, 'action');
  assert.equal(core.rebind({ action: 'move' }, 'KeyP').reason, 'dir');
  assert.equal(core.rebind({ action: 'dash' }, 'not a key').reason, 'key');
});

test('bindings persist, survive a reload and reset to defaults', () => {
  const storage = memory();
  const core = createInputCore({ actions: actions(), storage, storageKey: 'vi' });
  const changes = [];
  core.on('bindings:change', (b) => changes.push(b.dash));
  core.rebind({ action: 'dash' }, 'ShiftLeft');
  const again = createInputCore({ actions: actions(), storage, storageKey: 'vi' });
  assert.equal(again.loadStatus, 'restored');
  assert.deepEqual(again.bindings().dash, ['ShiftLeft']);
  again.resetBindings();
  assert.deepEqual(createInputCore({ actions: actions(), storage, storageKey: 'vi' }).bindings().dash, ['Space']);
  assert.deepEqual(changes, [['ShiftLeft']]);
});

test('broken or foreign stored data falls back to defaults without throwing', () => {
  for (const raw of ['{not json', JSON.stringify({ v: 9, bindings: {} }), JSON.stringify([1, 2]), 42]) {
    const core = createInputCore({ actions: actions(), storage: memory(raw), storageKey: 'vi' });
    assert.equal(core.loadStatus, 'invalid');
    assert.deepEqual(core.bindings(), createInputCore({ actions: actions() }).bindings());
  }
  const partial = JSON.stringify({ v: 1, bindings: { dash: ['Bad Key'], scan: ['KeyR'], pause: ['KeyP'], gone: ['KeyZ'] } });
  const core = createInputCore({ actions: actions(), storage: memory(partial), storageKey: 'vi' });
  assert.deepEqual(core.bindings().dash, ['Space']);
  assert.deepEqual(core.bindings().scan, ['KeyR']);
  assert.deepEqual(core.bindings().pause, ['Escape']);
  const throwing = { get() { throw Error('SecurityError'); }, set() { throw Error('SecurityError'); } };
  const blocked = createInputCore({ actions: actions(), storage: throwing, storageKey: 'vi' });
  assert.equal(blocked.loadStatus, 'unavailable');
  assert.equal(blocked.rebind({ action: 'dash' }, 'KeyF').status, 'ok');
});

test('the last device used picks the scheme unless the player locked one', () => {
  const core = createInputCore({ actions: actions(), initialScheme: 'touch', storage: memory(), storageKey: 'vi' });
  const seen = [];
  core.on('scheme:change', (e) => seen.push(e.scheme));
  core.setStick('move', 0, -1);
  core.keyDown('KeyW');
  assert.equal(core.scheme, 'kbm');
  assert.equal(core.axis('move').y, -1, 'the stick was released when the scheme changed; the key now drives the axis');
  core.noteInput('touch');
  core.lockScheme('kbm');
  core.noteInput('touch');
  assert.equal(core.scheme, 'kbm');
  core.lockScheme(null);
  core.noteInput('touch');
  assert.deepEqual(seen, ['kbm', 'touch', 'kbm', 'touch']);
});

test('a stick wins over keys while pushed; disabling releases everything', () => {
  const core = createInputCore({ actions: actions() });
  core.keyDown('KeyD');
  core.setStick('move', -1, 0);
  assert.equal(core.axis('move').x, -1);
  core.releaseStick('move');
  assert.equal(core.axis('move').x, 1);
  core.setButton('dash', true);
  assert.equal(core.pressed('dash'), true);
  core.setEnabled(false);
  assert.equal(core.pressed('dash'), false);
  assert.deepEqual(core.keyDown('Space'), []);
  core.setEnabled(true);
  assert.equal(core.axis('move').magnitude, 0);
});

test('bad action maps and storage ports are refused at creation', () => {
  assert.throws(() => createInputCore({ actions: {} }), /at least one/);
  assert.throws(() => createInputCore({ actions: { 'bad name': { type: 'button', label: 'x', keys: [] } } }), /name/);
  assert.throws(() => createInputCore({ actions: { a: { type: 'wheel', label: 'x' } } }), /type/);
  assert.throws(() => createInputCore({ actions: actions(), storage: memory() }), /storageKey/);
  assert.throws(() => createInputCore({ actions: actions(), deadzone: 1 }), /deadzone/);
});

test('a throwing listener does not break input', () => {
  const core = createInputCore({ actions: actions() });
  core.on('action', () => { throw Error('card bug'); });
  const off = core.on('action', () => {});
  core.keyDown('Space');
  assert.equal(core.pressed('dash'), true);
  off();
});

test('key codes show as QWERTY names; mouse buttons have their own names', async () => {
  const { keyLabel } = await import('../src/core.mjs');
  assert.deepEqual(['KeyW', 'Digit1', 'ArrowUp', 'Space', 'Escape', 'ShiftLeft', 'Numpad3', 'Mouse2', 'F5'].map(keyLabel),
    ['W', '1', '↑', 'Space', 'Esc', 'Shift', 'Num 3', 'Mouse R', 'F5']);
});

test('override is offered only when the other owner keeps another key', () => {
  const core = createInputCore({ actions: actions() });
  assert.equal(core.canOverride({ action: 'scan', dir: null, slot: 0 }), true, 'scan keeps KeyQ');
  assert.equal(core.canOverride({ action: 'dash', dir: null, slot: 0 }), false, 'dash has only Space');
  assert.equal(core.canOverride({ action: 'move', dir: 'up', slot: 0 }), true, 'up keeps ArrowUp');
  core.rebind({ action: 'move', dir: 'up', slot: 1 }, 'KeyR');
  core.rebind({ action: 'dash' }, 'KeyR', 'override');
  assert.equal(core.canOverride({ action: 'move', dir: 'up', slot: 0 }), false, 'up lost its alternate');
});

test('touch preferences persist next to the bindings', () => {
  const storage = memory();
  const core = createInputCore({ actions: actions(), storage, storageKey: 'vi' });
  assert.deepEqual(core.prefs(), { joystickMode: 'floating', handedness: 'left-stick', seenStick: false });
  core.setPrefs({ joystickMode: 'fixed', handedness: 'right-stick', seenStick: true, bogus: 1 });
  const again = createInputCore({ actions: actions(), storage, storageKey: 'vi' });
  assert.deepEqual(again.prefs(), { joystickMode: 'fixed', handedness: 'right-stick', seenStick: true });
  again.setPrefs({ joystickMode: 'sideways' });
  assert.equal(again.prefs().joystickMode, 'fixed');
});

test('hint groups are accepted and listed for the key card', () => {
  const map = { ...actions(), seat1: { type: 'button', label: 'Seat', keys: ['Digit1'], hint: { group: 'seat' } },
    seat2: { type: 'button', label: 'Seat', keys: ['Digit2'], hint: { group: 'seat' } },
    secret: { type: 'button', label: 'Debug', keys: ['F9'], hint: { hidden: true } } };
  const core = createInputCore({ actions: map });
  const rows = core.hintRows();
  const seat = rows.find((r) => r.group === 'seat');
  assert.deepEqual(seat.keys, ['1–2']);
  assert.ok(!rows.some((r) => r.actions.includes('secret')));
  assert.deepEqual(rows.find((r) => r.actions.includes('move')).keys, ['W', 'A', 'S', 'D']);
  assert.throws(() => createInputCore({ actions: { a: { type: 'button', label: 'A', keys: ['KeyA'], hint: 'x' } } }), /hint/);
});
