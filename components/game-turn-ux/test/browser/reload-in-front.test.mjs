// A page reloaded in front of the player right after a step went out, in a real Chrome. The page never
// leaves the foreground, so nothing but opening it can start the check, and the last save of the page
// before had not arrived. Runs in CI and with BROWSER_TESTS=1; CHROME names another browser.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { platform, sleep, until } from '../../../game-core/test/support/tabs.mjs';

const components = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const chrome = [process.env.CHROME, '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((file) => file && existsSync(file));
const skip = !(process.env.CI || process.env.BROWSER_TESTS) ? 'set BROWSER_TESTS=1 to run it here' : !chrome ? 'no Chrome' : false;

const PAGE = `<!doctype html><meta charset="utf-8"><script type="module">
import { createGame } from '/game-core/dist/index.mjs';
import { createTurnUxCore } from '/game-turn-ux/dist/index.mjs';
import { definition } from '/game-core/conformance/fixture.mjs';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { tab, saves, travel } = await (await fetch('/boot')).json();
async function ask(name, ...args) {
  let reply;
  try { reply = await (await fetch('/ask', { method: 'POST', body: JSON.stringify({ tab, name, args }) })).json(); } catch { reply = { error: 'NETWORK' }; }
  if (reply.error) throw Object.assign(new Error(reply.error), { code: reply.error });
  return reply.value;
}
const kept = new Map(saves), wait = { travel };
const sdk = {
  capabilities: () => ({ contexts: true }),
  message: { capabilities: () => ({ tools: true }) },
  generation: { get: () => ({ phase: 'idle' }) },
  history: { capabilities: () => ({ available: true }), list: () => ask('history.list') },
  archive: { list: () => ask('archive.list') },
  save: {
    get: (key) => structuredClone(kept.get(key)), keys: () => [...kept.keys()],
    async set(key, value) { kept.set(key, structuredClone(value)); await sleep(wait.travel); await ask('save.set', key, value); },
    async remove(key) { await sleep(wait.travel); await ask('save.remove', key); kept.delete(key); },
  },
  batch: { open: (options) => ask('batch.open', options), close: (id) => ask('batch.close', id) },
  context: {
    quoteMany: (items) => ask('context.quoteMany', items), quote: (...args) => ask('context.quote', ...args),
    run: (id, vars, { signal, ...options } = {}) => ask('context.run', id, vars, options),
    instances: () => ask('context.instances'), list: (...args) => ask('context.list', ...args),
  },
  on() {},
};
const game = createGame(definition(), sdk, { seed: 'seed', slots: true });
const ux = createTurnUxCore({ game, autoRetry: 0 });
window.seen = [];
ux.getState && setInterval(() => { const { status, rejoining } = ux.getState(); const now = status + (rejoining ? ':rejoining' : ''); if (seen.at(-1) !== now) seen.push(now); }, 10);
await game.save.restore();
await game.turn.resume().catch(() => null); // as a card does when it opens
ux.refresh();
Object.assign(window, { game, ux, wait, look: async () => JSON.stringify({ status: ux.getState().status, value: game.state.value, pending: game.turn.pending(), locked: game.locked, seen,
  shown: document.visibilityState, held: (await navigator.locks.query()).held.length }) });
</script>`;

/** The platform outside the page, so that calls, charges and saves live on when the page goes. */
async function stage() {
  const p = platform(), tabs = [];
  const net = { delay: 0, refuse: false, refused: 0, travel: 0, runs: [], answer: true };
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (pathname === '/page') { response.writeHead(200, { 'content-type': 'text/html' }).end(PAGE); return; }
    if (pathname === '/boot') { tabs.push(p.open()); response.end(JSON.stringify({ tab: tabs.length - 1, saves: [...p.disk], travel: net.travel })); return; }
    if (pathname === '/ask') {
      let text = '';
      for await (const chunk of request) text += chunk;
      const { tab, name, args } = JSON.parse(text);
      if (net.delay) await sleep(net.delay);
      if (name === 'context.run') {
        if (net.refuse) { net.refused++; request.socket.destroy(); return; }
        net.runs.push(args[2].idempotencyKey);
        tabs[tab].hang = !net.answer;
      }
      const [group, method] = name.split('.');
      let reply;
      try { reply = { value: await tabs[tab].sdk[group][method](...args) ?? null }; } catch (error) { reply = { error: error.code ?? 'NETWORK' }; }
      response.end(JSON.stringify(reply));
      return;
    }
    const file = path.join(components, path.normalize(pathname));
    if (!file.startsWith(components) || !existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(file));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { p, net, url: `http://127.0.0.1:${server.address().port}/page`, close: () => { server.closeAllConnections(); server.close(); } };
}

async function browser() {
  const profile = mkdtempSync(path.join(tmpdir(), 'hg-browser-'));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-sandbox', '--password-store=basic', '--use-mock-keychain', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let n = 0; n < 300 && !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); n++) await sleep(100);
  const [port, where] = readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${where}`), waiting = new Map();
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  socket.onmessage = ({ data }) => { const { id: of, result, error } = JSON.parse(data); waiting.get(of)?.(error ? { error } : result); waiting.delete(of); };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  return {
    async page(url) {
      const { targetId } = await send('Target.createTarget', { url, newWindow: true });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId))?.result?.value;
      return { run, reload: () => send('Page.reload', {}, sessionId), look: async () => JSON.parse(await run('window.look?.()') ?? 'null') };
    },
    async close() {
      const gone = new Promise((resolve) => { child.once('exit', resolve); });
      void send('Browser.close');
      await Promise.race([gone, sleep(5000)]);
      if (child.exitCode === null) { child.kill('SIGKILL'); await gone; }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

for (const [what, { delay = 0, bad = 0, tabs = 1, travel = 60_000 } = {}] of [
  ['with the last save still on its way', {}],
  ['with every save arrived', { travel: 0 }],
  ['on a slow network', { delay: 700 }],
  ['on a line that is bad for the first seconds', { bad: 5000 }],
  ['in two tabs', { tabs: 2 }],
  ['in two tabs, on a line that is bad for the first seconds', { tabs: 2, bad: 5000 }],
]) test(`reloaded in front right after a step went out, ${what}: the turn ends with nothing pressed, each seat charged once`, { skip, timeout: 120_000 }, async (t) => {
  const s = await stage(), b = await browser();
  t.after(async () => { await b.close(); s.close(); });
  const wait = async (check, name, ms = 60_000) => { for (const end = Date.now() + ms; ;) { const got = await check(); if (got) return got; if (Date.now() > end) throw new Error(`Timed out: ${name}`); await sleep(50); } };
  const page = await b.page(s.url);
  await wait(() => page.look(), 'the page');
  await page.run(`game.save.startNew(), game.turn.run([{ step: 'resolve' }]).then(() => game.save.checkpoint()).then(() => 1)`);
  assert.equal((await page.look()).value, 3);
  s.net.answer = false; s.net.travel = 0;
  await page.run(`wait.travel = ${travel}; void ux.execute([{ step: 'resolve' }, { step: 'resolve' }, { step: 'resolve' }]).catch(() => {}); 1`);
  await until(() => s.p.ops.size === 2, 'the first seat');
  await sleep(travel ? 30 : 300);
  Object.assign(s.net, { delay, refuse: bad > 0 });
  await page.reload();
  const pages = [page];
  await wait(async () => (await page.look())?.shown === 'visible', 'the page again');
  while (pages.length < tabs) { const other = await b.page(s.url); await wait(() => other.look(), 'the other tab'); pages.push(other); }
  if (bad) { await sleep(bad); assert.ok(s.net.refused > 1, 'asked again meanwhile'); s.net.refuse = false; }
  s.net.answer = true;
  s.p.last.settle(3);
  const done = await wait(async () => { const now = await page.look(); return now?.value === 12 && now.status === 'ready' && now; }, 'the turn to end').catch(async (error) => { throw new Error(`${error.message}: ${JSON.stringify(await page.look())}`); });
  assert.deepEqual([done.pending, done.locked, done.shown], [null, null, 'visible']);
  await sleep(500);
  assert.equal(s.p.ops.size, 4, 'no seat asked under another key');
  assert.equal(s.p.transcript.contexts.filter(({ role }) => role === 'assistant').reduce((sum, { charged }) => sum + charged, 0), 8);
  const again = s.net.runs.filter((key) => key === s.net.runs[1]).length;
  t.diagnostic(`refused ${s.net.refused}, the first seat asked ${again} times under one key, states ${done.seen.join(' > ')}`);
});
