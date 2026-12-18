// Group outlines from shared region edges. Geometry is indexed once; each
// update(groupOf) decides which of the same edges are external. Edges shared
// by two regions of one group are dropped, so a group draws as one outline.
import { ringsOf, pointInRing } from './geometry.mjs';

// adjacency: { regionId: [neighbourId, ...] } for regions that touch on land.
// Path: a Path2D-like constructor (moveTo, lineTo, closePath).
export function createBoundaries({ adjacency = {}, Path = globalThis.Path2D, tolerance = 0.08 } = {}) {
  const indexed = new Map(), shared = new Map();
  const parts = [];
  let ownership, cached, clipKey;
  const pointKey = ([x, y]) => x + ',' + y;
  const edgesOf = (points, part) => points.flatMap((from, i) => {
    const to = points[(i + 1) % points.length];
    const a = pointKey(from), b = pointKey(to);
    if (a === b) return [];
    const edge = { from, to, part, other: null, length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
    const key = a < b ? a + '|' + b : b + '|' + a;
    const prior = shared.get(key);
    if (prior && !prior.other) {
      prior.other = edge;
      edge.other = prior;
    } else if (!prior) shared.set(key, edge);
    return [edge];
  });

  function add(region) {
    const rings = ringsOf(region);
    const groups = rings.filter((ring) => ring.sign > 0).map((ring) => {
      const part = { index: parts.length, id: region.id, box: ring.box, area: Math.abs(ring.area), rings: [] };
      parts.push(part);
      part.rings.push(edgesOf(ring.points, part));
      return { ring, part };
    });
    for (const hole of rings.filter((ring) => ring.sign < 0)) {
      const [x, y] = hole.points[0];
      const group = groups.find(({ ring }) => x >= ring.box.x && x <= ring.box.right &&
        y >= ring.box.y && y <= ring.box.bottom && pointInRing(ring.points, x, y));
      if (!group) continue;
      group.part.area -= Math.abs(hole.area);
      group.part.rings.push(edgesOf(hole.points, group.part));
    }
    indexed.set(region.id, groups.map(({ part }) => part));
  }

  // Pair near-identical edges between known land neighbours whose vertices
  // were rounded differently. Draw coordinates stay put. Yields every 64 steps
  // so a browser caller can spread the work over frames.
  function* sealSteps() {
    const limit = tolerance * tolerance;
    const nearby = new Map(), nearest = new Map(), unmatched = [];
    let scanned = 0;
    const cell = ([x, y]) => [Math.floor(x / tolerance), Math.floor(y / tolerance)];
    const addEnd = (edge, point) => {
      const key = cell(point).join(',');
      if (!nearby.has(key)) nearby.set(key, []);
      nearby.get(key).push(edge);
    };
    for (const edge of shared.values()) {
      if (!edge.other && adjacency[edge.part.id]?.length) {
        unmatched.push(edge);
        addEnd(edge, edge.from);
        addEnd(edge, edge.to);
      }
      if (++scanned % 64 === 0) yield;
    }
    const delta = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
    for (const edge of unmatched) {
      const ids = adjacency[edge.part.id], [column, row] = cell(edge.from);
      let choice, best = Infinity;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const other of nearby.get((column + i) + ',' + (row + j)) || []) {
          if (!ids.includes(other.part.id)) continue;
          const same = Math.max(delta(edge.from, other.from), delta(edge.to, other.to));
          const reverse = Math.max(delta(edge.from, other.to), delta(edge.to, other.from));
          const distance = Math.min(same, reverse);
          if (distance <= limit && distance < best) { choice = other; best = distance; }
        }
      }
      if (choice) nearest.set(edge, choice);
      if (++scanned % 64 === 0) yield;
    }
    for (const [edge, other] of nearest) {
      if (nearest.get(other) === edge) {
        edge.other = other;
        other.other = edge;
      }
      if (++scanned % 64 === 0) yield;
    }
    shared.clear();
  }

  function seal() {
    const steps = sealSteps();
    while (!steps.next().done) { /* finish synchronously */ }
  }

  // groupOf(regionId) -> group id. clip: [left, top, right, bottom] crop edges to skip.
  // Returns { outline(regionId) -> [{ path, safeWidth, edgeCount }] }.
  function update(groupOf, clip) {
    const next = new Map([...indexed.keys()].map((id) => [id, groupOf(id)]));
    const nextClip = clip?.join(',');
    if (ownership && clipKey === nextClip && [...next].every(([id, group]) => ownership.get(id) === group)) return cached;
    ownership = next;
    clipKey = nextClip;
    const parents = parts.map((part) => part.index);
    const root = (index) => {
      while (parents[index] !== index) {
        parents[index] = parents[parents[index]];
        index = parents[index];
      }
      return index;
    };
    const internal = (edge) => edge.other && next.get(edge.part.id) === next.get(edge.other.part.id);
    for (const part of parts) for (const ring of part.rings) for (const edge of ring) {
      if (internal(edge)) parents[root(edge.other.part.index)] = root(part.index);
    }
    const components = new Map();
    const cropEdge = ({ from, to }) => !!clip && clip.some((limit, i) => {
      const axis = i % 2;
      return Math.abs(from[axis] - to[axis]) < 1e-6 && Math.abs(from[axis] - limit) < 0.15;
    });
    for (const part of parts) {
      const index = root(part.index), { x, y, right, bottom } = part.box;
      const group = components.get(index) || { x, y, right, bottom, area: 0, length: 0 };
      group.x = Math.min(group.x, x); group.y = Math.min(group.y, y);
      group.right = Math.max(group.right, right); group.bottom = Math.max(group.bottom, bottom);
      group.area += part.area;
      for (const ring of part.rings) for (const edge of ring) if (!internal(edge)) group.length += edge.length;
      components.set(index, group);
    }
    const paths = new Map();
    const outline = (id) => {
      if (paths.has(id)) return paths.get(id);
      const result = (indexed.get(id) || []).flatMap((part) => {
        const group = components.get(root(part.index));
        // Inner band width that stays inside thin components.
        const safeWidth = Math.min(0.24 * Math.min(group.right - group.x, group.bottom - group.y),
          0.8 * group.area / Math.max(group.length, 1e-9));
        const path = new Path();
        let edgeCount = 0;
        for (const ring of part.rings) {
          const skips = ring.map((edge) => internal(edge) || cropEdge(edge));
          const cut = skips.indexOf(true);
          let previous = null;
          for (let i = 0; i < ring.length; i++) {
            const index = (cut + 1 + i) % ring.length, edge = ring[index];
            if (skips[index]) { previous = null; continue; }
            if (!previous) path.moveTo(...edge.from);
            path.lineTo(...edge.to);
            previous = edge;
            edgeCount++;
          }
          if (cut < 0 && ring.length) path.closePath();
        }
        return edgeCount && safeWidth > 0 ? [{ path, safeWidth, edgeCount }] : [];
      });
      paths.set(id, result);
      return result;
    };
    cached = { outline };
    return cached;
  }

  return { add, seal, sealSteps, update };
}
