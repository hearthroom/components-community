// Planar helpers shared by hit testing, label layout and boundaries.
// Region paths use absolute M/L commands with "x,y" pairs; each ring ends with Z.

const parsed = new WeakMap();

export const intersects = (a, b) => a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
export const contains = (box, x, y) => x >= box.x && x <= box.right && y >= box.y && y <= box.bottom;
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export const bounds = (points) => points.reduce((b, [x, y]) => ({
  x: Math.min(b.x, x), y: Math.min(b.y, y), right: Math.max(b.right, x), bottom: Math.max(b.bottom, y),
}), { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity });

export function signedArea(points) {
  if (!points.length) return 0;
  const [x0, y0] = points[0];
  let area = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const [x, y] = points[i], [u, v] = points[i + 1];
    area += (x - x0) * (v - y0) - (u - x0) * (y - y0);
  }
  return area / 2;
}

// Sutherland-Hodgman clip of a ring against an axis-aligned box.
export function clip(points, box) {
  for (const [axis, k, sign] of [[0, box.x, 1], [0, box.right, -1], [1, box.y, 1], [1, box.bottom, -1]]) {
    const previous = points;
    points = [];
    if (!previous.length) break;
    let from = previous[previous.length - 1];
    for (const to of previous) {
      const inside = (to[axis] - k) * sign >= 0, wasInside = (from[axis] - k) * sign >= 0;
      if (inside !== wasInside) {
        const t = (k - from[axis]) / (to[axis] - from[axis]), other = 1 - axis;
        const crossing = [0, 0];
        crossing[axis] = k;
        crossing[other] = from[other] + (to[other] - from[other]) * t;
        points.push(crossing);
      }
      if (inside) points.push(to);
      from = to;
    }
  }
  return points;
}

export function parseRings(path) {
  return String(path).split('Z').filter(Boolean).map((part) => {
    const points = [...part.matchAll(/[ML](-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map(([, x, y]) => [+x, +y]);
    return { points, box: bounds(points), area: signedArea(points) };
  }).filter((ring) => ring.area !== 0);
}

// Rings of a region, signed +1 when wound like the largest ring and -1 for holes.
export function ringsOf(region) {
  let rings = parsed.get(region);
  if (!rings) {
    const raw = parseRings(region.path);
    const biggest = raw.reduce((best, ring) => !best || Math.abs(ring.area) > Math.abs(best.area) ? ring : best, null);
    rings = raw.map((ring) => ({ ...ring, sign: Math.sign(ring.area) === Math.sign(biggest.area) ? 1 : -1 }));
    parsed.set(region, rings);
  }
  return rings;
}

export function pointInRing(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [x1, y1] = points[i], [x2, y2] = points[j];
    if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

export function regionContains(region, x, y) {
  let count = 0;
  for (const ring of ringsOf(region)) {
    if (contains(ring.box, x, y) && pointInRing(ring.points, x, y)) count += ring.sign;
  }
  return count > 0;
}

// Segment {x,y,right,bottom} against a box, with a margin for a 3px halo stroke.
export function crossesBox(line, box, margin = 1.5) {
  const left = box.x - margin, top = box.y - margin, right = box.right + margin, bottom = box.bottom + margin;
  if (Math.max(line.x, line.right) < left || Math.min(line.x, line.right) > right ||
      Math.max(line.y, line.bottom) < top || Math.min(line.y, line.bottom) > bottom) return false;
  let lo = 0, hi = 1;
  const dx = line.right - line.x, dy = line.bottom - line.y;
  for (const [p, q] of [[-dx, line.x - left], [dx, right - line.x], [-dy, line.y - top], [dy, bottom - line.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) lo = Math.max(lo, t); else hi = Math.min(hi, t);
    if (lo > hi) return false;
  }
  return true;
}
