import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledge } from '../dist/index.mjs';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('character-knowledge zero-leak & fail-closed guarantees', () => {
  it('Fail-closed #1: perceived without perceivedTags yields empty tags and never leaks claim.tags', () => {
    const know = createKnowledge();
    const c1 = know.record({
      by: null,
      to: 'butler',
      text: 'CANARY_TEXT_2100 noise in study',
      tags: ['study', 'CANARY_TAG_2100'],
      at: 1265,
      perceived: '20:00 noise in study',
    });

    const out = know.knownBy('butler');
    assert.equal(out.length, 1);
    assert.equal(out[0].text, '20:00 noise in study');
    assert.deepEqual(out[0].tags, []);
    assert.equal(JSON.stringify(out).includes('CANARY_TAG_2100'), false);
    assert.equal(JSON.stringify(out).includes('CANARY_TEXT_2100'), false);
    assert.deepEqual(know.knownBy('butler', { tags: 'CANARY_TAG_2100' }), []);
    assert.deepEqual(know.knownBy('butler', { allTags: ['study'] }), []);

    const c2 = know.record({ by: 'doctor', text: 'CANARY_DOC_TEXT', tags: ['CANARY_DOC_TAG'], at: 1270 });
    know.share(c2, 'guard', { from: 'doctor', perceived: 'Muffled words', at: 1271 });
    assert.deepEqual(know.knownBy('guard')[0].tags, []);
    assert.deepEqual(know.knownBy('guard', { tags: 'CANARY_DOC_TAG' }), []);

    know.share(c2, 'maid', { from: 'doctor', due: 1280 });
    know.deliver(1280, { onReceive: () => ({ perceived: 'Something about the door' }) });
    assert.deepEqual(know.knownBy('maid')[0].tags, []);
    assert.deepEqual(know.knownBy('maid', { tags: 'CANARY_DOC_TAG' }), []);

    know.share(c2, 'cook', { from: 'doctor', at: 1285 });
    assert.deepEqual(know.knownBy('cook')[0].tags, ['CANARY_DOC_TAG']);
    know.updateNote('cook', c2, { perceived: 'Now misremembered' });
    assert.deepEqual(know.knownBy('cook')[0].tags, []);
    assert.deepEqual(know.knownBy('cook', { tags: 'CANARY_DOC_TAG' }), []);

    know.updateNote('butler', c1, { perceivedTags: ['study', '20:00'] });
    assert.deepEqual(know.knownBy('butler', { allTags: ['study', '20:00'] }).map(x => x.id), [c1]);
    assert.deepEqual(know.knownBy('butler', { tags: 'CANARY_TAG_2100' }), []);
  });

  it('Fail-closed #2: perceived without perceivedMeta omits meta and never leaks claim.meta', () => {
    const know = createKnowledge();
    const c1 = know.record({
      by: null,
      to: 'butler',
      text: '21:00 noise in study',
      tags: ['study', '21:00'],
      meta: { secretHour: 'CANARY_META_2100', room: 'CANARY_META_STUDY' },
      at: 1265,
      perceived: '20:00 noise in study',
      perceivedTags: ['study', '20:00'],
    });

    const out = know.knownBy('butler');
    assert.equal(out.length, 1);
    assert.equal('meta' in out[0], false);
    assert.equal(JSON.stringify(out).includes('CANARY_META_2100'), false);
    assert.equal(JSON.stringify(out).includes('CANARY_META_STUDY'), false);

    const c2 = know.record({ by: 'doctor', text: 'Real note', meta: { clue: 'CANARY_META_CLUE' }, at: 1270 });
    know.share(c2, 'guard', { from: 'doctor', perceived: 'Garbled note', at: 1271 });
    assert.equal('meta' in know.knownBy('guard')[0], false);

    know.share(c2, 'maid', { from: 'doctor', due: 1280 });
    know.deliver(1280, { onReceive: () => ({ perceived: 'Half-heard note' }) });
    assert.equal('meta' in know.knownBy('maid')[0], false);

    know.share(c2, 'cook', { from: 'doctor', at: 1285 });
    assert.deepEqual(know.knownBy('cook')[0].meta, { clue: 'CANARY_META_CLUE' });
    know.updateNote('cook', c2, { perceived: 'Misremembered note' });
    assert.equal('meta' in know.knownBy('cook')[0], false);

    know.updateNote('butler', c1, { perceivedMeta: { heardHour: 20 } });
    assert.deepEqual(know.knownBy('butler')[0].meta, { heardHour: 20 });
    assert.equal(JSON.stringify(know.knownBy('butler')).includes('CANARY_META_2100'), false);
  });

  it('Fail-closed #3 (P0-1): origin lives on NoteRecord — both derivedFrom and share() relays hide origin unless explicitly set', () => {
    const know = createKnowledge();
    const c1 = know.record({
      by: 'CANARY_ORIGINAL_SPEAKER',
      to: 'broker',
      text: 'CANARY_PARENT_TEXT',
      tags: ['CANARY_PARENT_TAG'],
      meta: { secret: 'CANARY_PARENT_META' },
      at: 1290,
    });

    // 1) share() relay WITHOUT explicit origin (broker -> buyer_anon): MUST hide CANARY_ORIGINAL_SPEAKER!
    know.share(c1, 'buyer_anon', { from: 'broker', via: 'paid', at: 1295 });
    const anonOut = know.knownBy('buyer_anon');
    assert.equal(anonOut[0].from, 'broker');
    assert.equal(anonOut[0].origin, null);
    assert.equal(JSON.stringify(anonOut).includes('CANARY_ORIGINAL_SPEAKER'), false);

    // 2) share() relay WITH explicit origin (broker -> buyer_named): exposes origin ONLY to buyer_named!
    know.share(c1, 'buyer_named', { from: 'broker', origin: 'CANARY_ORIGINAL_SPEAKER', via: 'paid', at: 1296 });
    assert.equal(know.knownBy('buyer_named')[0].origin, 'CANARY_ORIGINAL_SPEAKER');
    // buyer_anon MUST STILL NOT see it
    assert.equal(know.knownBy('buyer_anon')[0].origin, null);

    // 3) Scheduled share() relay WITHOUT origin also hides origin after deliver()
    know.share(c1, 'buyer_sched', { from: 'broker', via: 'courier', due: 1300 });
    know.deliver(1300);
    assert.equal(know.knownBy('buyer_sched')[0].origin, null);
    assert.equal(JSON.stringify(know.knownBy('buyer_sched')).includes('CANARY_ORIGINAL_SPEAKER'), false);

    // 4) derivedFrom relay WITHOUT explicit origin hides origin + parent text/tags/meta, while trace() still finds root
    const c2 = know.record({
      by: 'broker',
      to: 'butler',
      derivedFrom: c1,
      text: 'Heard someone burned the will!',
      tags: ['will'],
      at: 1305,
    });
    const butlerOut = know.knownBy('butler');
    assert.equal(butlerOut.length, 1);
    assert.equal(butlerOut[0].from, 'broker');
    assert.equal(butlerOut[0].origin, null);
    assert.equal('derivedFrom' in butlerOut[0], false);
    const dumped = JSON.stringify(butlerOut);
    assert.equal(dumped.includes('CANARY_ORIGINAL_SPEAKER'), false);
    assert.equal(dumped.includes('CANARY_PARENT_TEXT'), false);
    assert.equal(dumped.includes('CANARY_PARENT_TAG'), false);
    assert.equal(dumped.includes('CANARY_PARENT_META'), false);

    const chain = know.trace(c2);
    assert.deepEqual(chain.map(x => x.id), [c1, c2]);
    assert.equal(chain[0].by, 'CANARY_ORIGINAL_SPEAKER');
  });

  it('Canary test (incl. P2-1 no implicit ref tag inheritance & P1-4 default no with): unheard claims, pending, ref, audience, and mutation cannot leak', () => {
    const know = createKnowledge();
    const unheard = know.record({
      by: 'secret_agent',
      to: 'chief',
      text: 'CANARY_UNHEARD_TEXT',
      tags: ['CANARY_UNHEARD_TAG'],
      meta: { code: 'CANARY_UNHEARD_META' },
      at: 100,
    });

    const future = know.record({
      by: 'chief',
      to: 'target',
      text: 'CANARY_PENDING_TEXT',
      tags: ['CANARY_PENDING_TAG'],
      meta: { code: 'CANARY_PENDING_META' },
      at: 101,
      due: 500,
    });

    const exposure = know.record({
      by: 'detective',
      to: ['target', 'chief'],
      ref: unheard,
      text: 'The earlier alibi was false.',
      tags: ['alibi'],
      at: 110,
      meta: { evidence: 'wax' },
    });

    const targetOut = know.knownBy('target');
    assert.equal(targetOut.length, 1);
    assert.equal(targetOut[0].id, exposure);
    assert.equal(targetOut[0].ref, null);
    assert.equal('with' in targetOut[0], false); // P1-4 fail-closed: no audience leaked by default
    assert.deepEqual(know.knownBy('target', { tags: 'CANARY_UNHEARD_TAG' }), []);
    assert.deepEqual(know.knownBy('target', { tags: 'CANARY_PENDING_TAG' }), []);

    const dumped = JSON.stringify(targetOut);
    for (const canary of [
      'CANARY_UNHEARD_TEXT', 'CANARY_UNHEARD_TAG', 'CANARY_UNHEARD_META',
      'CANARY_PENDING_TEXT', 'CANARY_PENDING_TAG', 'CANARY_PENDING_META',
      'chief', 'secret_agent',
    ]) {
      assert.equal(dumped.includes(canary), false, `Leaked ${canary}`);
    }

    // P2-1: Even for chief who knows BOTH `unheard` and `exposure(ref: unheard)`,
    // querying by `CANARY_UNHEARD_TAG` matches ONLY `unheard` (no implicit ref tag inheritance!)
    const chiefByTag = know.knownBy('chief', { tags: 'CANARY_UNHEARD_TAG' });
    assert.deepEqual(chiefByTag.map(x => x.id), [unheard]);
    // While chief still sees `ref: unheard` on `exposure` when querying 'alibi'
    const chiefExposure = know.knownBy('chief', { tags: 'alibi' });
    assert.equal(chiefExposure[0].ref, unheard);

    // Output immutability
    targetOut[0].tags.push('MUTATED');
    targetOut[0].meta.evidence = 'MUTATED';
    targetOut[0].text = 'MUTATED';
    const fresh = know.knownBy('target');
    assert.deepEqual(fresh[0].tags, ['alibi']);
    assert.deepEqual(fresh[0].meta, { evidence: 'wax' });
    assert.equal(fresh[0].text, 'The earlier alibi was false.');

    know.deliver(500);
    assert.ok(know.knownBy('target').some(x => x.id === future));
  });

  it('Non-interference property test: 500 seeded random mutations outside actor view produce identical knownBy()', () => {
    const rng = makeRng(20261228);
    const actors = ['alice', 'bob', 'carol', 'dave', 'erin'];
    const tags = ['study', 'hall', 'key', 'wax', 'coat', 'tea'];
    const stances = ['know', 'heard', 'believe', 'unsure', 'doubt', 'know_false', 'fabricated'];

    for (let round = 0; round < 500; round++) {
      const base = createKnowledge();
      const target = actors[Math.floor(rng() * actors.length)];
      const others = actors.filter(a => a !== target);

      const heardByTarget = [];
      const perceivedByTarget = [];

      const claimCount = 3 + Math.floor(rng() * 6);
      for (let i = 0; i < claimCount; i++) {
        const speaker = actors[Math.floor(rng() * actors.length)];
        const includeTarget = speaker === target || rng() < 0.5;
        const recipients = others.filter(() => rng() < 0.5);
        if (includeTarget && speaker !== target) recipients.push(target);

        const isMisheard = includeTarget && speaker !== target && rng() < 0.4;
        const useDerived = heardByTarget.length > 0 && rng() < 0.3;
        const parentId = useDerived ? heardByTarget[Math.floor(rng() * heardByTarget.length)] : undefined;

        const cid = base.record({
          by: speaker,
          to: recipients,
          text: `base-${round}-${i}`,
          tags: [tags[Math.floor(rng() * tags.length)], tags[Math.floor(rng() * tags.length)]],
          meta: { r: round, i },
          at: 100 + i * 10,
          derivedFrom: parentId,
          revealAudience: rng() < 0.3,
          ...(isMisheard ? { perceived: `misheard-${round}-${i}` } : {}),
        });
        if (includeTarget) {
          heardByTarget.push(cid);
          if (isMisheard) perceivedByTarget.push(cid);
        }
      }

      const disturbed = createKnowledge({ state: JSON.parse(JSON.stringify(base.state)) });

      // 1) Add 1-3 unheard claims among other actors
      const extraCount = 1 + Math.floor(rng() * 3);
      for (let e = 0; e < extraCount; e++) {
        const sp = others[Math.floor(rng() * others.length)];
        const rc = others.filter(() => rng() < 0.7);
        disturbed.record({
          by: sp,
          to: rc,
          text: `SECRET_UNHEARD_${round}_${e}`,
          tags: [tags[Math.floor(rng() * tags.length)], 'SECRET_TAG'],
          meta: { secret: round },
          at: 500 + e,
          revealAudience: true,
        });
      }

      // 2) Queue future pending deliveries (even addressed to target!) with due > now
      const sp = others[Math.floor(rng() * others.length)];
      const futId = disturbed.record({
        by: sp,
        to: [target, ...others],
        text: `SECRET_FUTURE_${round}`,
        tags: [tags[Math.floor(rng() * tags.length)]],
        at: 600,
        due: 9999,
      });
      disturbed.share(futId, target, { from: sp, due: 10000 });

      // 3) Relay shared claims privately to other actors (must NOT mutate target's `with` or `origin`)
      for (const cid of heardByTarget) {
        const other = others[Math.floor(rng() * others.length)];
        disturbed.share(cid, other, { from: sp, origin: 'SECRET_ORIGIN', at: 700, revealAudience: true });
      }

      // 4) Mutate other actors' stances/read/perceived on shared claims
      for (const other of others) {
        for (const cid of heardByTarget) {
          disturbed.updateNote(other, cid, {
            stance: stances[Math.floor(rng() * stances.length)],
            read: rng() < 0.5,
            perceived: `other-saw-${round}`,
          });
        }
      }

      // 5) Mutate underlying claim.text/tags/meta on claims where target has perceived (without perceivedTags/Meta)
      for (const cid of perceivedByTarget) {
        disturbed.state.claims[String(cid)].text = `MUTATED_RAW_TEXT_${round}`;
        disturbed.state.claims[String(cid)].tags = ['MUTATED_RAW_TAG'];
        disturbed.state.claims[String(cid)].meta = { leaked: true };
      }

      const tA = tags[Math.floor(rng() * tags.length)];
      const tB = tags[Math.floor(rng() * tags.length)];
      const queries = [
        undefined,
        { tags: tA },
        { allTags: [tA, tB] },
        { sort: 'unread-first', limit: 3 },
        { excludeStances: ['fabricated'], unreadOnly: rng() < 0.5 },
      ];
      for (const q of queries) {
        assert.deepEqual(
          disturbed.knownBy(target, q),
          base.knownBy(target, q),
          `Non-interference failed on round ${round} query ${JSON.stringify(q)}`,
        );
      }
    }
  });
});
