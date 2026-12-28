import { buildRuntime } from '../build-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
  assert.deepEqual(seen.slice(3), ['full']);
});

const buildInputs = [
  '../../engine-web/dist/index.mjs',
  '../../../shared/stage-methods.mjs',
  '../../../shared/stage-bridge.mjs',
  '../../../shared/stage-text.mjs',
  '../../game-barrier/src/return-entry.mjs',
].map(path => new URL(path, import.meta.url));
test('the runtime bundle includes the tested Web loader and player adapter', {
  skip: buildInputs.every(existsSync) ? false : 'the source components used to rebuild the runtime are not in this repository',
}, () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../dist/index.mjs'), buildRuntime());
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

test('a room game uses the card turn component, without touching single-player saves', async()=>{
  const assets={};
  for(const [name,code] of [
    ['components/official/game-core@1.9.16/dist/index.mjs','export const createGame=()=>({})'],
    ['components/community/engine-unity@0.3.0/dist/index.mjs','export const createUnityAdapter=({options})=>({options,mount:async()=>{}})'],
    ['components/community/multiplayer-turns@1.0.0/dist/index.mjs','export function createRoomTurns(){}'],
    ['game/definition.mjs','export const roomGame=true;export default {}']
  ]) assets[name]={url:'data:text/javascript,'+encodeURIComponent(code)};
  const sdk={capabilities:()=>({rooms:true}),stage:{el(){},open(){}}};
  const adapter=await start({manifest:{assets},sdk});
  assert.equal(adapter.options.roomGame,true);
  assert.equal(typeof adapter.options.createRoomTurns,'function');
  sdk.capabilities=()=>({});
  delete assets['components/community/multiplayer-turns@1.0.0/dist/index.mjs'];
  const solo=await start({manifest:{assets},sdk});
  assert.equal(solo.options.roomGame,true);
  assert.equal(solo.options.createRoomTurns,undefined);
});

test('launcher shows progress, keeps saves on retry and clears the message on close', async () => {
  const assets = {};
  for (const [name, code] of [
    ['components/official/game-core@1.9.16/dist/index.mjs','export const createGame = (_,s) => ({save:{restore:s.restore}})'],
    ['components/community/engine-unity@0.4.0/dist/index.mjs','export const createUnityAdapter = ({sdk,options}) => ({mount:()=>sdk.mount(options)})'],
    ['game/definition.mjs','export default {};'],
  ]) assets[name] = { url: 'data:text/javascript,' + encodeURIComponent(code) };
  let attempt = 0, restores = 0;
  const listeners = {};
  const doc = { createElement(tag) {
    return {tag, ownerDocument:doc,style:{},children:[],setAttribute(){},
      append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node)}},
      remove(){this.parent.children=this.parent.children.filter(x=>x!==this)},
      addEventListener(type, fn){this[type]=fn} };
  }};
  const stage = doc.createElement('main');
  const find = (root,tag) => root.tag===tag ? root : root.children.map(c=>find(c,tag)).find(Boolean);
  const sdk = {
    user:{get:()=>({locale:'zh-Hant'})},
    on(type,fn){listeners[type]=fn},
    stage:{open(){},el:()=>stage},
    restore:async()=>{restores++; return true},
    async mount({onProgress}){
      attempt++;
      onProgress(.45);
      assert.equal(find(stage,'progress').value,45);
      if (attempt!==2) throw Object.assign(Error('private error'), {code:'out_of_memory'});
    },
  };
  const root = doc.createElement('article');
  await start({manifest:{assets},sdk,root});
  assert.match(find(stage,'p').textContent,/記憶體不足/);
  const retry = find(stage,'button');
  assert.equal(retry.textContent,'重試');
  await retry.click();
  assert.equal(attempt,2);
  assert.equal(restores,1);
  assert.equal(stage.children.length,0);
  listeners['stage:close']();
  await root.click({target:{closest:()=>true}});
  const old=find(stage,'button');
  listeners['stage:close']();
  assert.equal(stage.children.length,0);
  await old.click();
  assert.equal(attempt,3);
});

test('dispose during module loading prevents a late open or game creation', async () => {
  const handlers={}, seen=[];
  const sdk={on(type,fn){handlers[type]=fn},stage:{open(){seen.push('open')},el(){return {}}}};
  const assets={};
  for(const [key,value] of [
    ['components/official/game-core@1/dist/index.mjs','export function createGame(){ throw Error("stale game") }'],
    ['components/community/engine-unity@1/dist/index.mjs','export const createUnityAdapter=()=>({})'],
    ['game/definition.mjs','export default {}'],
  ])assets[key]={url:'data:text/javascript,'+encodeURIComponent(value)};
  const launch=start({sdk,manifest:{assets}});
  handlers.dispose?.();
  seen.push('disposed');
  await launch;
  assert.deepEqual(seen,['open','disposed']);
});

test('a standalone import retains native input, skips card saves and reopens with the same Web files', async () => {
  const assets = {};
  for (const [name, code] of [
    ['components/official/game-core@1/dist/index.mjs', 'export const createGame = () => ({})'],
    ['components/community/engine-unity@1/dist/index.mjs', 'export const createUnityAdapter = ({sdk,options,files}) => ({options,files,mount:sdk.mount})'],
    ['game/definition.mjs', 'export const standalone = true; export default {};'],
  ]) assets[name] = { url:'data:text/javascript,' + encodeURIComponent(code) };
  let click, closed, mounts = 0;
  const root = {addEventListener(type, fn) { if (type === 'click') click = fn; }};
  const sdk = {
    stage:{open(){},el:()=>({}),visible:()=>false},
    on(type,fn){if (type==='stage:close') closed = fn;},
    mount(){ mounts++; },
  };
  const adapter = await start({manifest:{assets},sdk,root});
  assert.equal(adapter.options.bridge,false);
  assert.equal(adapter.options.tapOnly,false);
  assert.equal(typeof adapter.options.onProgress,'function');
  assert.deepEqual(adapter.files, {loader:'web/Game.loader.js',framework:'web/Game.framework.js',
    data:'web/Game.data',wasm:'web/Game.wasm'});
  closed();
  await click({target:{closest:selector=>selector.includes('#unity-open')}});
  assert.equal(mounts,2);
});
