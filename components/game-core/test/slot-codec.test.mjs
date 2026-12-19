// Save slots store their body compressed behind a small plain header, so the slot list can
// be read without decompressing and the 64 KB limit counts what is actually stored.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeSlot, decodeSlot, readHeader, storedBytes, SLOT_FORMAT } from '../src/slot-codec.mjs';

const header = { v: SLOT_FORMAT, game: 'wolf', rev: 3, label: 'Day 2', turn: 7, conversation: 'c1', savedAt: 1766100000000 };
const body = { snapshot: { machine: { g: 7, turn: 7, state: { log: Array.from({ length: 200 }, (_, i) => `座位 ${i % 12} 發言 ${i}`) } } }, journal: null };

test('a slot round-trips through compression and keeps its header readable', async () => {
  const stored = await encodeSlot(header, body);
  assert.equal(typeof stored.z, 'string');
  assert.ok(stored.z.startsWith('z1:'));
  assert.deepEqual(readHeader(stored), header);
  assert.deepEqual(await decodeSlot(stored), { header, body });
  assert.ok(storedBytes(stored) < storedBytes({ h: header, b: body }) / 2, 'compressed body is much smaller');
});

test('without CompressionStream the body is stored plain and still reads back', async () => {
  const stored = await encodeSlot(header, body, { compress: false });
  assert.equal(stored.z, undefined);
  assert.deepEqual(stored.b, body);
  assert.deepEqual(await decodeSlot(stored), { header, body });
});

test('a compressed slot on a device that cannot decompress is locked, never read as empty', async () => {
  const stored = await encodeSlot(header, body);
  await assert.rejects(decodeSlot(stored, { decompress: false }), (error) => error.code === 'slot_unreadable');
  assert.deepEqual(readHeader(stored), header, 'the list can still show it');
});

test('a damaged or foreign value is refused with a code', async () => {
  for (const value of [null, 'text', { h: { v: 99 } }, { h: header, z: 'z1:@@@' }, { h: header, z: 'z9:abc' }, { h: header }]) {
    await assert.rejects(decodeSlot(value), (error) => ['slot_unreadable', 'slot_invalid'].includes(error.code), JSON.stringify(value)?.slice(0, 40));
  }
  assert.equal(readHeader({ h: { v: 99 } }), null);
  assert.equal(readHeader('text'), null);
});

test('storedBytes counts the JSON the platform stores', async () => {
  const stored = await encodeSlot(header, body);
  assert.equal(storedBytes(stored), Buffer.byteLength(JSON.stringify(stored)));
});

test('incompressible input stays measurable and grows only by the base64 overhead', async () => {
  const noise = Array.from({ length: 4000 }, (_, i) => ((i * 2654435761) >>> 0).toString(36)).join('');
  const stored = await encodeSlot(header, { noise });
  const plain = storedBytes({ h: header, b: { noise } });
  assert.ok(storedBytes(stored) < plain * 1.4, `${storedBytes(stored)} vs ${plain}`);
  assert.deepEqual((await decodeSlot(stored)).body, { noise });
});
