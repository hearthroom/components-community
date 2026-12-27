import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultContainer, write } from 'three/addons/libs/ktx-parse.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { inspectKTX, textureBudget } from '../../src/model/inspect.mjs';
import { parseKTX } from '../../src/model/decoders.mjs';

const device = (profiles = []) => ({
  capabilities: { maxTextureSize: 4096 },
  extensions: {
    has: ext => ext === 'WEBGL_compressed_texture_astc' && profiles.length > 0,
    get: () => ({ getSupportedProfiles: () => profiles })
  }
});

function ktx(vkFormat, lengths, { width = 4, height = 4, model = 1, ...options } = {}) {
  const container = Object.assign(createDefaultContainer(), {
    vkFormat, pixelWidth: width, pixelHeight: height, levelCount: lengths.length,
    levels: lengths.map(n => ({levelData: new Uint8Array(n), uncompressedByteLength:n})),
    ...options
  });
  const descriptor = container.dataFormatDescriptor[0];
  descriptor.colorModel = model;
  const block = [157,158,1000066000].includes(vkFormat) ? 4 : [165,166,1000066004].includes(vkFormat) ? 6 : 1;
  descriptor.texelBlockDimension = [block-1,block-1,0,0];
  return write(container);
}
const inspect = bytes => inspectKTX(bytes, textureBudget(device()));
async function decode(bytes, profiles) {
  const loader = new KTX2Loader().detectSupport(device(profiles));
  try { return await parseKTX(loader, bytes, inspect(bytes)); }
  finally { loader.dispose(); }
}

test('r187 accepts valid RGBA8, but must not receive a truncated 4x4 payload', async () => {
  const good = await decode(ktx(37, [64]));
  assert.equal(good.image.data.byteLength,64);
  good.dispose();
  await assert.rejects(decode(ktx(37, [4])), {code:'INVALID_KTX2'});
});

test('every raw mip accounts for format width, layers, faces and shrinking depth', () => {
  for (const [format, bytes] of [
    [9,1],[15,1],[16,2],[22,2],[37,4],[43,4],[76,2],[83,4],[91,8],[97,8],
    [100,4],[103,8],[109,16],[122,4],[123,4]
  ]) {
    assert.equal(inspect(ktx(format, [16*bytes,4*bytes,bytes])), format);
    assert.throws(() => inspect(ktx(format, [16*bytes,4*bytes,bytes+1])), {code:'INVALID_KTX2'});
  }
  for (const [options, lengths] of [
    [{layerCount:2},[128,32]], [{faceCount:6},[384,96]], [{pixelDepth:3},[192,16]]
  ]) {
    assert.equal(inspect(ktx(37,lengths,options)),37);
    assert.throws(() => inspect(ktx(37,[lengths[0],4],options)), {code:'INVALID_KTX2'});
  }
});

test('ASTC rounds partial blocks up at each mip for both LDR and HDR', () => {
  for (const format of [157,158,1000066000,165,166,1000066004]) {
    const n = [157,158,1000066000].includes(format) ? 4 : 6;
    const options = {width:n+1, height:n, model:0xa2};
    assert.equal(inspect(ktx(format,[32,16],options)),format);
    assert.throws(() => inspect(ktx(format,[16,16],options)), {code:'INVALID_KTX2'});
    assert.throws(() => inspect(ktx(format,[32,8],options)), {code:'INVALID_KTX2'});
  }
});

for (const format of [1000066000,1000066004]) {
  test('native ASTC SFLOAT ' + format + ' requires the HDR profile', async () => {
    const bytes = ktx(format,[16],{model:0xa2});
    await assert.rejects(decode(bytes),{code:'UNSUPPORTED_TEXTURE'});
    await assert.rejects(decode(bytes,['ldr']),{code:'UNSUPPORTED_TEXTURE'});
    const texture = await decode(bytes,['ldr','hdr']);
    assert.equal(texture.mipmaps[0].data.byteLength,16);
    texture.dispose();
  });
}

test('Basis UASTC HDR 4x4 can reach the r187 transcoder without ASTC HDR hardware', async t => {
  const loader = new KTX2Loader().detectSupport(device());
  const init = t.mock.method(loader,'init',async () => { throw new Error('transcoder selected'); });
  const bytes = ktx(1000066000,[16],{model:0xa7});
  try {
    await assert.rejects(parseKTX(loader,bytes,inspect(bytes)),/transcoder selected/);
    assert.equal(init.mock.callCount(),1);
    await assert.rejects(decode(ktx(1000066004,[16],{model:0xa7})),{code:'UNSUPPORTED_TEXTURE'});
  } finally { loader.dispose(); }
});

test('short Zstd output fails even if the level table claims all RGBA8 bytes', async () => {
  // Single raw block in a Zstd frame. Payload is four bytes, not the claimed 64.
  const frame = Uint8Array.of(40,181,47,253,32,4,33,0,0,1,2,3,4);
  const bytes = ktx(37, [64], {supercompressionScheme:2,
    levels:[{levelData:frame,uncompressedByteLength:64}]});
  await assert.rejects(decode(bytes), {code:'INVALID_KTX2'});
});
