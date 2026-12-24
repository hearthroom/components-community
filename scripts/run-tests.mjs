import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectTests(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTests(full));
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) out.push(full);
  }
  return out.sort();
}

const files = [
  ...collectTests(path.join(root, 'test')),
];
const componentsRoot = path.join(root, 'components');
if (existsSync(componentsRoot)) {
  for (const entry of readdirSync(componentsRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      files.push(...collectTests(path.join(componentsRoot, entry.name, 'test')));
    }
  }
}

if (files.length === 0) {
  console.log('No test files found.');
  process.exit(0);
}

const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], { stdio: 'inherit', cwd: root });
process.exit(result.status ?? 1);
