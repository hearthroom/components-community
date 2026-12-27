import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function trial(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'lantern-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const card = join(cwd, 'my-game');
  const build = join(cwd, 'godot-project/build');
  mkdirSync(build, { recursive: true });
  mkdirSync(join(card, 'assets'), { recursive: true });
  const put = (file, value) => writeFileSync(join(card, file), value);
  put('card.json', JSON.stringify({ name: 'my-game', language: 'ja', type: 'story', media: {} }));
  put('welcome.md', '<!-- Opening message the character sends first. -->\n');
  put('definition.md', '<!-- Private definition of the character: who they are, how they speak, what the story is about. -->\n');
  put('hearthroom.lock.json', JSON.stringify({ components: [
    { id: 'official/game-core', dir: 'assets/components/official/game-core@1.9.8' },
    { id: 'community/engine-godot', dir: 'assets/components/community/engine-godot@1.0.3' },
  ] }));
  for (const ext of ['html', 'js', 'wasm', 'audio.worklet.js']) writeFileSync(join(build, 'game.' + ext), ext);
  const script = fileURLToPath(new URL('../templates/starter/setup-lantern.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
  const read = name => readFileSync(join(card, name), 'utf8');
  return { run, put, read, card, build };
}

test('wire a fresh CLI card to the locked core and starter and only the exported game files', t => {
  const { run, read, card, build } = trial(t);
  writeFileSync(join(build, 'game.pck'), 'pck');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(join(card, 'assets/godot')).sort(), ['game.audio.worklet.js', 'game.js', 'game.pck', 'game.wasm']);
  const config = JSON.parse(read('card.json'));
  assert.equal(config.language, 'ja');
  assert.equal(config.game.engine, 'godot');
  const [rule] = JSON.parse(read('rules.json')).rules;
  assert.equal(read('welcome.md').trim(), rule.find);
  assert.ok(rule.replace.includes('components/official/game-core@1.9.8/dist/index.mjs'));
  assert.ok(rule.replace.includes('components/community/engine-godot@1.0.3/dist/templates/starter.mjs'));
  const oracle = JSON.parse(read('contexts/oracle.json'));
  assert.deepEqual(oracle.tools, config.tools.map(tool => tool.name));
  assert.equal(oracle.maxChargePerCall, 33);
  assert.equal(run().status, 1);
});

test('an incomplete build or a written opening leaves the card untouched', t => {
  const { run, read, put, build } = trial(t);
  const original = read('card.json');
  assert.match(run().stderr, /game\.pck/);
  assert.equal(read('card.json'), original);
  writeFileSync(join(build, 'game.pck'), 'pck');
  put('welcome.md', 'My story');
  assert.match(run().stderr, /fresh card/);
  assert.equal(read('welcome.md'), 'My story');
  assert.equal(read('card.json'), original);
});
