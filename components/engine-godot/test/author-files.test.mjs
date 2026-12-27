import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const component = new URL('../', import.meta.url);
const plugin = ['hearthroom_bridge.gd', 'plugin.cfg', 'plugin.gd'];
const project = [
  'export_presets.cfg',
  'main.gd',
  'main.tscn',
  'project.godot',
  'stage_seats.gd', 'stage_seats.tscn', 'stage-seats-case.json',
  ...plugin.map(name => `addons/hearthroom/${name}`),
];

test('Godot installs the plugin and complete starter project as locked author files', async () => {
  const manifest = JSON.parse(await readFile(new URL('component.json', component), 'utf8'));
  const authorFiles = [
    ...plugin.map(name => `.author/addons/hearthroom/${name}`),
    ...project.map(name => `.author/templates/starter/godot/${name}`),
  ];
  const entries = manifest.files.filter(file => !file.path.startsWith('dist/'));
  assert.deepEqual(entries.map(file => file.path).sort(), authorFiles.sort());
  for (const file of entries) {
    assert.match(file.path, /\.(?:gd|cfg|godot|tscn|json)$/);
    const bytes = await readFile(new URL(file.path, component));
    assert.equal(file.bytes, bytes.length, file.path);
    assert.equal(file.sha256, createHash('sha256').update(bytes).digest('hex'), file.path);
  }
});

test('the standalone plugin and the starter ship identical files from the same source', async () => {
  for (const name of plugin) {
    const source = await readFile(new URL(`src/godot/hearthroom/${name}`, component));
    for (const destination of ['.author/addons/hearthroom', '.author/templates/starter/godot/addons/hearthroom', 'addons/hearthroom', 'templates/starter/godot/addons/hearthroom']) {
      assert.deepEqual(await readFile(new URL(`${destination}/${name}`, component)), source);
    }
  }
});

test('the installed witness scene uses the shared scenario and exports its JSON', async () => {
  const project = new URL('.author/templates/starter/godot/', component);
  const source = new URL('../../templates/stage-seats/', component);
  for (const file of ['godot/stage_seats.gd', 'stage-seats-case.json']) {
    assert.deepEqual(await readFile(new URL(file.split('/').pop(), project)), await readFile(new URL(file, source)));
  }
  assert.match(await readFile(new URL('export_presets.cfg', project), 'utf8'), /include_filter="stage-seats-case\.json"/);
  assert.match(await readFile(new URL('stage_seats.tscn', project), 'utf8'), /res:\/\/stage_seats\.gd/);
});
