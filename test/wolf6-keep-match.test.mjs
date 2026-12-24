// Going to another match never costs the one being played, and a match the player stopped stays
// stopped wherever it is opened: both are read from the save's name (save-name.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { saveName, readSaveName, keepPlan, keepThen, newThread, sameMatch, KEPT_PER_MATCH } from '../cards/wolf6/save-name.mjs';
import { stopNow } from '../cards/wolf6/taking.mjs';
import { nightLeft } from '../cards/wolf6/pages.mjs';

const at = { players: 9, level: 'standard', role: 'seer', seat: 3, day: 2, when: 'd' };
const row = (key, extra, more) => ({ key, label: saveName({ ...at, ...extra }), savedAt: 1, ...more });

test('a name tells the thread, whether the game kept it and whether it is stopped; a name from before tells none', () => {
  const s = readSaveName(saveName({ ...at, thread: 'k3f9a', kept: true, stopped: true }));
  assert.deepEqual([s.thread, s.kept, s.stopped, s.role, s.day], ['k3f9a', true, true, 'seer', 2]);
  const old = readSaveName('wf1|9|standard|seer|3|2|d|');
  assert.deepEqual([old.thread, old.kept, old.stopped, old.day, old.state], ['', false, false, 2, '']);
});

test('the version before reads a new name as it always did', () => {
  // Its reader takes the first eight parts and no others.
  const [tag, players, level, role, seat, day, when, state] = saveName({ ...at, state: 'o', thread: newThread('m1_481034692cfd0b24'), kept: true, stopped: true }).split('|');
  assert.deepEqual([tag, players, level, role, seat, day, when, state], ['wf1', '9', 'standard', 'seer', '3', '2', 'd', 'o']);
  assert.ok(saveName({ players: 12, level: 'standard', role: 'whitewolf', seat: 12, day: 99, when: 'n', state: 'o', thread: newThread('m999_481034692cfd0b24'), kept: true, stopped: true }).length <= 100, 'the store cuts a name at 100');
});

const A = newThread('m1_aaaaaaaaaaaaaaaa'), A2 = newThread('m1_aaaaaaaaaaaaaaaa'), A3 = newThread('m1_aaaaaaaaaaaaaaaa'), B = newThread('m1_bbbbbbbbbbbbbbbb');

test('a thread tells its match, and two ways of playing one match are two threads', () => {
  assert.ok(sameMatch(A, 'm1_aaaaaaaaaaaaaaaa') && !sameMatch(A, 'm1_bbbbbbbbbbbbbbbb') && !sameMatch('', 'm1_aaaaaaaaaaaaaaaa'));
  assert.notEqual(A, A2);
});

test('a match goes back to the slot the game kept it in, and takes a free one the first time', () => {
  const rows = [row('hg-s1', { thread: A }), row('hg-s2', { thread: B, kept: true }), row('hg-s3', { thread: A, kept: true })];
  assert.deepEqual(keepPlan(rows, A), { key: 'hg-s3', thread: A });
  assert.deepEqual(keepPlan(rows.slice(0, 2), A), { key: null, thread: A }, 'the player\'s own save of it is left alone, and so is another match');
  assert.deepEqual(keepPlan([row('hg-s1', { kept: true })], ''), { key: null, thread: '' }, 'a save from before has no thread to go by');
});

test('the slot being opened is not written over: the match on the table becomes a thread of its own', () => {
  const plan = keepPlan([row('hg-s3', { thread: A, kept: true })], A, 'hg-s3');
  assert.equal(plan.key, null);
  assert.ok(plan.thread !== A && sameMatch(plan.thread, 'm1_aaaaaaaaaaaaaaaa'));
  for (const more of [{ current: true }, { unsettled: true }]) assert.equal(keepPlan([row('hg-s3', { thread: A, kept: true }, more)], A).key, null);
});

test('one match is kept twice at most: the older makes room, whatever else is in the list', () => {
  const kept = (key, thread, savedAt) => row(key, { thread, kept: true }, { savedAt });
  assert.equal(KEPT_PER_MATCH, 2);
  assert.equal(keepPlan([kept('hg-s1', A, 9), kept('hg-s2', A2, 5), kept('hg-s4', B, 1)], A3).key, 'hg-s2');
  assert.equal(keepPlan([kept('hg-s1', A, 9), kept('hg-s2', A2, 5)], A3, 'hg-s2').key, 'hg-s1', 'the older is the one being opened');
  assert.equal(keepPlan([kept('hg-s1', A, 5), row('hg-s2', { thread: A2 }, { savedAt: 1 }), row('hg-s3', { thread: A3 }, { savedAt: 1 })], A3).key, null, 'saves the player made do not count');
});

