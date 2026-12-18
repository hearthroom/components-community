// Named feel presets and floating-text styles for official/game-juice.
// Every feel preset pairs visual feedback with its matching official/sfx-synth preset
// and official/particle-fx preset so sight and sound fire on the exact same frame.

export const JUICE_CSS_VARS = Object.freeze([
  '--hr-juice-font',
  '--hr-juice-stroke',
  '--hr-juice-damage',
  '--hr-juice-crit',
  '--hr-juice-heal',
  '--hr-juice-coin',
  '--hr-juice-combo',
  '--hr-juice-info',
]);

export const FLOATING_TEXT_PRESETS = Object.freeze({
  damage: Object.freeze({ color: 'var(--hr-juice-damage, #ff5c6c)', scale: 1.15, durationMs: 720, risePx: 46 }),
  crit: Object.freeze({ color: 'var(--hr-juice-crit, #ffd166)', scale: 1.48, durationMs: 880, risePx: 62 }),
  heal: Object.freeze({ color: 'var(--hr-juice-heal, #4ade80)', scale: 1.15, durationMs: 780, risePx: 48 }),
  coin: Object.freeze({ color: 'var(--hr-juice-coin, #ffe66d)', scale: 1.42, durationMs: 780, risePx: 60 }),
  combo: Object.freeze({ color: 'var(--hr-juice-combo, #7dd3fc)', scale: 1.52, durationMs: 900, risePx: 68 }),
  info: Object.freeze({ color: 'var(--hr-juice-info, var(--chat-text, #ffffff))', scale: 1.0, durationMs: 700, risePx: 36 }),
});

/**
 * Named feel presets. `sfx` names align with official/sfx-synth SfxPresetName.
 * `particle` names align with official/particle-fx ParticlePreset.
 */
export const JUICE_PRESETS = Object.freeze({
  hit: Object.freeze({
    trauma: 0.42, hitstopMs: 55, flashColor: '#ffffff', flashMs: 90,
    textPreset: 'damage', particle: 'spark', sfx: 'hit', sfxOpts: Object.freeze({ vary: 0.1 }),
  }),
  crit: Object.freeze({
    trauma: 0.72, hitstopMs: 95, flashColor: '#fff5b8', flashMs: 130,
    textPreset: 'crit', particle: 'hitRing', sfx: 'crit', sfxOpts: Object.freeze({ vary: 0.08 }),
  }),
  hurt: Object.freeze({
    trauma: 0.62, hitstopMs: 75, flashColor: '#ff3b4e', flashMs: 140,
    textPreset: 'damage', particle: 'hitRing', sfx: 'hurt', sfxOpts: Object.freeze({ vary: 0.08 }),
  }),
  pickup: Object.freeze({
    trauma: 0.24, hitstopMs: 22, flashColor: '#ffe66d', flashMs: 85, flashOpacity: 0.28,
    punchScale: 1.28, punchMs: 180,
    textPreset: 'coin', particle: 'coinShower', sfx: 'pickup', sfxOpts: Object.freeze({ vary: 0.12 }),
  }),
  comboUp: Object.freeze({
    trauma: 0.36, hitstopMs: 36, flashColor: '#7dd3fc', flashMs: 125, flashOpacity: 0.34,
    punchScale: 1.55, punchMs: 260,
    textPreset: 'combo', particle: 'comboBurst', sfx: 'levelUp', sfxOpts: Object.freeze({ pitch: 1.15, vary: 0.05 }),
  }),
  powerup: Object.freeze({
    trauma: 0.34, hitstopMs: 40, flashColor: '#9be7ff', flashMs: 120,
    textPreset: 'combo', particle: 'spark', sfx: 'powerup', sfxOpts: Object.freeze({ vary: 0.08 }),
  }),
  explode: Object.freeze({
    trauma: 0.85, hitstopMs: 85, flashColor: '#ff9233', flashMs: 160,
    textPreset: 'crit', particle: 'explosion', sfx: 'explosion', sfxOpts: Object.freeze({ vary: 0.1 }),
  }),
  heal: Object.freeze({
    trauma: 0, hitstopMs: 0, flashColor: '#4ade80', flashMs: 120,
    textPreset: 'heal', particle: 'heal', sfx: 'heal', sfxOpts: Object.freeze({ vary: 0.08 }),
  }),
  slash: Object.freeze({
    trauma: 0.36, hitstopMs: 45, flashColor: '#ffffff', flashMs: 80,
    textPreset: 'damage', particle: 'slash', sfx: 'slash', sfxOpts: Object.freeze({ vary: 0.12 }),
  }),
  stamp: Object.freeze({
    trauma: 0.32, hitstopMs: 35, flashColor: '#ffffff', flashMs: 85,
    textPreset: 'info', particle: 'dust', sfx: 'stamp', sfxOpts: Object.freeze({ vary: 0.06 }),
  }),
  levelUp: Object.freeze({
    trauma: 0.28, hitstopMs: 30, flashColor: '#ffe066', flashMs: 140,
    textPreset: 'combo', particle: 'confetti', sfx: 'levelUp', sfxOpts: Object.freeze({ vary: 0.04 }),
  }),
  victory: Object.freeze({
    trauma: 0.22, hitstopMs: 0, flashColor: '#ffe066', flashMs: 160,
    textPreset: 'combo', particle: 'confetti', sfx: 'victory', sfxOpts: Object.freeze({}),
  }),
  gameover: Object.freeze({
    trauma: 0.55, hitstopMs: 110, flashColor: '#ef4444', flashMs: 200,
    textPreset: 'damage', particle: 'smoke', sfx: 'gameover', sfxOpts: Object.freeze({}),
  }),
  click: Object.freeze({
    trauma: 0, hitstopMs: 0, punchScale: 1.12, punchMs: 140,
    textPreset: 'info', particle: null, sfx: 'click', sfxOpts: Object.freeze({ vary: 0.08 }),
  }),
  reject: Object.freeze({
    trauma: 0.26, hitstopMs: 0, flashColor: '#f87171', flashMs: 100,
    textPreset: 'info', particle: 'dust', sfx: 'cancel', sfxOpts: Object.freeze({ vary: 0.06 }),
  }),
});

export const JUICE_PRESET_NAMES = Object.freeze(Object.keys(JUICE_PRESETS));
