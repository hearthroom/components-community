import { mod12, scaleOf, degreeChord, nearest } from './theory.mjs';

// Bar-by-bar conductor driven entirely by injected score data:
//   data.scene   initial scene, e.g. {layer: 'calm'}; idiom and motif default to 'common'
//   data.layers  {[name]: {bpm, pad, voices, drums, mode?}}  mode overrides the idiom's mode
//   data.idioms  {[name]: {tonic, mode, lead}}               'common' is the fallback
//   data.motifs  {[name]: [[degree | null, quarterNotes], ...]} 'common' is the fallback
//   data.effects / data.stingers {[name]: {notes: [[inst, semitones, at, dur, vel]], essential?, duck?}}
// A scene may also carry `pad` (instrument overriding the layer pad) and
// `accent` (instrument for an off-beat upper-voice accent).

// Instrument numbers of the synth ABI (see synth/src/lib.rs).
export const INST = {
  piano: 0, strings: 1, flute: 4, bell: 5, pluck: 7, bass: 8,
  brass: 10, violin: 12, cello: 13, clarinet: 15, bassoon: 16, horn: 17,
  timp: 18, kick: 20, snare: 21, tick: 38,
};
export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SCENE_KEYS = ['layer', 'idiom', 'motif'];

export class Conductor {
  constructor(data) {
    const scene = { idiom: 'common', motif: 'common', ...data?.scene };
    if (!data?.layers?.[scene.layer]) throw Error('conductor: data.scene.layer must name an entry in data.layers');
    this.data = data; this.bar = 0; this.voices = null; this.waitSec = 0;
    this.scene = scene;
    this.arrival = 0; this.previous = null; this.fade = 3; this.pending = null; this.bpm = data.layers[scene.layer].bpm;
  }

  // Scene changes apply at the next phrase boundary (every fourth bar).
  // An unknown layer is refused here, so it never reaches compose() and stops the music.
  set(scene) {
    if (scene && 'layer' in scene && !this.data.layers[scene.layer]) throw Error('conductor: scene.layer must name an entry in data.layers');
    this.pending = { ...(this.pending || this.scene), ...scene };
  }

  // Seconds the player has been waiting; returning to 0 after a wait plays a V-I arrival.
  wait(seconds) {
    if (this.waitSec > 0 && seconds === 0) this.arrival = 2;
    this.waitSec = Math.max(0, seconds);
  }

  get tonality() {
    const region = this.data.idioms[this.scene.idiom] || this.data.idioms.common;
    const layer = this.data.layers[this.scene.layer];
    return { tonic: region.tonic, mode: layer?.mode || region.mode };
  }

