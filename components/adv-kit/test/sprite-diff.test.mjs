import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpriteDiff } from '../src/sprite-diff.mjs';

function rig(opts) {
  let t = 0;
  const frames = [], made = [];
  const parent = { removeChild(o) { o.parentNode = null; } };
  const base = { style: {}, offsetLeft: 0, offsetTop: 0, offsetWidth: 10, offsetHeight: 20, parentNode: parent };
  const diff = createSpriteDiff(Object.assign({
    now: () => t, rand: () => 0, raf: (f) => frames.push(f),
    createLayer: (img, url) => { const o = { url, style: {}, parentNode: parent, ready: true }; made.push(o); return o; },
    isReady: (o) => !!(o && o.ready),
    layers: { 'sprite-a': { blink: 'blink-a.png', talk: 'talk-a.png' } }
  }, opts));
  const el = { isConnected: true };
  return { diff, el, base, made, frames, at(ms) { t = ms; diff.tick(); return diff.frame(el); } };
}

test('blink fires on schedule and wins over talking', () => {
  const r = rig();
  r.diff.bind(r.el, r.base, 'sprite-a');
  r.diff.talk(r.el, true);
  assert.equal(r.at(0), 'talk');
  assert.equal(r.at(115), '');
  assert.equal(r.at(2501), 'blink');
  assert.equal(r.base.style.visibility, 'hidden');
  assert.equal(r.made[0].style.visibility, 'visible');
  assert.equal(r.at(2700), '');
  assert.equal(r.base.style.visibility, '');
});

test('unbinding or disposing mid-blink shows the base again', () => {
  const r = rig();
  r.diff.bind(r.el, r.base, 'sprite-a');
  assert.equal(r.at(2501), 'blink');
  r.diff.bind(r.el, r.base, { blink: 'other.png' });
  assert.equal(r.base.style.visibility, '');
  assert.equal(r.at(5002), 'blink');
  r.diff.dispose();
  assert.equal(r.base.style.visibility, '');
});

test('mouthOff keeps the mouth shut and an unloaded frame never shows', () => {
  const r = rig();
  r.diff.bind(r.el, r.base, { blink: 'b.png', talk: 't.png' });
  r.diff.talk(r.el, true, true);
  assert.equal(r.at(0), '');
  r.diff.talk(r.el, true, false);
  r.made[1].ready = false;
  assert.equal(r.at(230), '');
});

test('rebinding the same frames is a no-op; no frames unbinds', () => {
  const r = rig();
  r.diff.bind(r.el, r.base, 'sprite-a');
  r.diff.bind(r.el, r.base, { blink: 'blink-a.png', talk: 'talk-a.png' });
  assert.equal(r.made.length, 2);
  r.diff.bind(r.el, r.base, 'unknown-key');
  assert.equal(r.made[0].parentNode, null);
  assert.equal(r.diff.frame(r.el), null);
});

test('a detached sprite is dropped and the loop stops', () => {
  const r = rig();
  r.diff.bind(r.el, r.base, 'sprite-a');
  assert.equal(r.frames.length, 1);
  r.el.isConnected = false;
  r.frames.shift()();
  assert.equal(r.made[0].parentNode, null);
  assert.equal(r.frames.length, 0);
  r.diff.bind(r.el, r.base, 'sprite-a');
  assert.equal(r.frames.length, 1);
});
