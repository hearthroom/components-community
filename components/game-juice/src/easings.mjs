// Easing functions for official/game-juice. Each maps t in [0, 1] -> [0, 1]
// (with intentional overshoot for outBack / outElastic / outBounce).

const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

export const EASINGS = Object.freeze({
  linear(t) {
    return clamp01(t);
  },
  outCubic(t) {
    const x = clamp01(t);
    return 1 - (1 - x) ** 3;
  },
  inOutQuad(t) {
    const x = clamp01(t);
    return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
  },
  outBack(t) {
    const x = clamp01(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * ((x - 1) ** 3) + c1 * ((x - 1) ** 2);
  },
  outElastic(t) {
    const x = clamp01(t);
    if (x === 0 || x === 1) return x;
    const c4 = (2 * Math.PI) / 3;
    return (2 ** (-10 * x)) * Math.sin((x * 10 - 0.75) * c4) + 1;
  },
  outBounce(t) {
    let x = clamp01(t);
    const n1 = 7.5625;
    const d1 = 2.75;
    if (x < 1 / d1) return n1 * x * x;
    if (x < 2 / d1) { x -= 1.5 / d1; return n1 * x * x + 0.75; }
    if (x < 2.5 / d1) { x -= 2.25 / d1; return n1 * x * x + 0.9375; }
    x -= 2.625 / d1;
    return n1 * x * x + 0.984375;
  },
});

export function resolveEase(name) {
  if (typeof name === 'function') return name;
  return EASINGS[name] || EASINGS.outCubic;
}
