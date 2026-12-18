// A small harbor game shared by the Phaser and Three.js templates and by the
// headless replay test. All state is plain JSON and changes only through commands.
// Randomness comes only from ctx.rng, so the same seed and command log always
// reproduce the same state on every engine.

export const SIZE = 6;
export const DOCK = { x: 0, y: 0 };
export const GOAL = 10;
const DIRS = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
const WEATHER = ['calm', 'fog', 'storm'];

const key = (x, y) => x + ',' + y;

function spawnCrates(state, rng, count) {
  for (let i = 0; i < count && state.crates.length < 6; i++) {
    // Up to 12 draws per crate; the fixed loop keeps the rng sequence identical everywhere.
    for (let tries = 0; tries < 12; tries++) {
      const x = rng.int(SIZE);
      const y = rng.int(SIZE);
      const k = key(x, y);
      if ((x === DOCK.x && y === DOCK.y) || (x === state.boat.x && y === state.boat.y)) continue;
      if (state.crates.includes(k)) continue;
      state.crates.push(k);
      break;
    }
  }
  state.crates.sort();
}

/** @type {import('../../../contracts/game').GameDefinition<any>} */
export const harbor = {
  id: 'harbor',
  saveVersion: 1,
  requires: [],
  initial(seed) {
    return {
      seed,
      boat: { x: DOCK.x, y: DOCK.y },
      cargo: 0,
      coins: 0,
      fuel: 30,
      weather: 'calm',
      crates: [],
      started: false,
      over: null,
    };
  },
  commands: {
    start: {
      description: 'Open the harbor: place the first crates.',
      schema: { type: 'object', properties: {}, additionalProperties: false },
      sources: ['player', 'system'],
      validate: (s) => (s.started ? 'already started' : null),
      apply(s, _args, ctx) {
        s.started = true;
        spawnCrates(s, ctx.rng, 4);
        return [{ type: 'harbor:started', crates: s.crates.length }];
      },
    },
    move: {
      description: 'Sail the boat one tile north, south, east or west.',
      schema: {
        type: 'object',
        properties: { dir: { type: 'string', enum: ['n', 's', 'e', 'w'] } },
        required: ['dir'],
        additionalProperties: false,
      },
      sources: ['player'],
      validate(s, a) {
        if (!s.started) return 'not started';
        if (s.over) return 'game over';
        const [dx, dy] = DIRS[a.dir];
        const x = s.boat.x + dx;
        const y = s.boat.y + dy;
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return 'off the map';
        return null;
      },
      apply(s, a) {
        const [dx, dy] = DIRS[a.dir];
        const cost = s.weather === 'storm' ? 2 : 1;
        s.boat.x += dx;
        s.boat.y += dy;
        s.fuel = Math.max(0, s.fuel - cost);
        const events = [{ type: 'boat:moved', x: s.boat.x, y: s.boat.y, fuel: s.fuel }];
        const at = s.crates.indexOf(key(s.boat.x, s.boat.y));
        if (at >= 0 && (s.weather !== 'fog' || s.cargo < 2)) {
          s.crates.splice(at, 1);
          s.cargo += 1;
          events.push({ type: 'crate:picked', cargo: s.cargo });
        }
        if (s.fuel === 0 && s.coins < GOAL) {
          s.over = 'lost';
          events.push({ type: 'harbor:over', result: 'lost' });
        }
        return events;
      },
    },
    dock: {
      description: 'Sell the cargo at the dock and refuel a little.',
      schema: { type: 'object', properties: {}, additionalProperties: false },
      sources: ['player'],
      validate(s) {
        if (!s.started || s.over) return 'not playing';
        if (s.boat.x !== DOCK.x || s.boat.y !== DOCK.y) return 'not at the dock';
        if (s.cargo === 0) return 'no cargo';
        return null;
      },
      apply(s, _a, ctx) {
        const sold = s.cargo;
        s.coins += sold * (s.weather === 'calm' ? 2 : 1);
        s.cargo = 0;
        s.fuel = Math.min(30, s.fuel + 4);
        spawnCrates(s, ctx.rng, sold);
        const events = [{ type: 'cargo:sold', sold, coins: s.coins }];
        if (s.coins >= GOAL) {
          s.over = 'won';
          events.push({ type: 'harbor:over', result: 'won' });
        }
        return events;
      },
    },
    weather: {
      description: 'Set the weather for the next leg: calm doubles sale prices, fog limits cargo to two, storm doubles fuel use.',
      schema: {
        type: 'object',
        properties: { kind: { type: 'string', enum: WEATHER }, line: { type: 'string', maxLength: 120 } },
        required: ['kind'],
        additionalProperties: false,
      },
      sources: ['model', 'system'],
      validate: (s) => (s.over ? 'game over' : null),
      apply(s, a) {
        s.weather = a.kind;
        return [{ type: 'weather:changed', kind: a.kind, line: typeof a.line === 'string' ? a.line : '' }];
      },
    },
  },
  steps: {
    forecast: {
      version: 1,
      channel: 'context',
      context: 'harbormaster',
      tool: 'weather',
      purpose: 'forecast',
      vars: (s) => ({ coins: s.coins, cargo: s.cargo, fuel: s.fuel, weather: s.weather }),
      // Rule fallback when the model gives no valid call: rotate by coins, no randomness.
      fallback: (s) => ({ name: 'weather', args: { kind: WEATHER[s.coins % WEATHER.length] } }),
    },
  },
  derive(s) {
    return { tiles: SIZE * SIZE, remaining: Math.max(0, GOAL - s.coins) };
  },
  project(s) {
    return { coins: s.coins, cargo: s.cargo, fuel: s.fuel, weather: s.weather, goal: GOAL };
  },
};

/** Grid helpers the renderers share, so both draw the same board. */
export function crateCells(state) {
  return state.crates.map((k) => k.split(',').map(Number));
}
