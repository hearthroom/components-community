// Minimal playable Phaser template: the harbor game on a 6×6 grid.
// Tap a neighbouring tile to sail there; tap the dock to sell. Everything drawn
// here is read from game.state; taps only call ctx.dispatch.
import { SIZE, DOCK, crateCells } from '../../../template-harbor/src/harbor.mjs';

const DIRS = [['n', 0, -1], ['s', 0, 1], ['e', 1, 0], ['w', -1, 0]];
const WEATHER_TINT = { calm: 0x1d4e6b, fog: 0x4a5560, storm: 0x2b2440 };

// labels(state) returns the status line in the player's language; the card supplies it.
const defaultLabels = (s) => `${s.coins}/10 · ${s.cargo} · ${s.fuel} · ${s.weather}${s.over ? ' · ' + s.over : ''}`;

// Fits a size×size board under the card's HUD: `top` is how much of the stage the HUD
// covers (it wraps to two rows on a phone), and the board is centred in what is left.
export function boardLayout({ width, height, top = 64, bottom = 16 }, size) {
  const cell = Math.max(8, Math.floor(Math.min(width, height - top - bottom) / size));
  const free = Math.max(0, height - top - bottom - cell * size);
  return { cell, origin: { x: Math.floor((width - cell * size) / 2), y: top + Math.floor(free / 2) } };
}

// insets() returns { top, bottom } in stage pixels; the card measures its HUD and supplies it.
export function harborScene({ boatKey = 'boat', crateKey = 'crate', sfxKey = 'sfx-pick', labels = defaultLabels, autoStart = true, insets = () => ({}) } = {}) {
  let layer = null;
  let hud = null;
  let cell = 48;
  let origin = { x: 0, y: 0 };

  function layout(ctx) {
    const { width, height } = ctx.scene.scale;
    ({ cell, origin } = boardLayout({ width, height, ...insets() }, SIZE));
  }

  function draw(ctx) {
    const s = ctx.game.state;
    const sc = ctx.scene;
    if (layer) layer.destroy(true);
    layer = sc.add.container(0, 0);
    layout(ctx);
    const g = sc.add.graphics();
    layer.add(g);
    g.fillStyle(WEATHER_TINT[s.weather] || WEATHER_TINT.calm, 1);
    g.fillRect(origin.x, origin.y, cell * SIZE, cell * SIZE);
    g.lineStyle(1, 0xffffff, 0.15);
    for (let i = 0; i <= SIZE; i++) {
      g.lineBetween(origin.x + i * cell, origin.y, origin.x + i * cell, origin.y + SIZE * cell);
      g.lineBetween(origin.x, origin.y + i * cell, origin.x + SIZE * cell, origin.y + i * cell);
    }
    g.fillStyle(0xc89b5a, 1);
    g.fillRect(origin.x + DOCK.x * cell + 2, origin.y + DOCK.y * cell + 2, cell - 4, cell - 4);
    const at = (x, y) => ({ x: origin.x + x * cell + cell / 2, y: origin.y + y * cell + cell / 2 });
    for (const [x, y] of crateCells(s)) {
      const p = at(x, y);
      if (sc.textures.exists(crateKey)) layer.add(sc.add.image(p.x, p.y, crateKey).setDisplaySize(cell * 0.6, cell * 0.6));
      else layer.add(sc.add.rectangle(p.x, p.y, cell * 0.5, cell * 0.5, 0xe0b040));
    }
    const b = at(s.boat.x, s.boat.y);
    if (sc.textures.exists(boatKey)) layer.add(sc.add.image(b.x, b.y, boatKey).setDisplaySize(cell * 0.8, cell * 0.8));
    else layer.add(sc.add.triangle(b.x, b.y, 0, cell * 0.35, cell * 0.35, -cell * 0.35, cell * 0.7, cell * 0.35, 0xf2f2f2));
    if (hud) hud.destroy();
    hud = sc.add.text(12, 12, labels(s), { color: '#ffffff', fontSize: '16px' });
  }

  function tileAt(ctx, px, py) {
    const x = Math.floor((px - origin.x) / cell);
    const y = Math.floor((py - origin.y) / cell);
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? { x, y } : null;
  }

  return {
    preload(ctx) {
      const assets = ctx.game.assets.manifest().assets || {};
      for (const key of [boatKey, crateKey]) if (assets[key]) ctx.load(key);
    },
    create(ctx) {
      // The sound loads after the scene is up: a device that cannot fetch or decode
      // audio then plays silently instead of never opening the harbor.
      if ((ctx.game.assets.manifest().assets || {})[sfxKey] && !ctx.scene.cache.audio.exists(sfxKey)) {
        ctx.load(sfxKey);
        ctx.scene.load.start();
      }
      if (autoStart && !ctx.game.state.started) ctx.game.dispatch('start', {}, { source: 'system' });
      draw(ctx);
      ctx.scene.input.on('pointerdown', (p) => {
        const s = ctx.game.state;
        const t = tileAt(ctx, p.x, p.y);
        if (!t) return;
        if (t.x === s.boat.x && t.y === s.boat.y && t.x === DOCK.x && t.y === DOCK.y) { ctx.dispatch('dock', {}); return; }
        const d = DIRS.find(([, dx, dy]) => s.boat.x + dx === t.x && s.boat.y + dy === t.y);
        if (d) ctx.dispatch('move', { dir: d[0] });
      });
      ctx.scene.scale.on('resize', () => draw(ctx));
    },
    onEvents(ctx, events) {
      for (const e of events) if (e.type === 'crate:picked' && ctx.scene.cache.audio.exists(sfxKey)) ctx.scene.sound.play(sfxKey);
      draw(ctx);
    },
    rebuild(ctx) { draw(ctx); },
  };
}
