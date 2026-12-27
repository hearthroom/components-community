import { test } from 'node:test';
import { createPlatformBridge } from '../dist/index.mjs';
import { registerStageBridgeTests } from '../../../test/fixtures/stage/bridge-cases.mjs';

registerStageBridgeTests(test, 'Godot Web distribution', createPlatformBridge);
