// Pure-data deterministic finite state machine for game-core JSON states.
// Holds zero mutable runtime state: phase always lives in game.state (string).

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertValidKey(name, label) {
  if (typeof name !== 'string' || name.length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  if (RESERVED_KEYS.has(name)) {
    throw new TypeError(`${label} cannot use reserved property name "${name}"`);
  }
}

function normalizeRule(rule, phase, event, phaseSet) {
  if (typeof rule === 'string') {
    if (!phaseSet.has(rule)) {
      throw new TypeError(`Transition from "${phase}" on "${event}" points to unknown target "${rule}"`);
    }
    return Object.freeze({ target: rule, guard: null });
  }
  if (!isPlainObject(rule) || typeof rule.target !== 'string' || !phaseSet.has(rule.target)) {
    throw new TypeError(`Transition from "${phase}" on "${event}" points to unknown target "${rule?.target}"`);
  }
  if (rule.guard !== undefined && typeof rule.guard !== 'function') {
    throw new TypeError(`Transition guard on "${phase}.${event}" must be a function`);
  }
  return Object.freeze({ target: rule.target, guard: rule.guard ?? null });
}

/**
 * Define a pure-data deterministic state machine.
 * @template S
 * @template {string} [P=string]
 * @param {{
 *   initial: P,
 *   states: Record<P, {
 *     allowedCommands?: readonly string[],
 *     on?: Record<string, P | { target: P, guard?: (state: S) => boolean } | ReadonlyArray<P | { target: P, guard?: (state: S) => boolean }>>
 *   }>
 * }} def
 */
export function defineFsm(def) {
  if (!isPlainObject(def)) throw new TypeError('defineFsm requires a definition object');
  if (!isPlainObject(def.states)) throw new TypeError('defineFsm requires a states object');

  const phaseNames = Object.keys(def.states);
  if (phaseNames.length === 0) throw new TypeError('defineFsm requires at least one state');
  for (const name of phaseNames) assertValidKey(name, 'Phase name');

  const phaseSet = new Set(phaseNames);
  if (typeof def.initial !== 'string' || !phaseSet.has(def.initial)) {
    throw new TypeError(`FSM initial phase "${def.initial}" must exist in states`);
  }

  /** @type {Map<string, { allowed: ReadonlyArray<string>, allowedSet: ReadonlySet<string>, wildcard: boolean, on: Map<string, ReadonlyArray<{ target: string, guard: ((state: any) => boolean) | null }>> }>} */
  const compiled = new Map();

  for (const phase of phaseNames) {
    const spec = def.states[phase];
    if (!isPlainObject(spec)) throw new TypeError(`State "${phase}" definition must be an object`);

    let allowed = [];
    if (spec.allowedCommands !== undefined) {
      if (!Array.isArray(spec.allowedCommands)) {
        throw new TypeError(`State "${phase}" allowedCommands must be an array of strings`);
      }
      const seen = new Set();
      for (const cmd of spec.allowedCommands) {
        if (typeof cmd !== 'string' || cmd.length === 0) {
          throw new TypeError(`State "${phase}" allowedCommands entries must be non-empty strings`);
        }
        if (RESERVED_KEYS.has(cmd)) {
          throw new TypeError(`State "${phase}" allowedCommands cannot use reserved key "${cmd}"`);
        }
        if (!seen.has(cmd)) {
          seen.add(cmd);
          allowed.push(cmd);
        }
      }
    }

    const onMap = new Map();
    if (spec.on !== undefined) {
      if (!isPlainObject(spec.on)) {
        throw new TypeError(`State "${phase}" on transitions must be an object`);
      }
      for (const event of Object.keys(spec.on)) {
        assertValidKey(event, `Event name in state "${phase}"`);
        const raw = spec.on[event];
        let rules;
        if (Array.isArray(raw)) {
          if (raw.length === 0) {
            throw new TypeError(`Transition list for "${phase}.${event}" cannot be empty`);
          }
          rules = raw.map((item) => normalizeRule(item, phase, event, phaseSet));
        } else {
          rules = [normalizeRule(raw, phase, event, phaseSet)];
        }
        onMap.set(event, Object.freeze(rules));
      }
    }

    const allowedFrozen = Object.freeze(allowed);
    compiled.set(phase, Object.freeze({
      allowed: allowedFrozen,
      allowedSet: new Set(allowedFrozen),
      wildcard: allowedFrozen.includes('*'),
      on: onMap,
    }));
  }

  const initial = def.initial;
  const phases = Object.freeze([...phaseNames]);

  function resolve(phase, event, state) {
    if (typeof phase !== 'string' || !compiled.has(phase)) return { ok: false, reason: 'unknown_phase' };
    if (typeof event !== 'string' || event.length === 0) return { ok: false, reason: 'no_event' };
    const node = compiled.get(phase);
    const rules = node.on.get(event);
    if (!rules) return { ok: false, reason: 'no_event' };
    for (const rule of rules) {
      if (!rule.guard || Boolean(rule.guard(state))) {
        return { ok: true, target: rule.target };
      }
    }
    return { ok: false, reason: 'guard' };
  }

  return Object.freeze({
    initial,
    phases,

    hasPhase(phase) {
      return typeof phase === 'string' && compiled.has(phase);
    },

    can(phase, event, state) {
      return resolve(phase, event, state).ok;
    },

    transition(phase, event, state) {
      const outcome = resolve(phase, event, state);
      if (outcome.ok) return outcome.target;
      if (outcome.reason === 'unknown_phase') {
        throw new Error(`Unknown phase "${String(phase)}"`);
      }
      if (outcome.reason === 'guard') {
        throw new Error(`Transition from "${phase}" on "${event}" blocked by guard`);
      }
      throw new Error(`Event "${String(event)}" is not allowed in phase "${phase}"`);
    },

    allowsCommand(phase, commandName) {
      if (typeof phase !== 'string' || !compiled.has(phase)) return false;
      if (typeof commandName !== 'string' || commandName.length === 0) return false;
      const node = compiled.get(phase);
      if (node.wildcard) return true;
      return node.allowedSet.has(commandName);
    },

    allowedCommands(phase) {
      if (typeof phase !== 'string' || !compiled.has(phase)) return [];
      return [...compiled.get(phase).allowed];
    },

    validateCommand(phase, commandName) {
      if (typeof phase !== 'string' || !compiled.has(phase)) {
        return `Unknown phase "${String(phase)}"`;
      }
      if (typeof commandName !== 'string' || commandName.length === 0) {
        return 'Command name must be a non-empty string';
      }
      const node = compiled.get(phase);
      if (node.wildcard || node.allowedSet.has(commandName)) return null;
      return `Command "${commandName}" is not allowed in phase "${phase}"`;
    },

    availableEvents(phase, state) {
      if (typeof phase !== 'string' || !compiled.has(phase)) return [];
      const node = compiled.get(phase);
      const result = [];
      for (const [event, rules] of node.on.entries()) {
        if (rules.some((rule) => !rule.guard || Boolean(rule.guard(state)))) {
          result.push(event);
        }
      }
      return result;
    },

    isTerminal(phase) {
      if (typeof phase !== 'string' || !compiled.has(phase)) return false;
      return compiled.get(phase).on.size === 0;
    },
  });
}
