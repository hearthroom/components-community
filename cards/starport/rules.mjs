// Starport drill: the rules core for the virtual-input demo card.
// Everything here is integer math on a fixed 30 Hz tick, so the same seed and the same
// step log give the same state in Node, in the browser and on replay.
// One unit is one CSS pixel at scale 1. The field takes the player's screen size when a
// run is set up (the arena command) and keeps it for the whole run.
export const TICK_HZ = 30;
export const ARENA = { minW: 320, maxW: 1600, minH: 360, maxH: 1000, w: 390, h: 640 };
export const RULES = {
  seconds: 45,
  shipRadius: 20,
  coreRadius: 17,
  ringRadius: 35,
  buoyRadius: 19,
  maxSpeed: 11, // units per tick at full stick
  accel: 25, // percent of the gap to target velocity closed each tick
  dashSpeed: 26,
  dashTicks: 10, // about 0.33 s
  dashCooldown: 45, // 1.5 s
  bumpTicks: 12, // 0.4 s
  bumpSpeed: 14,
  corePoints: 10,
  pulsePoints: 30,
  normalCores: 3,
  buoysStart: 2,
  buoysMax: 4,
  buoySpeed: 3,
  spawnClear: 140, // new pickups keep this far from the ship
  margin: 36,
  firstCoreAhead: 120,
  trailEvery: 6, // one trail point every 0.2 s
  readyTrail: 30, // trail points kept while waiting in ready
  maxStepTicks: 8,
};
const RUN_TICKS = RULES.seconds * TICK_HZ;
const SCHEMES = ['touch', 'kbm'];

const isqrt = (n) => {
  if (n <= 0) return 0;
  let x = Math.floor(Math.sqrt(n));
  while (x * x > n) x--;
  while ((x + 1) * (x + 1) <= n) x++;
  return x;
};
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Scale (dx, dy) to length len, in integers. A zero vector points up.
function aim(dx, dy, len) {
  const d = isqrt(dx * dx + dy * dy);
  if (!d) return { x: 0, y: -len };
  return { x: Math.trunc((dx * len) / d), y: Math.trunc((dy * len) / d) };
}

/** Clamp a virtual-input axis and dash button into one step row: [ax, ay, dash]. */
export function quantize(axis, dash) {
  const q = (v) => {
    const n = Math.round(clamp(Number(v) || 0, -1, 1) * 100);
    return Math.abs(n) < 2 ? 0 : n;
  };
  return [q(axis?.x), q(axis?.y), dash ? 1 : 0];
}

const multiplier = (combo) => 1 + Math.min(4, Math.floor(combo / 2));

function readyState(best = 0, arena = { w: ARENA.w, h: ARENA.h }) {
  const x = Math.floor(arena.w / 2), y = Math.floor(arena.h / 2) + Math.floor(RULES.firstCoreAhead / 2);
  return {
    phase: 'ready',
    arena: { w: arena.w, h: arena.h },
    left: RUN_TICKS,
    tick: 0,
    ship: { x, y, vx: 0, vy: 0, dash: 0, cool: 0, inv: 0 },
    cores: [{ x, y: y - RULES.firstCoreAhead }],
    pulse: null,
    buoys: [],
    score: 0,
    combo: 0,
    maxCombo: 0,
    eaten: 0,
    dashes: 0,
    bumps: 0,
    best,
    schemes: [],
    trail: [[x, y]],
  };
}

function spot(s, rng, r) {
  const { margin } = RULES;
  for (let i = 0; i < 12; i++) {
    const p = { x: margin + rng.int(s.arena.w - 2 * margin), y: margin + rng.int(s.arena.h - 2 * margin) };
    if (dist2(p, s.ship) < RULES.spawnClear ** 2) continue;
    const others = [...s.cores, ...(s.pulse ? [s.pulse] : []), ...s.buoys];
    if (others.some((o) => dist2(o, p) < (r + 120) ** 2)) continue;
    return p;
  }
  // Fall back to the corner farthest from the ship.
  return { x: s.ship.x < s.arena.w / 2 ? s.arena.w - margin : margin, y: s.ship.y < s.arena.h / 2 ? s.arena.h - margin : margin };
}
function buoy(s, rng) {
  const p = spot(s, rng, RULES.buoyRadius);
  const v = aim(rng.int(201) - 100, rng.int(201) - 100, RULES.buoySpeed);
  return { x: p.x, y: p.y, vx: v.x, vy: v.y };
}

