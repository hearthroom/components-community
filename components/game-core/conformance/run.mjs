import { readFile } from 'node:fs/promises';
import { createGame, hashState } from '../dist/index.mjs';
import { verifyPlayableCanvas } from './canvas.mjs';
import { runRuntimeConformance } from './runtime.mjs';

const args = process.argv.slice(2);
if (args.length !== 0 && (args.length !== 2 || args[0] !== '--canvas' || !args[1])) {
  console.error('Usage: node conformance/run.mjs [--canvas <measurements.json>]');
  process.exit(2);
}

const checks = await runRuntimeConformance({ createGame, hashState });
const canvas = { id: 'first-playable-canvas', status: 'skipped' };
if (args.length) {
  try {
    verifyPlayableCanvas(JSON.parse(await readFile(args[1], 'utf8')));
    canvas.status = 'passed';
  } catch (error) {
    canvas.status = 'failed';
    canvas.message = error.message;
  }
}
checks.push(canvas);
const ok = checks.every(check => check.status !== 'failed');
const complete = checks.every(check => check.status === 'passed');
const report = JSON.stringify({ protocol: 1, ok, complete, checks });
process.stdout.write(report + '\n', () => process.exit(ok ? 0 : 1));
