import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectKTX, textureBudget } from '../../src/model/inspect.mjs';
import { decoderSession, parseKTX } from '../../src/model/decoders.mjs';
import { loadKTX2 } from '../../src/model/index.mjs';
import * as THREE from 'three';

const renderer = { capabilities: {maxTextureSize:16384}, extensions: {has: s => s === 'EXT_texture_compression_rgtc'} };
function header() {
  const bytes = new Uint8Array(144);
  bytes.set([171,75,84,88,32,50,48,187,13,10,26,10]);
  const v = new DataView(bytes.buffer);
  for (const [k,n] of [[20,4],[24,4],[36,1],[40,1],[44,1],[48,104],[52,28],[80,132],[88,12]]) {
    v.setUint32(k,n,true);
  }
  return bytes;
}
test('BasisLZ with zero uncompressed length still counts toward the total', () => {
  const charge = textureBudget(renderer);
  charge(8192,8192); charge(8192,8192);
  assert.throws(() => inspectKTX(header(),charge), {code:'TEXTURE_LIMIT'});
});
test('bad KTX2 never reaches decoder', async t => {
  const bytes = header();
  bytes[80] = 140;
  t.mock.method(globalThis,'fetch', async () => new Response(bytes));
  const ctx = {THREE, renderer, active:()=>true,url:k=>k,decoderURL:()=>assert.fail()};
  await assert.rejects(loadKTX2(ctx,'bad.ktx2'), {code:'INVALID_KTX2',key:'bad.ktx2'});
});
test('r187 native BC4/5 uses WebGL RGTC capability without requesting Basis', async () => {
  const mod = 'export function create(){return class {setTranscoderPath(){return this} detectSupport(){this.workerConfig={};return this} parse(buffer,ok){ok(42)} dispose(){}}}';
  const ctx = { THREE, renderer, decoderURL(file) {
    assert.equal(file,'ktx2.mjs');
    return 'data:text/javascript,' + encodeURIComponent(mod);
  }};
  const session = decoderSession(ctx, new AbortController().signal, () => {}, assert.fail);
  try {
    assert.equal(await parseKTX(await session.ktx(),new Uint8Array(4),139),42);
  } finally { session.close(); }
});

test('concurrent decoder downloads do not share cancellation', async t => {
  const mod = `export function create(THREE){return class {
    constructor(manager){this.manager=manager}
    setTranscoderPath(path){this.ready=new THREE.FileLoader(this.manager).loadAsync(path+'basis_transcoder.wasm');return this}
    detectSupport(){this.workerConfig={};return this}
    dispose(){}
  }}`;
  let finish;
  t.mock.method(globalThis, 'fetch', req => new Promise((resolve,reject) => {
    req.signal.addEventListener('abort', () => reject(new DOMException('aborted','AbortError')));
    finish = () => resolve({status:200, text:async () => 'ok'});
  }));
  const ctx = { THREE, renderer, decoderURL: name => name.endsWith('.mjs')
    ? 'data:text/javascript,' + encodeURIComponent(mod) : 'data:application/octet-stream,ok' };
  const sessions = [0,1].map(() => decoderSession(ctx, new AbortController().signal, () => {}, assert.fail));
  const pending = [];
  const loader = { setKTX2Loader: d => pending.push(d.ready) };
  for (const s of sessions) await s.configure(loader,{used:new Set(),images:[{format:0}]});
  const results = Promise.allSettled(pending);
  sessions[0].close();
  finish();
  const [a,b] = await results;
  sessions[1].close();
  assert.equal(a.status,'rejected');
  assert.equal(b.value,'ok');
});

test('the bundled Zstd decoder works without a network connection for its embedded WASM', async t => {
  const { readFile } = await import('node:fs/promises');
  const { localZstd } = await import('../../src/model/build.mjs');
  const code = localZstd(await readFile(new URL(import.meta.resolve('three/addons/libs/zstddec.module.js')), 'utf8'));
  const { ZSTDDecoder } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const request = t.mock.method(globalThis,'fetch',async () => assert.fail('unexpected request'));
  const decoder = new ZSTDDecoder();
  await decoder.init();
  // Single-segment zstd frame, one uncompressed block containing "ABC".
  const bytes = Uint8Array.of(40,181,47,253,32,3,25,0,0,65,66,67);
  assert.deepEqual([...decoder.decode(bytes,3)], [65,66,67]);
  assert.equal(request.mock.callCount(),0);
});

test('native BC7 cannot claim a 4x4 block smaller than 16 bytes', () => {
  const bytes = header();
  const v = new DataView(bytes.buffer);
  v.setUint32(12,146,true);
  v.setUint32(44,0,true);
  v.setUint32(96,12,true);
  assert.throws(() => inspectKTX(bytes, textureBudget(renderer)), {code:'INVALID_KTX2'});
});
test('Zstd must declare expanded bytes before allocating', () => {
  const bytes = header();
  bytes[44] = 2;
  assert.throws(() => inspectKTX(bytes, textureBudget(renderer)), {code:'INVALID_KTX2'});
});
