// The CLI copies files[], not the repository tree. A license in dist/ is
// skipped by automatic package discovery, so check the actual delivery set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(path, 'utf8');
const compact = text => text.replace(/\s+/g, ' ').trim();
const notice = /(?:^|[/_.-])(?:licen[cs]es?|notices?|copying)(?:$|[_.-])/i;
const terms = {
  MIT: /Permission is hereby granted[\s\S]+?THE SOFTWARE IS PROVIDED[\s\S]+?DEALINGS IN THE SOFTWARE/i,
  'Apache-2.0': /Apache License\s+Version 2\.0[\s\S]+?END OF TERMS AND CONDITIONS/,
  'BSD-2-Clause': /Redistribution and use in source and binary forms[\s\S]+?EVEN IF ADVISED OF THE POSSIBILITY/i,
  'BSD-3-Clause': /Redistribution and use in source and binary forms[\s\S]+?Neither the name[\s\S]+?EVEN IF ADVISED OF THE POSSIBILITY/i,
};

test('each package delivers its third-party notices in files[] or verbatim in shipped code', () => {
  const problems = [];
  const credits = read(join(root, 'NOTICE'));
  for (const dir of JSON.parse(read(join(root, 'hearthroom-source.json'))).components) {
    const folder = join(root, dir);
    const manifest = JSON.parse(read(join(folder, 'component.json')));
    const texts = new Map(manifest.files
      .filter(f => notice.test(f.path) || /\.(?:[cm]?js|css|html)$/i.test(f.path))
      .map(f => [f.path, compact(read(join(folder, f.path)))]));
    const shipped = [...texts.values()];
    const standalone = [...texts].filter(([name]) => notice.test(name)).map(([, text]) => text);
    for (const name of ['.', 'dist', 'assets', 'licenses']) {
      const base = join(folder, name);
      if (!existsSync(base)) continue;
      for (const file of readdirSync(base, { recursive: name !== '.', withFileTypes: true })) {
        if (!file.isFile() || (name !== 'licenses' && !notice.test(file.name))) continue;
        const license = compact(read(join(file.parentPath, file.name)));
        if (!license || !shipped.some(body => body.includes(license)))
          problems.push(dir + ': ' + file.name + ' missing from package');
      }
    }
    for (const file of manifest.files) {
      if (notice.test(file.path)) continue;
      // First-party MIT code need not repeat the repository license. A
      // credited third-party file still needs its terms even when also MIT.
      const body = texts.get(file.path) ?? '';
      const credited = credits.includes(manifest.id.split('/')[1] + '/' + file.path)
        || /\bcopyright\s+(?:©|\(c\)|\d{4})|@license\b|SPDX-License-Identifier:/i.test(body);
      if (!credited && (!file.license || file.license === manifest.license)) continue;
      if (!file.license || ![body, ...standalone].some(text => terms[file.license]?.test(text)))
        problems.push(dir + ': ' + file.path + ' missing ' + (file.license ?? 'declared') + ' terms');
    }
  }
  assert.deepEqual(problems, []);
});
