// One save slot = one stage save value: { h: header, z: 'z1:<base64 deflate-raw>' }. The header
// stays plain so the slot list reads it without decompressing; the 64 KB limit counts the
// stored JSON. Encoding is synchronous (vendored fflate, not CompressionStream) because the
// page-hide save must call sdk.save.set before the page freezes, and restore() hands
// index()/journals() a decoded slot synchronously.
// Measured 2026-12-19: a 12-seat wolf6 slot at its table cap (49.6 KB of varied Chinese
// speech and structure) stores as about 19 KB.
import { deflateSync, inflateSync } from './vendor/fflate.mjs';
import { canonical } from './state.mjs';

// Bump when a slot body changes shape; an older reader lists a newer slot as one it cannot
// play instead of losing it. (Planned next: game state plus a server checkpoint reference.)
export const SLOT_FORMAT = 2;
const PREFIX = 'z1:';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function slotError(code, message) {
  return Object.assign(new Error(message), { code });
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The plain header of a stored slot, or null for anything that is not a slot of this format. */
export function readHeader(stored) {
  const header = stored && typeof stored === 'object' ? stored.h : null;
  return header && typeof header === 'object' && header.v === SLOT_FORMAT ? header : null;
}

/** The header of a slot written in a newer format than this reader knows, or null. */
export function readNewerHeader(stored) {
  const header = stored && typeof stored === 'object' ? stored.h : null;
  return header && typeof header === 'object' && Number.isSafeInteger(header.v) && header.v > SLOT_FORMAT ? header : null;
}

/** Bytes the stage stores for this value (its JSON text). */
export function storedBytes(stored) {
  return encoder.encode(JSON.stringify(stored)).length;
}

export function encodeSlot(header, body) {
  return { h: { ...header, v: SLOT_FORMAT }, z: PREFIX + toBase64(deflateSync(encoder.encode(canonical(body)), { level: 6 })) };
}

/** { header, body }; throws slot_invalid (not a slot) or slot_unreadable (damaged or unknown encoding). */
export function decodeSlot(stored) {
  const header = readHeader(stored);
  if (!header) throw slotError('slot_invalid', 'Not a save slot');
  if (typeof stored.z !== 'string' || !stored.z.startsWith(PREFIX)) throw slotError('slot_unreadable', 'Unknown save slot encoding');
  try {
    return { header, body: JSON.parse(decoder.decode(inflateSync(fromBase64(stored.z.slice(PREFIX.length))))) };
  } catch {
    throw slotError('slot_unreadable', 'Save slot is damaged');
  }
}

// A turn journal that does not fit the value limit as plain JSON is stored deflated, as
// { jz: 'z1:<base64 deflate-raw>' }. One that fits stays plain, so a page on an older game-core
// still reads it. A long table game's journal holds the whole state at the turn's start and
// where each AI context stands: the owner's 12-seat wolf6 journal was 64.7 KB plain
// (2026-12-19), and deflate stores such text in about a third.
export function compressValue(value) {
  return { jz: PREFIX + toBase64(deflateSync(encoder.encode(canonical(value)), { level: 6 })) };
}

/** The value as written: a compressed journal is expanded; anything else is returned as is.
 * A damaged one reads as missing. */
export function expandValue(stored) {
  if (!stored || typeof stored !== 'object' || typeof stored.jz !== 'string' || !stored.jz.startsWith(PREFIX)) return stored;
  try {
    return JSON.parse(decoder.decode(inflateSync(fromBase64(stored.jz.slice(PREFIX.length)))));
  } catch {
    return undefined;
  }
}
