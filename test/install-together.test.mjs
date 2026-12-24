import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const root = new URL('../components/', import.meta.url);
const manifests = new Map(readdirSync(root, { withFileTypes: true })
  .map((entry) => new URL(`${entry.name}/component.json`, root))
  .filter((file) => existsSync(file))
  .map((file) => JSON.parse(readFileSync(file, 'utf8')))
  .map((manifest) => [manifest.id, manifest]));

/** Every id a card locks when `id` is installed, with the component that asked for it. */
function locked(id, from = id, out = new Map()) {
  if (out.has(id)) return out;
  out.set(id, from);
  for (const dep of Object.keys(manifests.get(id)?.requires?.components ?? {})) locked(dep, id, out);
  return out;
}

// A card cannot lock official/<name> and community/<name> together. The community copy of a
// core component replaces the official one, so only that copy itself may stand apart.
test('every community component installs into one card, without two sources for the same name', () => {
  const card = new Map();
  for (const id of manifests.keys()) {
    if (id === 'community/game-core') continue;
    for (const [dep, from] of locked(id)) if (!card.has(dep)) card.set(dep, from);
  }
  const clashes = [...card].filter(([id]) => id.startsWith('official/') && card.has(id.replace('official/', 'community/')))
    .map(([id, from]) => `${id} (for ${from}) and ${id.replace('official/', 'community/')} (for ${card.get(id.replace('official/', 'community/'))})`);
  assert.deepEqual(clashes, []);
});
