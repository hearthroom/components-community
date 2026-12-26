import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { start } from '../templates/main.mjs';

test('starter resolves separate keys, restores before mounting and preserves the stage on failure', async () => {
  const seen = [];
  const urls = ['components/official/game-core@1.0.4/dist/index.mjs',
    'components/community/engine-unity@0.1.0/dist/index.mjs', 'game/definition.mjs'];
  const entries = [
    'export const createGame = (d,s) => ({ save:{ restore:async()=>{s.trace("restore");return true;} } });',
    'export const createUnityAdapter = ({sdk,files}) => ({mount:async el => sdk.trace([el,files])});',
    'export default {};',
  ];
  const manifest = { version: 1, assets: Object.fromEntries(urls.map((key,i) =>
    [key, {url: 'data:text/javascript,' + encodeURIComponent(entries[i])}])) };
  const sdk = { stage: { open: mode => seen.push(mode), el: () => 'stage' }, trace: x => seen.push(x) };
  await start({ manifest, sdk });
  assert.deepEqual(seen, ['full', 'restore', ['stage', {loader:'stars/Stars.loader.js', data:'stars/Stars.data',
    framework:'stars/Stars.framework.js', wasm:'stars/Stars.wasm'}]]);
  delete manifest.assets[urls[0]];
  await assert.rejects(start({ manifest, sdk }), /asset_missing/);
  assert.equal(seen.length, 3);
});

test('the runtime bundle includes the tested Web loader and player adapter', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../dist/index.mjs'), read('../../engine-web/dist/index.mjs') + read('../src/controls.mjs') + read('../src/adapter.mjs'));
});

test('back during restore or startup cancels mounting and offers a clean return to the card', async () => {
  const restored = Promise.withResolvers(), restoring = Promise.withResolvers();
  const listeners = {};
  const root = {
    addEventListener(type, fn) { this[type] = fn; },
    removeEventListener(type, fn) { if (this[type] === fn) delete this[type]; },
  };
  const click = () => root.click({ target: { closest: selector => selector.includes('#five-stars-open') } });
  let mounts = 0;
  const sdk = {
    on: (name, fn) => { listeners[name] = fn; },
    stage: { open() {}, el: () => ({}) },
    restore() { restoring.resolve(); return restored.promise; },
    mount() { mounts++; },
  };
  const assets = {};
  for (const [name, code] of [
    ['components/official/game-core@1.9.16/dist/index.mjs','export const createGame = (_,s) => ({ save:{restore:s.restore} });'],
    ['components/community/engine-unity@0.1.0/dist/index.mjs','export const createUnityAdapter = ({sdk}) => ({ mount:sdk.mount });'],
    ['game/definition.mjs','export default {};'],
  ]) assets[name] = { url: 'data:text/javascript,' + encodeURIComponent(code) };
  const pending = start({ manifest: { assets }, sdk, root });
  await restoring.promise;
  listeners['stage:close']();
  restored.resolve(true);
  await pending;
  assert.equal(mounts, 0);
  await click();
  assert.equal(mounts, 1);
  listeners['stage:close']();
  await click();
  assert.equal(mounts, 2);
  listeners.dispose();
  assert.equal(root.click, undefined);
});
