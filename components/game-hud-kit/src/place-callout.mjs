// Zero-dependency, DOM-free placement for a single callout box and its tail.
// Screen coordinates: x grows right, y grows down. The author measures the box
// and passes the face/control keep-out rects and boxes already placed.
// An anchor is a point or a rect. With a rect the box sits outside the chosen edge and the
// tail starts on that edge, so the same face rect can be the anchor and a keep-out.

const SIDES = Object.freeze(['top', 'bottom', 'left', 'right']);
const TAIL_GAP = 8;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function checkSize(rect, name) {
  if (!rect || typeof rect !== 'object') throw new TypeError(`placeCallout needs ${name}`);
  for (const key of ['width', 'height']) {
    if (!Number.isFinite(rect[key])) throw new TypeError(`placeCallout needs ${name}.${key}`);
  }
  if (rect.width <= 0 || rect.height <= 0) throw new TypeError(`placeCallout needs positive ${name} size`);
}

function checkRect(rect, name) {
  if (!rect || typeof rect !== 'object') throw new TypeError(`placeCallout needs ${name}`);
  for (const key of ['x', 'y', 'width', 'height']) {
    if (!Number.isFinite(rect[key])) throw new TypeError(`placeCallout needs ${name}.${key}`);
  }
  if (rect.width < 0 || rect.height < 0) throw new TypeError(`placeCallout needs positive ${name} size`);
}

function checkRects(list, name) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new TypeError(`placeCallout needs ${name} to be an array`);
  for (const rect of list) checkRect(rect, name);
  return list;
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y;
}

function hitsAny(box, rects) {
  for (const rect of rects) if (overlaps(box, rect)) return true;
  return false;
}

// True when the open segment p-q enters the open interior of rect.
function segmentHitsRect(p, q, rect) {
  const x0 = rect.x;
  const x1 = rect.x + rect.width;
  const y0 = rect.y;
  const y1 = rect.y + rect.height;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let lo = 0;
  let hi = 1;
  const clipAxis = (origin, delta, min, max) => {
    if (delta === 0) return origin > min && origin < max;
    let a = (min - origin) / delta;
    let b = (max - origin) / delta;
    if (a > b) [a, b] = [b, a];
    if (a > lo) lo = a;
    if (b < hi) hi = b;
    return lo < hi;
  };
  return clipAxis(p.x, dx, x0, x1) && clipAxis(p.y, dy, y0, y1)
    && Math.max(lo, 0) < Math.min(hi, 1);
}

function tailHitsAny(anchor, tail, rects) {
  for (const rect of rects) if (segmentHitsRect(anchor, tail, rect)) return true;
  return false;
}

