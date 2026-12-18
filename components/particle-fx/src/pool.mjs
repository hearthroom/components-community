// Zero-allocation Struct-of-Arrays (SoA) particle pool and Canvas 2D textureless renderer.
// Uses its own presentation-only PRNG and never touches game-core ctx.rng or state.

import { SHAPE_TO_INDEX } from './presets.mjs';

const DEG2RAD = Math.PI / 180;
const TAU = Math.PI * 2;

export function createVisualRng(seed = 0x51f15e1d) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createParticlePool(maxParticles) {
  const cap = maxParticles;
  const x = new Float32Array(cap);
  const y = new Float32Array(cap);
  const vx = new Float32Array(cap);
  const vy = new Float32Array(cap);
  const gravity = new Float32Array(cap);
  const drag = new Float32Array(cap);
  const age = new Float32Array(cap);
  const maxLife = new Float32Array(cap);
  const size = new Float32Array(cap);
  const endSize = new Float32Array(cap);
  const angle = new Float32Array(cap);
  const spin = new Float32Array(cap);
  const sway = new Float32Array(cap);
  const phase = new Float32Array(cap);
  const shape = new Uint8Array(cap);
  const color = new Array(cap);
  const glyph = new Array(cap);

  let count = 0;

  function spawn(p) {
    let idx;
    if (count < cap) {
      idx = count++;
    } else {
      // Pool full: recycle the slot closest to expiration to preserve newest bursts.
      idx = 0;
      let bestProgress = -1;
      for (let i = 0; i < cap; i++) {
        const prog = age[i] / maxLife[i];
        if (prog > bestProgress) { bestProgress = prog; idx = i; }
      }
    }
    x[idx] = p.x;
    y[idx] = p.y;
    vx[idx] = p.vx;
    vy[idx] = p.vy;
    gravity[idx] = p.gravity;
    drag[idx] = p.drag;
    age[idx] = 0;
    maxLife[idx] = Math.max(40, p.lifeMs);
    size[idx] = p.size;
    endSize[idx] = p.endSize;
    angle[idx] = p.angle;
    spin[idx] = p.spin;
    sway[idx] = p.sway;
    phase[idx] = p.phase;
    shape[idx] = SHAPE_TO_INDEX[p.shape] ?? 0;
    color[idx] = p.color;
    glyph[idx] = p.glyph || '';
  }

  function swapRemove(i) {
    const last = --count;
    if (i === last) return;
    x[i] = x[last];
    y[i] = y[last];
    vx[i] = vx[last];
    vy[i] = vy[last];
    gravity[i] = gravity[last];
    drag[i] = drag[last];
    age[i] = age[last];
    maxLife[i] = maxLife[last];
    size[i] = size[last];
    endSize[i] = endSize[last];
    angle[i] = angle[last];
    spin[i] = spin[last];
    sway[i] = sway[last];
    phase[i] = phase[last];
    shape[i] = shape[last];
    color[i] = color[last];
    glyph[i] = glyph[last];
  }

  function update(dtMs) {
    if (dtMs <= 0 || count === 0) return;
    const dtSec = dtMs / 1000;
    const dragPow = dtMs / 16.6667;
    let i = 0;
    while (i < count) {
      const nextAge = age[i] + dtMs;
      if (nextAge >= maxLife[i]) {
        swapRemove(i);
        continue;
      }
      age[i] = nextAge;
      const d = drag[i] === 1 ? 1 : Math.pow(drag[i], dragPow);
      vx[i] *= d;
      vy[i] = vy[i] * d + gravity[i] * dtSec;
      const sw = sway[i] ? Math.sin(nextAge * 0.006 + phase[i]) * sway[i] * dtSec : 0;
      x[i] += vx[i] * dtSec + sw;
      y[i] += vy[i] * dtSec;
      angle[i] += spin[i] * dtSec;
      i++;
    }
  }

  function drawStar(ctx, r) {
    ctx.beginPath();
    const inner = r * 0.44;
    for (let k = 0; k < 10; k++) {
      const rad = (k & 1) ? inner : r;
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function render(ctx, width, height) {
    ctx.clearRect(0, 0, width, height);
    if (count === 0) return;

    ctx.lineCap = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < count; i++) {
      const t = age[i] / maxLife[i];
      // Visible immediately on frame 0 (including during hitstop when dt === 0), strictly in [0, 1].
      const alpha = t < 0.15 ? 1 : Math.max(0, Math.min(1, 1 - (t - 0.15) / 0.85));
      if (alpha <= 0.01) continue;

      const s = size[i] + (endSize[i] - size[i]) * t;
      if (s <= 0.2) continue;

      const px = x[i];
      const py = y[i];
      const sh = shape[i];
      const col = color[i];

      ctx.globalAlpha = alpha;

      if (sh === 0) { // circle
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, s, 0, TAU);
        ctx.fill();
      } else if (sh === 1) { // square
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle[i]);
        ctx.fillStyle = col;
        ctx.fillRect(-s, -s * 0.65, s * 2, s * 1.3);
        ctx.restore();
      } else if (sh === 2) { // star
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle[i]);
        ctx.fillStyle = col;
        drawStar(ctx, s);
        ctx.restore();
      } else if (sh === 3) { // line (aligned to velocity direction)
        const dir = Math.atan2(vy[i], vx[i]);
        const half = s * 1.4;
        const dx = Math.cos(dir) * half;
        const dy = Math.sin(dir) * half;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, s * 0.34);
        ctx.beginPath();
        ctx.moveTo(px - dx, py - dy);
        ctx.lineTo(px + dx, py + dy);
        ctx.stroke();
      } else if (sh === 4) { // ring
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.2, (1 - t) * 4.2);
        ctx.beginPath();
        ctx.arc(px, py, s, 0, TAU);
        ctx.stroke();
      } else if (sh === 5) { // glyph
        ctx.save();
        ctx.translate(px, py);
        if (angle[i]) ctx.rotate(angle[i] * 0.25);
        ctx.fillStyle = col;
        ctx.font = `700 ${Math.round(s)}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(glyph[i] || '★', 0, 0);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function clear() { count = 0; }

  return {
    spawn,
    update,
    render,
    clear,
    get count() { return count; },
  };
}

export { DEG2RAD, TAU };
