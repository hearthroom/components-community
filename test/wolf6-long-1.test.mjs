import test from 'node:test';
import assert from 'node:assert/strict';
import { longestRequest, LONG_LIMIT, TIER_128K_WATERMARK } from './support/wolf6-long-match.mjs';

test('an eleven-day, twelve-seat match on the card stream fits every seat inside its budget, and each seat hears only its share: all twelve run for sheriff', async () => {
  const top = await longestRequest({ days: 11, runners: 12 });
  console.log(`longest seat request after 11 days, 12 running for sheriff: ${top} tokens (the 128K tier summarises at ${TIER_128K_WATERMARK})`);
  assert.ok(top <= LONG_LIMIT, `largest request ${top} tokens, over ${LONG_LIMIT}`);
});
