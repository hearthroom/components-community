import Ajv from 'ajv';

const encoder = new TextEncoder();
const sources = ['player', 'model', 'system'];

export function canonical(value) {
  const ancestors = new Set();
  function encode(item) {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return JSON.stringify(item);
    if (typeof item === 'number' && Number.isFinite(item)) return JSON.stringify(item);
    if (typeof item !== 'object' || ancestors.has(item)) throw new TypeError('Expected a JSON value');
    ancestors.add(item);
    let result;
    if (Array.isArray(item)) {
      if (Object.keys(item).length !== item.length) throw new TypeError('Expected a dense JSON array');
      result = '[' + Array.from(item, encode).join(',') + ']';
    } else {
      const prototype = Object.getPrototypeOf(item);
      if (prototype !== null && prototype !== Object.prototype) throw new TypeError('Expected a JSON object');
      result = '{' + Object.keys(item).sort().map((key) => JSON.stringify(key) + ':' + encode(item[key])).join(',') + '}';
    }
    ancestors.delete(item);
    return result;
  }
  return encode(value);
}

export const clone = (value) => JSON.parse(canonical(value));
export const byteLength = (text) => encoder.encode(text).length;

export async function hashState(state) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(canonical(state)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function executionId() {
  return globalThis.crypto.randomUUID();
}

export function initialMachine(def, seed) {
  // The same UTF-8 seed always produces the same initial RNG state.
  let rng = 2166136261;
  for (const byte of encoder.encode(seed)) rng = Math.imul(rng ^ byte, 16777619) >>> 0;
  return { state: clone(def.initial(seed)), seed, rng, g: 0, turn: 0 };
}

function createRng(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let result = Math.imul(state ^ (state >>> 15), 1 | state);
    result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
  return {
    state: () => state,
    api: {
      next,
      int(maxExclusive) {
        if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 4294967296) {
          throw new RangeError('RNG integer range must be between 1 and 2^32');
        }
        return Math.floor(next() * maxExclusive);
      },
    },
  };
}

export function commandEngine(def) {
  const validator = new Ajv({ strict: false, ownProperties: true });
  const commands = new Map(Object.entries(def.commands).map(([name, command]) => [
    name, { command, validate: validator.compile(command.schema) },
  ]));

  function apply(machine, row) {
    const registered = commands.get(row.name);
    if (!registered) throw new Error('Unknown command');
    const { command, validate } = registered;
    if (!sources.includes(row.source) || (command.sources && !command.sources.includes(row.source))) {
      throw new Error('Command source is unavailable');
    }
    if (row.g !== machine.g + 1 || !Number.isSafeInteger(row.turn) || row.turn < machine.turn) {
      throw new Error('Invalid command sequence');
    }
    const args = clone(row.args);
    if (!validate(args)) throw new Error('Command arguments do not match the schema');

    // The licensed seed engine applies edits to a draft before committing.
    const draft = clone(machine.state);
    const reason = command.validate?.(clone(draft), clone(args));
    if (reason != null) throw new Error(reason);
    const rng = createRng(machine.rng);
    const events = clone(command.apply(draft, args, { rng: rng.api, turn: row.turn }));
    if (!Array.isArray(events) || events.some((event) => !event || typeof event.type !== 'string' || !event.type)) {
      throw new Error('Command must return an array of typed events');
    }
    return {
      machine: { ...machine, state: clone(draft), rng: rng.state(), g: row.g, turn: row.turn },
      events,
    };
  }

  function replay(base, rows) {
    let machine = base;
    for (const row of rows) machine = apply(machine, row).machine;
    return machine;
  }
  return { apply, replay };
}
