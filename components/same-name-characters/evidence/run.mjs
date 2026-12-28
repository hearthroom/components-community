// Runs PLAN.md against a local OpenAI-compatible server. Nothing leaves the given URL and no key is read.
//   node evidence/run.mjs [--model <id>] [--url http://127.0.0.1:1234/v1] [--out raw.jsonl] [--print]
// An interrupted run continues where it stopped.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { attach, bind, create, fired, peopleOf } from '../dist/index.mjs';
import { PAIRS, WAYS, book, judge, line, owner } from './cases.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const out = arg('out', new URL('raw.jsonl', import.meta.url)), model = arg('model', 'qwen/qwen3-14b'), url = arg('url', 'http://127.0.0.1:1234/v1');
const ARMS = ['before', 'component', 'both'], done = new Set(existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : []);

export function request(p, way, arm) {
  const said = line(p, way), home = p.sides[0].world, original = book(p);
  let lore = fired(original, [said]), text = said;
  if (arm !== 'before') {
    const net = create({ home, worlds: p.sides.map((s) => ({ name: s.world })), people: peopleOf(original, owner(p)).people, rels: [{ world: p.sides[1].world, a: p.name, rel: p.rel, b: p.kin }] });
    const bound = bind(original, owner(p)).lorebook;
    text = attach(net, { said });
    lore = arm === 'both' ? bound.entries : fired(bound, [text]);
  }
  return { system: `你是故事的說書人。故事發生在${home}。用繁體中文寫下一段劇情，120 字左右，寫出對方的樣子、拿的武器和說的話。\n\n設定資料：\n${lore.map((e) => e.content).join('\n\n')}\n/no_think`, user: text, entries: lore.length };
}

const jobs = [];
PAIRS.forEach((p, i) => WAYS.forEach((way) => [1, 2, 3].forEach((rep) => { const n = jobs.length / 3; ARMS.forEach((_, k) => jobs.push({ p, way, rep, arm: ARMS[(k + n) % 3], seed: 1000 * i + 10 * WAYS.indexOf(way) + rep })); })));
if (process.argv.includes('--print')) { for (const arm of ARMS) console.log(arm, request(PAIRS[0], arg('way', 'kin'), arm)); process.exit(0); }
const t0 = Date.now();
for (const j of jobs) {
  const id = [j.p.name, j.way, j.rep, j.arm].join('|');
  if (done.has(id)) continue;
  const r = request(j.p, j.way, j.arm);
  const res = await fetch(`${url}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, seed: j.seed, temperature: 0.7, max_tokens: 320, messages: [{ role: 'system', content: r.system }, { role: 'user', content: r.user }] }) });
  if (!res.ok) throw new Error(`server said ${res.status}`);
  const reply = (await res.json()).choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  appendFileSync(out, JSON.stringify({ id, pair: j.p.name, way: j.way, rep: j.rep, arm: j.arm, seed: j.seed, entries: r.entries, said: r.user, reply, result: judge(j.p, j.way, reply) }) + '\n');
}
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s`);
