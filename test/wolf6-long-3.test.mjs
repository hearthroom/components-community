import test from 'node:test';
import assert from 'node:assert/strict';
import { longestRequest, LONG_LIMIT, TIER_128K_WATERMARK } from './support/wolf6-long-match.mjs';

test('nine days fit too when the pack is split every night and talks twice', async () => {
  const top = await longestRequest({ days: 9, runners: 10, splitPack: true });
  console.log(`longest seat request after 9 days, 10 running for sheriff, the pack split every night: ${top} tokens (the 128K tier summarises at ${TIER_128K_WATERMARK})`);
  assert.ok(top <= LONG_LIMIT, `largest request ${top} tokens, over ${LONG_LIMIT}`);
});