/** The saves of one chat, as the core keeps them: a slot is written over only when asked to. */
function store(size = 8) {
  const at = new Map(); let clock = 0;
  return { at, rows: (now) => [{ key: 'now', current: true, label: now }, ...[...at].map(([key, x]) => ({ key, ...x }))],
    async saveAs(key, { label, overwrite }) {
      const k = key ?? Array.from({ length: size }, (_, i) => `hg-s${i + 1}`).find((x) => !at.has(x));
      if (!k) throw Object.assign(new Error('full'), { code: 'slots_full' });
      if (at.has(k) && !overwrite) throw Object.assign(new Error('taken'), { code: 'slot_taken' });
      at.set(k, { label, savedAt: ++clock }); return k;
    } };
}

test('going back time after time: two kept at most, the player\'s saves never written over, the match just left always there', async () => {
  for (const from of ['a save the game kept', 'a save the player made']) {
    const s = store(), own = saveName({ ...at, day: 1, thread: A }); await s.saveAs(undefined, { label: own }); await s.saveAs(undefined, { label: saveName({ ...at, day: 1, thread: A2, kept: true }) });
    let thread = A2;
    for (let i = 0; i < 9; i++) {
      const target = from === 'a save the player made' ? 'hg-s1' : [...s.at].find(([, x]) => readSaveName(x.label).kept)[0], day = 10 + i, plan = keepPlan(s.rows(''), thread, target), was = s.at.get(target).label;
      await keepThen(s, plan, saveName({ ...at, day, thread: plan.thread, kept: true }), async () => {
        const names = [...s.at.values()].map((x) => readSaveName(x.label));
        assert.ok(names.some((x) => x.kept && x.day === day), `${from}: kept before the other one opens`);
        assert.equal(s.at.get(target).label, was, 'the save being opened is as it was');
      });
      const opened = readSaveName(s.at.get(target).label); thread = opened.kept ? opened.thread : newThread('m1_aaaaaaaaaaaaaaaa');
      assert.equal(s.at.get('hg-s1').label, own, 'the save the player made is never written over');
      assert.ok([...s.at.values()].filter((x) => readSaveName(x.label).kept).length <= 2, `${from}: two at most`);
    }
  }
});

test('a match that could not be kept is not left: nothing opens', async () => {
  const s = store(1); await s.saveAs(undefined, { label: saveName({ ...at, thread: A }) });
  let opened = false;
  await assert.rejects(keepThen(s, keepPlan(s.rows(''), A2), 'x', async () => { opened = true; }), { code: 'slots_full' });
  assert.equal(opened, false);
});

test('stopped: the later of what this device noted and what the save says', () => {
  const stopped = { stopped: true }, going = { stopped: false };
  assert.equal(stopNow({ label: stopped, savedAt: 5 }), true, 'another device, or a save loaded');
  assert.equal(stopNow({ label: going, savedAt: 5 }), false);
  assert.equal(stopNow({}), false);
  assert.equal(stopNow({ note: { on: true, when: 9 }, label: going, savedAt: 5 }), true, 'closed before the stopped call was written');
  assert.equal(stopNow({ note: { on: true, when: 5 }, label: going, savedAt: 9 }), false, 'played on since on another device');
  assert.equal(stopNow({ note: { on: false, when: 9 }, label: stopped, savedAt: 5 }), false, 'went on, reloaded while the answer was coming');
  assert.equal(stopNow({ note: { on: true, when: 0 }, label: null, savedAt: 9 }), true, 'a stop noted by the version before');
});

test('a save opened by day is not shown as the night of the save just left', () => {
  const night = { day: 1 }, s = { day: 1 };
  assert.equal(nightLeft(night, s, 'd'), null);
  assert.equal(nightLeft(night, s, 'n'), night, 'saved during the night, it opens in the night');
  assert.equal(nightLeft(night, s), night, 'a page opened again goes on with its own night');
  assert.equal(nightLeft(night, { day: 2 }), null);
  assert.equal(nightLeft(null, s, 'n'), null);
});
