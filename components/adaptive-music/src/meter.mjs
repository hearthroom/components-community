// Offline loudness meter in the style of ITU-R BS.1770 for 48 kHz Float32
// buffers: K-weighted gated integrated loudness, an LRA estimate, 4x
// oversampled true peak, and a phone-speaker response proxy.

const SR = 48000;

// Biquad filter (RBJ Audio EQ Cookbook).
function biquad(x, type, f0, q, gainDb = 0) {
  const A = 10 ** (gainDb / 40), w = 2 * Math.PI * f0 / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else if (type === 'shelf') {
    const sq = 2 * Math.sqrt(A) * al;
    b0 = A * ((A + 1) + (A - 1) * c + sq); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sq);
    a0 = (A + 1) - (A - 1) * c + sq; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sq;
  }
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}

// K-weighting: high shelf then high pass.
const kw = (x) => biquad(biquad(x, 'shelf', 1681.97, 0.7071, 4), 'hp', 38.14, 0.5003);

/** Integrated loudness I (LUFS, absolute -70 and relative -10 gates) and an LRA estimate. */
export function lufs(L, R) {
  const kl = kw(L), kr = kw(R), B = Math.round(0.4 * SR), H = Math.round(0.1 * SR), blocks = [];
  for (let i = 0; i + B <= kl.length; i += H) { let s = 0; for (let k = i; k < i + B; k++) s += kl[k] ** 2 + kr[k] ** 2; blocks.push(s / B); }
  const abs = blocks.filter((z) => -0.691 + 10 * Math.log10(z) > -70), m1 = abs.reduce((q, z) => q + z, 0) / abs.length, rel = abs.filter((z) => z > m1 * 10 ** (-1));
  const I = -0.691 + 10 * Math.log10(rel.reduce((q, z) => q + z, 0) / rel.length);
  // 10th-95th percentile spread of 3 s short-term loudness approximates LRA.
  const S = Math.round(3 * SR), st = [];
  for (let i = 0; i + S <= kl.length; i += SR) { let s = 0; for (let k = i; k < i + S; k += 4) s += kl[k] ** 2 + kr[k] ** 2; st.push(-0.691 + 10 * Math.log10(s / (S / 4))); }
  st.sort((a, b) => a - b);
  return { I: +I.toFixed(1), LRA: +(st[Math.floor(st.length * 0.95)] - st[Math.floor(st.length * 0.1)]).toFixed(1) };
}

// True peak: 4x oversampling with a 12-tap Hann-windowed sinc per phase; the
// result is the maximum of the samples and three interpolated points between them.
const TP_TAPS = (() => {
  const P = 4, T = 12, h = [];
  for (let p = 1; p < P; p++) {
    const row = [];
    for (let k = -T / 2 + 1; k <= T / 2; k++) { const t = p / P - k; row.push(Math.sin(Math.PI * t) / (Math.PI * t) * (0.5 + 0.5 * Math.cos(Math.PI * t / (T / 2)))); }
    h.push(row);
  }
  return h;
})();

/** True peak in dBTP across all given channels. */
export function truePeakDb(...chs) {
  let pk = 0;
  for (const x of chs) for (let i = 5; i < x.length - 6; i++) {
    const a = Math.abs(x[i]);
    if (a > pk) pk = a;
    // Two neighbours both under half the current peak cannot interpolate above it.
    if (a < pk * 0.5 && Math.abs(x[i + 1]) < pk * 0.5) continue;
    for (const r of TP_TAPS) { let v = 0; for (let j = 0; j < 12; j++) v += r[j] * x[i - 5 + j]; v = Math.abs(v); if (v > pk) pk = v; }
  }
  return +(20 * Math.log10(pk)).toFixed(1);
}

// Phone speaker proxy: steep 400 Hz high pass, presence bump, 8 kHz low pass.
const phone = (x) => biquad(biquad(biquad(biquad(x, 'hp', 400, 0.7), 'hp', 400, 0.7), 'peak', 2500, 1.2, 4), 'lp', 8000, 0.7);
const energy = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s; };

export { biquad, phone, energy };
