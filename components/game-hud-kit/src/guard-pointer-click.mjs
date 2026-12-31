// Zero-dependency guard against synthetic touch/pointer ghost clicks.
// Two modes:
// - Target-switch mode (guardPointerClick(root) or guardPointerClick(root, signal)):
//   Ordinary click-only buttons work normally for touch and mouse. Only blocks a
//   synthesized click (detail > 0) whose target switched away from the pressed control
//   (e.g. pressing A mounted a new overlay button B over the same point).
// - Pointerup-surface mode (guardPointerClick(root, surface, signal?)):
//   Explicitly suppresses the trailing click (detail > 0) after any primary-button
//   pointerup inside `surface`, for controls that already committed on pointerup.
// In both modes, keyboard, screen-reader and programmatic activations (detail === 0)
// always pass through untouched.

const CONTROL_SELECTOR = 'button, a[href], input, select, textarea, summary, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"]';

function isTarget(value) {
  return !!value && typeof value.addEventListener === 'function' && typeof value.removeEventListener === 'function';
}

function isAbortSignal(value) {
  return !!value && typeof value === 'object' && typeof value.aborted === 'boolean' && typeof value.addEventListener === 'function' && !('nodeType' in value) && !('dispatchEvent' in value && 'document' in value);
}

function controlOf(node) {
  if (!node) return null;
  if (typeof node.closest === 'function') {
    const hit = node.closest(CONTROL_SELECTOR);
    if (hit) return { node: hit, isControl: true };
  }
  return { node, isControl: false };
}

function isSameTarget(pressed, clicked) {
  if (!pressed || !clicked) return false;
  if (pressed.node.isConnected === false) return false;
  if (pressed.node === clicked.node) return true;
  if (!pressed.isControl && typeof clicked.node.contains === 'function' && clicked.node.contains(pressed.node)) {
    return true;
  }
  return false;
}

/**
 * Guard against ghost clicks (detail > 0) when a pointer press mounts a new control
 * over the same coordinates, while preserving keyboard and assistive clicks (detail === 0).
 *
 * @param {EventTarget} root Ancestor that listens for pointerdown/pointercancel/click in capture phase.
 * @param {EventTarget | AbortSignal | null} [surface] Optional surface whose buttons commit on pointerup, or an AbortSignal when using 1-arg target-switch mode.
 * @param {AbortSignal} [signal] Optional abort signal to detach listeners automatically.
 * @returns {() => void} Idempotent cleanup function that detaches all listeners.
 */
export function guardPointerClick(root, surface = undefined, signal = undefined) {
  if (!isTarget(root)) throw new TypeError('guardPointerClick needs a root target');

  let targetSurface = null;
  let abortSignal = signal;
  if (surface != null) {
    if (typeof AbortSignal === 'function' && surface instanceof AbortSignal) {
      abortSignal = surface;
    } else if (isAbortSignal(surface) && signal === undefined) {
      abortSignal = surface;
    } else if (isTarget(surface)) {
      targetSurface = surface;
    } else {
      throw new TypeError('guardPointerClick needs a surface target');
    }
  }

  if (abortSignal?.aborted) return () => {};

  const options = abortSignal ? { capture: true, signal: abortSignal } : { capture: true };
  let released = false;
  let pressed = null;
  let disposed = false;

  function reset() {
    released = false;
    pressed = null;
  }

  function onPointerDown(e) {
    released = false;
    if (targetSurface) {
      pressed = null;
      return;
    }
    pressed = e && e.isPrimary && e.button === 0 ? controlOf(e.target) : null;
  }

  function onPointerUp(e) {
    released = Boolean(e && e.isPrimary && e.button === 0);
  }

  function onClick(e) {
    if (!e || e.detail === 0) {
      reset();
      return;
    }
    if (!released) {
      reset();
      return;
    }
    if (targetSurface) {
      reset();
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const clicked = controlOf(e.target);
    const same = isSameTarget(pressed, clicked);
    reset();
    if (!same) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  const pointerUpHost = targetSurface || root;
  root.addEventListener('pointerdown', onPointerDown, options);
  root.addEventListener('pointercancel', reset, options);
  pointerUpHost.addEventListener('pointerup', onPointerUp, options);
  root.addEventListener('click', onClick, options);

  return function dispose() {
    if (disposed) return;
    disposed = true;
    reset();
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('pointercancel', reset, true);
    pointerUpHost.removeEventListener('pointerup', onPointerUp, true);
    root.removeEventListener('click', onClick, true);
  };
}
