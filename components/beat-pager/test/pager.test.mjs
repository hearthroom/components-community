import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeatPagerCore } from '../src/pager.mjs';

function makeClock() {
  let id = 0;
  const timers = new Map();
  return {
    timers,
    setTimer(fn, ms) {
      const k = ++id;
      timers.set(k, { fn, ms, interval: false });
      return k;
    },
    clearTimer(k) {
      timers.delete(k);
    },
    setInterval(fn, ms) {
      const k = ++id;
      timers.set(k, { fn, ms, interval: true });
      return k;
    },
    clearInterval(k) {
      timers.delete(k);
    },
    flushOne() {
      const entry = timers.entries().next();
      if (entry.done) return false;
      const [k, t] = entry.value;
      if (!t.interval) timers.delete(k);
      t.fn();
      return true;
    },
    flushAll(max = 200) {
      let n = 0;
      while (timers.size && n < max) {
        this.flushOne();
        n++;
      }
      return n;
    },
  };
}

test('streaming updates append beats without resetting current reading index', () => {
  const clock = makeClock();
  const seenBeats = [];
  const pager = createBeatPagerCore({
    ...clock,
    reducedMotion: true,
    onBeat: (beat, meta) => seenBeats.push({ text: beat.text, index: meta.index, animate: meta.animate }),
  });

  // First streaming chunk: 3 lines + trailing incomplete line -> 3 parsed, 2 available (1 buffer)
  pager.setPage('msg-1', '第一拍。\n第二拍。\n第三拍。\n正在寫', { complete: false });
  assert.equal(pager.getState().index, 0);
  assert.equal(pager.getState().total, 3);
  assert.equal(pager.getState().available, 2);
  assert.equal(pager.getState().beat.text, '第一拍。');

  // Player advances to beat 1
  pager.next();
  assert.equal(pager.getState().index, 1);
  assert.equal(pager.getState().beat.text, '第二拍。');

  // Stream grows: player MUST stay on beat 1 (no reset to 0!)
  pager.setPage('msg-1', '第一拍。\n第二拍。\n第三拍。\n第四拍。\n第五拍。', { complete: false });
  assert.equal(pager.getState().index, 1);
  assert.equal(pager.getState().beat.text, '第二拍。');
  assert.equal(pager.getState().available, 3);

  // Stream completes: all 5 beats unlocked, still at beat 1
  pager.setPage('msg-1', '第一拍。\n第二拍。\n第三拍。\n第四拍。\n第五拍。', { complete: true });
  assert.equal(pager.getState().index, 1);
  assert.equal(pager.getState().available, 5);
  assert.equal(pager.getState().complete, true);

  pager.dispose();
});

test('tap during typewriter finishes current beat first, second tap advances', () => {
  const clock = makeClock();
  const ticks = [];
  const pager = createBeatPagerCore({
    ...clock,
    reducedMotion: false,
    charsPerSecond: 30,
    onTypeTick: (vis) => ticks.push(vis),
  });

  pager.setPage('msg-2', '這是一段會逐字顯示的對白。\n第二句對白。', { complete: true });
  assert.equal(pager.getState().typing, true);
  assert.equal(pager.getState().index, 0);

  // Step typewriter once -> partial text visible
  clock.flushOne();
  assert.ok(ticks.length >= 1);
  assert.ok(ticks[ticks.length - 1].length < '這是一段會逐字顯示的對白。'.length);

  // First next() completes typing on beat 0 without advancing to beat 1
  const r1 = pager.next();
  assert.equal(r1, 'finished');
  assert.equal(pager.getState().typing, false);
  assert.equal(pager.getState().index, 0);
  assert.equal(pager.getState().visibleText, '這是一段會逐字顯示的對白。');

  // Second next() moves to beat 1
  const r2 = pager.next();
  assert.equal(r2, 'advanced');
  assert.equal(pager.getState().index, 1);

  pager.dispose();
});

test('history mode renders full beat immediately without animation or typewriter', () => {
  const clock = makeClock();
  const calls = [];
  const pager = createBeatPagerCore({
    ...clock,
    reducedMotion: false,
    onBeat: (beat, meta) => calls.push(meta),
  });

  pager.setPage('old-msg', '舊訊息第一拍。\n舊訊息第二拍。', { complete: true, history: true });
  const st = pager.getState();
  assert.equal(st.isHistory, true);
  assert.equal(st.typing, false);
  assert.equal(st.visibleText, '舊訊息第一拍。');
  assert.equal(clock.timers.size, 0, 'no typewriter timer started in history mode');
  assert.equal(calls[0].animate, false);
  assert.equal(calls[0].isHistory, true);

  // Advancing inside history page also never triggers animations
  pager.next();
  assert.equal(pager.getState().index, 1);
  assert.equal(pager.getState().typing, false);
  assert.equal(calls[1].animate, false);

  pager.dispose();
});

