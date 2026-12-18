// Deterministic turn countdown & skill cooldown timers stored as a plain JSON map.
// Active timers hold positive safe integers; expired timers are removed cleanly so
// snapshots stay compact and replay hashes remain canonical.

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);

function assertTimersObject(timers) {
  if (!timers || typeof timers !== 'object' || Array.isArray(timers)) {
    throw new TypeError('timers must be a plain object');
  }
  const proto = Object.getPrototypeOf(timers);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError('timers must be a plain object');
  }
}

function assertTimerKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    throw new TypeError('Timer key must be a non-empty string');
  }
  if (RESERVED_KEYS.has(key)) {
    throw new TypeError(`Timer key cannot use reserved name "${key}"`);
  }
}

function assertNonNegativeInt(value, label) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer`);
  }
}

/**
 * Create a clean plain-JSON timer map, omitting zero entries.
 * @param {Record<string, number>} [initial]
 * @returns {Record<string, number>}
 */
export function createTimers(initial) {
  const out = {};
  if (initial === undefined) return out;
  assertTimersObject(initial);
  for (const key of Object.keys(initial)) {
    assertTimerKey(key);
    const turns = initial[key];
    assertNonNegativeInt(turns, `Initial timer "${key}"`);
    if (turns > 0) out[key] = turns;
  }
  return out;
}

/**
 * Set a timer/cooldown in turns. Setting turns to 0 clears the timer.
 * @param {Record<string, number>} timers
 * @param {string} key
 * @param {number} turns
 */
export function setTimer(timers, key, turns) {
  assertTimersObject(timers);
  assertTimerKey(key);
  assertNonNegativeInt(turns, 'Timer turns');
  if (turns === 0) {
    delete timers[key];
  } else {
    timers[key] = turns;
  }
}

/**
 * Get remaining turns for a timer key (0 when absent or expired).
 * @param {Record<string, number>} timers
 * @param {string} key
 * @returns {number}
 */
export function getTimer(timers, key) {
  assertTimersObject(timers);
  if (typeof key !== 'string' || !Object.hasOwn(timers, key)) return 0;
  const value = timers[key];
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/**
 * True when the timer has no remaining turns (ready to use).
 * @param {Record<string, number>} timers
 * @param {string} key
 * @returns {boolean}
 */
export function isTimerReady(timers, key) {
  return getTimer(timers, key) === 0;
}

/**
 * Delete a timer key immediately. Returns true if an active entry was removed.
 * @param {Record<string, number>} timers
 * @param {string} key
 * @returns {boolean}
 */
export function clearTimer(timers, key) {
  assertTimersObject(timers);
  if (typeof key !== 'string' || !Object.hasOwn(timers, key)) return false;
  delete timers[key];
  return true;
}

/**
 * Advance all active timers by `delta` turns (default 1).
 * Deletes expired timers and returns their keys in deterministic sorted order.
 * @param {Record<string, number>} timers
 * @param {number} [delta=1]
 * @returns {string[]}
 */
export function tickTimers(timers, delta = 1) {
  assertTimersObject(timers);
  assertNonNegativeInt(delta, 'Timer tick delta');
  if (delta === 0) return [];
  const expired = [];
  for (const key of Object.keys(timers).sort()) {
    const current = timers[key];
    if (typeof current !== 'number' || !Number.isSafeInteger(current) || current <= 0) {
      delete timers[key];
      continue;
    }
    const next = current - delta;
    if (next <= 0) {
      delete timers[key];
      expired.push(key);
    } else {
      timers[key] = next;
    }
  }
  return expired;
}
