// Recomputes every number in RESULTS.md from raw.jsonl. The verdict of each reply is judged again from its text.
//   node evidence/analyze.mjs [--raw file]
import { readFileSync } from 'node:fs';
import { PAIRS, WAYS, judge } from './cases.mjs';
const i = process.argv.indexOf('--raw'), rows = readFileSync(i < 0 ? new URL('raw.jsonl', import.meta.url) : process.argv[i + 1], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
rows.forEach((r) => { r.result = judge(PAIRS.find((p) => p.name === r.pair), r.way, r.reply); });
const ARMS = ['before', 'component', 'both'], pct = (L, k) => (100 * L.filter((r) => r.result === k).length / L.length).toFixed(1).padStart(5), rate = (arm, pair) => { const L = rows.filter((r) => r.arm === arm && r.pair === pair); return L.filter((r) => r.result === 'mixed').length / L.length; };
for (const way of ['all', ...WAYS]) for (const arm of ARMS) { const L = rows.filter((r) => r.arm === arm && (way === 'all' || r.way === way)); console.log(way.padEnd(8), arm.padEnd(10), `n ${String(L.length).padStart(3)}  mixed ${pct(L, 'mixed')}%  right ${pct(L, 'right')}%  none ${pct(L, 'none')}%`); }
function signFlip(d) { const mean = Math.abs(d.reduce((a, b) => a + b, 0)); let hit = 0; const N = 2 ** d.length; for (let m = 0; m < N; m++) if (Math.abs(d.reduce((s, x, k) => s + (m >> k & 1 ? -x : x), 0)) >= mean - 1e-9) hit++; return hit / N; }
for (const arm of ['component', 'both']) { const d = PAIRS.map((p) => rate(arm, p.name) - rate('before', p.name)); console.log(`${arm} - before: ${(100 * d.reduce((a, b) => a + b, 0) / d.length).toFixed(1)} points of mixed scenes, p = ${signFlip(d).toFixed(4)}, pairs less/same/more ${d.filter((x) => x < -1e-9).length}/${d.filter((x) => Math.abs(x) <= 1e-9).length}/${d.filter((x) => x > 1e-9).length}`); }
