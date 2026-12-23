import { copyFile, mkdir } from 'node:fs/promises';

// Keep both editor entry points in sync with the Godot plugin source.
const plugin = ['hearthroom_bridge.gd', 'plugin.cfg', 'plugin.gd'];
const project = ['export_presets.cfg', 'main.gd', 'main.tscn', 'project.godot'];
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

// The CLI skips dot-prefixed folders in both game manifests and media scans.
for (const file of project) {
  await copyFile(
    new URL(`templates/starter/godot/${file}`, import.meta.url),
    new URL(`.author/templates/starter/godot/${file}`, import.meta.url),
  );
}
