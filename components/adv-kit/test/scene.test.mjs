import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneTable, planScene, createSceneDirector, createCoverTransition, transitionCss, clockHour } from '../src/scene.mjs';

const table = createSceneTable({
  backgrounds: { 'room@day': 'room-day.png', 'room@night': 'room-night.png', 'hall@dusk': 'hall-dusk.png', 'hall@night': 'hall-night.png', 'room-flash': 'flash.png' },
  places: ['room', 'hall', 'yard'],
  specials: { 'room-flash': { place: 'room' }, 'room-dark': { place: 'room', img: 'night' }, 'room-memory': { place: 'room', time: 'day' } },
  timeWords: [['night', /\bmidnight\b/]],
  skipOf: (b) => (b.t === 'sys' && /^later$/.test(b.text) ? { text: 'Later', hours: 3 } : null)
});
const head = (day, time, place = 'Somewhere') => ({ t: 'head', head: { day, time, place } });
const scene = (key) => ({ t: 'scene', key });

test('table resolves keys and falls back across times and failures', () => {
  assert.deepEqual(table.keyInfo('room-night'), { place: 'room', special: '', force: 'night' });
  assert.equal(table.keyInfo('nowhere'), null);
  assert.equal(table.pick('hall', '', 'day', null, null), 'hall-dusk.png');
  assert.equal(table.pick('room', '', 'dusk', 17, null), 'room-day.png');
  assert.equal(table.pick('room', '', 'dusk', 19, null), 'room-night.png');
  assert.equal(table.pick('room', 'room-dark', 'day', null, null), 'room-night.png');
  assert.equal(table.pick('room', '', 'night', null, { 'room-night.png': 1 }), 'room-day.png');
  assert.equal(table.pick('yard', '', 'day', null, null), '');
  assert.equal(table.timeOf('at midnight'), 'night');
  assert.equal(table.timeOf('06:30'), 'dawn');
  assert.equal(clockHour('99:00'), null);
});

test('planScene picks the tier from what changed', () => {
  const first = planScene(null, [head(1, '10:00'), scene('room')], null, table);
  assert.equal(first.tier, 'init');
  const cur = first.next;
  assert.equal(planScene(cur, [head(1, '22:00')], null, table).tier, 'T1');
  assert.equal(planScene(cur, [scene('hall')], null, table).tier, 'T2');
  assert.equal(planScene(cur, [head(2, '10:00')], null, table).days, 1);
  assert.equal(planScene(cur, [head(2, '10:00')], null, table).tier, 'T3');
  assert.equal(planScene(cur, [], { t: 'sys', text: 'later' }, table).tier, 'T3');
  assert.equal(planScene(cur, [{ t: 'say', text: 'hi' }], null, table), null);
  const memory = planScene(cur, [scene('room-memory')], null, table).next;
  assert.equal(memory.time, 'day');
  assert.equal(planScene(memory, [scene('room')], null, table).next.time, 'day');
});

function clock() {
  let now = 0, id = 0;
  const q = new Map();
  return {
    later(fn, ms) { q.set(++id, { at: now + ms, fn }); return id; },
    cancel(i) { q.delete(i); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [i, e] of q) if (e.at <= end && (!next || e.at < next[1].at)) next = [i, e];
        if (!next) break;
        q.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = end;
    }
  };
}

function director(extra) {
  const c = clock(), log = [];
  const d = createSceneDirector(Object.assign({
    table, later: c.later, cancelLater: c.cancel,
    paint: (f, ms) => log.push(['paint', f, ms]), veil: (on) => log.push(['veil', on]), card: (t) => log.push(['card', t]),
    hook: (n, e) => log.push([n, e.tier || e.key])
  }, extra));
  return { d, c, log };
}

test('director cuts in first, then runs a place change through black', () => {
  const { d, c, log } = director();
  const bodies = [];
  d.step({ pre: [head(1, '10:00'), scene('room')] }, () => bodies.push('one'));
  assert.deepEqual(bodies, ['one']);
  d.step({ pre: [head(1, '10:00', 'The hall'), scene('hall')], b: { t: 'say' } }, () => bodies.push('two'));
  assert.deepEqual(bodies, ['one']);
  assert.equal(d.state().pending, true);
  c.advance(500);
  assert.deepEqual(bodies, ['one', 'two']);
  assert.equal(d.state().place, 'hall');
  assert.ok(log.some((e) => e[0] === 'card' && e[1] === 'The hall'));
  c.advance(300);
  assert.equal(d.state().veil, false);
  c.advance(700);
  assert.equal(d.state().card, '');
});

