// Call at the transition that enables input for the new turn, before any later
// resize or animation frame can hide a stale canvas.
export function capturePlayableCanvas(canvas, viewport, { turn, pixelRatio, fixedBuffer }) {
  const display = canvas.getBoundingClientRect();
  const target = viewport.getBoundingClientRect();
  return {
    turn,
    pixelRatio,
    fixedBuffer,
    attached: canvas.isConnected && viewport.contains(canvas),
    display: { width: display.width, height: display.height },
    buffer: { width: canvas.width, height: canvas.height },
    viewport: { width: target.width, height: target.height },
  };
}

export function verifyPlayableCanvas(evidence) {
  const { before, first } = evidence ?? {};
  for (const sample of [before, first]) {
    const turn = sample?.turn;
    if (sample?.attached !== true || !(Number.isSafeInteger(turn) || (typeof turn === 'string' && turn.length > 0))) {
      throw new Error('Expected an attached canvas with a turn identifier');
    }
    const { display, buffer, viewport, pixelRatio, fixedBuffer } = sample;
    if (fixedBuffer === undefined && (!Number.isFinite(pixelRatio) || pixelRatio <= 0)) {
      throw new Error('Expected a positive renderer pixel ratio');
    }
    if (fixedBuffer !== undefined && (pixelRatio !== undefined ||
        !['width', 'height'].every(axis => Number.isSafeInteger(fixedBuffer?.[axis]) && fixedBuffer[axis] > 0))) {
      throw new Error('Expected a fixed buffer width and height without a pixel ratio');
    }
    for (const axis of ['width', 'height']) {
      if (![display?.[axis], buffer?.[axis], viewport?.[axis]].every(size => Number.isFinite(size) && size > 0) ||
          !Number.isInteger(buffer[axis])) {
        throw new Error(`Expected positive canvas ${axis} on turn ${turn}`);
      }
      if (Math.abs(display[axis] - viewport[axis]) > 1) {
        throw new Error(`Canvas CSS ${axis} mismatches the viewport on turn ${turn}`);
      }
      const expected = fixedBuffer === undefined ? display[axis] * pixelRatio : fixedBuffer[axis];
      const tolerance = fixedBuffer === undefined ? 1 : 0;
      if (Math.abs(buffer[axis] - expected) > tolerance) {
        throw new Error(`Canvas buffer ${axis} mismatches the configured size on turn ${turn}`);
      }
    }
  }
  if (String(before.turn) === String(first.turn)) throw new Error('Expected a new turn');
  if (Math.abs(before.viewport.width - first.viewport.width) <= 1 &&
      Math.abs(before.viewport.height - first.viewport.height) <= 1) {
    throw new Error('Resize the viewport between turns so stale dimensions can be detected');
  }
}
