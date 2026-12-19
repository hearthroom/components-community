// One save slot = one stage save value: { h: header, z: 'z1:<base64 deflate-raw>' }, or
// { h: header, b: body } where the browser has no CompressionStream. The header stays plain
// so the slot list reads it without decompressing; the 64 KB limit counts the stored JSON.
// Measured 2026-12-19: a 12-seat wolf6 slot at its table cap (49.6 KB of varied Chinese
// speech and structure) stores as about 19 KB; an opaque-origin sandbox frame has
// CompressionStream, and 64 KB compresses and decompresses in 10-13 ms at 6x CPU slowdown.
import { canonical } from './state.mjs';

export const SLOT_FORMAT = 2;
const PREFIX = 'z1:';

function slotError(code, message) {
  return Object.assign(new Error(message), { code });
}

const hasStream = (name) => typeof globalThis[name] === 'function';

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

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/** The plain header of a stored slot, or null for anything that is not a slot of this format. */
export function readHeader(stored) {
  const header = stored && typeof stored === 'object' ? stored.h : null;
  return header && typeof header === 'object' && header.v === SLOT_FORMAT ? header : null;
}

/** Bytes the stage stores for this value (its JSON text). */
export function storedBytes(stored) {
  return new TextEncoder().encode(JSON.stringify(stored)).length;
}

export async function encodeSlot(header, body, { compress = hasStream('CompressionStream') } = {}) {
  const h = { ...header, v: SLOT_FORMAT };
  if (!compress) return { h, b: body };
  const packed = await pipe(new TextEncoder().encode(canonical(body)), new CompressionStream('deflate-raw'));
  return { h, z: PREFIX + toBase64(packed) };
}

/** { header, body }; throws slot_unreadable (cannot be decoded here) or slot_invalid. */
export async function decodeSlot(stored, { decompress = hasStream('DecompressionStream') } = {}) {
  const header = readHeader(stored);
  if (!header) throw slotError('slot_invalid', 'Not a save slot');
  if (typeof stored.z !== 'string') {
    if (stored.b === undefined) throw slotError('slot_invalid', 'Save slot has no body');
    return { header, body: stored.b };
  }
  if (!stored.z.startsWith(PREFIX)) throw slotError('slot_unreadable', 'Unknown save slot encoding');
  // A device that cannot decompress must keep the slot, never treat it as empty.
  if (!decompress) throw slotError('slot_unreadable', 'This browser cannot read compressed saves');
  try {
    const text = new TextDecoder().decode(await pipe(fromBase64(stored.z.slice(PREFIX.length)), new DecompressionStream('deflate-raw')));
    return { header, body: JSON.parse(text) };
  } catch {
    throw slotError('slot_unreadable', 'Save slot is damaged');
  }
}
