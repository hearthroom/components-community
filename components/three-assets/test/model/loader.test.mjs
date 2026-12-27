import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadModel } from '../../src/model/index.mjs';

const key = 'art/triangle.glb';
const points = new Float32Array([0,0,0, 1,0,0, 0,1,0]);
function triangle() {
  return {
    asset: { version: '2.0' }, buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, type: 'VEC3', count: 3, min: [0,0,0], max: [1,1,0] }],
    materials: [{}], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0
  };
}
function glb(doc, bin = Buffer.from(points.buffer)) {
  const json = Buffer.from(JSON.stringify(doc));
  const size = (json.length + 3) & ~3;
  const data = Buffer.alloc(28 + size + bin.length, 32);
  [0x46546c67, 2, data.length, size, 0x4e4f534a].forEach((n,i) => data.writeUInt32LE(n, i*4));
  json.copy(data,20);
  data.writeUInt32LE(bin.length,20+size);
  data.writeUInt32LE(0x004e4942,24+size);
  bin.copy(data,28+size);
  return data;
}
function fixture(t, data) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(url);
    assert.equal(url, 'memory:model');
    assert.ok(init.signal);
    return new Response(data, { headers: { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff' } });
  });
  return { THREE, renderer: { capabilities: { maxTextureSize: 4096 } }, url(k) {
    assert.equal(k, key);
    return 'memory:model';
  }, active: () => true, decoderURL() { assert.fail('Unexpected decoder'); }, requests };
}

test('a plain GLB uses the supplied engine and releases only owned resources once', async t => {
  const ctx = fixture(t, glb(triangle()));
  const {root, warnings, dispose} = await loadModel(ctx, key, new AbortController().signal);
  assert.deepEqual(ctx.requests, ['memory:model']);
  assert.ok(root instanceof THREE.Object3D);
  const mesh = root.children[0];
  assert.deepEqual(mesh.geometry.attributes.position.array, points);
  assert.deepEqual(warnings, []);
  const geometry = t.mock.method(mesh.geometry, 'dispose');
  const material = t.mock.method(mesh.material, 'dispose');
  const parent = new THREE.Scene();
  parent.add(root);
  dispose(); dispose();
  assert.equal(root.parent, null);
  assert.equal(geometry.mock.callCount(), 1);
  assert.equal(material.mock.callCount(), 1);
});

test('optional transmission is disabled and reported, optional unknown ignored', async t => {
  const doc = triangle();
  doc.extensionsUsed = ['KHR_materials_transmission','VENDOR_extra'];
  doc.materials[0].extensions = { KHR_materials_transmission: { transmissionFactor: 0.75 } };
  const result = await loadModel(fixture(t, glb(doc)), key);
  assert.equal(result.root.children[0].material.transmission, 0);
  assert.match(JSON.stringify(result.warnings), /transmission/i);
  result.dispose();
});

for (const [name, change, code] of [
  ['unknown required', d => d.extensionsRequired = d.extensionsUsed = ['ACME_missing'], 'UNSUPPORTED_EXTENSION'],
  ['required transmission', d => d.extensionsRequired = d.extensionsUsed = ['KHR_materials_transmission'], 'UNSUPPORTED_EXTENSION'],
  ['external image', d => d.images = [{uri:'outside.png'}], 'EXTERNAL_RESOURCE'],
  ['external buffer', d => d.buffers[0].uri = 'outside.bin', 'EXTERNAL_RESOURCE'],
  ['truncated view', d => d.bufferViews[0].byteOffset = 4, 'INVALID_GLB'],
  ['bad accessor', d => d.accessors[0].count = 4, 'INVALID_GLB'],
  ['expanded geometry', d => d.accessors[0].count = 30_000_000, 'GEOMETRY_LIMIT'],
  ['empty scene', d => d.scenes[0].nodes = [], 'EMPTY_MODEL'],
  ['node cycle', d => d.nodes[0].children = [0], 'INVALID_GLB'],
  ['truncated data URI', d => d.buffers[0].uri = 'data:application/octet-stream;base64,AA==', 'INVALID_GLB'],
]) test(name, async t => {
  const doc = triangle();
  change(doc);
  const ctx = fixture(t, glb(doc));
  await assert.rejects(loadModel(ctx,key), { key, code });
  assert.deepEqual(ctx.requests, ['memory:model']);
});