function startRun(s, rng) {
  s.phase = 'playing';
  s.left = RUN_TICKS;
  while (s.cores.length < RULES.normalCores) s.cores.push(spot(s, rng, RULES.coreRadius));
  s.pulse = spot(s, rng, RULES.ringRadius);
  while (s.buoys.length < RULES.buoysStart) s.buoys.push(buoy(s, rng));
}

function tick(s, [ax, ay, dash], rng, events) {
  const ship = s.ship;
  s.tick++;
  if (ship.cool) ship.cool--;
  if (ship.inv) ship.inv--;
  if (dash && !ship.cool) {
    const v = ax || ay ? aim(ax, ay, RULES.dashSpeed) : ship.vx || ship.vy ? aim(ship.vx, ship.vy, RULES.dashSpeed) : aim(0, -1, RULES.dashSpeed);
    ship.vx = v.x;
    ship.vy = v.y;
    ship.dash = RULES.dashTicks;
    ship.cool = RULES.dashCooldown;
    s.dashes++;
    events.push({ type: 'dash' });
  }
  if (ship.dash) ship.dash--;
  else {
    const tx = Math.trunc((ax * RULES.maxSpeed) / 100), ty = Math.trunc((ay * RULES.maxSpeed) / 100);
    ship.vx += Math.trunc(((tx - ship.vx) * RULES.accel) / 100) || Math.sign(tx - ship.vx);
    ship.vy += Math.trunc(((ty - ship.vy) * RULES.accel) / 100) || Math.sign(ty - ship.vy);
  }
  const r = RULES.shipRadius;
  ship.x = clamp(ship.x + ship.vx, r, s.arena.w - r);
  ship.y = clamp(ship.y + ship.vy, r, s.arena.h - r);

  for (const b of s.buoys) {
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < RULES.buoyRadius || b.x > s.arena.w - RULES.buoyRadius) b.vx = -b.vx;
    if (b.y < RULES.buoyRadius || b.y > s.arena.h - RULES.buoyRadius) b.vy = -b.vy;
    b.x = clamp(b.x, RULES.buoyRadius, s.arena.w - RULES.buoyRadius);
    b.y = clamp(b.y, RULES.buoyRadius, s.arena.h - RULES.buoyRadius);
    if (!ship.dash && !ship.inv && dist2(b, ship) < (RULES.buoyRadius + r) ** 2) {
      const away = aim(ship.x - b.x, ship.y - b.y, RULES.bumpSpeed);
      ship.vx = away.x;
      ship.vy = away.y;
      ship.inv = RULES.bumpTicks;
      s.combo = 0;
      s.bumps++;
      events.push({ type: 'bump' });
    }
  }

  const take = (points) => {
    s.combo++;
    s.maxCombo = Math.max(s.maxCombo, s.combo);
    s.eaten++;
    const gain = points * multiplier(s.combo - 1);
    s.score += gain;
    return gain;
  };
  for (let i = 0; i < s.cores.length; i++) {
    const c = s.cores[i];
    if (dist2(c, ship) >= (RULES.coreRadius + r) ** 2) continue;
    const gain = take(RULES.corePoints);
    events.push({ type: 'core', x: c.x, y: c.y, gain });
    if (s.phase === 'ready') {
      s.cores.splice(i, 1);
      startRun(s, rng);
      events.push({ type: 'start' });
      break;
    }
    s.cores[i] = spot(s, rng, RULES.coreRadius);
  }
  if (s.pulse) {
    const p = s.pulse, d2 = dist2(p, ship);
    if (ship.dash && d2 < (RULES.coreRadius + r) ** 2) {
      const gain = take(RULES.pulsePoints);
      events.push({ type: 'pulse', x: p.x, y: p.y, gain });
      s.pulse = spot(s, rng, RULES.ringRadius);
    } else if (!ship.dash && d2 < (RULES.ringRadius + r) ** 2) {
      // The ring keeps a plain approach out: put the ship back on its edge, moving away.
      const edge = aim(ship.x - p.x, ship.y - p.y, RULES.ringRadius + r);
      ship.x = clamp(p.x + edge.x, r, s.arena.w - r);
      ship.y = clamp(p.y + edge.y, r, s.arena.h - r);
      const out = aim(edge.x, edge.y, 6);
      ship.vx = out.x;
      ship.vy = out.y;
      if (!ship.inv) events.push({ type: 'ring' });
    }
  }

  if (s.phase === 'playing') {
    s.left--;
    const elapsed = RUN_TICKS - s.left;
    const due = RULES.buoysStart + Math.floor(elapsed / (15 * TICK_HZ));
    if (s.buoys.length < Math.min(RULES.buoysMax, due)) s.buoys.push(buoy(s, rng));
    if (s.tick % RULES.trailEvery === 0) s.trail.push([ship.x, ship.y]);
    if (s.left <= 0) {
      s.left = 0;
      s.phase = 'result';
      s.best = Math.max(s.best, s.score);
      s.trail.push([ship.x, ship.y]);
      events.push({ type: 'end' });
    }
  } else if (s.tick % RULES.trailEvery === 0) {
    // Before the clock starts only the approach to the first core is kept.
    s.trail.push([ship.x, ship.y]);
    if (s.trail.length > RULES.readyTrail) s.trail.shift();
  }
}

