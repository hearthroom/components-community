import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, truncateSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from '../tools/check-web.mjs';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'web project '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, 'Web');
  const dir = join(out, 'Build');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'ProjectSettings'));
  const version = join(root, 'ProjectSettings/ProjectVersion.txt');
  writeFileSync(version, 'm_EditorVersion: 6000.7.1f1\n');
  const settings = join(root, 'ProjectSettings/ProjectSettings.asset');
  writeFileSync(settings, '  webGLThreadsSupport: 0\n  webGLCompressionFormat: 2\n  webGLDataCaching: 0\n');
  const file = ext => join(dir, 'Ball.' + ext);
  const payload = Buffer.from('UnityFS\0\0\0\0\x095.x.x\x006000.7.1f1\0');
  const data = Buffer.concat([Buffer.from('UnityWebData1.0\0'), Buffer.alloc(16), Buffer.from('data.unity3d'), payload]);
  [44,44,payload.length,12].forEach((n,i) => data.writeUInt32LE(n,16+i*4));
  writeFileSync(file('data'), data);
  // One exported function and one non-shared memory.
  writeFileSync(file('wasm'), Buffer.from('0061736d01000000010401600000030201000503010001070501016600000a040102000b','hex'));
  writeFileSync(file('framework.js'), 'var unityFramework');
  writeFileSync(file('loader.js'), 'function createUnityInstance(){}');
  return { root, out, version, settings, file, run: () => inspect(root, out) };
}

test('a single matching Web build accepts the exact per-file limit', t => {
  const { run, file } = project(t);
  truncateSync(file('framework.js'), 100 * 1024 ** 2);
  assert.equal(run().data, file('data'));
  truncateSync(file('framework.js'), 100 * 1024 ** 2 + 1);
  assert.throws(run, /Ball.framework.js.*100 MiB/);
});

test('diagnostics report all incompatible settings and reject a different editor build', t => {
  const { run, settings, version } = project(t);
  writeFileSync(version, 'm_EditorVersion: 6000.3.1f1\n');
  assert.throws(run, /6000.7.1f1.*6000.3.1f1/);
  writeFileSync(settings, '  webGLThreadsSupport: 1\n  webGLCompressionFormat: 1\n  webGLDataCaching: 1\n');
  assert.throws(run, /Multithreading[\s\S]*Compression Format[\s\S]*Data Caching/);
  writeFileSync(version, 'm_EditorVersion: 2019.4.18f1\n');
  assert.throws(run, /Unity 6/);
});

test('missing, mixed, compressed and renamed files cannot form a preview', t => {
  const { run, file } = project(t);
  for (const ext of ['.gz','.br','.unityweb']) {
    renameSync(file('data'), file('data') + ext);
    assert.throws(run, /Compression Format.*Disabled/);
    renameSync(file('data') + ext, file('data'));
  }
  renameSync(file('data'), file('other.data'));
  assert.throws(run, /Ball.data/);
  writeFileSync(file('data'), 'unrelated');
  assert.throws(run, /Mixed exports/);
  renameSync(file('other.data'), file('other.txt'));
  assert.throws(run, /UnityWebData/);
});

test('check declared and imported shared memory without scanning JS identifiers', t => {
  const { file, run } = project(t);
  writeFileSync(file('framework.js'), 'var unityFramework; void typeof SharedArrayBuffer;');
  assert.equal(run().wasm, file('wasm'));
  for (const section of ['050401030101','0209010161016202030101']) {
    writeFileSync(file('wasm'), Buffer.from('0061736d01000000'+section,'hex'));
    assert.throws(run, /Multithreading/);
  }
  writeFileSync(file('wasm'), Buffer.from('0061736d01000000','hex'));
  assert.throws(run, /WebAssembly/);
});

test('check manual decompression fallback consistently with the editor', t => {
  const { settings, run } = project(t);
  writeFileSync(settings, '  webGLThreadsSupport: 0\n  webGLCompressionFormat: 2\n  webGLDataCaching: 0\n  webGLDecompressionFallback: 1\n');
  assert.throws(run, /Decompression Fallback/);
});
