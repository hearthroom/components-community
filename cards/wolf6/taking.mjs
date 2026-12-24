// Following the turn component from the outside: whether it is finding out how an earlier step ended.

/**
 * A check is the run that follows 'needs_reconcile', whether the player pressed for it or the
 * component began it by itself, or the run that follows the player's press on a kept failure. The
 * component reports how it ended before it asks the seats that come after, so those are not part of it.
 */
export function createTaking() {
  let was = '', on = false, checked = false, asked = false;
  const failed = (status) => !['ready', 'running'].includes(status);
  return {
    get on() { return on; },
    /** The check came back and the step had not gone through. */
    get checked() { return checked; },
    see(status) {
      if (status === 'running') { if (was !== 'running') { on = was === 'needs_reconcile' || asked; asked = false; checked = false; } }
      else { if (on) checked = failed(status); else if (status === 'ready') checked = false; on = false; }
      was = status;
    },
    /** The player pressed for a check. */
    press() { asked = true; },
    /** The press is done; it may have needed no call. */
    pressed(status) { if (asked) checked = failed(status); asked = false; },
  };
}

/** The core reads the match back too while it checks a call left on its way. A stop pressed during
 * that check still holds once the call has ended, and no other seat is asked; another chat's match,
 * or a save opened with nothing on its way, starts without it. */
export const stopHolds = ({ paused, flying, moving }) => Boolean(paused && flying && !moving);

/** Whether the player had stopped the match that is opened: the later of two records counts. label is
 * the save's name as read, which goes wherever the save goes; note ({ on, when }) is this device's own.
 * The note is the newer one when the page closed before the stopped call was written, or when the
 * player went on and reloaded while the answer was coming. */
export function stopNow({ note, label, savedAt = 0 }) {
  if (note && !(label && savedAt > note.when)) return Boolean(note.on);
  return Boolean(label?.stopped);
}
