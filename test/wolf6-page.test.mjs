// The whole card on a small page: opened, dealt, played into the first night and opened again.
// Where the platform has no rooms it never reaches for one, and where it has them a match alone is
// the same match.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { smallPage } from './support/small-page.mjs';
import { fixture } from '../components/game-core/conformance/fixture.mjs';
import * as core from '../components/game-core/src/index.mjs';
import * as barrier from '../components/game-barrier/src/index.mjs';
import * as table from '../components/multi-context-table/src/index.mjs';
import * as turnUx from '../components/game-turn-ux/src/index.mjs';
import * as roster from '../components/ai-player-roster/src/index.mjs';
import * as dlc from '../components/dlc-manager/src/index.mjs';

const PARTS = { core, barrier, 'multi-context-table': table, 'game-turn-ux': turnUx, 'ai-player-roster': roster, 'dlc-manager': dlc };
for (const k of ['multiplayer-seats', 'multiplayer-turns', 'multiplayer-lobby']) PARTS[k] = await import(`../components/${k}/src/index.mjs`).catch(() => null);
// Written by the version without rooms; see wolf6-alone.test.mjs.
const FILE = new URL('./fixtures/wolf6-page.json', import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The platform. A room is `rooms`; without one, touching it is written down and fails. AI never answers. */
function platform(body, stored, rooms) {
  const f = fixture({ stored }), box = document.createElement('div'), reached = [];
  body.append(box);
  const sdk = { ...f.sdk, reached, emit: f.emit, calls: f.calls,
    capabilities: () => ({ contexts: true, saves: true, ...(rooms ? { rooms: true } : {}) }),
    user: { get: () => ({ locale: 'zh-Hant' }) },
    stage: { el: () => box, open() {}, close() {}, visible: () => true },
    workshop: { list: async () => ({ items: [] }) },
    context: { ...f.sdk.context, models: async () => [], showRunning: async () => {}, run: (id) => { f.calls.push(['run', id]); return new Promise(() => {}); } } };
  Object.defineProperty(sdk, 'room', { get() { if (rooms) return rooms; const e = Object.assign(new Error('NOT_SUPPORTED: sdk.room'), { code: 'NOT_SUPPORTED' }); reached.push(e.stack); throw e; } });
  return sdk;
}
/** Nobody in it, no invite: what a page with rooms sees before the player makes one. */
const noRoom = () => ({ info: () => null, pending: () => null, members: () => [], connection: () => 'closed', limits: () => ({}), now: () => Date.now(), lead: { get: () => ({ id: null, term: 0, self: false }) }, data: { get: () => undefined, keys: () => [], version: () => null } });

async function open(saves, rooms, kept) {
  const page = smallPage(kept), sdk = platform(page.body, saves, rooms);
  const load = (k) => PARTS[k];
  const { play } = await import('../cards/wolf6/app.mjs');
  await Promise.race([play(sdk, { version: 1, assets: {} }, load), wait(4000).then(() => { if (!rooms) throw new Error('the card did not open'); })]);
  await wait(300);
  const app = () => page.body.querySelector('#wf-app');
  return { sdk, page, app, tap: async (s) => { const el = page.body.querySelectorAll(s).find((e) => !e.disabled); assert.ok(el, `no ${s} on: ${app().textContent.slice(0, 200)}`); el.click(); await wait(350); },
    /** What is on the page, without the elements that are only there for friends. */
    look: () => app().outerHTML, close: () => { sdk.emit('dispose', {}); page.undo(); } };
}

/** One clock and one hand of luck for every run, so that two of them deal the same cards. */
async function same(run) {
  const { now } = Date, { random } = Math, uuid = crypto.randomUUID, fill = crypto.getRandomValues; let n = 0;
  Date.now = () => 1766666666000; Math.random = () => 0.37;
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; crypto.getRandomValues = (a) => a.fill(7);
  try { return await run(); } finally { Date.now = now; Math.random = random; crypto.randomUUID = uuid; crypto.getRandomValues = fill; }
}
/** Set up, dealt, in the first night, opened again: the page each time and what the AI was asked. */
const walk = (rooms) => same(async () => {
  const stored = new Map(), kept = new Map(), pages = {}, calls = [];
  const visit = async (go) => {
    const x = await open(stored, rooms, kept);
    try {
      if (rooms) { x.page.body.querySelector('[data-key="alone"]').click(); await wait(500); }
      await go(x); assert.deepEqual(x.sdk.reached, []); calls.push(...x.sdk.calls.map((c) => c[0]));
    } finally { x.close(); }
  };
  await visit(async (x) => { pages.setup = x.look(); await x.tap('[data-a="deal"]'); pages.role = x.look(); await x.tap('[data-a="enter"]'); pages.night = x.look(); });
  await visit(async (x) => { pages.again = x.look(); });
  return { pages, calls, saves: [...stored.keys()].sort() };
});

test('without rooms the card opens, deals and plays, and never touches sdk.room', async () => {
  const { pages, calls } = await walk(null);
  assert.match(pages.setup, /data-a="deal"/); assert.match(pages.role, /data-a="enter"/);
  for (const k of ['night', 'again']) assert.doesNotMatch(pages[k], /data-a="(deal|enter)"/, k);
  assert.ok(calls.includes('run'), 'the first night asks the AI');
  const now = Object.fromEntries(Object.entries(pages).map(([k, x]) => [k, createHash('sha256').update(x).digest('hex').slice(0, 16)]));
  if (process.env.WOLF6_ALONE === 'write') writeFileSync(FILE, JSON.stringify(now, null, 1) + '\n');
  else assert.deepEqual(now, JSON.parse(readFileSync(FILE, 'utf8')), 'the page is not what it was before friends could join');
});

test('with rooms, a match alone is the same match on the same pages', async () => {
  const [was, now] = [await walk(null), await walk(noRoom())];
  // The one thing more: the way to a table of friends, on the page before a deal.
  const door = /<button class="btn friends" data-a="friends">.*?<\/button>/;
  assert.match(now.pages.setup, door);
  now.pages.setup = now.pages.setup.replace(door, '');
  assert.deepEqual(now, was);
});
