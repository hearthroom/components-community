// The runtime conformance cases shipped in conformance/ run here too, so a change that breaks
// them is caught in this repository and not first when the official repository promotes it.
import test from 'node:test';
import { createGame, hashState } from '../src/index.mjs';
import { registerRuntimeConformance } from '../conformance/runtime.mjs';

registerRuntimeConformance(test, { createGame, hashState });
