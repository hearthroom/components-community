import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

// The card installs a single module. Keep shared helpers private to each source group.
function bundle(name, paths) {
  const sources = paths.map(path => {
    const source = read(path);
    const digest = createHash('sha256').update(source).digest('hex');
    return '// ' + path.split('/').pop() + ' sha256 ' + digest + '\n' +
      source.replace(/^import \{ bridgeVersion, methods, events \} from '\.\/stage-methods\.mjs';?$/m, '')
        .replace(/^export /gm, '');
  });
  return 'const ' + name + ' = (() => {\n' + sources.join('\n') + '\nreturn ' + name + ';\n})();\n';
}

export function buildRuntime() {
  return read('../engine-web/dist/index.mjs') + '\nexport ' +
    bundle('createPlatformBridge', ['../../shared/stage-methods.mjs','../../shared/stage-bridge.mjs']) +
    bundle('createStageText', ['../../shared/stage-text.mjs']) +
    bundle('createReturnEntry', ['../game-barrier/src/return-entry.mjs']) +
    ['controls','platform','rooms','adapter'].map(n => read('./src/' + n + '.mjs')).join('');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  writeFileSync(new URL('./dist/index.mjs', import.meta.url), buildRuntime());
}