const axis = { type: 'integer', minimum: -100, maximum: 100 };
export const starport = {
  id: 'starport-drill',
  saveVersion: 1,
  initial: () => readyState(),
  commands: {
    step: {
      description: 'Advance the field by one to eight 30 Hz ticks of player input',
      sources: ['player'],
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['inputs'],
        properties: {
          inputs: {
            type: 'array',
            minItems: 1,
            maxItems: RULES.maxStepTicks,
            items: { type: 'array', minItems: 3, maxItems: 3, items: [axis, axis, { enum: [0, 1] }], additionalItems: false },
          },
        },
      },
      validate: (s) => (s.phase === 'ready' || s.phase === 'playing' ? null : 'The run is over'),
      apply(s, { inputs }, { rng }) {
        const events = [];
        for (const input of inputs) {
          if (s.phase === 'result') break;
          tick(s, input, rng, events);
        }
        return events.length ? events : [{ type: 'tick' }];
      },
    },
    scheme: {
      description: 'Record a control scheme the player used this run',
      sources: ['player'],
      schema: { type: 'object', additionalProperties: false, required: ['scheme'], properties: { scheme: { enum: SCHEMES } } },
      apply(s, { scheme }) {
        if (!s.schemes.includes(scheme)) s.schemes.push(scheme);
        return [{ type: 'scheme' }];
      },
    },
    arena: {
      description: 'Fit the field to the player\'s screen before the run starts',
      sources: ['player'],
      schema: {
        type: 'object', additionalProperties: false, required: ['w', 'h'],
        properties: { w: { type: 'integer', minimum: ARENA.minW, maximum: ARENA.maxW }, h: { type: 'integer', minimum: ARENA.minH, maximum: ARENA.maxH } },
      },
      validate: (s) => (s.phase === 'ready' && s.tick === 0 ? null : 'The field is set for this run'),
      apply(s, arena) {
        Object.assign(s, readyState(s.best, arena), { schemes: s.schemes });
        return [{ type: 'arena' }];
      },
    },
    again: {
      description: 'Start another run from the safe opening',
      sources: ['player'],
      schema: { type: 'object', additionalProperties: false },
      validate: (s) => (s.phase === 'result' ? null : 'Finish the run first'),
      apply(s) {
        Object.assign(s, readyState(s.best, s.arena));
        return [{ type: 'again' }];
      },
    },
  },
};
