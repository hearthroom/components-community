// Build time only. Sources and the edits to the upstream files are listed in
// src/model/DECODERS.md. Do not download licenses during a card build.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const terms = async name => (await readFile(new URL('./licenses/' + name + '.txt', import.meta.url), 'utf8')).trim();

// Custom sections do not participate in WebAssembly execution. Keep the entire
// original binary intact and append a UTF-8 license, including the change note.
function unsigned(value) {
  const result = [];
  do {
    const next = value & 127;
    value >>>= 7;
    result.push(next | (value ? 128 : 0));
  } while (value);
  return Buffer.from(result);
}

function withLicense(binary, text) {
  const name = Buffer.from('license');
  const payload = Buffer.concat([unsigned(name.length), name, Buffer.from(text)]);
  return Buffer.concat([binary, Buffer.from([0]), unsigned(payload.length), payload]);
}

export async function includeNotices(dist) {
  const three = 'Three.js r187, loaders and utilities (MIT)\n\n' + await terms('three');
  const mesh = 'meshoptimizer 1.1 (MIT)\n\n' + await terms('meshopt');
  const zstd = 'ktx-parse and zstddec (MIT), including Zstandard (BSD-3-Clause)\n\n' + await terms('zstd');
  const apache = await terms('apache');
  const basis = 'Basis Universal (Apache-2.0)\nCopyright (C) 2019-2026 Binomial LLC. All Rights Reserved.';
  const changes = 'Hearthroom added notices to the wrapper and a license custom section to the WASM file.';
  const notices = {
    'index.mjs': [three],
    'decoders/meshopt_decoder.module.js': [mesh],
    'decoders/ktx2.mjs': [three, zstd, basis, apache],
    'decoders/basis_transcoder.js': [basis, changes, apache],
    'decoders/basis_transcoder.wasm': [basis, changes, apache],
  };
  // Run only on the freshly generated files, never on a previous distribution.
  for (const [file, parts] of Object.entries(notices)) {
    const path = join(dist, file);
    const data = await readFile(path);
    const text = parts.join('\n\n') + '\n';
    if (text.includes('*/')) throw new Error('Unexpected comment delimiter in license');
    await writeFile(path, file.endsWith('.wasm')
      ? withLicense(data, text)
      : Buffer.concat([Buffer.from('/*! ' + text + '*/\n'), data]));
  }
  const summary = [
    'index.mjs and ktx2.mjs use Three.js. meshopt_decoder.module.js uses meshoptimizer.',
    'ktx2.mjs also includes ktx-parse, zstddec and Zstandard (MIT and BSD-3-Clause).',
    'basis_transcoder.js and basis_transcoder.wasm use Basis Universal.',
  ].join('\n');
  await writeFile(join(dist, 'THIRD-PARTY-LICENSES.mjs'),
    '/*! ' + [summary, three, mesh, zstd, basis, changes, apache].join('\n\n') + '\n*/\nexport {};\n');
}
