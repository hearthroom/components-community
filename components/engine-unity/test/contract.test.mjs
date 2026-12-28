import test from 'node:test';
import { existsSync } from 'node:fs';
import { createPlatformBridge } from '../dist/index.mjs';

const sharedCases = new URL('../../../test/fixtures/stage/bridge-cases.mjs', import.meta.url);
if (existsSync(sharedCases)) {
  const { registerStageBridgeTests } = await import(sharedCases.href);
  registerStageBridgeTests(test, 'Unity Web bundle', createPlatformBridge);
} else {
  test('Unity Web bundle stage bridge contract', { skip: 'shared stage bridge test cases are not in this repository' }, () => {});
}
