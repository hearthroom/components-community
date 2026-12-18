// Label placement for groups of regions (any grouping the caller defines).
// All geometry and text measurements are in CSS pixels.
import { intersects, contains, clamp, bounds, signedArea, clip, ringsOf, pointInRing, crossesBox } from './geometry.mjs';

export const DEFAULT_LABEL_THRESHOLD = Object.freeze({
  pixels: 480, areaPerLabel: 0.55, partWidth: 9, partHeight: 9, onLand: 0.84, maxLeader: 33,
});

export function createLabelLayout(options = {}) {
  const threshold = { ...DEFAULT_LABEL_THRESHOLD, ...options.threshold };
  const clearance = options.leaderClearance ?? 4.2; // two anchor dots plus their outlines

  function leadersOverlap(a, b) {
    if (Math.max(a.x, a.right) + clearance < Math.min(b.x, b.right) ||
        Math.max(b.x, b.right) + clearance < Math.min(a.x, a.right) ||
        Math.max(a.y, a.bottom) + clearance < Math.min(b.y, b.bottom) ||
        Math.max(b.y, b.bottom) + clearance < Math.min(a.y, a.bottom)) return false;
    const side = (line, x, y) => Math.sign((line.right - line.x) * (y - line.y) - (line.bottom - line.y) * (x - line.x));
    if (side(a, b.x, b.y) * side(a, b.right, b.bottom) < 0 && side(b, a.x, a.y) * side(b, a.right, a.bottom) < 0) return true;
    const closeTo = (line, x, y) => {
      const dx = line.right - line.x, dy = line.bottom - line.y;
      const span = dx * dx + dy * dy;
      const t = span > 0 ? clamp(((x - line.x) * dx + (y - line.y) * dy) / span, 0, 1) : 0;
      return (x - line.x - t * dx) ** 2 + (y - line.y - t * dy) ** 2 < clearance ** 2;
    };
    return closeTo(a, b.x, b.y) || closeTo(a, b.right, b.bottom) ||
      closeTo(b, a.x, a.y) || closeTo(b, a.right, a.bottom);
  }

  // Parts of one region are contiguous; a point is on land when any region's
  // signed ring count is positive.
  function hasLand(group, x, y) {
    let region, count = 0;
    for (const part of group.parts) {
      if (part.regionId !== region) {
        if (count > 0) return true;
        region = part.regionId;
        count = 0;
      }
      if (!contains(part.box, x, y) || !pointInRing(part.points, x, y)) continue;
      count += part.sign;
    }
    return count > 0;
  }

  function landArea(group, box) {
    let area = 0;
    for (const part of group.parts) if (intersects(part.box, box)) {
      area += part.sign * Math.abs(signedArea(clip(part.points, box)));
    }
    return Math.max(0, area);
  }

  // regions: [{ id, path, label?: [x, y] }]; groupOf(regionId) -> group id or null;
  // project([x, y]) -> screen point; frame: visible screen box.
  function prepare(regions, groupOf, focusId, project, frame) {
    const groups = new Map();
    for (const region of regions) {
      const id = groupOf(region.id);
      if (!id) continue;
      const projected = ringsOf(region).flatMap((ring) => {
        const [x, y] = project([ring.box.x, ring.box.y]), [right, bottom] = project([ring.box.right, ring.box.bottom]);
        if (!intersects(frame, { x, y, right, bottom })) return [];
        const points = clip(ring.points.map(project), frame), area = Math.abs(signedArea(points));
        return area > 0 ? [{ regionId: region.id, sign: ring.sign, area, box: bounds(points), points,
          original: region.label ? project(region.label) : null }] : [];
      });
      if (!projected.length) continue;
      if (!groups.has(id)) groups.set(id, { id, parts: [], area: 0 });
      const group = groups.get(id);
      group.parts.push(...projected);
      group.area += projected.reduce((area, part) => area + part.sign * part.area, 0);
    }
    return [...groups.values()].filter((group) => group.area > 0).sort((a, b) =>
      Number(b.id === focusId) - Number(a.id === focusId) || b.area - a.area || String(a.id).localeCompare(String(b.id)));
  }

  function centers(group, measure) {
    const candidates = new Map();
    const add = (x, y) => candidates.set(Math.round(x * 2) + ',' + Math.round(y * 2), [x, y]);
    const parts = group.parts.filter((part) => part.sign === 1 && part.area >= 20)
      .sort((a, b) => b.area - a.area).slice(0, 12);
    for (const { box, original } of parts) {
      const h = measure.height, w = measure.width;
      if (original && contains(box, ...original)) {
        add(...original);
        for (const d of [1, 2]) for (const [u, v] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]])
          add(original[0] + u * w * d / 4, original[1] + v * h * d / 2);
      }
      const rowCount = clamp(Math.ceil((box.bottom - box.y) / (h * 0.55)), 3, 10);
      const columnCount = clamp(Math.ceil((box.right - box.x) / (w * 0.28)), 3, 10);
      const grid = [];
      const cx = (box.x + box.right) / 2, cy = (box.y + box.bottom) / 2;
      for (let i = 0; i < rowCount; i++) for (let j = 0; j < columnCount; j++) {
        grid.push([box.x + (box.right - box.x) * (j + 0.5) / columnCount, box.y + (box.bottom - box.y) * (i + 0.5) / rowCount]);
      }
      grid.sort(([x, y], [u, v]) => Math.hypot(x - cx, y - cy) - Math.hypot(u - cx, v - cy));
      for (const p of grid) add(...p);
    }
    return [...candidates.values()];
  }

  function requirement(group, smallest) {
    const areaMinimum = Math.max(threshold.pixels, smallest.width * smallest.height * threshold.areaPerLabel);
    const eligible = group.area >= areaMinimum && group.parts.some((part) => part.sign > 0 &&
      part.box.right - part.box.x >= threshold.partWidth && part.box.bottom - part.box.y >= threshold.partHeight);
    return { eligible, areaMinimum };
  }

  // sizes: font sizes, largest first. measure(size) -> {size,left,right,ascent,descent,width,height}.
  // boxes: obstacles; leaders: existing leader lines; others: all prepared groups.
  // group.preferred: optional list of region-id Sets tried before the whole group.
  function place(group, sizes, { measure, frame, boxes = [], leaders = [], others = [], focus = false, crosses = crossesBox }) {
    const smallest = measure(sizes[sizes.length - 1]);
    const { eligible, areaMinimum } = requirement(group, smallest);
    if (!eligible && !focus) return { reason: 'visible-land-too-small', areaMinimum, smallest };
    const boxAt = (size, x, y) => ({ x: x - size.left, y: y - size.ascent, right: x + size.right, bottom: y + size.descent });
    const blocked = (box) => !contains(frame, box.x, box.y) || !contains(frame, box.right, box.bottom) ||
      boxes.some((other) => intersects(box, other)) || leaders.some((line) => crosses(line, box));
    function leaderTo(anchor, box, shorterThan = Infinity) {
      const [x, y] = anchor;
      const endX = clamp(x, box.x, box.right), endY = clamp(y, box.y, box.bottom);
      const length = Math.hypot(endX - x, endY - y);
      if (length < 4 || length > threshold.maxLeader || length >= shorterThan) return null;
      const line = { x, y, right: endX, bottom: endY };
      if (boxes.some((other) => crosses(line, { x: other.x - 0.6, y: other.y - 0.6, right: other.right + 0.6, bottom: other.bottom + 0.6 })) ||
          leaders.some((other) => leadersOverlap(line, other))) return null;
      return { line, length };
    }
    function callout(size, x, y, box, link) {
      return { kind: 'leader', x, y, box, fontSize: size.size, ...link,
        callout: others.some((other) => other.id !== group.id && hasLand(other, x, y)),
        coverage: landArea(group, box) / (size.width * size.height) };
    }
    function search(land, fontSize, useLeader, candidates) {
      const size = measure(fontSize);
      let fallback;
      const directions = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
      const offsets = !useLeader ? [] : [9, 16, 24, 30].flatMap((gap) =>
        directions.map(([u, v]) => [u * (size.width / 2 + gap), v * (size.height / 2 + gap)]));
      for (const [x, y] of candidates) {
        if (!hasLand(land, x, y)) continue;
        if (!useLeader) {
          const box = boxAt(size, x, y);
          if (blocked(box)) continue;
          const coverage = landArea(land, box) / (size.width * size.height);
          if (coverage >= threshold.onLand) return { kind: 'inside', x, y, box, fontSize, coverage };
          continue;
        }
        for (const [dx, dy] of offsets) {
          const tx = x + dx, ty = y + dy, box = boxAt(size, tx, ty);
          if (blocked(box)) continue;
          const link = leaderTo([x, y], box);
          if (!link) continue;
          // A clear caption over a neighbour can still show its own anchor.
          const found = callout(size, tx, ty, box, link);
          if (!found.callout) return found;
          fallback ||= found;
        }
      }
      return fallback;
    }
    function searchGaps(size) {
      // Snap text edges to nearby obstacles; radial samples can miss a narrow lane.
      const gap = 1;
      const radius = threshold.maxLeader;
      let best = null;
      const parts = group.parts.filter((part) => part.sign === 1 && part.area >= 20)
        .sort((a, b) => b.area - a.area).slice(0, 12);
      for (const { box } of parts) {
        const reach = { x: box.x - radius, y: box.y - radius, right: box.right + radius, bottom: box.bottom + radius };
        const vicinity = { x: reach.x - size.width, y: reach.y - size.height, right: reach.right + size.width, bottom: reach.bottom + size.height };
        const nearby = boxes.filter((obstacle) => intersects(vicinity, obstacle));
        const xs = new Set([(box.x + box.right) / 2]);
        const ys = new Set([(box.y + box.bottom) / 2]);
        for (const obstacle of nearby) {
          xs.add(obstacle.x - gap - size.right);
          xs.add(obstacle.right + gap + size.left);
          ys.add(obstacle.y - gap - size.descent);
          ys.add(obstacle.bottom + gap + size.ascent);
        }
        const anchors = [];
        const columns = clamp(Math.ceil((box.right - box.x) / 3), 3, 24);
        const rows = clamp(Math.ceil((box.bottom - box.y) / 3), 3, 24);
        for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
          const x = box.x + (box.right - box.x) * (j + 0.5) / columns, y = box.y + (box.bottom - box.y) * (i + 0.5) / rows;
          if (hasLand(group, x, y) && !nearby.some((obstacle) => contains(obstacle, x, y))) anchors.push([x, y]);
        }
        for (const x of xs) for (const y of ys) {
          const caption = boxAt(size, x, y);
          if (!intersects(reach, caption) || blocked(caption)) continue;
          if (hasLand(group, x, y)) {
            const coverage = landArea(group, caption) / (size.width * size.height);
            if (coverage >= threshold.onLand) return { kind: 'inside', x, y, box: caption, fontSize: size.size, coverage };
          }
          const outside = others.some((other) => other.id !== group.id && hasLand(other, x, y));
          if (outside && best && !best.callout) continue;
          for (const anchor of anchors) {
            const shorterThan = best?.callout === outside ? best.length : Infinity;
            const link = leaderTo(anchor, caption, shorterThan);
            if (link) best = callout(size, x, y, caption, link);
          }
        }
      }
      return best;
    }
    function tryLand(land, preferred) {
      let candidates = [];
      for (const fontSize of sizes) {
        candidates = centers(land, measure(fontSize));
        const result = search(land, fontSize, false, candidates);
        if (result) return { ...result, preferred, areaMinimum, smallest };
      }
      const result = search(land, sizes[sizes.length - 1], true, candidates);
      return result ? { ...result, preferred, areaMinimum, smallest } : null;
    }
    let lastPreferred;
    for (const ids of group.preferred || []) {
      const parts = group.parts.filter((part) => ids.has(part.regionId));
      if (!parts.length || parts.length === group.parts.length ||
          (lastPreferred && parts.length === lastPreferred.length && parts.every((part, i) => part === lastPreferred[i]))) continue;
      const result = tryLand({ id: group.id, parts }, true);
      if (result) return result;
      lastPreferred = parts;
    }
    const placement = tryLand(group, false);
    if (placement) return placement;
    const rescue = searchGaps(smallest);
    return rescue ? { ...rescue, preferred: false, areaMinimum, smallest } : { reason: 'no-clear-placement', areaMinimum, smallest };
  }

  return { threshold, prepare, requirement, place, hasLand, leadersOverlap };
}

// Text metrics padded by 2px on each side, cached per font and text.
export function createTextMeasure(ctx, font) {
  const cache = new Map();
  return (text, size) => {
    const css = font(size), key = css + '\0' + text;
    let result = cache.get(key);
    if (!result) {
      ctx.font = css;
      const m = ctx.measureText(text);
      const left = m.actualBoundingBoxLeft + 2, right = m.actualBoundingBoxRight + 2;
      const ascent = m.actualBoundingBoxAscent + 2, descent = m.actualBoundingBoxDescent + 2;
      result = { size, left, right, ascent, descent, width: left + right, height: ascent + descent };
      cache.set(key, result);
    }
    return result;
  };
}