test('player input during a fade jumps to the black point', () => {
  const { d } = director();
  d.step({ pre: [scene('room')] }, () => {});
  let ran = 0;
  d.step({ pre: [scene('hall')], b: { t: 'say' } }, () => { ran++; });
  assert.equal(d.snap(), true);
  assert.equal(ran, 1);
  assert.equal(d.snap(), false);
  d.step({ pre: [scene('room')], tail: true }, () => {});
  assert.equal(d.snap(), false);
});

test('a time skip plays once per beat and reduced motion shortens the fade', () => {
  const { d, log } = director({ reduced: () => true });
  d.step({ pre: [scene('room')] }, () => {});
  const beat = { t: 'sys', text: 'later' };
  d.step({ pre: [], b: beat }, () => {});
  d.snap();
  d.step({ pre: [], b: beat }, () => {});
  const changes = log.filter((e) => e[0] === 'scene-change');
  assert.deepEqual(changes.map((e) => e[1]), ['T3']);
});

test('a background that fails to load is replaced while showing', async () => {
  const missing = new Set(['room-day.png']);
  const { d, log } = director({ load: async (f) => !missing.has(f), fallbackFile: 'room-day.png' });
  d.step({ pre: [head(1, '10:00'), scene('room')] }, () => {});
  await new Promise((r) => setImmediate(r));
  assert.equal(d.state().file, 'room-night.png');
  assert.ok(log.some((e) => e[0] === 'bg-missing'));
});

function fakeDom(reduced) {
  const listeners = new Map(), timers = new Map();
  let id = 0;
  const on = (map) => ({ addEventListener: (n, f) => map.set(n, f), removeEventListener: (n, f) => { if (map.get(n) === f) map.delete(n); } });
  const winEvents = new Map(), docEvents = new Map();
  const node = (tag) => {
    const n = { tag, children: [], dataset: {}, attrs: {}, classList: { set: new Set(), add(c) { this.set.add(c); } }, events: new Map(),
      appendChild(c) { c.parent = n; n.children.push(c); return c; },
      remove() { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; },
      setAttribute(k, v) { n.attrs[k] = v; }, addEventListener(t, f) { n.events.set(t, f); } };
    return n;
  };
  const win = Object.assign(on(winEvents), {
    setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id; }, clearTimeout(i) { timers.delete(i); }
  });
  const doc = Object.assign(on(docEvents), { hidden: false, defaultView: win, createElement: node });
  const root = Object.assign(node('div'), { ownerDocument: doc });
  const media = Object.assign(on(listeners), { matches: reduced });
  const fire = (ms) => { for (const [i, t] of [...timers]) if (t.ms === ms) { timers.delete(i); t.fn(); } };
  const key = (k, extra) => { let stopped = false; docEvents.get('keydown')(Object.assign({ key: k, code: k, preventDefault() {}, stopImmediatePropagation() { stopped = true; } }, extra)); return stopped; };
  return { root, media, fire, key, docEvents };
}

test('cover transition commits at the reveal, once, and a key press skips', () => {
  const dom = fakeDom(false);
  const tr = createCoverTransition({ root: dom.root, label: () => 'Skip', media: dom.media });
  let commits = 0;
  tr.run('T2', () => commits++);
  assert.equal(dom.root.children.length, 1);
  dom.fire(400);
  assert.equal(commits, 1);
  dom.fire(800);
  assert.equal(tr.state().outcome, 'complete');
  assert.equal(dom.root.children.length, 0);
  tr.run('T2', () => commits++);
  assert.equal(dom.key('Enter'), true);
  assert.equal(commits, 2);
  assert.equal(tr.state().outcome, 'skipped');
  assert.equal(dom.key('Enter', { repeat: true }), true);
  tr.dispose();
  assert.equal(dom.docEvents.has('keyup'), true);
  dom.docEvents.get('keyup')({ key: 'Enter', code: 'Enter', preventDefault() {}, stopImmediatePropagation() {} });
  assert.equal(dom.docEvents.has('keydown'), false);
});

test('reduced motion and instant kinds commit without an overlay', () => {
  const dom = fakeDom(true);
  const tr = createCoverTransition({ root: dom.root, label: () => 'Skip', media: dom.media });
  let commits = 0;
  tr.run('T3', () => commits++);
  assert.equal(commits, 1);
  assert.equal(dom.root.children.length, 0);
  assert.throws(() => tr.run('', () => {}), TypeError);
});

test('transition CSS scopes rules and strips quotes from variant ids', () => {
  const css = transitionCss({ scope: '#card', prefix: 'fx', variants: { 'ev"1': 'background:red' } });
  assert.match(css, /#card \.fx\{position:absolute/);
  assert.match(css, /\[data-event="ev1"\]\{background:red\}/);
  assert.match(css, /@keyframes fx-reveal/);
});
