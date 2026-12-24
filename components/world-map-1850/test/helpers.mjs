// The real data and the real map-render, with a recording canvas instead of a screen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mapRender from '../../map-render/src/index.mjs';
import { createWorldMap, LANGUAGES } from '../src/index.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
export const files = (dir = '') => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? files(path.posix.join(dir, entry.name)) : [path.posix.join(dir, entry.name)]);
export const data = { map: json('data/map.json'), era: json('data/powers-1850.json'), names: Object.fromEntries(LANGUAGES.map((lang) => [lang, json(`data/names.${lang}.json`)])) };

function fakeCanvas(width, height) {
  const calls = [], state = { font: '' };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'measureText') return (text) => ({ width: [...text].reduce((sum, c) => sum + (c > '⺀' ? 1 : 0.55), 0) * (parseFloat(target.font.split(' ')[1]) || 11) });
      if (prop === 'createPattern') return () => ({ setTransform() {} });
      return (...args) => { calls.push([prop, args, target.fillStyle]); };
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  return Object.assign(new EventTarget(), { width, height, offsetWidth: width, offsetHeight: height, calls, setAttribute() {}, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: width, bottom: height, width, height }) });
}

function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') return { width: (b.readUInt32LE(21) & 0x3fff) + 1, height: (b.readUInt32LE(21) >> 14 & 0x3fff) + 1 };
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

export async function open({ width = 1200, height = 515, broken = [], measured = true, then, early, ...options } = {}) {
  const canvas = fakeCanvas(width, height), pictures = [], requests = [];
  if (!measured) canvas.offsetWidth = canvas.offsetHeight = 0;
  const component = files().filter((file) => /^(data|terrain|dist)\//.test(file));
  const env = {
    performance, devicePixelRatio: 1, navigator: { language: 'en-GB' }, crypto: globalThis.crypto, AbortController,
    Path2D: class { constructor(d) { this.d = d; } moveTo() {} lineTo() {} closePath() {} addPath() {} },
    DOMMatrix: class { scale() { return this; } },
    setTimeout, clearTimeout, queueMicrotask,
    requestAnimationFrame: (fn) => setImmediate(() => fn(performance.now())), cancelAnimationFrame: clearImmediate,
    document: { createElement: () => { const c = fakeCanvas(1, 1); pictures.push(c); return c; } },
    createImageBitmap: async (blob) => ({ ...webpSize(Buffer.from(await blob.arrayBuffer())), close() {} }),
    fetch: async (address) => {
      const file = decodeURIComponent(String(address).split('/world-map-1850/')[1]); requests.push(file);
      if (broken.some((part) => file.includes(part))) return new Response('', { status: 404 });
      return new Response(fs.readFileSync(path.join(root, file)));
    },
  };
  const manifest = { assets: Object.fromEntries(component.map((file) => [`components/community/world-map-1850@1.0.0/${file}`, { path: `components/community/world-map-1850@1.0.0/${file}` }])) };
  const opening = createWorldMap({ canvas, manifest, url: (key) => 'https://card.test/world-map-1850/' + key.split('@1.0.0/')[1], use: async () => mapRender, env, ...options });
  if (early) { // until the card holds the map
    let returned = false; opening.then(() => { returned = true; });
    while (!returned) { early(canvas); await new Promise(setImmediate); }
  }
  const map = await opening;
  then?.(map); // before the first frame
  const painted = async () => { for (let i = 0; i < 4000; i++) { if (map.map.getState().painted) return; await new Promise(setImmediate); } throw Error('never painted'); };
  const settled = async () => { for (let i = 0; i < 1000; i++) { await painted(); if (map.map.getState().artwork?.settled) return; await new Promise((r) => setTimeout(r, 2)); } throw Error('terrain never settled: ' + JSON.stringify(map.map.getState().artwork)); };
  if (measured) await painted();
  return { map, canvas, env, pictures, requests, painted, settled, written: () => pictures.flatMap((p) => p.calls.filter(([name]) => name === 'fillText').map(([, [text]]) => text)) };
}

export function tap(canvas, x, y) {
  for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, clientX: x, clientY: y, pointerType: 'touch', button: 0 }));
}
