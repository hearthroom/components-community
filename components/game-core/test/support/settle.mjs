import { setImmediate as tick } from 'node:timers/promises';

// Beside a mocked clock the digest of a state is still really computed, on another thread, and takes as long as the
// machine is busy. A fixed number of ticks may be over before it is: the clock then runs ahead of the save.
let digesting = 0;
const { subtle } = globalThis.crypto, digest = subtle.digest;
subtle.digest = async function (...args) {
  digesting += 1;
  try { return await digest.apply(subtle, args); } finally { digesting -= 1; }
};

/** Until no digest is being computed and nothing asked for another one for a few ticks. */
export async function settle() {
  for (let quiet = 0; quiet < 6; quiet = digesting ? 0 : quiet + 1) await tick();
}
