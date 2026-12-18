// The §3.4 replay fixture: one seed and one command log, applied in Node and through
// both engine adapters in a browser. Every run must end with the same state hash.
// Rejected commands are part of the log on purpose: they must not change state anywhere.
export const SEED = 'replay-harbor-1';

export const LOG = [
  ['start', {}, 'system'],
  ['move', { dir: 'n' }, 'player'],          // rejected: off the map
  ['weather', { kind: 'storm', line: 'Gale warning.' }, 'model'],
  ['move', { dir: 's' }, 'player'],
  ['move', { dir: 's' }, 'player'],
  ['move', { dir: 's' }, 'player'],          // first crate
  ['weather', { kind: 'fog' }, 'system'],
  ['move', { dir: 's' }, 'player'],          // second crate
  ['move', { dir: 'e' }, 'player'],
  ['move', { dir: 's' }, 'player'],          // fog: hold is full, crate stays
  ['move', { dir: 'n' }, 'player'],
  ['move', { dir: 'n' }, 'player'],
  ['move', { dir: 'n' }, 'player'],
  ['move', { dir: 'n' }, 'player'],
  ['move', { dir: 'n' }, 'player'],
  ['move', { dir: 'w' }, 'player'],
  ['weather', { kind: 'calm' }, 'model'],
  ['dock', {}, 'player'],                    // sells at double price, respawns crates from the RNG
  ['dock', {}, 'player'],                    // rejected: no cargo
  ['weather', { kind: 'calm' }, 'player'],   // rejected: players cannot set the weather
];

// Runs the log against a game whose dispatch is given per source; returns the outcomes.
export function drive(dispatch) {
  return LOG.map(([name, args, source]) => {
    const r = dispatch(name, args, source);
    return r.ok ? 'ok' : 'rejected';
  });
}
