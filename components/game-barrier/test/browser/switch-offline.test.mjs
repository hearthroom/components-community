// The player turns to another chat of the card while the line is bad, in a real Chrome: the game of the
// chat before is covered, nothing claims that there is no save, and the new chat's game comes by itself
// once the line is back.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { platform, sleep } from '../../../game-core/test/support/tabs.mjs';
import { browser, skip } from '../../../game-core/test/support/chrome.mjs';

const components = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>:root{--chat-modal-bg:#17181a;--chat-modal-surface:#2c2e32;--chat-modal-text:#fff;--chat-modal-muted:#c5c5c5;--chat-modal-accent:#ff6d97;--chat-border:#333}body{margin:0}#root{position:relative;height:100vh;background:#1d2b3a;color:#fff;font:24px system-ui}</style><div id="root"><p id="value"></p></div><script type="module">
import { createGame } from '/game-core/dist/index.mjs';
import { createBarrier } from '/game-barrier/dist/index.mjs';
import { definition } from '/game-core/conformance/fixture.mjs';
const query = new URLSearchParams(location.search), lang = query.get('lang') ?? 'zh-Hant', contexts = !query.has('bare'), naive = query.has('naive'), flags = { contexts };
const { tab, saves } = await (await fetch('/boot')).json();
async function ask(name, ...args) {
  let reply;
  try { reply = await (await fetch('/ask', { method: 'POST', body: JSON.stringify({ tab, name, args }) })).json(); } catch { reply = { error: 'NETWORK' }; }
  if (reply.error) throw Object.assign(new Error(reply.error), { code: reply.error });
  return reply.value;
}
const kept = new Map(saves), on = {};
const sdk = {
  capabilities: () => ({ ...flags }), user: { get: () => ({ locale: lang }) },
  message: { capabilities: () => ({ tools: true }) }, generation: { get: () => ({ phase: 'idle' }) },
  history: { capabilities: () => ({ available: true }), list: () => ask('history.list') }, archive: { list: () => ask('archive.list') },
  save: { get: (key) => structuredClone(kept.get(key)), keys: () => [...kept.keys()], async set(key, value) { kept.set(key, structuredClone(value)); await ask('save.set', key, value); }, async remove(key) { await ask('save.remove', key); kept.delete(key); } },
  batch: { open: (options) => ask('batch.open', options), close: (id) => ask('batch.close', id) },
  context: { quoteMany: (items) => ask('context.quoteMany', items), quote: (...args) => ask('context.quote', ...args), run: (id, vars, { signal, ...options } = {}) => ask('context.run', id, vars, options), instances: () => ask('context.instances'), list: (...args) => ask('context.list', ...args) },
  stage: { shown: true, visible: () => sdk.stage.shown, open() { sdk.stage.shown = true; }, close() { sdk.stage.shown = false; } },
  on: (type, listener) => { (on[type] ??= []).push(listener); },
};
const game = createGame(definition(), sdk, { seed: 'seed', ...(query.has('keys') ? {} : { slots: true }) });
const root = document.querySelector('#root'), paint = () => { document.querySelector('#value').textContent = 'value ' + game.state.value; };
game.on('state:change', paint);
const started = [];
const start = () => { const ok = game.save.startNew(); started.push(ok); paint(); return ok; };
const barrier = createBarrier({ sdk, game, root, mount() {}, unmount() {}, onNewGame: start, ...(contexts ? {} : { needs: [] }) });
const restored = await game.save.restore();
await barrier.whenPlayable();
if (!restored && (naive || !barrier.restoreOffered) && start() === false) barrier.offerRestore();
barrier.mounted(); paint();
const text = (el) => el?.innerText.replace(/\\s+/g, ' ').trim() ?? '';
const shown = []; let last;
setInterval(() => { const p = document.querySelector('.hr-game-barrier'), now = p?.dataset.barrier ?? (p ? 'site' : ''); if (now !== last) shown.push([now, game.state.value]); last = now; }, 15);
// What the player sees in the middle of the card: the panel, or the game under it.
const front = () => { const el = document.elementFromPoint(innerWidth / 2, 40), p = el?.closest('.hr-game-barrier'); return p ? (getComputedStyle(p).backgroundColor.startsWith('rgba(0, 0, 0, 0)') ? 'see-through' : 'covered') : 'game'; };
Object.assign(window, { game, sdk, flags, barrier, kept, started, shown, go: (id) => { for (const f of on['conversation:switch'] ?? []) f({ conversationId: id }); },
  press: (n) => { document.querySelectorAll('.hr-game-barrier__actions button')[n].click(); },
  look: async () => JSON.stringify({ value: game.state.value, panel: document.querySelector('.hr-game-barrier')?.dataset.barrier ?? null, text: text(document.querySelector('.hr-game-barrier')), front: front(), started, shown, stage: sdk.stage.shown }) });
</script>`;

async function stage() {
  const p = platform(), tabs = [], net = { down: false, asked: 0, count: {}, hold: {}, fail: {}, slow: {} };
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (pathname === '/page') { response.writeHead(200, { 'content-type': 'text/html' }).end(PAGE); return; }
    if (pathname === '/boot') { tabs.push(p.open()); response.end(JSON.stringify({ tab: tabs.length - 1, saves: [...p.disk] })); return; }
    if (pathname === '/ask') {
      let text = '';
      for await (const chunk of request) text += chunk;
      if (net.down) { net.asked++; request.socket.destroy(); return; }
      const { tab, name, args } = JSON.parse(text), [group, method] = name.split('.');
      net.count[name] = (net.count[name] ?? 0) + 1;
      // hold: the next answer of that name is kept back until it is let go.
      if (net.hold[name]) { const { gate } = net.hold[name]; delete net.hold[name]; await gate; }
      if (net.slow[name]) for (const end = Date.now() + net.slow[name]; net.slow[name] && Date.now() < end;) await new Promise((resolve) => { setTimeout(resolve, 30).unref(); });
      if (net.fail[name]) { response.end(JSON.stringify({ error: net.fail[name] })); return; }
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
const wait = async (check, name, ms = 40_000) => { for (const end = Date.now() + ms; ;) { const got = await check(); if (got) return got; if (Date.now() > end) throw new Error(`Timed out: ${name}`); await sleep(40); } };

/** Two chats with a game each (3 and 103), the first one on the screen. */
async function twoChats(t, b, { lang = 'zh-Hant', paid = true } = {}) {
  const s = await stage();
  t.after(() => s.close());
  const page = await b.page(`${s.url}?lang=${lang}`);
  await wait(() => page.look(), 'the page');
  const play = (by) => page.run(`(${paid} ? game.turn.run([{ step: 'resolve' }]) : Promise.resolve()).then(() => { game.dispatch('move', { by: ${by} }); return game.save.checkpoint(); }).then(() => 1)`);
  const go = async (chat) => { Object.assign(s.p.transcript, chat); await page.run(`go('${chat.id}'); 1`); };
  await play(10);
  const first = { ...s.p.transcript };
  await go({ id: 'second', messages: [], contexts: [], revision: '1' });
  await wait(async () => (await page.look()).value === 0, 'a game of its own for the second chat');
  await play(100);
  const second = { ...s.p.transcript };
  await go(first);
  await wait(async () => (await page.look()).value === (paid ? 13 : 10), 'back to the first');
  await page.run('shown.length = 0; started.length = 0; 1');
  return { s, page, go, first, second };
}

test('a chat whose records do not come', { skip, timeout: 900_000 }, async (t) => {
  const b = await browser();
  t.after(() => b.close());

  await t.test('a good line: no cover flashes', async (t) => {
    const { page, go, second } = await twoChats(t, b);
    await go(second);
    const now = await wait(async () => { const x = await page.look(); return x.value === 103 && x; }, 'the second game');
    assert.deepEqual([now.panel, now.shown.filter(([panel]) => panel)], [null, []]);
  });

  await t.test('a short break: covered, then the game, and no panel to press', async (t) => {
    const { s, page, go, second } = await twoChats(t, b);
    s.net.down = true;
    await go(second);
    const covered = await wait(async () => { const x = await page.look(); return x.panel && x; }, 'the cover');
    assert.deepEqual([covered.panel, covered.front], ['reading', 'covered']);
    await sleep(1200);
    s.net.down = false;
    const now = await wait(async () => { const x = await page.look(); return x.value === 103 && !x.panel && x; }, 'the second game');
    assert.deepEqual([now.shown.map(([panel]) => panel).filter(Boolean), now.started], [['reading'], []]);
  });

  await t.test('a long break: the panel says that it cannot be read, offers no new game, and goes by itself', async (t) => {
    const { s, page, go, second } = await twoChats(t, b);
    const kept = JSON.stringify([...s.p.disk]);
    s.net.down = true;
    await go(second);
    const told = await wait(async () => { const x = await page.look(); return x.panel === 'unread' && x; }, 'the panel');
    assert.match(told.text, /暫時讀不到這段對話的進度/);
    assert.doesNotMatch(told.text, /找不到|開新/);
    assert.equal(told.front, 'covered');
    if (process.env.SHOTS) await page.shot(path.join(process.env.SHOTS, 'unread.png'));
    const { asked } = s.net;
    await page.run('press(0); 1');
    await wait(() => s.net.asked > asked, 'Retry to ask');
    await wait(async () => /重試/.test((await page.look()).text), 'Retry again');
    s.net.down = false;
    const now = await wait(async () => { const x = await page.look(); return x.value === 103 && !x.panel && x; }, 'the second game');
    assert.deepEqual([now.started, JSON.stringify([...s.p.disk])], [[], kept]);
  });

  await t.test('a chat never played: a new game only once it is sure', async (t) => {
    const { s, page, go } = await twoChats(t, b);
    s.net.down = true;
    await go({ id: 'third', messages: [], contexts: [], revision: '1' });
    await wait(async () => (await page.look()).panel === 'unread', 'the panel');
    assert.deepEqual((await page.look()).started, []);
    s.net.down = false;
    const now = await wait(async () => { const x = await page.look(); return x.value === 0 && !x.panel && x; }, 'a new game');
    assert.deepEqual(now.started, [true]);
  });

  await t.test('two chats never played, one after the other: no panel for either', async (t) => {
    const { page, go } = await twoChats(t, b);
    for (const id of ['third', 'fourth']) {
      await go({ id, messages: [], contexts: [], revision: '1' });
      await wait(async () => { const x = await page.look(); return x.value === 0 && !x.panel; }, id);
      await sleep(400);
    }
    const now = await page.look();
    assert.deepEqual([now.shown.map(([panel]) => panel).filter((panel) => panel && panel !== 'reading'), now.started], [[], [true, true]]);
  });

  await t.test('back to the chat from the panel, and to the chat before: its game is there', async (t) => {
    const { s, page, go, first, second } = await twoChats(t, b);
    s.net.down = true;
    await go(second);
    await wait(async () => (await page.look()).panel === 'unread', 'the panel');
    await page.run('press(1); 1');
    assert.equal((await page.look()).stage, false);
    s.net.down = false;
    await go(first);
    const now = await wait(async () => { const x = await page.look(); return x.value === 13 && !x.panel && x; }, 'the first game');
    assert.deepEqual(now.started, []);
  });

  await t.test('the card is opened while the line is bad: its save is waited for, not replaced', async (t) => {
    const { s, page, first } = await twoChats(t, b);
    Object.assign(s.p.transcript, first);
    const kept = JSON.stringify([...s.p.disk]);
    s.net.down = true;
    const again = await b.page(s.url);
    await wait(async () => (await again.run(`document.querySelector('.hr-game-barrier')?.dataset.barrier ?? ''`)) === 'unread', 'the panel');
    s.net.down = false;
    const now = await wait(async () => { const x = await again.look(); return x?.value === 13 && !x.panel && x; }, 'the game');
    assert.deepEqual([now.started, JSON.stringify([...s.p.disk])], [[], kept]);
    void page;
  });

  await t.test('an answer held up until the player has moved on starts no second game', async (t) => {
    const { s, page, go } = await twoChats(t, b);
    let let_go;
    s.net.hold['context.instances'] = { gate: new Promise((resolve) => { let_go = resolve; }) };
    await go({ id: 'third', messages: [], contexts: [], revision: '1' });
    await wait(async () => { const x = await page.look(); return x.value === 0 && !x.panel; }, 'the new game, from the second question');
    await page.run(`game.dispatch('move', { by: 77 }); 1`);
    let_go();
    await sleep(500);
    const now = await page.look();
    assert.deepEqual([now.value, now.started, now.panel], [77, [true], null]);
  });

  await t.test('a damaged save: a new game the player starts is kept elsewhere, and the save stays', async (t) => {
    const { s, page, go, first, second } = await twoChats(t, b, { paid: false });
    await page.run(`{ const digest = crypto.subtle.digest.bind(crypto.subtle); window.bad = true; crypto.subtle.digest = async (...args) => { const out = await digest(...args); if (window.bad) new Uint8Array(out)[0] ^= 1; return out; }; 1 }`);
    const kept = JSON.stringify(s.p.disk.get('hg-s1'));
    await go(second);
    // These records hold no game: only a new one is offered.
    const now = await wait(async () => { const x = await page.look(); return x.panel === 'restore' && !/正在讀取/.test(x.text) && x; }, 'the choice');
    assert.match(now.text, /沒有可還原的遊戲進度。 開新的一局$/);
    await page.run('window.bad = false; press(0); 1');
    await wait(async () => (await page.look()).value === 0, 'the new game');
    await page.run(`game.dispatch('move', { by: 5 }); game.save.checkpoint().then(() => 1)`);
    assert.equal(JSON.stringify(s.p.disk.get('hg-s1')), kept);
    await go(first);
    await wait(async () => (await page.look()).value === 10, 'the first game');
  });

  await t.test('restoring from the records while the line is bad: not told that there is nothing in them', async (t) => {
    const { s, page, go, first } = await twoChats(t, b);
    // A chat played in after its second message, then rewound: its save no longer matches this place.
    const messages = [{ id: '1', role: 'user' }, { id: '2', role: 'assistant' }];
    await go({ id: 'third', messages, contexts: [], revision: '2' });
    await wait(async () => (await page.look()).value === 0, 'a game of its own');
    await page.run(`game.dispatch('move', { by: 50 }); game.save.checkpoint().then(() => { started.length = 0; return 1; })`);
    const kept = JSON.stringify(s.p.disk.get('hg-s2'));
    assert.ok(kept);
    await go(first);
    await wait(async () => (await page.look()).value === 13, 'the first game');
    await go({ id: 'third', messages: messages.slice(0, 1), contexts: structuredClone(first.contexts), revision: '9' });
    await wait(async () => /從對話紀錄還原 開新的一局$/.test((await page.look()).text), 'the choice');
    s.net.down = true;
    await page.run('press(0); 1');
    const told = await wait(async () => { const x = await page.look(); return x.panel === 'unread' && x; }, 'the panel');
    assert.doesNotMatch(told.text, /沒有可還原|開新/);
    s.net.down = false;
    await wait(async () => (await page.look()).panel === 'restore', 'the choice again');
    assert.deepEqual([(await page.look()).started, JSON.stringify(s.p.disk.get('hg-s2'))], [[], kept]);
    await go(first);
    await wait(async () => (await page.look()).value === 13, 'the first game');
  });

  const THIRD = { id: 'third', messages: [], contexts: [], revision: '1' };
  const panelIs = (page, name, ms) => wait(async () => { const x = await page.look(); return x?.panel === name && x; }, `the panel ${name}`, ms);
  const buttons = (page) => page.run(`JSON.stringify([...document.querySelectorAll('.hr-game-barrier__actions button')].map((b) => b.textContent))`).then(JSON.parse);
  const offered = (page) => wait(async () => (await buttons(page)).includes('開新的一局'), 'the choice of a new game', 60_000);

  for (const [what, cut] of Object.entries({
    'refused for another reason than the line': (net) => { net.fail['context.list'] = 'INTERNAL'; net.fail['history.list'] = 'INTERNAL'; },
    'no answer at all to the question for earlier progress': (net) => { net.slow['context.instances'] = 600_000; },
    'no answer at all to the read': (net) => { net.slow['history.list'] = 600_000; },
  })) await t.test(`never read (${what}): said, asked again, and the player may start a new game that leaves the saves alone`, async (t) => {
    const { s, page, go, first } = await twoChats(t, b);
    const kept = ['hg-s0', 'hg-s1'].map((key) => JSON.stringify(s.p.disk.get(key)));
    cut(s.net);
    await go(THIRD);
    const told = await panelIs(page, 'unread', 12_000);
    assert.deepEqual([await buttons(page), told.started], [['重試', '回到對話'], []]);
    await offered(page);
    assert.deepEqual(await buttons(page), ['重試', '開新的一局', '回到對話']);
    assert.match((await page.look()).text, /原有的存檔不會被改動。讀到進度之前，新的一局不能用 AI，關掉頁面也不會保留/);
    if (process.env.SHOTS) await page.shot(path.join(process.env.SHOTS, 'choice.png'));
    await page.run('press(1); 1');
    const now = await page.look();
    assert.deepEqual([now.value, now.panel, now.started], [0, null, [true]]);
    await page.run(`game.dispatch('move', { by: 5 }); 1`);
    // While nothing answers a turn ends all the same, unsent, and can be tried again.
    const sends = s.p.sends;
    const turn = await page.run(`game.turn.run([{ step: 'resolve' }]).then((r) => JSON.stringify(r.rows.map((x) => [x.status, x.error, x.charged])))`);
    assert.deepEqual([JSON.parse(turn), s.p.sends - sends], [[['stopped', 'NETWORK', 0]], 0]);
    // With only the question for earlier progress unanswered the chat itself was read: its game is
    // stored at its next checkpoint, like any other.
    if (s.net.slow['context.instances']) { s.net.slow = {}; await page.run('game.save.checkpoint().then(() => 1)'); }
    // Read at last: the new game is stored by itself, nothing else is started and no panel comes back.
    s.net.fail = {}; s.net.slow = {};
    await wait(() => s.p.disk.has('hg-s2'), 'the new game to be stored', 60_000);
    const after = await page.look();
    assert.deepEqual([after.value, after.panel, after.started], [5, null, [true]]);
    assert.deepEqual(['hg-s0', 'hg-s1'].map((key) => JSON.stringify(s.p.disk.get(key))), kept);
    await go(first);
    await wait(async () => (await page.look()).value === 13, 'the first game');
  });

  await t.test('opened and never read: the new game the player chooses is started once, by the card', async (t) => {
    const { s, first } = await twoChats(t, b);
    Object.assign(s.p.transcript, first);
    s.net.fail['history.list'] = 'INTERNAL';
    const again = await b.page(s.url);
    await wait(async () => /unread/.test(await again.run(`document.querySelector('.hr-game-barrier')?.dataset.barrier ?? ''`)), 'the panel');
    await offered(again);
    await again.run(`document.querySelectorAll('.hr-game-barrier__actions button')[1].click(); 1`);
    const now = await wait(async () => again.look(), 'the card');
    await sleep(300);
    assert.deepEqual([now.value, now.panel, (await again.look()).started], [0, null, [true]]);
  });

  await t.test('the new game is chosen while the chat is being read once more: the press holds until that ends', async (t) => {
    const { s, page, go } = await twoChats(t, b);
    s.net.fail['context.instances'] = 'INTERNAL';
    await go(THIRD);
    await offered(page);
    s.net.slow['history.list'] = 3000;
    await page.run('void game.save.restore(); 1');
    await sleep(300);
    await page.run('press(1); 1');
    assert.deepEqual([await buttons(page), (await page.look()).started], [['重試', '正在讀取…', '回到對話'], []]);
    await wait(async () => (await page.look()).started.length, 'the new game', 12_000);
    const now = await page.look();
    assert.deepEqual([now.value, now.panel, now.started], [0, null, [true]]);
  });

  await t.test('a card without slots on a device without its saves, never read: the player may start a game', async (t) => {
    const s = await stage();
    t.after(() => s.close());
    s.net.fail['history.list'] = 'INTERNAL';
    const page = await b.page(`${s.url}?lang=zh-Hant&keys`);
    await offered(page);
    await page.run(`document.querySelectorAll('.hr-game-barrier__actions button')[1].click(); 1`);
    const now = await wait(() => page.look(), 'the card');
    await sleep(300);
    assert.deepEqual([now.value, now.panel, (await page.look()).started], [0, null, [true]]);
  });

  await t.test('a slow line: each answer is waited for, not asked for again', async (t) => {
    const { s, page, go, second } = await twoChats(t, b);
    s.net.slow['history.list'] = 6000;
    const reads = s.net.count['history.list'];
    await go(second);
    const now = await wait(async () => { const x = await page.look(); return x.value === 103 && !x.panel && x; }, 'the second game', 15_000);
    assert.deepEqual([now.shown.map(([panel]) => panel).filter(Boolean), s.net.count['history.list'] - reads <= 2], [['reading'], true]);
  });

  await t.test('AI turned off and on again while the chat is read: the game of the chat before never shows', async (t) => {
    const { s, page, go, second } = await twoChats(t, b);
    s.net.down = true;
    await go(second);
    await panelIs(page, 'unread');
    await page.run('flags.contexts = false; shown.length = 0; 1');
    await wait(async () => /目前無法遊玩/.test((await page.look()).text), 'the site panel');
    await page.run('flags.contexts = true; 1');
    await panelIs(page, 'unread');
    await sleep(500);
    const now = await page.look();
    assert.deepEqual([now.front, now.shown.map(([panel]) => panel).filter((panel) => !panel).length], ['covered', 0]);
  });

  await t.test('a card that goes only by what restore() said does not start over the save that came meanwhile', async (t) => {
    const { s, first } = await twoChats(t, b);
    Object.assign(s.p.transcript, first);
    const kept = JSON.stringify(s.p.disk.get('hg-s0'));
    s.net.down = true;
    const again = await b.page(`${s.url}?naive`);
    await wait(async () => (await again.run(`document.querySelector('.hr-game-barrier')?.dataset.barrier ?? ''`)) === 'reading', 'the cover');
    s.net.down = false;
    await wait(async () => { const x = await again.look(); return x?.started.length && x; }, 'the card');
    await sleep(500);
    const now = await again.look();
    assert.deepEqual([now.value, now.panel, now.started, JSON.stringify(s.p.disk.get('hg-s0'))], [13, null, [false], kept]);
  });

  await t.test('a card without AI records: a chat with no save is asked about once, and the player chooses', async (t) => {
    const s = await stage();
    t.after(() => s.close());
    const page = await b.page(`${s.url}?bare`);
    await wait(() => page.look(), 'the page');
    await page.run(`game.dispatch('move', { by: 9 }); game.save.checkpoint().then(() => 1)`);
    Object.assign(s.p.transcript, { id: 'second', messages: [], contexts: [], revision: '1' });
    await page.run(`go('second'); 1`);
    await wait(async () => (await page.look()).panel === 'restore', 'the choice');
    const { count } = s.net, reads = count['history.list'];
    await sleep(3000);
    assert.equal(count['history.list'], reads);
  });

  await t.test('restoreOffered: only until the card has started', async (t) => {
    const { s, first, second } = await twoChats(t, b);
    Object.assign(s.p.transcript, first);
    s.net.down = true;
    const again = await b.page(s.url);
    await wait(async () => (await again.run(`document.querySelector('.hr-game-barrier')?.dataset.barrier ?? ''`)) === 'reading', 'the cover');
    s.net.down = false;
    await wait(async () => { const x = await again.look(); return x?.value === 13 && !x.panel; }, 'the game');
    assert.equal(await again.run('barrier.restoreOffered'), false);
    void second;
  });
});
