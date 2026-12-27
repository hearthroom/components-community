import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const component = fileURLToPath(new URL('../', import.meta.url));
const maxBytes = 100 * 1024 ** 2;
const parts = ['loader.js', 'framework.js', 'data', 'wasm'];
const rebuild = 'Rebuild all four files together in a new empty folder.';
const compression = 'Web > Publishing Settings > Compression Format = Disabled. ' + rebuild;
function check(condition, message) {
  if (!condition) throw new Error(message);
}

function projectVersion(root) {
  const settings = join(root, 'ProjectSettings');
  const version = join(settings, 'ProjectVersion.txt');
  const player = join(settings, 'ProjectSettings.asset');
  check(existsSync(version) && existsSync(player), 'Choose the project folder containing ProjectSettings, not Assets.');
  const editor = readFileSync(version, 'utf8').match(/^m_EditorVersion:\s*(\S+)/m)?.[1];
  check(/^6000\./.test(editor), 'Open a project copy with Unity 6 and Web Build Support (tested on 6000.7.1f1).');
  const text = readFileSync(player, 'utf8');
  const problems = [];
  function expect(key, value, fix) {
    const found = text.match(new RegExp('^\\s*' + key + ':\\s*(\\d+)', 'm'));
    if (found?.[1] !== value) problems.push('Player Settings > Web > Publishing Settings > ' + fix);
  }
  expect('webGLThreadsSupport', '0', 'disable Native C/C++ Multithreading Support after reviewing plug-ins.');
  expect('webGLCompressionFormat', '2', 'Compression Format = Disabled.');
  expect('webGLDataCaching', '0', 'disable Data Caching.');
  if (/^\s*webGLDecompressionFallback:\s*1\b/m.test(text))
    problems.push('Player Settings > Web > Publishing Settings > disable Decompression Fallback.');
  check(!problems.length, problems.join('\n') + '\nSave Project. ' + rebuild);
  return editor;
}

// Inspect the embedded UnityFS header, not version strings in game content.
function dataVersion(data) {
  const invalid = 'Incomplete UnityWebData directory. ' + rebuild;
  check(data.length >= 20 && data.subarray(0,16).equals(Buffer.from('UnityWebData1.0\0')), 'Expected UnityWebData. ' + compression);
  const end = data.readUInt32LE(16);
  check(end > 20 && end <= data.length, invalid);
  let version;
  for (let p = 20; p < end;) {
    check(end - p >= 12, invalid);
    const offset = data.readUInt32LE(p), size = data.readUInt32LE(p+4), n = data.readUInt32LE(p+8);
    p += 12;
    check(n && n <= end-p && offset >= end && offset+size <= data.length, invalid);
    if (n === 12 && data.toString('utf8',p,p+n) === 'data.unity3d') {
      const header = data.toString('latin1',offset,offset+Math.min(size,128));
      version = /^UnityFS\x00[\s\S]{4}[^\0]*\x00([^\0]+)\x00/.exec(header)?.[1];
    }
    p += n;
  }
  check(version, 'Cannot verify data.unity3d. Use a standard Unity 6 Web build. ' + rebuild);
  return version;
}

// Validate without instantiating game code. In Wasm, shared memory is bit 1
// of the limits flags, both on imported memories and in the memory section.
function checkWasm(bytes) {
  const invalid = 'Invalid WebAssembly player. ' + rebuild;
  let module;
  try { module = new WebAssembly.Module(bytes); } catch { throw new Error(invalid); }
  let p = 8;
  function uint() {
    let n = 0, shift = 0;
    do {
      const byte = bytes[p++];
      n += (byte & 127) * 2 ** shift;
      if (!(byte & 128)) return n;
      shift += 7;
    } while (p < bytes.length);
    throw new Error(invalid);
  }
  function type() {
    const code = uint();
    if (code === 0x63 || code === 0x64) uint(); // typed reference
  }
  let memories = 0;
  function limits(memory) {
    const flags = uint();
    if (memory) {
      check(!(flags & 2), 'Disable Native C/C++ Multithreading Support and remove shared memory dependencies. ' + rebuild);
      memories++;
    }
    uint();
    if (flags & 1) uint();
  }
  while (p < bytes.length) {
    const id = bytes[p++], size = uint(), end = p + size;
    if (id === 2) {
      for (let i = uint(); i > 0; i--) {
        for (let j = 0; j < 2; j++) { const len = uint(); p += len; }
        switch (bytes[p++]) {
          case 0: uint(); break; // function
          case 1: type(); limits(false); break; // table
          case 2: limits(true); break;
          case 3: type(); p++; break; // global
          case 4: p++; uint(); break; // exception tag
          default: throw new Error(invalid);
        }
      }
    } else if (id === 5) {
      for (let i = uint(); i > 0; i--) limits(true);
    }
    p = end;
  }
  check(memories > 0 && WebAssembly.Module.exports(module).some(e => e.kind === 'function'), invalid);
}

