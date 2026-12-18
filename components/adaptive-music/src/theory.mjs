// Modes, functional harmony and nearest-voicing voice leading.
// Pitches are MIDI numbers; pitch classes are 0-11 relative to C.

const mod12 = (n) => ((n % 12) + 12) % 12;

const MODES = {
  lydian: [0, 2, 4, 6, 7, 9, 11], ionian: [0, 2, 4, 5, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11], phrygian: [0, 1, 3, 5, 7, 8, 10],
};

function scaleOf(mode) { return MODES[mode] || MODES.ionian; }
function isMinorish(mode) { return scaleOf(mode)[2] === 3; }

// Triad or seventh chord on scale degree d, in semitones above the tonic.
function chordOn(mode, d, seventh) {
  const sc = scaleOf(mode), n = seventh ? 4 : 3, out = [];
  for (let i = 0; i < n; i++) { const k = d + 2 * i; out.push(sc[k % 7] + 12 * Math.floor(k / 7)); }
  return out;
}

// Chord object: absolute pitch-class set plus root.
function mk(tonic, rel, label) {
  return { root: mod12(tonic + rel[0]), pcs: rel.map((x) => mod12(tonic + x)), label: label || '' };
}

/**
 * Chord on degree d of `{tonic, mode}`.
 * opts.leading: in minor-like modes, raise the third of V to the leading tone
 *   (harmonic minor) and, for phrygian, restore the perfect fifth.
 * opts.seventh: add a seventh; on V it is always a minor seventh (dominant).
 * opts.b9: add a flat ninth on V.
 */
function degreeChord(st, d, opts = {}) {
  let rel = chordOn(st.mode, d, opts.seventh);
  if (opts.leading && d === 4 && isMinorish(st.mode)) rel = rel.map((x, i) => (i === 1 ? 11 : i === 2 && mod12(x) === 1 ? x + 1 : x));
  if (opts.seventh && d === 4 && rel.length >= 4) rel[3] = 17;
  const c = mk(st.tonic, rel, 'deg' + d);
  if (opts.b9 && d === 4) c.pcs.push(mod12(st.tonic + 7 + 1));
  return c;
}

// All close-position inversions within [lo, hi] across octaves 3-7.
// Rejects voicings with adjacent chord tones a semitone apart.
function voicings(pcs, lo, hi) {
  const base = pcs.slice(0, 4), out = [];
  for (let inv = 0; inv < base.length; inv++) {
    const rot = base.slice(inv).concat(base.slice(0, inv));
    for (let oct = 3; oct <= 7; oct++) {
      const v = [];
      let prev = -1, ok = true;
      for (const pc of rot) { let m = oct * 12 + pc; while (m <= prev) m += 12; v.push(m); prev = m; }
      if (v.length < 4) v.push(v[0] + 12);
      for (const m of v) if (m < lo || m > hi) ok = false;
      for (let j = 1; j < v.length; j++) if (v[j] - v[j - 1] === 1) ok = false;
      if (ok) out.push(v);
    }
  }
  return out;
}

/**
 * Voicing of `pcs` in [lo, hi] with the smallest total movement from `prev`.
 * Without `prev`, picks the voicing centred in the range. If nothing fits a
 * narrow range, each chord tone takes its lowest position in range.
 */
function nearest(pcs, prev, lo, hi) {
  const cands = voicings(pcs, lo, hi);
  if (!cands.length) return pcs.slice(0, 3).map((pc) => lo + mod12(pc - lo)).sort((a, b) => a - b);
  if (!prev) {
    const mid = (lo + hi) / 2;
    cands.sort((a, b) => Math.abs(a[1] - mid) - Math.abs(b[1] - mid));
    return cands[0];
  }
  let best = null, bd = 1e9;
  for (const v of cands) {
    let d = 0;
    for (let i = 0; i < Math.min(v.length, prev.length); i++) d += Math.abs(v[i] - prev[i]);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}

export { MODES, mod12, scaleOf, degreeChord, nearest };
