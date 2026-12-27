import { copyFile, mkdir } from 'node:fs/promises';

// Keep both editor entry points in sync with the Godot plugin source.
const plugin = ['hearthroom_bridge.gd', 'plugin.cfg', 'plugin.gd'];
const project = ['export_presets.cfg', 'main.gd', 'main.tscn', 'project.godot',
  'stage-seats-case.json', 'stage_seats.gd', 'stage_seats.tscn'];
const pluginDirectories = [
  'addons/hearthroom/',
  'templates/starter/godot/addons/hearthroom/',
  '.author/addons/hearthroom/',
  '.author/templates/starter/godot/addons/hearthroom/',
];
for (const directory of pluginDirectories) {
  const destination = new URL(directory, import.meta.url);
  await mkdir(destination, { recursive: true });
  for (const file of plugin) {
    await copyFile(new URL(`src/godot/hearthroom/${file}`, import.meta.url), new URL(file, destination));
  }
}

// Ship the same optional witness scene and case data as the shared example.
const example = new URL('../../templates/stage-seats/', import.meta.url);
const starter = new URL('templates/starter/godot/', import.meta.url);
await copyFile(new URL('godot/stage_seats.gd', example), new URL('stage_seats.gd', starter));
await copyFile(new URL('stage-seats-case.json', example), new URL('stage-seats-case.json', starter));

// The CLI skips dot-prefixed folders in both game manifests and media scans.
for (const file of project) {
  await copyFile(
    new URL(`templates/starter/godot/${file}`, import.meta.url),
    new URL(`.author/templates/starter/godot/${file}`, import.meta.url),
  );
}
