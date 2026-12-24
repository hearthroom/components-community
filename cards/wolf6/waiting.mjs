// When a wait counts as long, and from when a seat has been waited for.
export const SLOW_S = 45;
// From when on a check that is still running offers a way to leave it for later.
export const LONG_CHECK_S = 30;

/** A seat's wait counts from the moment it was asked: until then the start moves along with the clock. */
export const sinceSent = (watch, key, clock, asking) => (key !== watch.key || !asking ? { key, since: clock } : watch);
