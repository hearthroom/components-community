// Textureless burst and ambient presets for official/particle-fx.
// Each burst preset maps to an official/sfx-synth preset name for same-frame audio-visual cues.

export const PARTICLE_SHAPES = Object.freeze(['circle', 'square', 'star', 'line', 'ring', 'glyph']);
export const SHAPE_TO_INDEX = Object.freeze({ circle: 0, square: 1, star: 2, line: 3, ring: 4, glyph: 5 });

export const PARTICLE_SFX_MAP = Object.freeze({
  spark: 'hit',
  explosion: 'explosion',
  confetti: 'victory',
  coinShower: 'coin',
  comboBurst: 'levelUp',
  smoke: 'explosion',
  hitRing: 'hit',
  dust: 'step',
  heal: 'heal',
  slash: 'slash',
  hearts: 'powerup',
  snow: null,
  embers: null,
  trail: null,
});

// Each preset defines one or more emitter layers so bursts look rich without external sprites.
export const PARTICLE_PRESETS = Object.freeze({
  spark: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 16, shape: 'line', colors: ['#fff7cc', '#ffd166', '#ff8c42'],
        speedMin: 170, speedMax: 390, gravity: 240, drag: 0.94,
        sizeMin: 5, sizeMax: 11, endSizeRatio: 0.15, lifeMin: 180, lifeMax: 360, spreadDeg: 360,
      }),
      Object.freeze({
        count: 5, shape: 'star', colors: ['#ffffff', '#ffe066'],
        speedMin: 60, speedMax: 180, gravity: 40, drag: 0.92,
        sizeMin: 4, sizeMax: 7, endSizeRatio: 0.1, lifeMin: 200, lifeMax: 340, spreadDeg: 360,
      }),
    ]),
  }),
  explosion: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 1, shape: 'ring', colors: ['#ffd166'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 12, sizeMax: 16, endSizeRatio: 4.8, lifeMin: 280, lifeMax: 320, spreadDeg: 360,
      }),
      Object.freeze({
        count: 22, shape: 'square', colors: ['#fff3b0', '#ff9f1c', '#ff4d4d', '#e63946'],
        speedMin: 110, speedMax: 340, gravity: 180, drag: 0.93,
        sizeMin: 4, sizeMax: 10, endSizeRatio: 0.1, lifeMin: 260, lifeMax: 560, spreadDeg: 360, spin: 9,
      }),
      Object.freeze({
        count: 10, shape: 'circle', colors: ['#4a5568', '#718096', '#2d3748'],
        speedMin: 35, speedMax: 120, gravity: -55, drag: 0.95,
        sizeMin: 8, sizeMax: 15, endSizeRatio: 1.8, lifeMin: 420, lifeMax: 760, spreadDeg: 360,
      }),
    ]),
  }),
  confetti: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 38, shape: 'square', colors: ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#a855f7', '#ff6d97'],
        speedMin: 120, speedMax: 340, gravity: 290, drag: 0.95,
        sizeMin: 5, sizeMax: 9, endSizeRatio: 0.85, lifeMin: 750, lifeMax: 1450,
        angleDeg: -90, spreadDeg: 135, spin: 12, sway: 55,
      }),
    ]),
  }),
  coinShower: Object.freeze({
    layers: Object.freeze([
      // Core scale-pop flash orb: expands quickly and vanishes like a popped pickup.
      Object.freeze({
        count: 1, shape: 'circle', colors: ['#ffffff', '#fff7cc'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 15, sizeMax: 17, endSizeRatio: 2.3, lifeMin: 120, lifeMax: 150, spreadDeg: 360,
      }),
      // Bright golden expansion ring for unmistakable pickup readability.
      Object.freeze({
        count: 1, shape: 'ring', colors: ['#ffe66d'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 14, sizeMax: 16, endSizeRatio: 4.2, lifeMin: 240, lifeMax: 280, spreadDeg: 360,
      }),
      // Wide-radius golden droplets bursting outward.
      Object.freeze({
        count: 24, shape: 'circle', colors: ['#ffffff', '#fff3b0', '#ffe66d', '#f5c542', '#ffaa00'],
        speedMin: 165, speedMax: 370, gravity: 290, drag: 0.94,
        sizeMin: 4.5, sizeMax: 8.5, endSizeRatio: 0.22, lifeMin: 380, lifeMax: 720,
        angleDeg: -90, spreadDeg: 360,
      }),
      // Crisp spinning star glints with generous spread.
      Object.freeze({
        count: 10, shape: 'star', colors: ['#ffffff', '#ffe66d', '#ffd166'],
        speedMin: 115, speedMax: 295, gravity: 90, drag: 0.93,
        sizeMin: 6.5, sizeMax: 11.5, endSizeRatio: 0.14, lifeMin: 320, lifeMax: 580,
        angleDeg: -90, spreadDeg: 360, spin: 11,
      }),
    ]),
  }),
  comboBurst: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 1, shape: 'ring', colors: ['#7dd3fc'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 16, sizeMax: 18, endSizeRatio: 5.2, lifeMin: 300, lifeMax: 340, spreadDeg: 360,
      }),
      Object.freeze({
        count: 1, shape: 'ring', colors: ['#ff6d97'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 10, sizeMax: 12, endSizeRatio: 3.6, lifeMin: 230, lifeMax: 270, spreadDeg: 360,
      }),
      Object.freeze({
        count: 14, shape: 'star', colors: ['#ffffff', '#ffe66d', '#7dd3fc', '#ff6d97'],
        speedMin: 150, speedMax: 340, gravity: 60, drag: 0.92,
        sizeMin: 7, sizeMax: 12.5, endSizeRatio: 0.15, lifeMin: 360, lifeMax: 660,
        spreadDeg: 360, spin: 12,
      }),
      Object.freeze({
        count: 18, shape: 'square', colors: ['#ffe66d', '#ff6d97', '#7dd3fc', '#4ade80'],
        speedMin: 120, speedMax: 310, gravity: 210, drag: 0.94,
        sizeMin: 5, sizeMax: 9, endSizeRatio: 0.6, lifeMin: 460, lifeMax: 840,
        spreadDeg: 360, spin: 14, sway: 45,
      }),
    ]),
  }),
  smoke: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 14, shape: 'circle', colors: ['#94a3b8', '#64748b', '#cbd5e1'],
        speedMin: 20, speedMax: 95, gravity: -65, drag: 0.95,
        sizeMin: 7, sizeMax: 15, endSizeRatio: 2.1, lifeMin: 480, lifeMax: 880, spreadDeg: 360,
      }),
    ]),
  }),
  hitRing: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 1, shape: 'ring', colors: ['#ffffff'],
        speedMin: 0, speedMax: 0, gravity: 0, drag: 1,
        sizeMin: 10, sizeMax: 12, endSizeRatio: 4.2, lifeMin: 220, lifeMax: 260, spreadDeg: 360,
      }),
      Object.freeze({
        count: 12, shape: 'line', colors: ['#ffffff', '#ff6d97', '#ffd166'],
        speedMin: 150, speedMax: 320, gravity: 80, drag: 0.92,
        sizeMin: 5, sizeMax: 10, endSizeRatio: 0.1, lifeMin: 160, lifeMax: 300, spreadDeg: 360,
      }),
    ]),
  }),
  dust: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 10, shape: 'circle', colors: ['#cbd5e1', '#e2e8f0', '#94a3b8'],
        speedMin: 28, speedMax: 95, gravity: -15, drag: 0.92,
        sizeMin: 3, sizeMax: 7, endSizeRatio: 1.6, lifeMin: 260, lifeMax: 520, spreadDeg: 360,
      }),
    ]),
  }),
  heal: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 12, shape: 'circle', colors: ['#86efac', '#4ade80', '#dcfce7'],
        speedMin: 30, speedMax: 95, gravity: -95, drag: 0.97,
        sizeMin: 3, sizeMax: 6, endSizeRatio: 0.2, lifeMin: 450, lifeMax: 820,
        angleDeg: -90, spreadDeg: 110,
      }),
      Object.freeze({
        count: 4, shape: 'glyph', glyph: '+', colors: ['#4ade80', '#bbf7d0'],
        speedMin: 35, speedMax: 75, gravity: -60, drag: 0.98,
        sizeMin: 11, sizeMax: 15, endSizeRatio: 0.7, lifeMin: 480, lifeMax: 780,
        angleDeg: -90, spreadDeg: 80,
      }),
    ]),
  }),
  slash: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 14, shape: 'line', colors: ['#ffffff', '#bae6fd', '#38bdf8'],
        speedMin: 240, speedMax: 460, gravity: 20, drag: 0.9,
        sizeMin: 9, sizeMax: 16, endSizeRatio: 0.1, lifeMin: 140, lifeMax: 260,
        angleDeg: -35, spreadDeg: 34,
      }),
      Object.freeze({
        count: 4, shape: 'star', colors: ['#ffffff', '#7dd3fc'],
        speedMin: 90, speedMax: 210, gravity: 0, drag: 0.9,
        sizeMin: 4, sizeMax: 8, endSizeRatio: 0.1, lifeMin: 160, lifeMax: 280,
        angleDeg: -35, spreadDeg: 60, spin: 10,
      }),
    ]),
  }),
  hearts: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 10, shape: 'glyph', glyph: '♥', colors: ['#ff6d97', '#fb7185', '#fda4af'],
        speedMin: 40, speedMax: 115, gravity: -70, drag: 0.97,
        sizeMin: 11, sizeMax: 17, endSizeRatio: 0.75, lifeMin: 580, lifeMax: 980,
        angleDeg: -90, spreadDeg: 95, sway: 32,
      }),
    ]),
  }),
  snow: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 14, shape: 'circle', colors: ['#ffffff', '#e0f2fe', '#bae6fd'],
        speedMin: 22, speedMax: 65, gravity: 38, drag: 0.99,
        sizeMin: 2.5, sizeMax: 5.5, endSizeRatio: 0.7, lifeMin: 700, lifeMax: 1300,
        angleDeg: 90, spreadDeg: 110, sway: 28,
      }),
    ]),
  }),
  embers: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 14, shape: 'circle', colors: ['#fff3b0', '#ff9f1c', '#f97316', '#ef4444'],
        speedMin: 35, speedMax: 110, gravity: -90, drag: 0.97,
        sizeMin: 2, sizeMax: 4.5, endSizeRatio: 0.15, lifeMin: 520, lifeMax: 1050,
        angleDeg: -90, spreadDeg: 100, sway: 26,
      }),
    ]),
  }),
  // Optional lightweight motion trail preset (silent by default).
  trail: Object.freeze({
    layers: Object.freeze([
      Object.freeze({
        count: 3, shape: 'circle', colors: ['#9be7ff', '#ff6d97', '#ffffff'],
        speedMin: 14, speedMax: 48, gravity: 0, drag: 0.9,
        sizeMin: 2.5, sizeMax: 5.5, endSizeRatio: 0.1, lifeMin: 180, lifeMax: 320,
        angleDeg: 180, spreadDeg: 40,
      }),
    ]),
  }),
});

