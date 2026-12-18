// Test doubles: a recording 2D context, a Path2D stand-in, a manual scheduler
// and a synthetic 3x3 map of invented square regions.
import { createHash } from 'node:crypto';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export class FakePath {
  constructor(d) { this.d = d; this.ops = []; }
  moveTo(x, y) { this.ops.push(['M', x, y]); }
  lineTo(x, y) { this.ops.push(['L', x, y]); }
  closePath() { this.ops.push(['Z']); }
}

export function fakeContext() {
  const calls = [];
  const state = {};
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'calls') return calls;
      if (prop === 'count') return (name) => calls.filter((c) => c[0] === name).length;
      if (prop in target) return target[prop];
      if (prop === 'measureText') return (text) => ({
        width: text.length * 6, actualBoundingBoxLeft: text.length * 3, actualBoundingBoxRight: text.length * 3,
        actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2,
      });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set(target, prop, value) { target[prop] = value; calls.push(['set:' + String(prop), value]); return true; },
  });
  return ctx;
}

export function fakeCanvas() {
  const canvas = new EventTarget();
  const ctx = fakeContext();
  let listeners = 0;
  const add = canvas.addEventListener.bind(canvas), remove = canvas.removeEventListener.bind(canvas);
  Object.assign(canvas, {
    width: 300, height: 150, attrs: {}, ctx,
    setAttribute(k, v) { canvas.attrs[k] = v; },
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: canvas.width, bottom: canvas.height }),
    addEventListener(...a) { listeners++; add(...a); },
    removeEventListener(...a) { listeners--; remove(...a); },
  });
  Object.defineProperty(canvas, 'listeners', { get: () => listeners });
  return canvas;
}

export function pointer(canvas, type, id, x, y, extra = {}) {
  canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', ...extra }));
}

// Timers and animation frames run only when the test flushes them.
export function fakeEnv(extra = {}) {
  let id = 0, time = 0;
  const timers = new Map(), frames = new Map();
  const env = {
    Path2D: FakePath,
    devicePixelRatio: 1,
    performance: { now: () => time },
    setTimeout(fn, ms = 0) { timers.set(++id, { fn, at: time + ms }); return id; },
    clearTimeout(n) { timers.delete(n); },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(n) { frames.delete(n); },
    get pending() { return timers.size + frames.size; },
    tick(ms) { time += ms; },
    flush(limit = 1000) {
      for (let i = 0; i < limit; i++) {
        const due = [...timers].find(([, t]) => t.at <= time);
        if (due) { timers.delete(due[0]); due[1].fn(); continue; }
        const frame = frames.entries().next().value;
        if (frame) { frames.delete(frame[0]); frame[1](); continue; }
        if (!timers.size) return;
        time = Math.min(...[...timers.values()].map((t) => t.at));
      }
      throw Error('scheduler did not settle');
    },
    ...extra,
  };
  return env;
}

// Regions r0..r8, row-major, 100 world units each, in a 300x300 world.
export function toyMap() {
  const regions = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
    const x = col * 100, y = row * 100;
    regions.push({ id: 'r' + (row * 3 + col), path: `M${x},${y}L${x + 100},${y}L${x + 100},${y + 100}L${x},${y + 100}Z`, label: [x + 50, y + 50] });
  }
  const adjacency = {};
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3), col = i % 3;
    adjacency['r' + i] = [[row - 1, col], [row + 1, col], [row, col - 1], [row, col + 1]]
      .filter(([r, c]) => r >= 0 && r < 3 && c >= 0 && c < 3).map(([r, c]) => 'r' + (r * 3 + c));
  }
  return { viewBox: [0, 0, 300, 300], regions, adjacency, reference: { projection: 'toy', revision: 1 } };
}

export const tick = () => new Promise((resolve) => setImmediate(resolve));
// Waits by elapsed time, not by a count of turns: artwork hashing runs on the libuv
// thread pool, and on a slow two-core CI runner 200 setImmediate turns can pass
// before one digest returns.
export async function until(condition, ms = 2000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (condition()) return;
    await tick();
  }
  if (condition()) return;
  throw Error('condition not reached');
}
