#!/usr/bin/env node
// Plays the same turns on this version and on an earlier one, breaks them off at every point, opens
// the page again and compares what the player finds. Not part of the test run (it takes minutes):
//
//   node components/game-core/test/support/compare-versions.mjs [git ref, default fa033a5 = 1.6.3]
//   COMPARE_STORAGE=1: every page is in one browser with storage of its own; the default is none
//   COMPARE_LOST=1: the record of a call (hg-live) never arrives
//   COMPARE_TRAVEL=40: a write needs that many ms to arrive, and a page that goes away takes with it
//   the ones on their way: the save before the call too, not only its record. The card then also
//   plays without waiting for its own checkpoint ('saving'). Which writes there are then depends on
//   timing: a point only one version reached is checked on its own (goes on, every call paid once)
//   COMPARE_REOPENED=1: the turns are played by a page that was opened on a saved game
//   COMPARE_LATER=61000: the page is opened again that many ms later
//
// At every write of a save slot and every call, the page dies or the player cancels. The call is
// answered before the page opens again, after that, or never. The page is opened twice, and each
// time the player confirms what is pending and plays on. A turn with a charge limit has to
// come out exactly as before; one without may only come out better: not locked where it was not, no
// more calls or credits, no less progress. Points right after the record (hg-live) is written, before the
// call goes out, have no counterpart in the earlier version and are checked on their own: nothing
// was sent, so nothing is paid or locked, and after a cancel nothing is left to confirm.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const plays = { one: [1], two: [2], three: [3], oneone: [1, 1] };

async function sweep(dir) {
  const { browser, platform, sleep, step, die, until } = await import(pathToFileURL(path.join(dir, 'test/support/tabs.mjs')));
  console.error = console.warn = () => {};
  const out = {};
  const clock = Date.now;
  const later = Number(process.env.COMPARE_LATER ?? 0);
  const travel = Number(process.env.COMPARE_TRAVEL ?? 0);
  const nap = Number(process.env.COMPARE_WAIT ?? 60) + 2 * travel;

  // Returns null when the turns were over before the point was reached.
  async function play({ cap, turns, save, answered, breakOff, at, nth }) {
    const p = platform();
    const storage = process.env.COMPARE_STORAGE ? browser() : null;
    Date.now = clock;
    if (process.env.COMPARE_REOPENED) (await p.begin(undefined, { storage }))[0].close();
    const tab = p.open();
    tab.travel = travel;
    let game;
    let count = 0;
    let broken = false;
    let paid = 0;
    const reached = (what) => {
      if (what !== at || ++count !== nth) return;
      broken = true;
      paid = p.ops.size;
      if (breakOff === 'dies') die(tab); else void game.turn.cancel().catch(() => {});
    };
    const { save: store, context } = tab.f.sdk;
    const { set } = store;
    const { run } = context;
    const down = () => breakOff === 'dies' && broken;
    store.set = async (key, value) => {
      if (down() || (key === 'hg-live' && process.env.COMPARE_LOST)) throw Object.assign(new Error('down'), { code: 'NETWORK' });
      await set(key, value);
      reached(key === 'hg-live' ? 'record' : 'point');
    };
    context.run = (...args) => {
      if (down()) return new Promise(() => {});
      if (at === 'point' && count + 1 === nth) tab.hang = true;
      const call = run(...args);
      const mine = p.last;
      reached('point');
      if (broken && answered === 'before' && !mine.settled) mine.settle(3);
      return down() ? new Promise(() => {}) : call;
    };
    game = await p.play(tab, undefined, { storage });
    if (!process.env.COMPARE_REOPENED) game.save.startNew();
    const work = (async () => {
      for (const steps of turns) {
        await game.turn.run(Array(steps).fill(step[0]), cap ? { maxCharge: cap } : undefined);
        if (broken) return;
        if (save === 1) await game.save.checkpoint(); else if (save) void game.save.checkpoint().catch(() => {});
        // Long enough for that save to have left, too short for it to have arrived.
        if (save === 2) await sleep(travel / 4);
      }
    })().catch(() => {});
    await Promise.race([work.then(() => sleep(nap / 2)), until(() => broken).then(() => sleep(nap)).catch(() => {})]);
    if (!broken) { tab.close(); return null; }
    // The page lives on after a cancel and saves the turn before it, which takes it some two seconds.
    if (at === 'record' && breakOff === 'cancels') await sleep(2500);
    const charged = () => [...p.ops.values()].reduce((sum, op) => sum + (op.settled ? 2 : 0), 0);
    // Opens the page, confirms what is pending and plays on.
    async function visit(first) {
      const base = Date.now;
      if (later) Date.now = () => base() + later;
      const again = await p.play(p.open(), undefined, { storage });
      const pending = Boolean(again.turn.pending());
      if (first && answered === 'after' && p.last && !p.last.settled) p.last.settle(3);
      await Promise.race([again.turn.resume({ manual: true }).catch(() => {}), sleep(nap * 8)]);
      const found = { locked: again.locked ?? null, value: again.state?.value ?? null, calls: p.ops.size, charged: charged(), open: Boolean(again.turn.pending()) };
      if (!found.open && !again.locked) {
        found.next = await Promise.race([again.turn.run(step).then((r) => r.rows.at(-1).status, (error) => `error ${error.code}`), sleep(nap * 12).then(() => 'hangs')]);
        found.locked = again.locked ?? null;
        await Promise.race([again.save.checkpoint().catch(() => {}), sleep(nap * 12)]);
      }
      if (first && at === 'record') Object.assign(found, { pending, paid });
      return found;
    }
    const found = await visit(true);
    found.second = await visit(false);
    return found;
  }

  for (const at of ['point', 'record']) for (const breakOff of ['dies', 'cancels']) for (const cap of [0, 50])
    for (const [name, turns] of Object.entries(plays)) for (const save of travel ? [0, 1, 2] : [0, 1]) for (const answered of ['before', 'after', 'never'])
      for (let nth = 1; nth < 40; nth++) {
        const found = await play({ cap, turns, save, answered, breakOff, at, nth });
        if (!found) break;
        out[[cap ? 'capped' : 'free', at, breakOff, name, ['unsaved', 'saved', 'saving'][save], answered, nth].join('/')] = found;
      }
  return out;
}