export const PARTICLE_PRESET_NAMES = Object.freeze(Object.keys(PARTICLE_PRESETS));

export const AMBIENT_PRESETS = Object.freeze({
  snow: Object.freeze({
    rate: 14, edge: 'top', shape: 'circle', colors: ['#ffffff', '#e0f2fe', '#bae6fd'],
    speedMin: 28, speedMax: 72, angleDeg: 95, spreadDeg: 28, gravity: 8, drag: 1,
    sizeMin: 2, sizeMax: 5, endSizeRatio: 0.85, lifeMin: 2600, lifeMax: 4600, sway: 24,
  }),
  embers: Object.freeze({
    rate: 12, edge: 'bottom', shape: 'circle', colors: ['#fff3b0', '#fb923c', '#f97316', '#ef4444'],
    speedMin: 32, speedMax: 85, angleDeg: -90, spreadDeg: 32, gravity: -18, drag: 0.995,
    sizeMin: 1.8, sizeMax: 4, endSizeRatio: 0.15, lifeMin: 1600, lifeMax: 3200, sway: 28,
  }),
  dust: Object.freeze({
    rate: 9, edge: 'random', shape: 'circle', colors: ['#cbd5e1', '#e2e8f0', '#94a3b8'],
    speedMin: 8, speedMax: 24, angleDeg: -25, spreadDeg: 360, gravity: 0, drag: 0.998,
    sizeMin: 1.5, sizeMax: 3.5, endSizeRatio: 0.9, lifeMin: 2200, lifeMax: 4200, sway: 12,
  }),
  bubbles: Object.freeze({
    rate: 10, edge: 'bottom', shape: 'ring', colors: ['#bae6fd', '#e0f2fe', '#7dd3fc'],
    speedMin: 28, speedMax: 70, angleDeg: -90, spreadDeg: 24, gravity: -12, drag: 0.996,
    sizeMin: 3, sizeMax: 8, endSizeRatio: 1.15, lifeMin: 2200, lifeMax: 4000, sway: 22,
  }),
});

export const AMBIENT_PRESET_NAMES = Object.freeze(Object.keys(AMBIENT_PRESETS));
