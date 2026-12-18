/* AudioWorklet host for the synth wasm. The main thread posts the wasm bytes
   (some browsers drop a WebAssembly.Module sent to a worklet), so they are
   compiled and instantiated synchronously here. Note events use absolute times
   and are queued into the wasm; process() renders every 128-sample block.
   Output 0 is the music bus and output 1 the effects bus, both stereo. */
class SynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.x = null;
    /* Load check: about once a second, measure average render time (Date.now has
       millisecond resolution, so it needs a few hundred blocks). Above 60% of the
       budget, switch to low-power quality once and notify the main thread. */
    this.busy = 0; this.blocks = 0; this.low = false;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'init') {
        try { this.x = new WebAssembly.Instance(new WebAssembly.Module(m.bytes), {}).exports; this.x.init(sampleRate); this.port.postMessage({ type: 'ready' }); }
        catch (err) { this.port.postMessage({ type: 'error', message: String(err) }); }
      } else if (this.x && m.type === 'notes') {
        for (const n of m.notes) { if (n.length > 7) this.x.note_glide(n[0] * sampleRate, n[1], n[2], n[3], n[4], n[5], n[6] == null ? NaN : n[6], n[7], n[8]); else if (n.length > 6 && n[6] != null) this.x.note_at(n[0] * sampleRate, n[1], n[2], n[3], n[4], n[5], n[6]); else this.x.note(n[0] * sampleRate, n[1], n[2], n[3], n[4], n[5]); }
      } else if (this.x && m.type === 'space') this.x.set_space(m.mode, m.width);
      else if (this.x && m.type === 'stop') this.x.panic_stop();
    };
  }
  process(inputs, outputs) {
    if (!this.x) return true;
    const t0 = Date.now(), n = outputs[0][0].length, p = this.x.render(currentFrame, n), a = new Float32Array(this.x.memory.buffer, p, n * 4);
    const mL = outputs[0][0], mR = outputs[0][1] || mL, fL = outputs[1][0], fR = outputs[1][1] || fL;
    mL.set(a.subarray(0, n)); mR.set(a.subarray(n, 2 * n)); fL.set(a.subarray(2 * n, 3 * n)); fR.set(a.subarray(3 * n, 4 * n));
    this.busy += Date.now() - t0;
    if (++this.blocks >= 400) { const load = this.busy / (this.blocks * n / sampleRate * 1000); this.busy = 0; this.blocks = 0;
      if (load > .6 && !this.low && this.x.set_quality) { this.low = true; this.x.set_quality(0); this.port.postMessage({ type: 'load', load: load }); } }
    return true;
  }
}
registerProcessor('adaptive-synth', SynthProcessor);
