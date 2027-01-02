import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url), parent = mkdtempSync(join(tmpdir(), 'hd2d-scene-')), name = '我的 場景', made = join(parent, name);
// People only get the files component.json lists, so every test starts from a copy with nothing else in it.
const installed = join(parent, 'installed'), listed = JSON.parse(readFileSync(new URL('component.json', root), 'utf8')).files.map(f => f.path), start = join(installed, 'start.mjs');
for (const file of listed) cpSync(new URL(file, root), join(installed, file), { recursive: true });
test.after(() => rmSync(parent, { recursive: true, force: true }));
const node = (file, ...args) => execFileSync(process.execPath, [join(made, file), ...args], { encoding: 'utf8', cwd: made });

test('one command makes the folder, also with spaces and Chinese in its name', () => {
  assert.match(execFileSync(process.execPath, [start, name], { cwd: parent, encoding: 'utf8' }), /npm install/);
  for (const file of ['README.md', 'index.html', 'scene.mjs', 'shot.mjs', 'step.mjs', 'step.pack', 'package.json', 'guide/code/finish.mjs']) assert.ok(existsSync(join(made, file)), file);
  assert.ok(!existsSync(join(made, 'pages')));
});

test('an existing folder is left alone, and a missing name is explained', () => {
  const again = spawnSync(process.execPath, [start, name], { cwd: parent, encoding: 'utf8' });
  assert.equal(again.status, 1); assert.match(again.stderr, /already exists/);
  const empty = spawnSync(process.execPath, [start], { cwd: parent, encoding: 'utf8' });
  assert.equal(empty.status, 1); assert.match(empty.stderr, /name/);
});

test('every step prints its page, with no link left that the folder cannot open', () => {
  const list = node('step.mjs'), names = [...list.matchAll(/(\d) ([^、\n]+)/g)];
  assert.equal(names.length, 8);
  for (const [, number, title] of names) {
    // A step opens once the one before it has left its section in story.md.
    writeFileSync(join(made, 'story.md'), names.map(([, n, name]) => `## ${n} ${name}\n寫好了`).join('\n\n'));
    const text = node('step.mjs', number);
    assert.ok(text.length > 80, `${number} ${title}`);
    assert.doesNotMatch(text, /\]\([^)]+\.md/, title);
    assert.doesNotMatch(text, /undefined|\[object/, title);
  }
  for (const thing of ['屋頂', '石頭', '樹', '水', '人']) assert.match(node('step.mjs', '做法', thing), /【/);
});

test('a step asks for the one before it when story.md has nothing from it', () => {
  rmSync(join(made, 'story.md'), { force: true });
  assert.match(node('step.mjs', '2'), /先把那一步做完/);
});

test('the lead page does not ask for a stop and forbid one at the same time', () => {
  const lead = readFileSync(join(made, 'README.md'), 'utf8');
  assert.match(lead, /要先看地圖，就在這裡結束這一輪/);
  assert.doesNotMatch(lead, /沒有人會中途|真的停一次/);
});

test('the first step asks for a world an author can use, apart from the working notes', () => {
  const text = node('step.mjs', '0'), lead = readFileSync(join(made, 'README.md'), 'utf8');
  for (const words of ['world.md', '## 0 來歷', '好處和麻煩從來分不平均', '地給的是處境，不是個性', '留給地圖那一步']) assert.ok(text.includes(words), words);
  assert.match(lead, /要先看世界觀，就在這裡結束這一輪/);
});

test('every program a page names is in the folder and loads', async () => {
  const have = new Set(readdirSync(join(made, 'guide/code')));
  for (const file of readdirSync(new URL('.author/kit/pages/', root))) {
    for (const [, used] of readFileSync(new URL(`.author/kit/pages/${file}`, root), 'utf8').matchAll(/`code\/(\w+\.mjs)`/g)) assert.ok(have.has(used), `${file} names ${used}`);
  }
  for (const file of have) assert.ok(Object.keys(await import(pathToFileURL(join(made, 'guide/code', file)))).length, `${file} exports nothing`);
});

test('links between the pages lead somewhere', () => {
  const pages = new URL('.author/kit/pages/', root), have = new Set(readdirSync(pages));
  for (const file of have) for (const [, to] of readFileSync(new URL(file, pages), 'utf8').matchAll(/\]\(([^)#]+\.md)\)/g)) assert.ok(have.has(to), `${file} links to ${to}`);
});

test('the picture command says what is missing before npm install', () => {
  const shot = spawnSync(process.execPath, [join(made, 'shot.mjs'), 'wide', 'wide.png'], { cwd: made, encoding: 'utf8', env: { ...process.env, CHROME: process.execPath } });
  assert.equal(shot.status, 1); assert.match(shot.stderr, /npm install/);
});

test('a view name that cannot be used is explained', () => {
  const shot = spawnSync(process.execPath, [join(made, 'shot.mjs'), 'wide', '../left'], { cwd: made, encoding: 'utf8' });
  assert.equal(shot.status, 1); assert.match(shot.stderr, /not a view name/);
});

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(f => f && existsSync(f));
test('a picture too big for one message is still saved', { skip: !chrome && 'Chrome is not installed' }, () => {
  const folder = join(parent, 'big'); execFileSync(process.execPath, [start, 'big'], { cwd: parent });
  mkdirSync(join(folder, 'node_modules/three'), { recursive: true });
  // Noise does not compress, so this picture is about 6 MB.
  writeFileSync(join(folder, 'index.html'), `<!doctype html><body style="background:#111"><canvas width="1920" height="1080" style="width:1280px;height:720px"></canvas><script>
    const pen = document.querySelector('canvas').getContext('2d'), image = pen.createImageData(1920, 1080);
    for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
    pen.putImageData(image, 0, 0); window.ready = true</script>`);
  const shot = spawnSync(process.execPath, [join(folder, 'shot.mjs'), 'wide'], { cwd: folder, encoding: 'utf8', env: { ...process.env, CHROME: chrome, LIMIT: '20' } });
  assert.equal(shot.status, 0, shot.stderr);
  const png = readFileSync(join(folder, 'wide.png'));
  assert.ok(png.length > 4.2e6, `${png.length} bytes`); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 1080]);
});

test('a small canvas stretched over the screen is saved at screen size', { skip: !chrome && 'Chrome is not installed' }, () => {
  const folder = join(parent, 'small'); execFileSync(process.execPath, [start, 'small'], { cwd: parent });
  mkdirSync(join(folder, 'node_modules/three'), { recursive: true });
  writeFileSync(join(folder, 'index.html'), '<!doctype html><body><canvas width="320" height="180" style="width:1280px;height:720px;image-rendering:pixelated"></canvas><script>document.querySelector("canvas").getContext("2d").fillRect(0, 0, 9, 9); window.ready = true</script>');
  const shot = spawnSync(process.execPath, [join(folder, 'shot.mjs'), 'wide'], { cwd: folder, encoding: 'utf8', env: { ...process.env, CHROME: chrome, LIMIT: '20' } });
  assert.equal(shot.status, 0, shot.stderr);
  const png = readFileSync(join(folder, 'wide.png')); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 1080]);
});
