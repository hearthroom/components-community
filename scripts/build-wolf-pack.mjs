// Turns a werewolf character pack (docs: cards/wolf6/docs/character-packs.md) into the display rule
// its DLC carries, after the same check the game makes. Prints the rule as JSON.
// A pack may be written in several files, so that a voice or a line can be changed without touching
// the rest: they are laid over each other in order, and people are matched by key.
// Usage: node scripts/build-wolf-pack.mjs <pack.json> [<lines.json> <voices.json> ...]
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readPack, PACK_LANGS } from '../cards/wolf6/packs.mjs';
import { roleWords } from '../cards/wolf6/talk.mjs';

const RULE_MAX = 512 * 1024;

const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
/** Several files of one pack as one. The first file that lists the people sets their order. */
export function mergePack(parts) {
  const out = {};
  for (const part of parts) {
    if (!isObject(part)) throw new Error('Each file of a pack is one JSON object');
    for (const [k, v] of Object.entries(part)) {
      if (k !== 'people' || !out.people) { out[k] = k === 'people' ? v.map((p) => ({ ...p })) : v; continue; }
      for (const p of v) {
        const was = out.people.find((x) => x.key === p.key);
        if (!was) throw new Error(`No person "${p.key}" in the files before this one`);
        Object.assign(was, p);
      }
    }
  }
  return out;
}

/** Where a pack uses a word for a role. The page reads "I am the hunter" as a claim, and so does the
 * table: a person called that, or taught to say it, would be taken for one. Any language counts,
 * since a seat may use its English nickname in a match played in another. */
export function roleWordsIn(pack) {
  const found = [];
  const look = (at, text) => { const hit = PACK_LANGS.flatMap((l) => roleWords(text, l))[0]; if (hit) found.push(`${at}: "${hit.text}"`); };
  const each = (at, texts) => { for (const [l, t] of Object.entries(texts)) look(`${at}.${l}`, t); };
  for (const p of pack.people) {
    look(`${p.key}.label`, p.label); look(`${p.key}.play`, p.play); each(`${p.key}.name`, p.name); each(`${p.key}.style`, p.style);
    for (const [k, t] of Object.entries(p.lines)) each(`${p.key}.lines.${k}`, t);
  }
  for (const [i, b] of pack.bonds.entries()) each(`bonds[${i}].text`, b.text);
  return found;
}

export function packRule(raw) {
  const r = readPack(raw);
  if (!r.pack) throw new Error(`This pack cannot be played (${r.why}): ${r.at}`);
  if (r.dropped) throw new Error(`The colours of this pack would be dropped: ${r.dropped}`);
  const roles = roleWordsIn(r.pack);
  if (roles.length) throw new Error(`This pack uses words for roles:\n${roles.join('\n')}`);
  // Written so that nothing in a text can end the script, or be read as part of a replacement.
  const data = JSON.stringify(r.pack).replace(/[<$\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const replace = `<script>(Array.isArray(window.__wolf6Packs)?window.__wolf6Packs:(window.__wolf6Packs=[])).push(${data})</script>`;
  if (Buffer.byteLength(replace) > RULE_MAX) throw new Error('This pack is larger than one display rule may be (512 KB)');
  return { name: `wolf6 pack ${r.pack.id} ${r.pack.version}`, find: `⟦wolf6-pack:${r.pack.id}⟧`, replace, enabled: true };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!process.argv[2]) { console.error('Usage: node scripts/build-wolf-pack.mjs <pack.json> [<more.json> ...]'); process.exit(2); }
  try { const parts = await Promise.all(process.argv.slice(2).map(async (f) => JSON.parse(await readFile(f, 'utf8'))));
    console.log(JSON.stringify(packRule(mergePack(parts)), null, 2));
  } catch (e) { console.error(e.message); process.exit(1); }
}
