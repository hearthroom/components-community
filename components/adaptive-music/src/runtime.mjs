import { Conductor, hz } from './conductor.mjs';

// Browser runtime: takes an AudioContext the caller created after a user
// gesture, plays the conductor through the wasm synth worklet, or through a
// small Web Audio fallback when the worklet or wasm is unavailable. Both paths
// share one master / music / effects gain graph and a bus compressor.

export const PROCESSOR_NAME = 'adaptive-synth';
export const defaults = { master: 0.8, music: 0.5, sfx: 0.7, reduced: false, silentPlayback: false };
const unitClamp = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const WAITING_PHASES = ['preparing', 'summarizing', 'thinking', 'writing'];

export function graph(ctx, settings = {}) {
  const state = { ...defaults, ...settings };
  const master = ctx.createGain(), music = ctx.createGain(), sfx = ctx.createGain(), duck = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -12; compressor.knee.value = 12; compressor.ratio.value = 4;
  compressor.attack.value = 0.003; compressor.release.value = 0.25;
  music.connect(duck); duck.connect(master); sfx.connect(master); master.connect(compressor); compressor.connect(ctx.destination);
  const set = (values) => {
    for (const k of ['master', 'music', 'sfx']) if (k in values) state[k] = unitClamp(values[k]);
    for (const k of ['reduced', 'silentPlayback']) if (k in values) state[k] = !!values[k];
    for (const [k, node] of [['master', master], ['music', music], ['sfx', sfx]]) node.gain.setTargetAtTime(state[k], ctx.currentTime, 0.025);
  };
  // Exact initial levels, so the first note does not ramp down from 1.
  master.gain.value = state.master; music.gain.value = state.music; sfx.gain.value = state.sfx;
  return { master, music, sfx, duck, compressor, state, set };
}

// The fallback is a small chamber ensemble with the same pitch, duration, bus,
// pan and gain graph. Per-instrument gains were measured from rendered
// fallback output, not inferred from the wasm mix; flute, bass and kick
// are uncalibrated placeholders.
export const fallbackGain = { piano: 1.55042, strings: 0.85746, flute: 0.18, bell: 1.37643, pluck: 0.74307, bass: 0.18, brass: 0.73827, violin: 0.57308, cello: 0.5958, clarinet: 0.60954, bassoon: 0.62819, horn: 0.87731, timp: 1.38366, kick: 0.2, snare: 0.35163, tick: 0.20801 };

export function fallbackNote(ctx, g, n, t, active = new Set()) {
  const osc = ctx.createOscillator(), amp = ctx.createGain(), pan = ctx.createStereoPanner();
  const sustain = ['strings', 'brass', 'violin', 'cello', 'clarinet', 'bassoon', 'horn', 'flute'].includes(n.inst);
  osc.type = ['brass', 'violin', 'strings', 'cello'].includes(n.inst) ? 'sawtooth' : n.inst === 'clarinet' ? 'square' : 'sine';
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = n.inst === 'brass' ? 2500 : 1800;
  osc.frequency.setValueAtTime(hz(n.midi), t);
  if (n.inst === 'timp' || n.inst === 'kick') osc.frequency.exponentialRampToValueAtTime(Math.max(35, hz(n.midi) * 0.45), t + 0.12);
  if (n.inst === 'tick' || n.inst === 'snare') { osc.type = 'triangle'; osc.frequency.setValueAtTime(n.inst === 'tick' ? 2100 : 950, t); }
  pan.pan.value = n.pan || 0;
  osc.connect(filter); filter.connect(amp); amp.connect(pan); pan.connect(n.bus ? g.sfx : g.music);
  const dur = Math.max(0.04, n.dur), peak = n.vel * (fallbackGain[n.inst] || 0.06), attack = Math.min(sustain ? 0.035 : 0.004, dur * 0.25);
  amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(peak, t + attack);
  if (sustain) amp.gain.setValueAtTime(peak * 0.8, t + Math.max(attack, dur - 0.06));
  amp.gain.exponentialRampToValueAtTime(0.00001, t + dur + 0.08);
  osc.start(t); osc.stop(t + dur + 0.1); active.add(osc);
  osc.onended = () => { active.delete(osc); osc.disconnect(); filter.disconnect(); amp.disconnect(); pan.disconnect(); };
}

export class SoundEngine {
  /**
   * @param {AudioContext} ctx  created and resumed by the caller inside a user gesture
   * @param {object} data       score data, see conductor.mjs
   * @param {{wasmUrl?: string, workletUrl?: string, settings?: object, forceFallback?: boolean}} options
   *   wasmUrl and workletUrl come from the platform asset interface.
   */
  constructor(ctx, data, { wasmUrl, workletUrl, settings = {}, forceFallback = false } = {}) {
    this.ctx = ctx; this.data = data; this.conductor = new Conductor(data); this.g = graph(ctx, settings);
    this.urls = { wasmUrl, workletUrl }; this.forceFallback = forceFallback; this.node = null; this.synth = 'webaudio';
    this.timer = null; this.next = 0; this.dead = false; this.running = false; this.active = new Set(); this.waitStart = null; this.phase = 'idle';
  }