// The part of the anchor on screen, as a rect (a point has no size), or null when none of it is.
function visiblePart(anchor, bounds) {
  const { x, y, width = 0, height = 0 } = anchor;
  const x0 = Math.max(x, bounds.x);
  const y0 = Math.max(y, bounds.y);
  const x1 = Math.min(x + width, bounds.x + bounds.width);
  const y1 = Math.min(y + height, bounds.y + bounds.height);
  // A rect that only touches the screen edge shows nothing.
  if (x1 < x0 || y1 < y0 || (width > 0 && x1 === x0) || (height > 0 && y1 === y0)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// Where the tail leaves the anchor on this side: the middle of that edge, or the point itself.
function edgePoint(side, rect) {
  return {
    x: side === 'left' ? rect.x : side === 'right' ? rect.x + rect.width : rect.x + rect.width / 2,
    y: side === 'top' ? rect.y : side === 'bottom' ? rect.y + rect.height : rect.y + rect.height / 2,
  };
}

function candidateBox(side, from, width, height, bounds) {
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  let x;
  let y;
  if (side === 'top') {
    x = clamp(from.x - width / 2, bounds.x, right - width);
    y = from.y - TAIL_GAP - height;
  } else if (side === 'bottom') {
    x = clamp(from.x - width / 2, bounds.x, right - width);
    y = from.y + TAIL_GAP;
  } else if (side === 'left') {
    x = from.x - TAIL_GAP - width;
    y = clamp(from.y - height / 2, bounds.y, bottom - height);
  } else {
    x = from.x + TAIL_GAP;
    y = clamp(from.y - height / 2, bounds.y, bottom - height);
  }
  if (x < bounds.x || y < bounds.y || x + width > right || y + height > bottom) return null;
  return { x, y, width, height };
}

function tailPoint(side, box, anchor) {
  if (side === 'top' || side === 'bottom') {
    return {
      x: clamp(anchor.x, box.x, box.x + box.width),
      y: side === 'top' ? box.y + box.height : box.y,
    };
  }
  return {
    x: side === 'left' ? box.x + box.width : box.x,
    y: clamp(anchor.y, box.y, box.y + box.height),
  };
}

function noSolution(bounds) {
  return {
    ok: false,
    side: null,
    box: null,
    from: null,
    tail: null,
    bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
  };
}

/**
 * Place one callout box beside an anchor without covering faces, controls or boxes already placed.
 * Tries candidate sides in order, clamps the box along the screen edge, then rejects any
 * side whose box or tail hits a keep-out or placed rect. A rect anchor counts only for the
 * part inside `bounds`. Draw the tail from `from` to `tail`; both are null when the anchor
 * is missing or off screen.
 *
 * @param {{
 *   bounds: { x: number, y: number, width: number, height: number },
 *   anchor: { x: number, y: number } | { x: number, y: number, width: number, height: number } | null,
 *   size: { width: number, height: number },
 *   avoid?: Array<{ x: number, y: number, width: number, height: number }>,
 *   placed?: Array<{ x: number, y: number, width: number, height: number }>,
 *   order?: Array<'top' | 'bottom' | 'left' | 'right'>
 * }} input
 * @returns {{ ok: true, side: 'top' | 'bottom' | 'left' | 'right',
 *   box: { x: number, y: number, width: number, height: number },
 *   from: { x: number, y: number } | null, tail: { x: number, y: number } | null } |
 *   { ok: false, side: null, box: null, from: null, tail: null,
 *     bounds: { x: number, y: number, width: number, height: number } }}
 */
export function placeCallout(input) {
  if (!input || typeof input !== 'object') throw new TypeError('placeCallout needs bounds');
  const { bounds, anchor = null, size, avoid, placed, order = SIDES } = input;
  checkRect(bounds, 'bounds');
  if (bounds.width <= 0 || bounds.height <= 0) throw new TypeError('placeCallout needs positive bounds size');
  checkSize(size, 'size');
  if (anchor != null) {
    if (typeof anchor !== 'object' || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
      throw new TypeError('placeCallout needs anchor.x and anchor.y');
    }
    if ('width' in anchor || 'height' in anchor) checkRect(anchor, 'anchor');
  }
  const blocked = checkRects(avoid, 'avoid');
  const occupied = checkRects(placed, 'placed');
  if (!Array.isArray(order) || order.some((side) => !SIDES.includes(side))) {
    throw new TypeError('placeCallout needs order sides from top, bottom, left, right');
  }

  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  if (size.width > bounds.width || size.height > bounds.height) return noSolution(bounds);

  const shown = anchor != null ? visiblePart(anchor, bounds) : null;
  const target = shown ?? (anchor != null
    ? {
      x: clamp(anchor.x + (anchor.width ?? 0) / 2, bounds.x, right),
      y: clamp(anchor.y + (anchor.height ?? 0) / 2, bounds.y, bottom),
      width: 0,
      height: 0,
    }
    : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, width: 0, height: 0 });

  for (const side of order) {
    const start = edgePoint(side, target);
    const box = candidateBox(side, start, size.width, size.height, bounds);
    if (!box) continue;
    if (hitsAny(box, blocked) || hitsAny(box, occupied)) continue;
    if (!shown) return { ok: true, side, box, from: null, tail: null };
    const tail = tailPoint(side, box, start);
    if (tailHitsAny(start, tail, blocked) || tailHitsAny(start, tail, occupied)) continue;
    return { ok: true, side, box, from: start, tail };
  }
  return noSolution(bounds);
}
