import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ensure, same } from '../src/resources.mjs';

const identity = { id: 'sample-map', sha256: 'a'.repeat(64) };
const body = JSON.stringify({ identity, regions: [{ id: 'r1' }, { id: 'r2' }] });
const digest = (text) => createHash('sha256').update(text).digest('hex');
const sources = (text = body, extra = {}) => ({ 'sample-map': { key: 'maps/sample.json', sha256: digest(text), identity, ...extra } });
const assetUrl = (key) => '/assets/' + key;

function fakeFetch(text = body, status = 200) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return new Response(text, { status }); };
  return { fetch, calls };
}

test('downloads through assetUrl with credentials omitted and returns parsed data', async () => {
  const { fetch, calls } = fakeFetch();
  const data = await ensure(identity, { sources: sources(), assetUrl, fetch });
  assert.deepEqual(data.regions.map((r) => r.id), ['r1', 'r2']);
  assert.deepEqual(calls, [{ url: '/assets/maps/sample.json', init: { credentials: 'omit', redirect: 'error' } }]);
});

test('no identity means no map', async () => {
  assert.equal(await ensure(null, { sources: sources(), assetUrl, fetch: fakeFetch().fetch }), null);
});

test('byte hash, size limit, entry identity and caller validation all fail closed', async () => {
  const { fetch } = fakeFetch();
  await assert.rejects(() => ensure(identity, { sources: sources('different bytes'), assetUrl, fetch }), { code: 'MAP_MISMATCH' });
  await assert.rejects(() => ensure(identity, { sources: sources(), assetUrl, fetch, maxBytes: 10 }), { code: 'MAP_MISMATCH' });
  await assert.rejects(() => ensure({ ...identity, sha256: 'b'.repeat(64) }, { sources: sources(), assetUrl, fetch }), { code: 'MAP_MISMATCH' });
  await assert.rejects(() => ensure({ ...identity, id: 'other' }, { sources: sources(), assetUrl, fetch }), { code: 'MAP_MISMATCH' });
  await assert.rejects(() => ensure(identity, { sources: sources(body, { sha256: 'not-a-hash' }), assetUrl, fetch }), { code: 'MAP_MISMATCH' });
  await assert.rejects(() => ensure(identity, { sources: sources(), fetch }), { code: 'MAP_MISMATCH' });
  const validate = (data, id) => same(data.identity, id) && data.regions.length === 3;
  await assert.rejects(() => ensure(identity, { sources: sources(), assetUrl, fetch, validate }), { code: 'MAP_MISMATCH' });
});

test('a result that arrives after the request went stale is not returned', async () => {
  await assert.rejects(() => ensure(identity, { sources: sources(), assetUrl, fetch: fakeFetch().fetch, isCurrent: () => false }), { code: 'MAP_STALE' });
});

test('concurrent calls share one download; a failure is evicted and can retry', async () => {
  const shared = sources();
  const { fetch, calls } = fakeFetch();
  const [a, b] = await Promise.all([ensure(identity, { sources: shared, assetUrl, fetch }), ensure(identity, { sources: shared, assetUrl, fetch })]);
  assert.equal(a, b);
  assert.equal(calls.length, 1);

  const retry = sources();
  const down = fakeFetch(body, 503);
  await assert.rejects(() => ensure(identity, { sources: retry, assetUrl, fetch: down.fetch }), { code: 'MAP_NETWORK' });
  const up = fakeFetch();
  assert.equal((await ensure(identity, { sources: retry, assetUrl, fetch: up.fetch })).regions.length, 2);
  assert.equal(up.calls.length, 1);
});
