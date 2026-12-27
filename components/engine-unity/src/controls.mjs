
// One input surface per mount. The card maps physical keys and CSS coordinates
// to action bits. Keep short presses until the next Unity Update.
export function attachControls(canvas, controls, signal, setMuted) {
  const doc = canvas.ownerDocument;
  const view = doc.defaultView;
  const owners = new Map();
  let held = 0, pressed = 0, paused = false, muted = false, unlocked = false;
  let context, master;
  const listen = (target, type, fn, passive = false) =>
    target.addEventListener(type, fn, { capture: true, signal, passive });
  function update(id, bit) {
    if (bit) owners.set(id, bit & 255);
    else owners.delete(id);
    let next = 0;
    for (const mask of owners.values()) next |= mask;
    pressed |= next & ~held;
    held = next;
  }
  function reset() {
    owners.clear();
    held = pressed = 0;
  }
  // Embedded views can report only a mouse even on a small touch screen.
  const wideMouse = view.matchMedia?.('(min-width: 960px) and (orientation: landscape) and (hover: hover) and (pointer: fine)');
  function layout() {
    reset();
    canvas.hearthroomCompact = view.navigator?.maxTouchPoints === 0 && !!wideMouse?.matches;
  }
  layout();
  if (wideMouse) listen(wideMouse, 'change', layout);
  function syncSound() {
    const silent = !unlocked || muted || paused || doc.hidden;
    if (master) master.gain.value = silent ? 0 : 1;
    setMuted(silent);
  }
  function unlock(event) {
    if (!event.isTrusted) return;
    if (!unlocked) {
      unlocked = true;
      if (view.AudioContext) {
        try {
          context = new view.AudioContext();
          master = context.createGain();
          master.connect(context.destination);
        } catch { /* continue silently on browsers without a usable output */ }
      }
      syncSound();
    }
    if (context?.state === 'suspended') context.resume().catch(() => {});
  }
  canvas.hearthroomTone = (hz, ms) => {
    if (!master || !master.gain.value || context.state !== 'running' || !(hz > 0 && ms > 0)) return;
    const source = context.createOscillator(), volume = context.createGain();
    const now = context.currentTime, end = now + Math.min(ms, 2000) / 1000;
    source.frequency.value = Math.min(16000, hz);
    volume.gain.setValueAtTime(.08, now);
    volume.gain.exponentialRampToValueAtTime(.0001, end);
    source.connect(volume).connect(master);
    source.start(now);
    source.stop(end);
  };
  const blocked = () => canvas.hearthroomEditing || paused || doc.hidden || doc.querySelector?.('dialog[open], [aria-modal="true"]:not([hidden])');
  canvas.hearthroomInput = (consume = 1) => {
    if (blocked()) reset();
    const bits = held | (pressed << 8);
    if (consume) pressed = 0;
    return bits;
  };
  listen(view, 'keydown', event => {
    if (blocked() || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || doc.activeElement !== canvas) return;
    const bit = controls.keys?.[event.code];
    if (!Number.isInteger(bit)) return;
    event.preventDefault();
    if (!event.repeat) {
      unlock(event);
      update(event.code, bit);
    }
  });
  listen(view, 'keyup', event => update(event.code, 0));
  function point(event) {
    const r = canvas.getBoundingClientRect();
    const x = event.clientX - r.left, y = event.clientY - r.top;
    const inside = x >= 0 && x < r.width && y >= 0 && y < r.height;
    // Retain ownership while sliding across a neutral zone.
    const bit = inside ? controls.hitTest?.(x, y, r.width, r.height, event.type, canvas.hearthroomCompact) : 0;
    update(event.pointerId, bit || 0);
    if (!bit) owners.set(event.pointerId, 0);
  }
  listen(canvas, 'pointerdown', event => {
    if (event.button !== 0 || blocked()) return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(event.pointerId);
    unlock(event);
    point(event);
  });
  listen(canvas, 'pointermove', event => {
    if (owners.has(event.pointerId) && !blocked()) point(event);
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    listen(canvas, type, event => update(event.pointerId, 0));
  }
  listen(view, 'blur', reset);
  listen(canvas, 'blur', reset);
  listen(doc, 'visibilitychange', reset);
  listen(doc, 'pointerdown', e => { if (e.target !== canvas) reset(); });
  if (!doc.hidden && (doc.activeElement === doc.body || !doc.activeElement)) canvas.focus({preventScroll:true});
  signal.addEventListener('abort', () => {
    reset();
    if (master) master.disconnect();
    context?.close().catch(() => {});
    delete canvas.hearthroomTone;
    delete canvas.hearthroomInput;
    delete canvas.hearthroomCompact;
  }, { once:true });
  return {
    pause(flag) { paused = flag; if (flag) reset(); syncSound(); },
    mute(flag) { muted = flag; syncSound(); },
    reset,
  };
}
