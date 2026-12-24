// Headless streaming beat-pager state machine for official/beat-pager.
// Manages streaming append without index resets, typewriter tap-to-finish,
// history replay without animations, and auto-play scheduling.

import { parseBeatScript } from './parser.mjs';

function detectReducedMotion(opt) {
  if (typeof opt === 'boolean') return opt;
  try {
    return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

/**
 * Creates a headless streaming beat-pager controller.
 *
 * @param {{
 *   parser?: object,
 *   streamBuffer?: number,
 *   charsPerSecond?: number,
 *   autoPlayDelayMs?: number,
 *   reducedMotion?: boolean | 'auto',
 *   seenStore?: Map<string, Set<number>>,
 *   onBeat?: (beat: object, meta: object) => void,
 *   onStateChange?: (state: object) => void,
 *   onTypeTick?: (visibleText: string, fullText: string, beat: object) => void,
 *   onFinish?: (beat: object, meta: object) => void,
 *   onEnd?: (meta: object) => void,
 *   setTimer?: (fn: () => void, ms: number) => any,
 *   clearTimer?: (id: any) => void,
 *   setInterval?: (fn: () => void, ms: number) => any,
 *   clearInterval?: (id: any) => void,
 * }} [options]
 */
export function createBeatPagerCore(options = {}) {
  const parserOpts = options.parser || {};
  const streamBuffer = typeof options.streamBuffer === 'number' && options.streamBuffer >= 0 ? options.streamBuffer : 1;
  const charsPerSecond = typeof options.charsPerSecond === 'number' && options.charsPerSecond > 0 ? options.charsPerSecond : 72;
  const autoPlayDelayMs = typeof options.autoPlayDelayMs === 'number' && options.autoPlayDelayMs >= 0 ? options.autoPlayDelayMs : 1400;
  const setTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer || ((id) => clearTimeout(id));
  const setIv = options.setInterval || ((fn, ms) => setInterval(fn, ms));
  const clearIv = options.clearInterval || ((id) => clearInterval(id));
  const seenStore = options.seenStore || new Map();

  let disposed = false;
  let key = '';
  let beats = [];
  let tail = [];
  let complete = true;
  let isHistory = false;
  let at = 0;
  let available = 0;
  let ended = false;
  let typing = false;
  let visibleText = '';
  let autoPlay = false;
  let typeTimer = null;
  let autoTimer = null;
  let drawnKey = '';
  let drawnAt = -1;
  let endFiredForKey = '';

  function seenFor(k) {
    let s = seenStore.get(k);
    if (!s) {
      s = new Set();
      seenStore.set(k, s);
    }
    return s;
  }

  function stopTyping() {
    if (typeTimer != null) {
      clearIv(typeTimer);
      typeTimer = null;
    }
    typing = false;
  }

  function stopAutoTimer() {
    if (autoTimer != null) {
      clearTimer(autoTimer);
      autoTimer = null;
    }
  }

  function currentBeat() {
    if (available <= 0 || at < 0 || at >= beats.length) return null;
    if (at >= available) return null;
    return beats[at];
  }

  function fullTextOf(beat) {
    if (!beat) return '';
    return beat.text || '';
  }

  function snapshot() {
    const beat = currentBeat();
    const total = beats.length;
    const waiting = !complete && (available === 0 || (!typing && at + 1 >= available));
    const displayIndex = total > 0 ? Math.min(at + 1, total) : 0;
    const progressText = total > 0 ? `${displayIndex} / ${total}${complete ? '' : '…'}` : '';
    return Object.freeze({
      key,
      index: at,
      total,
      available,
      complete,
      ended,
      typing,
      waiting,
      autoPlay,
      isHistory,
      beat,
      visibleText,
      tail,
      progressText,
      canPrev: at > 0 || (ended && total > 1),
      canNext: typing || at + 1 < available || (complete && total > 0 && !ended),
    });
  }

  function notifyState() {
    if (disposed) return;
    if (typeof options.onStateChange === 'function') options.onStateChange(snapshot());
  }

  function scheduleAutoIfNeeded() {
    stopAutoTimer();
    if (disposed || !autoPlay || typing || ended) return;
    const st = snapshot();
    if (!st.canNext) return;
    autoTimer = setTimer(() => {
      autoTimer = null;
      if (disposed || !autoPlay) return;
      next();
    }, autoPlayDelayMs);
  }

  function presentCurrent(animate) {
    stopTyping();
    stopAutoTimer();
    const beat = currentBeat();
    const full = fullTextOf(beat);
    const shouldAnimate = Boolean(animate && !isHistory && !detectReducedMotion(options.reducedMotion) && beat && full.length > 0);
    drawnKey = key;
    drawnAt = beat ? at : -1;

    if (beat) {
      const seen = seenFor(key);
      const firstView = !seen.has(at);
      seen.add(at);
      const meta = {
        key,
        index: at,
        total: beats.length,
        available,
        complete,
        animate: shouldAnimate,
        isHistory,
        replay: !firstView || isHistory,
      };

      if (shouldAnimate) {
        typing = true;
        visibleText = '';
        if (typeof options.onBeat === 'function') options.onBeat(beat, meta);
        notifyState();
        const tickMs = 28;
        // Count ticks instead of adding a rounded step: a whole step per tick made every
        // speed up to 35 look like 36, and 36 look like 71.
        let ticks = 0;
        let cursor = 0;
        typeTimer = setIv(() => {
          if (disposed) {
            stopTyping();
            return;
          }
          ticks += 1;
          cursor = Math.min(full.length, Math.floor((ticks * tickMs * charsPerSecond) / 1000));
          visibleText = full.slice(0, cursor);
          if (typeof options.onTypeTick === 'function') options.onTypeTick(visibleText, full, beat);
          if (cursor >= full.length) {
            finishTyping();
          } else {
            notifyState();
          }
        }, tickMs);
      } else {
        visibleText = full;
        if (typeof options.onBeat === 'function') options.onBeat(beat, meta);
        notifyState();
        scheduleAutoIfNeeded();
      }
    } else {
      visibleText = '';
      notifyState();
    }
  }

  /** Finishes the active typewriter animation immediately without advancing to the next beat. */
  function finishTyping() {
    if (!typing) return false;
    stopTyping();
    const beat = currentBeat();
    visibleText = fullTextOf(beat);
    if (beat && typeof options.onFinish === 'function') {
      options.onFinish(beat, { key, index: at, total: beats.length, complete, isHistory });
    }
    notifyState();
    scheduleAutoIfNeeded();
    return true;
  }

  /**
   * Feeds a page's full or streaming text.
   * Same `key` updates append new beats without resetting the reader's current index.
   * Pass `history: true` when revisiting an older message to skip animations.
   */
  function setPage(pageKey, text, pageOpts = {}) {
    if (disposed) return snapshot();
    const nextKey = String(pageKey ?? '');
    const fresh = nextKey !== key;
    const nextComplete = pageOpts.complete !== false;
    const nextHistory = Boolean(pageOpts.history);

    if (fresh) {
      stopTyping();
      stopAutoTimer();
      key = nextKey;
      at = typeof pageOpts.startAt === 'number' && pageOpts.startAt >= 0 ? Math.floor(pageOpts.startAt) : 0;
      ended = false;
      endFiredForKey = '';
      drawnAt = -1;
    }
    isHistory = nextHistory;
    complete = nextComplete;

    const parsed = parseBeatScript(text, { ...parserOpts, complete });
    beats = parsed.beats;
    tail = parsed.tail;
    available = complete ? beats.length : Math.max(0, beats.length - streamBuffer);

    if (available > 0 && at >= available) {
      at = available - 1;
    } else if (available === 0) {
      at = 0;
    }

    const shrunkToEmpty = !fresh && available === 0 && (drawnAt !== -1 || typing);
    const needDraw = fresh || drawnKey !== key || (available > 0 && drawnAt !== at) || shrunkToEmpty;
    if (needDraw) {
      if (shrunkToEmpty) ended = false;
      const seen = seenFor(key);
      presentCurrent(!nextHistory && !seen.has(at));
    } else {
      if (!complete || at + 1 < available) {
        ended = false;
        if (at + 1 < available && endFiredForKey === key) endFiredForKey = '';
      }
      if (nextHistory && typing) {
        finishTyping();
      } else {
        if (!typing) visibleText = fullTextOf(currentBeat());
        notifyState();
        scheduleAutoIfNeeded();
      }
    }
    return snapshot();
  }

  /** Tap to finish typing first; if already full, advances to the next beat or marks page ended. */
  function next() {
    if (disposed) return 'disposed';
    if (finishTyping()) return 'finished';
    if (at + 1 < available) {
      ended = false;
      at++;
      const seen = seenFor(key);
      presentCurrent(!isHistory && !seen.has(at));
      return 'advanced';
    }
    if (complete && beats.length > 0) {
      if (!ended) {
        ended = true;
        autoPlay = false;
        stopAutoTimer();
        notifyState();
        if (endFiredForKey !== key) {
          endFiredForKey = key;
          if (typeof options.onEnd === 'function') {
            options.onEnd({ key, total: beats.length, tail, isHistory });
          }
        }
      }
      return 'ended';
    }
    return 'waiting';
  }

  /** Moves back one beat without replaying animations. */
  function prev() {
    if (disposed) return false;
    finishTyping();
    if (autoPlay) {
      autoPlay = false;
      stopAutoTimer();
    }
    if (at > 0) {
      ended = false;
      at--;
      presentCurrent(false);
      return true;
    }
    if (ended) {
      ended = false;
      notifyState();
      return true;
    }
    return false;
  }

  /** Jumps directly to a beat index (clamped to available beats). */
  function goTo(index, opts = {}) {
    if (disposed || available <= 0) return false;
    const target = Math.max(0, Math.min(available - 1, Math.floor(Number(index) || 0)));
    ended = false;
    at = target;
    presentCurrent(Boolean(opts.animate));
    return true;
  }

  /** Jumps to the final available beat and shows its full text without animation. */
  function skipToEnd() {
    if (disposed) return false;
    stopAutoTimer();
    if (available <= 0) return false;
    at = available - 1;
    presentCurrent(false);
    return true;
  }

  function setAutoPlay(enabled) {
    if (disposed) return false;
    autoPlay = Boolean(enabled);
    if (!autoPlay) stopAutoTimer();
    notifyState();
    if (autoPlay) scheduleAutoIfNeeded();
    return autoPlay;
  }

  function toggleAutoPlay() {
    return setAutoPlay(!autoPlay);
  }

  /** Clears current page and seen cache (call on conversation:switch). */
  function reset() {
    stopTyping();
    stopAutoTimer();
    key = '';
    beats = [];
    tail = [];
    complete = true;
    isHistory = false;
    at = 0;
    available = 0;
    ended = false;
    visibleText = '';
    autoPlay = false;
    drawnKey = '';
    drawnAt = -1;
    endFiredForKey = '';
    seenStore.clear();
    notifyState();
  }

  function dispose() {
    disposed = true;
    stopTyping();
    stopAutoTimer();
  }

  return Object.freeze({
    setPage,
    next,
    advance: next,
    prev,
    goTo,
    skipToEnd,
    finishTyping,
    setAutoPlay,
    toggleAutoPlay,
    getState: snapshot,
    getBeats: () => beats.slice(),
    reset,
    dispose,
  });
}
