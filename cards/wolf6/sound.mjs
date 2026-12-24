/** Tiny synthesized sounds, so the card needs no audio files. */
export function blips() {
  let ctx = null;
  const tone = (freq, ms, type = 'sine', gain = 0.06, delay = 0) => {
    try {
      ctx ||= new AudioContext();
      if (ctx.state === 'suspended') void ctx.resume();
      const o = ctx.createOscillator(), g = ctx.createGain();
      const at = ctx.currentTime + delay / 1000;
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(gain, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + ms / 1000);
    } catch { /* no audio on this device */ }
  };
  const SOUND = {
    'card:flip': () => { tone(520, 70, 'triangle'); tone(780, 90, 'triangle', 0.05, 70); },
    'night:start': () => { tone(330, 260, 'sine', 0.05); tone(220, 420, 'sine', 0.05, 200); },
    'dawn:safe': () => { tone(523, 140, 'triangle'); tone(659, 140, 'triangle', 0.06, 130); tone(784, 220, 'triangle', 0.06, 260); },
    'dawn:death': () => { tone(392, 220, 'sine', 0.06); tone(311, 380, 'sine', 0.06, 200); },
    'vote:placed': () => tone(740, 40, 'sine', 0.03),
    'vote:reveal': () => { for (let i = 0; i < 3; i++) tone(200 + i * 60, 60, 'square', 0.03, i * 90); },
    explode: () => { tone(90, 320, 'sawtooth', 0.09); tone(60, 520, 'square', 0.05, 60); },
    shot: () => { tone(120, 90, 'square', 0.1); tone(70, 260, 'sawtooth', 0.05, 40); },
    claw: () => { tone(160, 160, 'sawtooth', 0.07); tone(110, 260, 'sawtooth', 0.05, 120); },
    'match:end': () => { tone(523, 160, 'triangle'); tone(659, 160, 'triangle', 0.06, 150); tone(1046, 360, 'triangle', 0.06, 300); },
  };
  return {
    play(name) { SOUND[name]?.(); },
    close() { try { ctx?.close(); } catch { /* already closed */ } },
  };
}
