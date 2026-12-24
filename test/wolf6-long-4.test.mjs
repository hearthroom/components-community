import test from 'node:test';
import assert from 'node:assert/strict';
import { longestRequest, LONG_LIMIT, TIER_128K_WATERMARK } from './support/wolf6-long-match.mjs';

test('nine days with a runoff every day fit too', async () => {
  // Two more speeches and a second vote a day.
  const top = await longestRequest({ days: 9, runoffs: true, runners: 10 });
  console.log(`longest seat request after nine days of runoffs: ${top} tokens (the 128K tier summarises at ${TIER_128K_WATERMARK})`);
  assert.ok(top <= LONG_LIMIT, `largest request ${top} tokens, over ${LONG_LIMIT}`);
});