  compose() {
    const b = this.bar++, phase = b % 4, phrase = Math.floor(b / 4);
    if (this.pending && phase === 0) {
      if (SCENE_KEYS.some((k) => this.pending[k] !== this.scene[k])) { this.previous = { ...this.scene }; this.fade = 0; }
      this.scene = this.pending; this.pending = null;
    }
    const st = this.tonality, layer = this.data.layers[this.scene.layer];
    this.bpm += clamp(layer.bpm - this.bpm, -4, 4);
    const beat = 60 / this.bpm;
    const hold = this.waitSec >= 15, pedal = this.waitSec >= 40;
    // Waiting path IV-ii-IV-V; a long wait releases onto a tonic sus4 pedal.
    const cycle = hold ? [3, 1, 3, 4] : phrase % 4 === 2 ? [5, 3, 1, 4] : [0, 3, 4, 0];
    let degree = cycle[phase];
    if (this.arrival) degree = this.arrival-- === 2 ? 4 : 0;
    const chord = degreeChord(st, degree, { leading: true, seventh: degree === 4 });
    if (pedal && this.waitSec >= 64) { chord.root = st.tonic; chord.pcs = [st.tonic, mod12(st.tonic + 5), mod12(st.tonic + 7)]; }
    const notes = [], add = (inst, midi, at, dur, vel, pan = 0, role = '') => notes.push({ inst, id: INST[inst], midi, at, dur, vel, pan, bus: 0, role });
    const cadence = this.lastDegree === 4 && degree === 0;
    const voices = nearest(chord.pcs, this.voices, 55, 76);
    this.voices = voices; this.lastDegree = degree;
    const sparse = !hold && phrase % 5 === 4; // Four bars of planned silence after sixteen bars.
    const voicingVel = 0.13;
    const render = (scene, gain) => {
      const l = this.data.layers[scene.layer];
      // Keep all four tones of V7: never drop the leading tone when thinning the ensemble.
      const pad = scene.pad || l.pad;
      for (const v of voices.slice(0, degree === 4 || cadence ? 4 : l.voices)) add(pad, v, 0, 3.65 * beat, voicingVel * gain, -0.12, 'harmony');
      let bass = 36 + chord.root;
      if (pedal) bass = 36 + mod12(st.tonic + (this.waitSec >= 64 ? 0 : 7));
      add('cello', bass, 0, 3.5 * beat, 0.2 * gain, -0.08, 'bass');
      // Audible upper octave for phone speakers; never rely on sub-bass alone.
      add('bassoon', bass + 12, 0, 2.8 * beat, 0.07 * gain, 0.08, 'phone-bass');
      if (scene.accent && !sparse) for (const at of [1, 3]) add(scene.accent, voices[0], at * beat, 0.5 * beat, 0.055 * gain, 0.1, 'accent');
      if (l.drums && !sparse) for (const at of [0, 2]) {
        add('timp', bass, at * beat, 0.38, 0.18 * gain, 0, 'pulse');
        add('snare', 60, (at + 1) * beat, 0.12, 0.065 * gain, 0.15, 'pulse');
      }
      if (hold) for (const at of [0, 1.5, 2, 3.5]) add('tick', 76, at * beat, 0.035, 0.04 * gain, 0, 'wait-tick');
    };
    // Three-bar crossfade between scenes; per-bar level change is at most 0.25.
    const fadeG = [0.25, 0.5, 0.75, 1][Math.min(3, this.fade)];
    if (!sparse) {
      if (this.previous && this.fade < 3) render(this.previous, 1 - fadeG);
      render(this.scene, this.previous ? fadeG : 1);
    }
    if (this.fade < 3) this.fade++; else this.previous = null;
    const motif = this.data.motifs[this.scene.motif] || this.data.motifs.common;
    const scale = scaleOf(st.mode), region = this.data.idioms[this.scene.idiom] || this.data.idioms.common;
    // Statement, answer, development (lowered two degrees), return. Melody rests every other bar.
    if (!sparse && phase % 2 === 0 && !pedal) {
      let at = 0;
      const cells = hold ? motif.slice(0, 2) : motif;
      for (const [d, duration] of cells) {
        const units = hold ? duration * 2 : duration;
        if (at + units > 4) break;
        if (d !== null) {
          let degreeIndex = d;
          if (phrase % 4 === 2) degreeIndex = Math.max(0, d - 2);
          const midi = 60 + st.tonic + scale[degreeIndex % 7] + 12 * Math.floor(degreeIndex / 7);
          add(region.lead, midi, at * beat, Math.max(0.06, units * beat * 0.82), 0.25 * (this.previous ? fadeG : 1), 0.16, 'melody');
        }
        at += units;
      }
    }
    return {
      index: b, seconds: 4 * beat, bpm: this.bpm, scene: { ...this.scene }, chord,
      waitStage: pedal ? 'pedal' : hold ? 'suspended' : 'normal', silent: sparse, notes,
    };
  }

  // Cue notes on the effects bus. Thirds in the cue follow the current mode.
  effect(name, { pan = 0, intensity = 1 } = {}) {
    const spec = this.data.effects?.[name] || this.data.stingers?.[name];
    if (!spec) return [];
    const tonic = this.tonality.tonic, third = scaleOf(this.tonality.mode)[2];
    return spec.notes.map(([inst, rel, at, dur, vel]) => ({
      inst, id: INST[inst],
      midi: 60 + tonic + rel + ([3, 4].includes(mod12(rel)) ? third - mod12(rel) : 0), at, dur,
      vel: vel * clamp(Number.isFinite(intensity) ? intensity : 1, 0.25, 1),
      pan: clamp(Number.isFinite(pan) ? pan : 0, -1, 1), bus: 1, role: name,
    }));
  }
}
