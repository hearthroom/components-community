import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../dist/index.mjs';
test('standalone loaders only', () => assert.deepEqual(Object.keys(api).sort(), ['loadKTX2', 'loadModel']));
