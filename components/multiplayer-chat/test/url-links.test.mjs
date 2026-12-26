import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRoomChat, extractUrlSpans, tokenizePlainTextLinks } from '../src/index.mjs';
import { extractUrlSpans as distExtractUrlSpans, tokenizePlainTextLinks as distTokenizePlainTextLinks } from '../dist/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(path.join(__dirname, 'room-text-url-cases.json'), 'utf8'));

test('extractUrlSpans & tokenizePlainTextLinks match all 17 shared platform boundary cases (src and dist)', () => {
  assert.equal(fixture.cases.length, 17);

  for (const [label, extractFn, tokenizeFn] of [
    ['src', extractUrlSpans, tokenizePlainTextLinks],
    ['dist', distExtractUrlSpans, distTokenizePlainTextLinks],
  ]) {
    for (const tc of fixture.cases) {
      const spans = extractFn(tc.text, fixture.ownHosts);
      assert.deepEqual(
        spans.map((s) => ({
          raw: s.raw,
          own: s.own,
          external: s.external,
          hasUserInfo: s.hasUserInfo,
          linkable: s.linkable,
        })),
        tc.spans,
        `${label} extractUrlSpans mismatch for case: ${tc.name}`,
      );

      for (const s of spans) {
        assert.equal(tc.text.slice(s.start, s.end), s.raw, `${label} slice offset mismatch for ${tc.name}`);
        if (s.linkable) {
          assert.ok(typeof s.href === 'string' && (s.href.startsWith('http://') || s.href.startsWith('https://')));
        } else {
          assert.equal(s.href, null);
        }
      }

      const segments = tokenizeFn(tc.text, fixture.ownHosts);
      assert.equal(
        segments.map((seg) => seg.text).join(''),
        tc.text,
        `${label} tokenizePlainTextLinks lossless reconstruction failed for ${tc.name}`,
      );
      const linkSegments = segments.filter((seg) => seg.kind === 'link');
      const expectedLinkable = spans.filter((s) => s.linkable && s.href !== null);
      assert.equal(linkSegments.length, expectedLinkable.length, `${label} link count mismatch for ${tc.name}`);
      for (let i = 0; i < linkSegments.length; i++) {
        assert.equal(linkSegments[i].text, expectedLinkable[i].raw);
        assert.equal(linkSegments[i].href, expectedLinkable[i].href);
        assert.equal(linkSegments[i].own, expectedLinkable[i].own);
      }
    }
  }
});

test('multiplayer-chat.send propagates RATE_LIMITED (with retryAfterMs) and CONTENT_BLOCKED verbatim without auto-retrying', async () => {
  let sendCalls = 0;
  let nextErr = null;
  const fakeSdk = {
    on: () => () => {},
    room: {
      info: () => ({ code: 'ABCD', self: 'm1' }),
      members: () => [{ id: 'm1', name: 'Alice', muted: false }],
      lead: { get: () => ({ id: 'm1', term: 1, self: true }) },
      messages: async () => ({ items: [], more: false }),
      send: async () => {
        sendCalls += 1;
        throw nextErr;
      },
    },
  };

  const chat = createRoomChat({ sdk: fakeSdk, persist: false });
  try {
    const rateErr = Object.assign(new Error('RATE_LIMITED'), {
      code: 'RATE_LIMITED',
      retryAfterMs: 3200,
      data: { retryAfterMs: 3200 },
    });
    nextErr = rateErr;
    await assert.rejects(() => chat.send('hi'), (err) => {
      assert.equal(err, rateErr);
      assert.equal(err.code, 'RATE_LIMITED');
      assert.equal(err.retryAfterMs, 3200);
      return true;
    });
    assert.equal(sendCalls, 1, 'must NOT auto-retry inside multiplayer-chat.send');

    const blockErr = Object.assign(new Error('CONTENT_BLOCKED'), {
      code: 'CONTENT_BLOCKED',
      data: { reason: 'link', maxExternalLinks: 1, blockedLinks: ['https://a.test', 'https://b.test'] },
    });
    nextErr = blockErr;
    await assert.rejects(() => chat.send('https://a.test https://b.test'), (err) => {
      assert.equal(err, blockErr);
      assert.equal(err.code, 'CONTENT_BLOCKED');
      assert.equal(err.data.reason, 'link');
      return true;
    });
    assert.equal(sendCalls, 2);
  } finally {
    chat.destroy();
  }
});
