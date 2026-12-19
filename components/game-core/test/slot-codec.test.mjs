// Save slots store their body compressed behind a small plain header, so the slot list can
// be read without decompressing and the 64 KB limit counts what is actually stored.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { encodeSlot, decodeSlot, readHeader, storedBytes, SLOT_FORMAT } from '../src/slot-codec.mjs';

const header = { v: SLOT_FORMAT, game: 'wolf', rev: 3, label: 'Day 2', turn: 7, conversation: 'c1', savedAt: 1766100000000 };
const body = { snapshot: { machine: { g: 7, turn: 7, state: { log: Array.from({ length: 200 }, (_, i) => `座位 ${i % 12} 發言 ${i}`) } } }, journal: null };

test('a slot round-trips through compression synchronously and keeps its header readable', () => {
  const stored = encodeSlot(header, body);
  assert.ok(stored.z.startsWith('z1:'));
  assert.deepEqual(readHeader(stored), header);
  assert.deepEqual(decodeSlot(stored), { header, body });
  assert.ok(storedBytes(stored) < storedBytes({ h: header, b: body }) / 2, 'compressed body is much smaller');
});

test('the body is standard deflate-raw, readable by any inflater', () => {
  const stored = encodeSlot(header, body);
  const raw = inflateRawSync(Buffer.from(stored.z.slice(3), 'base64')).toString('utf8');
  assert.deepEqual(JSON.parse(raw), body);
});

test('a damaged or foreign value is refused with a code', () => {
  for (const value of [null, 'text', { h: { v: 99 } }, { h: header, z: 'z1:@@@' }, { h: header, z: 'z1:AAAA' }, { h: header, z: 'z9:abc' }, { h: header }, { h: header, b: body }]) {
    assert.throws(() => decodeSlot(value), (error) => ['slot_unreadable', 'slot_invalid'].includes(error.code), JSON.stringify(value)?.slice(0, 40));
  }
  assert.equal(readHeader({ h: { v: 99 } }), null);
  assert.equal(readHeader('text'), null);
});

test('storedBytes counts the JSON the platform stores', () => {
  const stored = encodeSlot(header, body);
  assert.equal(storedBytes(stored), Buffer.byteLength(JSON.stringify(stored)));
});

test('incompressible input stays measurable and grows only by the base64 overhead', () => {
  const noise = Array.from({ length: 4000 }, (_, i) => ((i * 2654435761) >>> 0).toString(36)).join('');
  const stored = encodeSlot(header, { noise });
  const plain = storedBytes({ h: header, b: { noise } });
  assert.ok(storedBytes(stored) < plain * 1.4, `${storedBytes(stored)} vs ${plain}`);
  assert.deepEqual(decodeSlot(stored).body, { noise });
});
