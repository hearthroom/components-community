import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSeatTarget } from '../src/index.mjs';

function makeRng(seq) {
  let i = 0;
  return {
    int(max) {
      const v = seq[i % seq.length];
      i += 1;
      return v % max;
    },
    next() {
      const v = seq[i % seq.length];
      i += 1;
      return (v % 100) / 100;
    },
  };
}

test('accepts a valid allowed target without fallback', () => {
  const res = validateSeatTarget('seat_3', ['seat_2', 'seat_3', 'seat_4'], {
    selfSeatId: 'seat_1',
    aliveSeatIds: ['seat_1', 'seat_2', 'seat_3', 'seat_4'],
  });
  assert.deepEqual(res, { ok: true, target: 'seat_3', abstain: false, usedFallback: false, reason: null });
});

test('rejects eliminated seat and falls back deterministically with ctx.rng', () => {
  const rng = makeRng([1]);
  const res = validateSeatTarget('seat_2', ['seat_2', 'seat_3', 'seat_4'], {
    aliveSeatIds: ['seat_3', 'seat_4'],
    rng,
  });
  assert.equal(res.ok, true);
  assert.equal(res.target, 'seat_4');
  assert.equal(res.usedFallback, true);
  assert.equal(res.reason, 'eliminated');
});

test('rejects self when excludeSelf is enabled and picks a valid fallback', () => {
  const rng = makeRng([0]);
  const res = validateSeatTarget('seat_2', ['seat_2', 'seat_3', 'seat_4'], {
    selfSeatId: 'seat_2',
    excludeSelf: true,
    rng,
  });
  assert.equal(res.ok, true);
  assert.equal(res.target, 'seat_3');
  assert.equal(res.usedFallback, true);
  assert.equal(res.reason, 'self');
});

test('handles null, undefined, empty string, unknown seat, and bad types gracefully', () => {
  for (const bad of [null, undefined, '', 'seat_99', 42, {}]) {
    const res = validateSeatTarget(bad, ['seat_3', 'seat_4'], { rng: makeRng([0]) });
    assert.equal(res.ok, true, `should recover from ${String(bad)}`);
    assert.equal(res.target, 'seat_3');
    assert.equal(res.usedFallback, true);
  }
});

test('supports explicit abstain and abstain fallback mode for daytime voting', () => {
  const explicit = validateSeatTarget(null, ['seat_2', 'seat_3'], { allowAbstain: true });
  assert.deepEqual(explicit, { ok: true, target: null, abstain: true, usedFallback: false, reason: null });

  const explicitZero = validateSeatTarget(0, ['seat_2', 'seat_3'], { allowAbstain: true, abstainValues: [0, 'abstain'] });
  assert.deepEqual(explicitZero, { ok: true, target: null, abstain: true, usedFallback: false, reason: null });

  const invalidFallsBackToAbstain = validateSeatTarget('seat_dead', ['seat_2', 'seat_3'], {
    aliveSeatIds: ['seat_2', 'seat_3'],
    allowAbstain: true,
    fallback: 'abstain',
  });
  assert.deepEqual(invalidFallsBackToAbstain, { ok: true, target: null, abstain: true, usedFallback: true, reason: 'not_allowed' });
});

test('returns ok:false when no allowed targets remain', () => {
  const res = validateSeatTarget('seat_2', ['seat_2'], {
    aliveSeatIds: ['seat_3'],
  });
  assert.deepEqual(res, { ok: false, target: null, abstain: false, usedFallback: true, reason: 'no_allowed_targets' });
});
