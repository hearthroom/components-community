// Test data for save-budget cases. The budget counts what is stored, and a journal that does not
// fit as plain JSON is stored compressed, so a repeated character no longer fills anything.
// noise(bytes) is `bytes` of text that deflate cannot shrink (stored compressed it only grows), so
// a case sized in plain bytes keeps its size; read(value) is a stored journal value as written.
import { expandValue } from '../src/slot-codec.mjs';

const SAFE = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => c !== '"' && c !== '\\').join('');
function random(length, seed = 1) {
  // mulberry32: a full-period generator, so the text does not repeat and deflate cannot shrink it much.
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let out = '';
  while (out.length < length) out += SAFE[Math.floor(next() * SAFE.length)];
  return out;
}
export function noise(bytes, seed = 1) {
  return random(bytes, seed);
}

export const read = (value) => expandValue(value);