  async init() {
    const ctx = this.ctx;
    if (!this.forceFallback && ctx.audioWorklet && this.urls.wasmUrl && this.urls.workletUrl) {
      let candidate;
      try {
        await ctx.audioWorklet.addModule(this.urls.workletUrl);
        const response = await fetch(this.urls.wasmUrl);
        if (!response.ok) throw Error('wasm HTTP ' + response.status);
        const bytes = await response.arrayBuffer();
        if (this.dead) return;
        candidate = new AudioWorkletNode(ctx, PROCESSOR_NAME, { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] });
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('synth ready timeout')), 1500);
          candidate.port.onmessage = ({ data: m }) => {
            if (m.type === 'ready') { clearTimeout(timeout); resolve(); }
            else if (m.type === 'error') { clearTimeout(timeout); reject(Error(m.message)); }
            else if (m.type === 'load') this.lowPower = true;
          };
          candidate.port.postMessage({ type: 'init', bytes }, [bytes]);
        });
        if (this.dead) { candidate.disconnect(); return; }
        candidate.connect(this.g.music, 0); candidate.connect(this.g.sfx, 1); this.node = candidate; this.synth = 'wasm';
      } catch (error) { candidate?.port.close(); candidate?.disconnect(); this.error = String(error.message || error); }
    }
    if (this.dead) return;
    this.visibility = () => { if (document.hidden) this.pause(); else this.resume().catch(() => {}); };
    document.addEventListener('visibilitychange', this.visibility);
    this.contextState = () => {
      if (ctx.state === 'interrupted' || ctx.state === 'suspended') {
        this.clearTimer(); this.node?.port.postMessage({ type: 'stop' });
        for (const source of this.active) { try { source.stop(); } catch {} }
      } else if (ctx.state === 'running' && this.running && !document.hidden && this.timer === null) { this.next = ctx.currentTime + 0.06; this.pump(); }
    };
    ctx.addEventListener('statechange', this.contextState);
  }

  set(values) {
    this.g.set(values);
    try { if (navigator.audioSession) navigator.audioSession.type = this.g.state.silentPlayback ? 'playback' : 'ambient'; } catch {}
    if (this.g.state.master === 0 || (this.g.state.music === 0 && this.g.state.sfx === 0)) this.pause();
    else if (this.running) this.resume().catch(() => {});
  }

  schedule(notes, start) {
    // The worklet lowers its own quality under load; every voice is sent.
    if (this.synth === 'wasm') this.node.port.postMessage({ type: 'notes', notes: notes.map((n) => [start + n.at, n.id, hz(n.midi), n.dur, n.vel, n.bus, n.pan]) });
    else for (const n of notes) fallbackNote(this.ctx, this.g, n, start + n.at, this.active);
  }

  update(scene) { this.conductor.set(scene); }
  reset() { this.conductor = new Conductor(this.data); this.waitStart = null; this.phase = 'idle'; this.next = this.ctx.currentTime + 0.06; }

  // Host generation phase; waiting phases drive the conductor's waiting music.
  generation(phase, now = performance.now()) {
    const waiting = WAITING_PHASES.includes(phase);
    if (waiting && this.waitStart === null) this.waitStart = now;
    if (!waiting) { this.waitStart = null; this.conductor.wait(0); }
    this.phase = phase;
  }

  // In reduced mode only cues marked `essential` play; cues marked `duck` dip the music bus.
  effect(name, arg = {}) {
    if (this.dead || this.ctx.state !== 'running') return;
    const spec = this.data.effects?.[name] || this.data.stingers?.[name];
    if (this.g.state.reduced && !spec?.essential) return;
    this.schedule(this.conductor.effect(name, arg), this.ctx.currentTime + 0.012);
    if (spec?.duck) {
      const t = this.ctx.currentTime, p = this.g.duck.gain;
      p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0.5, t + 0.04);
      p.setValueAtTime(0.5, t + 1.4); p.linearRampToValueAtTime(1, t + 2.1);
    }
  }

  pump() {
    if (this.dead || !this.running || document.hidden || this.ctx.state !== 'running') return;
    this.clearTimer();
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.06;
    if (this.next < this.ctx.currentTime + 0.15) {
      if (this.waitStart !== null) this.conductor.wait((performance.now() - this.waitStart) / 1000);
      const bar = this.conductor.compose();
      this.schedule(bar.notes, this.next); this.next += bar.seconds;
    }
    this.timer = setTimeout(() => this.pump(), 50);
  }

  clearTimer() { clearTimeout(this.timer); this.timer = null; }
  async start() { this.running = true; this.set(this.g.state); await this.resume(); }

  async resume() {
    if (this.dead || !this.running || document.hidden || !this.g.state.master || (!this.g.state.music && !this.g.state.sfx)) return;
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (this.dead || document.hidden) return;
    if (this.timer === null) { this.next = this.ctx.currentTime + 0.06; this.pump(); }
  }

  async pause() {
    this.clearTimer(); this.node?.port.postMessage({ type: 'stop' });
    for (const source of this.active) { try { source.stop(); } catch {} }
    if (this.ctx.state !== 'closed') await this.ctx.suspend();
  }

  async dispose() {
    this.dead = true; this.running = false; this.clearTimer();
    document.removeEventListener('visibilitychange', this.visibility); this.ctx.removeEventListener('statechange', this.contextState);
    for (const source of this.active) { try { source.stop(); } catch {} }
    this.active.clear(); this.node?.port.postMessage({ type: 'stop' }); this.node?.port.close(); this.node?.disconnect();
    // The AudioContext belongs to the card, which may use it for other sound; it stays open.
    this.g.compressor.disconnect();
  }

  state() { return { synth: this.synth, phase: this.phase, layer: this.conductor.scene.layer, settings: { ...this.g.state }, error: this.error || null }; }
}
