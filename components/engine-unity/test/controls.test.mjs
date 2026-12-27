import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachControls } from '../src/controls.mjs';
import { controls } from '../templates/action/definition.mjs';

function mount(device = {}) {
  const view = Object.assign(new EventTarget(), device), doc = Object.assign(new EventTarget(), { defaultView: view });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc, getBoundingClientRect: () => ({left:10, top:20, width:800, height:450}),
    setPointerCapture() {}, focus() { doc.activeElement = canvas; },
  });
  const ac = new AbortController();
  const sound = [];
  const player = attachControls(canvas, controls, ac.signal, value => sound.push(value));
  function emit(target, type, fields = {}) {
    const e = Object.assign(new Event(type, {cancelable:true}), fields);
    target.dispatchEvent(e);
    return e;
  }
  return { canvas, view, doc, ac, sound, player, emit,
    read: () => canvas.hearthroomInput(),
    key: (code, type='keydown', args) => emit(view, type, {code,...args}),
    finger: (pointerId,x,y,type='pointerdown') => emit(canvas,type,{pointerId,clientX:x+10, clientY:y+20,pointerType:'touch',button:0}),
  };
}

test('different keys retain ownership, including quick edges and background release', () => {
  const t=mount();
  t.canvas.focus();
  t.key('ArrowRight'); t.key('KeyD'); t.key('Space'); t.key('Space','keyup');
  assert.equal(t.read(), 2 | (6 << 8));
  t.key('KeyD','keyup'); assert.equal(t.read(),2);
  t.emit(t.view,'blur'); t.key('ArrowRight','keydown',{repeat:true});
  assert.equal(t.read(),0);
  t.key('KeyA'); t.player.pause(true); assert.equal(t.read(),0);
  t.player.pause(false); assert.equal(t.read(),0);
});
test('three simultaneous touches, slide, cancel, pause and teardown', () => {
  const t=mount();
  t.finger(11,123,400); t.finger(12,675,400); t.finger(13,750,400);
  assert.equal(t.read() & 255,14);
  t.finger(11,45,400,'pointermove'); t.finger(12,675,400,'pointercancel');
  assert.equal(t.read() & 255,9);
  t.finger(13,750,400,'lostpointercapture'); assert.equal(t.read()&255,1);
  t.player.pause(true); t.player.pause(false); assert.equal(t.read(),0);
  t.ac.abort(); assert.equal(t.canvas.hearthroomInput,undefined);
});
test('no keyboard capture in another control, even after focus moves', () => {
  const t=mount();
  t.doc.activeElement={tagName:'INPUT'};
  assert.equal(t.key('Space').defaultPrevented,false);
  assert.equal(t.read(),0);
});

test('an open dialog clears pending and held actions, and closing it cannot replay either', () => {
  const t=mount();
  let modal = false;
  t.doc.querySelector = () => modal;
  t.canvas.focus();
  t.key('Space');
  t.finger(1,123,400);
  modal = true;
  assert.equal(t.read(),0);
  t.key('ArrowLeft');
  t.finger(2,45,400);
  modal = false;
  t.finger(1,45,400,'pointermove');
  assert.equal(t.read(),0);
});

test('peeking for a connected bridge does not consume a press, nor unlock sound', () => {
  const t=mount();
  t.canvas.focus();
  t.key('KeyJ');
  assert.equal(t.canvas.hearthroomInput(0), 8 | 8 << 8);
  assert.equal(t.read(),8 | 8 << 8);
  assert.equal(t.read(),8);
  t.player.mute(false);
  assert.deepEqual(t.sound,[true]);
  t.ac.abort();
  assert.equal(t.canvas.hearthroomTone,undefined);
});

test('a slide can change direction but cannot trigger AI or overwrite a save', () => {
  const t = mount();
  t.finger(10,620,200);
  for(const x of [620,690,760]){
    t.finger(10,x,32,'pointermove');
    assert.equal(t.read(),0);
  }
  t.finger(10,45,400,'pointermove');
  assert.equal(t.read(),1 | 1 << 8);
  t.finger(10,123,400,'pointermove');
  assert.equal(t.read(),2 | 2 << 8);
  t.finger(10,123,400,'pointerup');
  t.finger(11,620,32);
  assert.equal(t.read(),16 | 16 << 8);
});

test('compact mouse layout keeps the drawn attack button and top row aligned', () => {
  const hit = (x,y) => controls.hitTest(x,y,1600,900,'pointerdown',true);
  assert.equal(hit(1600-130*1.36,900-46*1.36),4);
  assert.equal(hit(1600-46*1.36,900-46*1.36),8);
  assert.equal(hit(1600-109*1.36,30),32);
  assert.equal(hit(1600-46*1.36,740),0);
});

test('a small embedded viewport keeps the touch layout even if it reports a mouse', () => {
  const screen = Object.assign(new EventTarget(), { matches: false });
  const t = mount({navigator:{maxTouchPoints:0}, matchMedia:()=>screen});
  assert.equal(t.canvas.hearthroomCompact,false);
  t.finger(1,123,400);
  assert.equal(t.read() & 255,2);
  screen.matches = true;
  t.emit(screen,'change');
  assert.equal(t.canvas.hearthroomCompact,true);
  assert.equal(t.read(),0);
  t.finger(2,88,418);
  assert.equal(t.read() & 255,2);
  screen.matches = false;
  t.emit(screen,'change');
  assert.equal(t.canvas.hearthroomCompact,false);
  assert.equal(t.read(),0);
  t.ac.abort();
  screen.matches = true;
  t.emit(screen,'change');
  assert.equal(t.canvas.hearthroomCompact,undefined);
});

test('editing native text clears held keys and never captures IME confirmation', () => {
  const t = mount();
  t.canvas.focus();
  t.key('ArrowLeft');
  t.canvas.hearthroomEditing = true;
  assert.equal(t.key('Space').defaultPrevented,false);
  assert.equal(t.read(),0);
  t.canvas.hearthroomEditing = false;
  assert.equal(t.key('Space','keydown',{isComposing:true}).defaultPrevented,false);
  assert.equal(t.read(),0);
  t.key('ArrowRight');assert.equal(t.read() & 255,2);
});