export function inspect(project, web) {
  const editor = projectVersion(project);
  const dir = join(web, 'Build');
  check(existsSync(dir) && lstatSync(dir).isDirectory(), 'Select the Web export containing Build/. ' + rebuild);
  const names = readdirSync(dir);
  check(!names.some(n => /\.(br|gz|unityweb)$/i.test(n)), compression);
  check(!names.some(n => /\.worker\.js$/i.test(n)), 'Disable Native C/C++ Multithreading Support. ' + rebuild);
  const streaming = join(web, 'StreamingAssets');
  check(!existsSync(streaming) || !readdirSync(streaming).length, 'Move StreamingAssets dependencies into the build before previewing.');
  const loaders = names.filter(n => n.endsWith('.loader.js'));
  check(loaders.length === 1, 'Expected one .loader.js in Build/. ' + rebuild);
  const stem = loaders[0].slice(0,-'.loader.js'.length);
  const files = {};
  const errors = [];
  for (const ext of parts) {
    const name = stem + '.' + ext;
    const path = join(dir,name);
    const stat = names.includes(name) && lstatSync(path);
    if (!stat || !stat.isFile() || !stat.size) errors.push('Missing or empty ' + name + '. Turn off Name Files As Hashes. ' + rebuild);
    else if (stat.size > maxBytes) errors.push(name + ' exceeds 100 MiB. Reduce textures/audio or optimize code size. ' + rebuild);
    files[ext] = path;
  }
  check(!errors.length, errors.join('\n'));
  check(names.filter(n => /\.(framework\.js|data|wasm)$/.test(n)).length === 3, 'Mixed exports. ' + rebuild);
  const actual = dataVersion(readFileSync(files.data));
  check(actual === editor, 'Export ' + actual + ' differs from project ' + editor + '. ' + rebuild);
  checkWasm(readFileSync(files.wasm));
  check(readFileSync(files['loader.js'],'utf8').includes('createUnityInstance'), 'Expected Unity loader. ' + rebuild);
  const framework = readFileSync(files['framework.js'],'utf8');
  check(framework.includes('unityFramework'), 'Expected Unity framework. ' + rebuild);
  return files;
}

function preview(files, output) {
  const card = resolve(output);
  check(!existsSync(card) && existsSync(dirname(card)), 'Choose a new card folder under an existing directory.');
  const cli = (...args) => execFileSync('hearthroom',args,{ stdio:'inherit' });
  cli('game','init',card,'--engine','dom');
  const assets = join(card,'assets');
  const meta = JSON.parse(readFileSync(join(component,'component.json'),'utf8'));
  const dist = join(assets,'components',meta.id+'@'+meta.version,'dist');
  mkdirSync(dist,{recursive:true});
  mkdirSync(join(assets,'web'));
  copyFileSync(join(component,meta.entry),join(dist,'index.mjs'),constants.COPYFILE_EXCL);
  for (const ext of parts) copyFileSync(files[ext],join(assets,'web','Game.'+ext),constants.COPYFILE_EXCL);
  const templates = join(component,'templates');
  copyFileSync(join(templates,'main.mjs'),join(assets,'game','main.mjs'));
  copyFileSync(join(templates,'existing','definition.mjs'),join(assets,'game','definition.mjs'));
  copyFileSync(join(templates,'existing','rules.json'),join(card,'rules.json'));
  cli('media','manifest',card);
  cli('game','check',card,'--offline');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [project, web, flag, dest, ...other] = process.argv.slice(2);
    check(project && web && (!flag || (flag === '--preview' && dest)) && !other.length,
      'Usage: node tools/check-web.mjs PROJECT WEB_EXPORT [--preview NEW_CARD]');
    const files = inspect(project, web);
    console.log('Web export checks passed.');
    if (dest) preview(files,dest);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