test('a truncated GLB fails before decoding', async t => {
  await assert.rejects(loadModel(fixture(t, glb(triangle()).subarray(0,-1)),key), { key, code: 'INVALID_GLB' });
});
test('no load after unmount', async t => {
  const ctx = fixture(t, glb(triangle()));
  ctx.active = () => false;
  await assert.rejects(loadModel(ctx,key), {key, code:'ABORTED'});
  assert.deepEqual(ctx.requests, []);
});
test('cancel pending request, even when fetch does not reject promptly', async t => {
  const ctrl = new AbortController();
  let signal;
  const ctx = fixture(t, glb(triangle()));
  globalThis.fetch.mock.mockImplementation((_,options) => {
    signal = options.signal;
    return new Promise(() => {});
  });
  const loading = loadModel(ctx,key,ctrl.signal);
  await Promise.resolve();
  ctrl.abort();
  await assert.rejects(loading, {key, code:'ABORTED'});
  assert.ok(signal.aborted);
});

function textured(t, bitmap) {
  const doc = triangle();
  doc.images = [{uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+A1ZkAAAAASUVORK5CYII='}];
  doc.textures = [{source:0}];
  doc.materials[0].pbrMetallicRoughness = {baseColorTexture:{index:0}};
  const prev = globalThis.createImageBitmap;
  globalThis.createImageBitmap = bitmap;
  t.after(() => {
    if (prev) globalThis.createImageBitmap = prev;
    else delete globalThis.createImageBitmap;
  });
  return fixture(t, glb(doc));
}
test('a decode failure cannot silently substitute a null texture', async t => {
  const ctx = textured(t, async () => { throw new Error('decode failed'); });
  await assert.rejects(loadModel(ctx,key), {key, code:'DECODE_FAILED'});
});
test('unmount during bitmap decoding closes late bitmap', async t => {
  const ctrl = new AbortController();
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const ctx = textured(t, () => { started.resolve(); return late.promise; });
  const loading = loadModel(ctx,key,ctrl.signal);
  await started.promise;
  ctrl.abort();
  await assert.rejects(loading, {key,code:'ABORTED'});
  const close = t.mock.fn();
  late.resolve({width:1,height:1,close});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(close.mock.callCount(),1);
});
test('abort after success frees maps and bitmap exactly once', async t => {
  const ctrl = new AbortController(), close = t.mock.fn();
  const ctx = textured(t, async () => ({width:1,height:1,close}));
  const result = await loadModel(ctx,key,ctrl.signal);
  const map = result.root.children[0].material.map;
  const dispose = t.mock.method(map,'dispose');
  ctrl.abort();
  result.dispose();
  assert.equal(close.mock.callCount(),1);
  assert.equal(dispose.mock.callCount(),1);
});
test('device texture limit rejected before bitmap allocation', async t => {
  const decode = t.mock.fn(async () => ({width:1,height:1,close(){}}));
  const ctx = textured(t, decode);
  ctx.renderer.capabilities.maxTextureSize = 0;
  await assert.rejects(loadModel(ctx,key), {key,code:'TEXTURE_LIMIT'});
  assert.equal(decode.mock.callCount(),0);
});
test('nonfinite positions fail instead of returning an unusable mesh', async t => {
  const bin = Buffer.from(points.buffer.slice(0));
  bin.writeFloatLE(NaN, 0);
  await assert.rejects(loadModel(fixture(t,glb(triangle(),bin)),key), {key,code:'INVALID_GLB'});
});
test('out-of-bounds indices cannot produce a successful mesh', async t => {
  const doc = triangle();
  doc.buffers[0].byteLength = 40;
  doc.bufferViews.push({buffer:0,byteOffset:36,byteLength:3});
  doc.accessors.push({componentType:5121,type:'SCALAR',count:3,bufferView:1});
  doc.meshes[0].primitives[0].indices=1;
  const bin = Buffer.concat([Buffer.from(points.buffer),Buffer.from([0,1,9,0])]);
  await assert.rejects(loadModel(fixture(t,glb(doc,bin)),key), {key,code:'INVALID_GLB'});
});
test('disposal leaves scene objects added by the caller alone', async t => {
  const result = await loadModel(fixture(t,glb(triangle())), key);
  const extra = new THREE.Mesh();
  result.root.add(extra);
  const dispose = t.mock.method(extra.geometry,'dispose');
  result.dispose();
  assert.equal(dispose.mock.callCount(),0);
});
test('incomplete triangles fail', async t => {
  const doc = triangle();
  doc.accessors[0].count = 1;
  await assert.rejects(loadModel(fixture(t,glb(doc)),key), {key,code:'INVALID_GLB'});
});

test('a validated data URI buffer loads without fetching the URI', async t => {
  const doc = triangle();
  doc.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(points.buffer).toString('base64');
  const ctx = fixture(t, glb(doc));
  const result = await loadModel(ctx, key);
  assert.deepEqual(result.root.children[0].geometry.attributes.position.array, points);
  assert.deepEqual(ctx.requests, ['memory:model']);
  result.dispose();
});
test('an invalid meshopt output does not start decoder downloads', async t => {
  const doc = triangle();
  doc.extensionsUsed = ['EXT_meshopt_compression'];
  doc.buffers.push({byteLength:36});
  doc.bufferViews[0] = {buffer:1,byteLength:36,extensions:{EXT_meshopt_compression:{
    buffer:0,byteLength:36,count:4,byteStride:12,mode:'ATTRIBUTES'
  }}};
  const ctx = fixture(t,glb(doc));
  await assert.rejects(loadModel(ctx,key), {key,code:'INVALID_GLB'});
});
test('rejects non-scalar indices before Three can treat the positions as indices', async t => {
  const doc = triangle();
  doc.meshes[0].primitives[0].indices = 0;
  await assert.rejects(loadModel(fixture(t,glb(doc)),key), {key,code:'INVALID_GLB'});
});

for (const [name, change] of [
  ['required', (d, ext) => { d.extensionsUsed = d.extensionsRequired = [ext]; }],
  ['optional with fallback', (d, ext) => { d.extensionsUsed = [ext]; }],
  ['required without used', (d, ext) => { d.extensionsRequired = [ext]; }],
  ['primitive alone', (d, ext) => {
    d.meshes[0].primitives[0].extensions = { [ext]: { bufferView: 0, attributes: { POSITION: 0 } } };
  }],
]) test('Draco rejected before decoder selection: ' + name, async t => {
  const doc = triangle();
  change(doc, 'KHR_draco_mesh_compression');
  const ctx = fixture(t, glb(doc));
  const decoder = t.mock.method(ctx, 'decoderURL');
  await assert.rejects(loadModel(ctx, key), {
    key, code: 'UNSUPPORTED_EXTENSION', message: /Draco.*export.*meshopt/i,
  });
  assert.equal(decoder.mock.callCount(), 0);
  assert.deepEqual(ctx.requests, ['memory:model']);
});

test('a plain mesh named Draco is still valid', async t => {
  const doc = triangle();
  doc.meshes[0].name = 'Draco';
  doc.extras = { description: 'KHR_draco_mesh_compression' };
  const model = await loadModel(fixture(t, glb(doc)), key);
  model.dispose();
});

test('a static GLB returns an empty list of animation clips', async t => {
  const model = await loadModel(fixture(t, glb(triangle())), key);
  try {
    assert.deepEqual(model.animations, []);
  } finally {
    model.dispose();
  }
});

test('an author can drive an embedded clip with the supplied Three.js mixer', async t => {
  const doc = triangle();
  const bin = Buffer.from(new Float32Array([...points, 0, 1, 0, 0, 0, 2, 0, 0]).buffer);
  doc.buffers[0].byteLength = bin.length;
  doc.bufferViews.push({buffer: 0, byteOffset: 36, byteLength: 8},
    {buffer: 0, byteOffset: 44, byteLength: 24});
  doc.accessors.push({bufferView: 1, componentType: 5126, type: 'SCALAR', count: 2, min: [0], max: [1]},
    {bufferView: 2, componentType: 5126, type: 'VEC3', count: 2});
  doc.nodes[0].name = 'Marker';
  doc.animations = [{
    name: 'Slide', channels: [{sampler: 0, target: {node: 0, path: 'translation'}}],
    samplers: [{input: 1, output: 2, interpolation: 'LINEAR'}],
  }];
  const model = await loadModel(fixture(t, glb(doc, bin)), key);
  const mixer = new THREE.AnimationMixer(model.root);
  try {
    const clip = THREE.AnimationClip.findByName(model.animations, 'Slide');
    assert.ok(clip instanceof THREE.AnimationClip);
    assert.equal(model.root.children[0].position.x, 0);
    mixer.clipAction(clip).play();
    mixer.update(0.5);
    assert.equal(model.root.children[0].position.x, 1);
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(model.root);
    model.dispose();
  }
});
