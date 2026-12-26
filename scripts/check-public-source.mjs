// Run from the repository root. Never print matched values or source excerpts.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Lowercase ASCII project tokens, stored as fingerprints so the rule itself
// doesn't publish a directory of internal names. These are not secrets.
const projectNames = new Set([
  '4f87201aa4b73b3cf01a9ded2ce06310c33db2681147d75a1e27faeb9af6536b',
  '94f881fa51f0e25689c21cb7971fe5d1e33d414958b116fe0987ba5c4765b8ae',
  '060265dbf2a3659b4ba5dfc046d286898ca157b8d6961aad1c7a8929f4ec6f78',
  '7f72ba5e4093ab6e96d0c49d930469e471456c91a51203490ff4c08b11bab1be',
  'b6a5689f28a48ae1464c1883180367167f37730b300893cafe8b351bc3bcf294',
]);
const known = new Map();
function internalName(line, names) {
  for (const [word] of line.matchAll(/(?<![a-z0-9])[a-z][a-z0-9]{6,15}(?![a-z0-9])/gi)) {
    const key = word.toLowerCase();
    if (!known.has(key)) known.set(key, createHash('sha256').update(key).digest('hex'));
    if (names.has(known.get(key))) return true;
  }
  return false;
}

const key = /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[\w]{70,}|sk-(?:proj-|ant-)?[\w-]{24,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}|xox[baprs]-[\w-]{20,}|npm_[a-zA-Z0-9]{36})\b|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;
const userInfo = /\b(?:https?|postgres(?:ql)?|redis):\/\/[^\s/:@]+:[^\s/@]{8,}@/i;
const assigned = /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|auth[_-]?token|token|password)["']?\s*[:=]\s*(?:["'`][a-z0-9_+./=-]{20,}["'`]|[a-z0-9_+/=-]{20,}(?=[\s,;}]|$))|\bbearer\s+[a-z0-9_+./=-]{20,}/i;
const internal = /\b(?:https?|wss?|ssh|postgres(?:ql)?|redis):\/\/(?:[^\s/@]+@)?(?:(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)\.\d{1,3}(?:\.\d{1,3}){1,2}|[\w.-]+\.(?:internal|corp|lan|local|localdomain|svc\.cluster\.local)|\[(?:fc|fd)[a-f0-9:]+\])(?=[:/?#\s"'`)]|$)/i;
const privatePath = /(?:^|[\s"'(`=:\[])(?:\/(?:Users|home)\/[\w.-]+\/|[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+[\\/]+|\/(?:private\/)?var\/folders\/|(?:\.\.\/)*private\/studio\/|worktrees\/\d{4}-\d{2}-\d{2}-)/i;

// A numeric literal in game code might be a score, timeout or map area.
// Match a card reference, or a whole identifier in prose, links or strings.
function cardNumber(line) {
  if (/(?:\b(?:cards?|play|demo|card[_-]?(?:id|no|number)|demoCard)|卡號|卡号|卡片|角色卡|作品編號)["'\s/:=#-]{0,12}[1-9]\d{5,8}\b/i.test(line)) return true;
  return /^\s*#?10\d{4}\s*$|["'`\[]10\d{4}["'`\]]|\(10\d{4}\s+[a-z]/i.test(line);
}

export function scan(file, text, names = projectNames) {
  if (/^(?:cards|components)\/[a-z0-9-]+\/component\.json$/.test(file)) {
    try {
      const data = JSON.parse(text);
      if (/^[1-9]\d*$/.test(data.demoCard) && typeof data.demoCard === 'string') {
        text = text.replace(/"demoCard"\s*:\s*"(\d+)"/, (field, value) =>
          value === data.demoCard ? field.replace(value, '') : field);
      }
    } catch { /* Invalid JSON is checked as ordinary text. */ }
  }
  const hits = [];
  let number = 0;
  for (const line of text.split('\n')) {
    number++;
    const flag = rule => hits.push({ line: number, rule });
    if (key.test(line) || assigned.test(line) || userInfo.test(line)) flag('credential');
    if (internal.test(line)) flag('internal URL');
    if (privatePath.test(line)) flag('private path');
    if (internalName(line, names)) flag('internal name');
    if (cardNumber(line)) flag('card number');
  }
  return hits;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
// Do not require a new release of an immutable component for a historical
// comment. Only the exact same line in the same file can be grandfathered,
// at most once per occurrence. Credential findings always block.
function priorLines(base, file) {
  const counts = new Map();
  if (!base || !git('ls-tree', '-z', base, '--', file)) return counts;
  const old = git('show', base + ':' + file);
  const lines = old.split('\n');
  for (const hit of scan(file, old)) {
    const id = hit.rule + ':' + lines[hit.line - 1];
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

function check() {
  let base = process.env.BASE_COMMIT;
  if (base && /^0+$/.test(base)) base = '';
  if (base) {
    if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('Invalid base commit');
    git('cat-file', '-e', base + '^{commit}');
  }
  let total = 0;
  for (const file of git('ls-files', '-z').split('\0').filter(Boolean)) {
    const pathHits = scan('', file);
    if (pathHits.length) {
      total++;
      console.error('[redacted filename] ' + pathHits[0].rule);
    }
    const entry = lstatSync(file);
    const bytes = entry.isSymbolicLink() ? readlinkSync(file, 'buffer') : readFileSync(file);
    if (bytes.subarray(0, 8192).includes(0)) continue;
    const text = bytes.toString('utf8');
    const hits = scan(file, text);
    if (!hits.length) continue;
    const lines = text.split('\n');
    const old = priorLines(base, file);
    const label = pathHits.length ? '[redacted filename]' : JSON.stringify(file);
    for (const { line, rule } of hits) {
      const id = rule + ':' + lines[line - 1];
      if (rule !== 'credential' && old.get(id)) {
        old.set(id, old.get(id) - 1);
        continue;
      }
      total++;
      console.error(label + ':' + line + ' ' + rule);
    }
  }
  if (total) process.exitCode = 1;
  console.log('Public source findings: ' + total);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check();
  } catch {
    // A filesystem or Git error may include a sensitive filename.
    console.error('Public source check could not read the checkout or base commit.');
    process.exitCode = 1;
  }
}
