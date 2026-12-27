import test from 'node:test';
import { registerStageBridgeTests } from '../../../test/fixtures/stage/bridge-cases.mjs';
import { createPlatformBridge } from '../dist/index.mjs';

registerStageBridgeTests(test, 'Unity Web bundle', createPlatformBridge);
