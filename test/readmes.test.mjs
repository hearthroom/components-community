// READMEs are free to change their wording. These checks only cover what a reader would trip over:
// a missing language, a picture that is not there, or a sample that uses something not exported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../components/', import.meta.url);
const FILES = ['README.md', 'README.zh-Hant.md', 'README.zh-Hans.md', 'README.ja.md', 'README.ko.md'];
const ids = readdirSync(ROOT).filter((id) => existsSync(new URL(`${id}/component.json`, ROOT)));
const read = (id, file) => readFileSync(new URL(`${id}/${file}`, ROOT), 'utf8');

/** Names a sample takes from a component: `const { a, b: c } = await use('id', 'dist/x.mjs')`. */
function namesUsed(text) {
  const found = [];
  for (const [, names, id, file] of text.matchAll(/const \{([^}]+)\} = await use\('([\w-]+)'(?:, '([^']+)')?\)/g)) {
    for (const part of names.split(',')) {
      const name = part.split(':')[0].trim();
      if (name) found.push({ id, file: file ?? 'dist/index.mjs', name });
    }
  }
  return found;
}

test('every component has a README in five languages and the pictures it shows', () => {
  for (const id of ids) {
    for (const file of FILES) {
      assert.ok(existsSync(new URL(`${id}/${file}`, ROOT)), `${id} has no ${file}`);
      for (const [, path] of read(id, file).matchAll(/!\[[^\]]*\]\((?!https?:)([^)\s]+)\)/g)) {
        assert.ok(existsSync(new URL(`${id}/${path}`, ROOT)), `${id} ${file} shows ${path}, which does not exist`);
      }
    }
  }
});

test('README samples only use what the components export', async () => {
  const loaded = new Map();
  for (const id of ids) {
    for (const file of FILES) {
      for (const used of namesUsed(read(id, file))) {
        const path = `${used.id}/${used.file}`;
        assert.ok(existsSync(new URL(path, ROOT)), `${id} ${file} loads ${path}, which does not exist`);
        if (used.file.endsWith('phaser.esm.min.js')) continue; // needs a browser to load
        if (!loaded.has(path)) loaded.set(path, await import(new URL(path, ROOT)));
        assert.ok(used.name in loaded.get(path), `${id} ${file} uses ${used.name}, which ${path} does not export`);
      }
    }
  }
});
