import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const root = new URL('../components/', import.meta.url);
const manifests = new Map(readdirSync(root, { withFileTypes: true })
  .map((entry) => new URL(`${entry.name}/component.json`, root))
  .filter((file) => existsSync(file))
  .map((file) => JSON.parse(readFileSync(file, 'utf8')))
  .map((manifest) => [manifest.id, manifest]));

/** Whether a version satisfies the caret range a component asks for: ^1.0.7 takes 1.0.7 up to 2.0.0. */
function fits(version, range) {
  const wanted = /^\^([1-9]\d*)\.(\d+)\.(\d+)$/.exec(range), have = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  assert.ok(wanted && have, `this test reads ranges like ^1.2.3, not ${range} against ${version}`);
  const [major, minor, patch] = wanted.slice(1).map(Number), [a, b, c] = have.slice(1).map(Number);
  return a === major && (b > minor || (b === minor && c >= patch));
}

// A card holds one copy of a component, the official or the community one, and it serves whoever asks
// for either (hearthroom 0.13.43). So the copy here must fit every range asked for under both names.
test('every community component installs into one card with the community copy of what it needs', () => {
  const asked = [...manifests.values()].flatMap((manifest) => Object.entries(manifest.requires?.components ?? {}).map(([id, range]) => ({ from: manifest.id, id, range })));
  assert.ok(asked.some(({ id }) => id === 'official/game-core'), 'components that ask for the official core are covered');
  const refused = asked.map((ask) => ({ ...ask, copy: manifests.get(ask.id.replace(/^official\//, 'community/')) }))
    .filter(({ copy, range }) => copy && !fits(copy.version, range))
    .map(({ from, id, range, copy }) => `${from} asks for ${id} ${range}; the copy here is ${copy.version}`);
  assert.deepEqual(refused, []);
});