test('prev, goTo, skipToEnd, autoPlay, and onEnd work deterministically', () => {
  const clock = makeClock();
  let ended = 0;
  const pager = createBeatPagerCore({
    ...clock,
    reducedMotion: true,
    autoPlayDelayMs: 500,
    onEnd: () => { ended++; },
  });

  pager.setPage('m3', '拍一。\n拍二。\n拍三。', { complete: true });
  pager.setAutoPlay(true);
  assert.equal(pager.getState().autoPlay, true);

  // Auto-play ticks from 0 -> 1 -> 2 -> end
  clock.flushOne();
  assert.equal(pager.getState().index, 1);
  clock.flushOne();
  assert.equal(pager.getState().index, 2);
  clock.flushOne();
  assert.equal(pager.getState().ended, true);
  assert.equal(ended, 1);
  assert.equal(pager.getState().autoPlay, false, 'autoPlay stops automatically at end');

  // prev goes back from last beat without replaying animation
  pager.prev();
  assert.equal(pager.getState().index, 1);
  assert.equal(pager.getState().ended, false);

  // goTo jumps directly
  pager.goTo(0);
  assert.equal(pager.getState().index, 0);

  // skipToEnd jumps to final beat and marks complete
  pager.skipToEnd();
  assert.equal(pager.getState().index, 2);
  assert.equal(pager.getState().typing, false);

  pager.dispose();
  assert.equal(clock.timers.size, 0);
});

test('reset clears state and seen map on conversation switch', () => {
  const clock = makeClock();
  const pager = createBeatPagerCore({ ...clock, reducedMotion: true });
  pager.setPage('m1', '第一拍。\n第二拍。', { complete: true });
  pager.next();
  assert.equal(pager.getState().index, 1);

  pager.reset();
  assert.equal(pager.getState().key, '');
  assert.equal(pager.getState().total, 0);
  assert.equal(pager.getState().beat, null);
  pager.dispose();
});

test('streaming waiting flag is true when caught up to last available beat; same-key history stops typing and appends clear ended', () => {
  const clock = makeClock();
  const pager = createBeatPagerCore({ ...clock, reducedMotion: false, charsPerSecond: 30, streamBuffer: 1 });

  // Two complete lines -> 1 available beat; finish typing -> waiting MUST be true
  pager.setPage('s1', '第一拍。\n第二拍。\n正在寫', { complete: false });
  pager.finishTyping();
  assert.equal(pager.getState().index, 0);
  assert.equal(pager.getState().available, 1);
  assert.equal(pager.getState().waiting, true);
  assert.equal(pager.next(), 'waiting');

  // Same-key history switch stops active typewriter immediately
  pager.setPage('s2', '這是一段很長會打字的對白內容。', { complete: true });
  assert.equal(pager.getState().typing, true);
  pager.setPage('s2', '這是一段很長會打字的對白內容。', { complete: true, history: true });
  assert.equal(pager.getState().typing, false);
  assert.equal(pager.getState().visibleText, '這是一段很長會打字的對白內容。');

  // Same-key update appending a new beat clears ended, refreshes merged system text, and lets onEnd fire again at the new end
  let ends = 0;
  const p2 = createBeatPagerCore({ ...clock, reducedMotion: true, streamBuffer: 0, onEnd: () => { ends++; } });
  p2.setPage('sys-1', '【系統】第一條通知\n', { complete: true });
  p2.next();
  assert.equal(p2.getState().ended, true);
  assert.equal(ends, 1);
  p2.setPage('sys-1', '【系統】第一條通知\n【系統】第二條通知\n下一個拍。', { complete: true });
  assert.equal(p2.getState().ended, false);
  assert.equal(p2.getState().visibleText, '第一條通知\n第二條通知');
  p2.next();
  assert.equal(p2.getState().index, 1);
  p2.next();
  assert.equal(p2.getState().ended, true);
  assert.equal(ends, 2, 'onEnd fires at the new final beat after append');

  // Same-key shrink to 0 available beats stops active typing cleanly
  const p3 = createBeatPagerCore({ ...clock, reducedMotion: false, charsPerSecond: 30, streamBuffer: 1 });
  p3.setPage('shrink-1', '第一拍很長的句子。\n第二拍。\n', { complete: false });
  assert.equal(p3.getState().typing, true);
  p3.setPage('shrink-1', '僅半行還沒換行', { complete: false });
  assert.equal(p3.getState().available, 0);
  assert.equal(p3.getState().typing, false);
  assert.equal(p3.getState().beat, null);

  pager.dispose();
  p2.dispose();
  p3.dispose();
});

test('charsPerSecond is the speed a reader gets, and the default is 72', () => {
  const shownAfterOneSecond = (options) => {
    let tick = null;
    let every = 0;
    const pager = createBeatPagerCore({
      ...options,
      reducedMotion: false,
      setTimer: () => 0,
      clearTimer: () => {},
      setInterval: (fn, ms) => { tick = fn; every = ms; return 1; },
      clearInterval: () => {},
    });
    pager.setPage('speed', '字'.repeat(300), { complete: true });
    for (let t = every; t <= 1000; t += every) tick();
    const shown = pager.getState().visibleText.length;
    pager.dispose();
    return shown;
  };
  for (const speed of [10, 20, 35, 36, 60]) {
    const shown = shownAfterOneSecond({ charsPerSecond: speed });
    assert.ok(Math.abs(shown - speed) <= 2, `${speed} a second showed ${shown}`);
  }
  assert.ok(Math.abs(shownAfterOneSecond({}) - 72) <= 2);
});
