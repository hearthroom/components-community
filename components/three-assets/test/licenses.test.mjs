import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = path => readFileSync(new URL('../' + path, import.meta.url));
const { files } = JSON.parse(bytes('component.json'));
const license = 'dist/THIRD-PARTY-LICENSES.mjs';

test('the card installs the complete notices and identifies the embedded Zstandard decoder', () => {
  const data = bytes(license);
  const file = files.find(f => f.path === license);
  assert.ok(file, 'licenses missing from files[]');
  assert.equal(file.bytes, data.length);
  assert.equal(file.sha256, createHash('sha256').update(data).digest('hex'));
  assert.equal(files.find(f => f.path.endsWith('/ktx2.mjs')).license, 'BSD-3-Clause');
  assert.doesNotMatch(data.toString(), /\[yyyy\]|\[name of copyright owner\]/i);
});

test('every redistributed script and WASM carries its applicable license text', () => {
  const installed = bytes(license).toString();
  const assignments = {
    'index.mjs': ['three'],
    'basis_transcoder.js': ['basis'],
    'basis_transcoder.wasm': ['basis'],
    'ktx2.mjs': ['three', 'zstd', 'basis'],
    'meshopt_decoder.module.js': ['meshopt'],
  };
  const owners = { three: 'three.js authors',
    basis: 'Binomial LLC', zstd: 'Yann Collet', meshopt: 'Arseny Kapoulkine' };
  for (const [name, origins] of Object.entries(assignments)) {
    const path = name === 'index.mjs' ? 'dist/' + name : 'dist/decoders/' + name;
    assert.ok(files.some(f => f.path === path), path);
    const data = bytes(path);
    const text = name.endsWith('.wasm')
      ? new TextDecoder().decode(WebAssembly.Module.customSections(new WebAssembly.Module(data), 'license')[0])
      : data.toString().match(/^\/\*!([\s\S]*?)\*\//)?.[1] ?? '';
    for (const origin of origins) {
      const key = origin === 'basis' ? 'apache' : origin;
      const terms = bytes('licenses/' + key + '.txt').toString().trim();
      for (const content of [text, installed]) {
        assert.ok(content.includes(owners[origin]), name + ' missing attribution for ' + origin);
        assert.ok(content.includes(terms), name + ' missing terms for ' + origin);
      }
    }
  }
});

test('only meshopt and KTX2 support files are distributed', async () => {
  const { readdirSync } = await import('node:fs');
  const names = ['basis_transcoder.js', 'basis_transcoder.wasm', 'ktx2.mjs', 'meshopt_decoder.module.js'];
  assert.deepEqual(readdirSync(new URL('../dist/decoders/', import.meta.url)).sort(), names);
  assert.deepEqual(files.map(f => f.path).sort(), [license, ...names.map(file => 'dist/decoders/' + file), 'dist/index.mjs']);
  assert.doesNotMatch(bytes(license).toString(), /Draco/iu);
});