if (process.argv[2] === '--sweep') {
  process.stdout.write(JSON.stringify(await sweep(process.argv[3])), () => process.exit(0));
} else {
  const ref = process.argv[2] ?? 'fa033a5';
  const root = path.resolve(here, '../..');
  const base = mkdtempSync(path.join(tmpdir(), 'game-core-base-'));
  try {
    execFileSync('tar', ['-x', '-C', base], { input: execFileSync('git', ['archive', ref, 'components/game-core', 'contracts'], { cwd: root, maxBuffer: 1 << 28 }) });
    const old = path.join(base, 'components/game-core');
    mkdirSync(path.join(old, 'test/support'), { recursive: true });
    copyFileSync(path.join(here, 'test/support/tabs.mjs'), path.join(old, 'test/support/tabs.mjs'));
    symlinkSync(path.join(root, 'node_modules'), path.join(base, 'node_modules'));
    const read = (dir) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--sweep', dir], { stdio: ['ignore', 'pipe', 'inherit'] });
      let text = '';
      child.stdout.on('data', (chunk) => { text += chunk; });
      child.on('close', (code) => { try { resolve(JSON.parse(text)); } catch { reject(new Error(`sweep of ${dir} ended with ${code}`)); } });
    });
    const [now, before] = await Promise.all([read(here), read(old)]);
    const count = { 'capped, the same': 0, 'free, the same': 0, 'free, better': 0, 'after the record, before the call': 0 };
    const bad = [];
    // Not locked, waiting (unless it was locked) or refused where it was not; nothing more charged or sent; no less progress.
    const noWorse = (x, y) => (!x.locked || y.locked) && (!x.open || y.open || y.locked) && x.calls <= y.calls && x.charged <= y.charged &&
      x.value >= y.value && (x.next === 'applied' || y.next !== 'applied');
    // After the first page played on where the earlier version could not, the second has that turn more.
    const secondNoWorse = (x, y) => noWorse(x.next === 'applied' && y.next !== 'applied'
      ? { ...x.second, calls: x.second.calls - 1, charged: x.second.charged - 2 } : x.second, y.second);
    const timed = Boolean(process.env.COMPARE_TRAVEL);
    const well = (x) => !x.locked && !x.open && x.next === 'applied' && x.charged <= 2 * x.calls;
    for (const [key, x] of Object.entries(now)) {
      const y = before[key];
      if (timed && (!y || key.includes('/record/'))) {
        if (well(x) && well(x.second)) count['on its own'] = (count['on its own'] ?? 0) + 1; else bad.push([key, x, y]);
      } else if (key.includes('/record/')) {
        const fine = x.calls === x.paid && !x.locked && x.next === 'applied' && x.second.next === 'applied' && !(key.includes('/cancels/') && x.pending);
        if (fine) count['after the record, before the call']++; else bad.push([key, x]);
      } else if (JSON.stringify(x) === JSON.stringify(y)) count[key.startsWith('capped') ? 'capped, the same' : 'free, the same']++;
      else if (!key.startsWith('capped') && y && noWorse(x, y) && secondNoWorse(x, y)) count['free, better']++;
      else bad.push([key, x, y]);
    }
    for (const key of Object.keys(before)) if (!now[key] && !timed) bad.push([key, undefined, before[key]]);
    console.log(count);
    console.log(`locked after reopening: ${Object.values(before).filter((x) => x.locked).length} before, ${Object.values(now).filter((x) => x.locked).length} now`);
    for (const [key, x] of Object.entries(now)) if (x.locked) console.log(`still locked: ${key} (${x.locked}); second visit: ${x.second.locked ?? x.second.next}`);
    for (const row of bad) console.log('WORSE', JSON.stringify(row));
    process.exitCode = bad.length ? 1 : 0;
  } finally { rmSync(base, { recursive: true, force: true }); }
}
