import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createKnowledge } from '../dist/index.mjs';

describe('character-knowledge core API', () => {
  it('works in 3 lines for the simplest game', () => {
    const know = createKnowledge();
    const id = know.record({ by: 'lin', to: 'chen', text: 'The north bridge is open.' });
    assert.equal(id, 1);

    const heard = know.knownBy('chen');
    assert.equal(heard.length, 1);
    assert.equal(heard[0].id, 1);
    assert.equal(heard[0].text, 'The north bridge is open.');
    assert.equal(heard[0].from, 'lin');
    assert.equal(heard[0].origin, 'lin');
    assert.equal(heard[0].stance, 'heard');
    assert.deepEqual(heard[0].tags, []);
    assert.equal(heard[0].read, false);
    assert.equal(heard[0].pinned, false);
    assert.equal(heard[0].ref, null);
    assert.equal('with' in heard[0], false);

    assert.deepEqual(know.knownBy('zhou'), []);
    const speaker = know.knownBy('lin');
    assert.equal(speaker.length, 1);
    assert.equal(speaker[0].from, 'lin');
    assert.equal(speaker[0].origin, 'lin');
    assert.equal(speaker[0].stance, 'know');
  });

  it('supports byStance, deduplicates speaker in to[], and handles by: null', () => {
    const know = createKnowledge();
    know.record({
      by: 'heir',
      to: ['heir', 'sister', 'lawyer', 'sister'],
      text: 'I saw someone near the study at 21:00.',
      byStance: 'fabricated',
      stance: 'unsure',
      at: 1290,
      via: 'lounge',
    });

    assert.equal(know.knownBy('heir')[0].stance, 'fabricated');
    assert.equal(know.knownBy('sister').length, 1);
    assert.equal(know.knownBy('sister')[0].stance, 'unsure');
    assert.equal(know.knownBy('sister')[0].from, 'heir');
    assert.equal(know.knownBy('sister')[0].origin, 'heir');
    assert.equal(know.knownBy('sister')[0].via, 'lounge');

    const anonId = know.record({
      by: null,
      to: 'butler',
      text: 'Footsteps in the hallway.',
      at: 1295,
    });
    const butler = know.knownBy('butler');
    assert.equal(butler.length, 1);
    assert.equal(butler[0].id, anonId);
    assert.equal(butler[0].from, null);
    assert.equal(butler[0].origin, null);
  });

  it('shares existing claims immediately with dedup, scheduled via deliver(now), and per-note origin defaults', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'baker', text: 'Fresh flour arrived at noon.', tags: ['market', 'flour'], at: 600 });

    // First-hand share (from === claim.by): defaults origin to 'baker'
    const r1 = know.share(c1, ['baker', 'miller', 'potter'], { from: 'baker', via: 'square', at: 610 });
    assert.deepEqual(r1, { delivered: ['miller', 'potter'], updated: [], skipped: ['baker'], scheduled: false, pendingSeq: null });
    assert.equal(know.knownBy('miller')[0].origin, 'baker');

    // Second-hand relay (from !== claim.by): defaults origin to null unless explicitly passed
    const r2 = know.share(c1, ['miller', 'smith'], { from: 'miller', via: 'alley', at: 620 });
    assert.deepEqual(r2, { delivered: ['smith'], updated: [], skipped: ['miller'], scheduled: false, pendingSeq: null });
    assert.equal(know.knownBy('smith')[0].from, 'miller');
    assert.equal(know.knownBy('smith')[0].origin, null);

    // Explicit origin on relay exposes attributed source to that recipient only
    know.share(c1, 'weaver', { from: 'miller', origin: 'baker', via: 'shop', at: 625 });
    assert.equal(know.knownBy('weaver')[0].origin, 'baker');
    assert.equal(know.knownBy('smith')[0].origin, null);

    // Scheduled delivery returns pendingSeq
    const c2 = know.record({ by: 'courier', text: 'Storm expected tonight.', tags: ['weather'], at: 700 });
    const sched = know.share(c2, ['miller', 'potter'], { from: 'courier', via: 'bell', due: 840 });
    assert.equal(sched.scheduled, true);
    assert.equal(typeof sched.pendingSeq, 'number');
    assert.deepEqual(sched.delivered, []);

    assert.deepEqual(know.deliver(839), []);
    assert.equal(know.knownBy('miller', { tags: 'weather' }).length, 0);

    const ev = know.deliver(840);
    assert.deepEqual(ev, [
      { actor: 'miller', claimId: c2, from: 'courier', via: 'bell', at: 840, reheard: false },
      { actor: 'potter', claimId: c2, from: 'courier', via: 'bell', at: 840, reheard: false },
    ]);
    assert.equal(know.knownBy('miller', { tags: 'weather' }).length, 1);

    // Calling deliver again is strictly idempotent
    assert.deepEqual(know.deliver(840), []);
    assert.deepEqual(know.deliver(900), []);
  });

  it('supports P0-3 tags (OR) and allTags (AND), combined queries, and only two sort modes', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'a', to: 'b', text: 'South port salt price', tags: ['salt', 'south_port'], at: 10, stance: 'believe' });
    const c2 = know.record({ by: 'a', to: 'b', text: 'South port fire', tags: ['fire', 'south_port'], at: 20, stance: 'doubt' });
    const c3 = know.record({ by: 'a', to: 'b', text: 'North port salt tax', tags: ['salt', 'north_port'], at: 30, stance: 'refuted' });

    know.updateNote('b', c3, { read: true });

    // tags = OR
    assert.deepEqual(know.knownBy('b', { tags: ['salt', 'fire'] }).map(x => x.id), [c3, c2, c1]);
    // allTags = AND
    assert.deepEqual(know.knownBy('b', { allTags: ['salt', 'south_port'] }).map(x => x.id), [c1]);
    // combined allTags AND tags
    assert.deepEqual(know.knownBy('b', { allTags: ['south_port'], tags: ['salt', 'fire'] }).map(x => x.id), [c2, c1]);

    assert.deepEqual(know.knownBy('b').map(x => x.id), [c3, c2, c1]);
    assert.deepEqual(know.knownBy('b', { sort: 'unread-first' }).map(x => x.id), [c2, c1, c3]);
    assert.deepEqual(know.knownBy('b', { stances: ['believe', 'doubt'] }).map(x => x.id), [c2, c1]);
    assert.deepEqual(know.knownBy('b', { excludeStances: ['refuted'] }).map(x => x.id), [c2, c1]);
    assert.deepEqual(know.knownBy('b', { unreadOnly: true }).map(x => x.id), [c2, c1]);
    assert.deepEqual(know.knownBy('b', { limit: 2 }).map(x => x.id), [c3, c2]);
    assert.deepEqual(know.knownBy('b', { limit: 0 }), []);

    assert.throws(() => know.knownBy('b', { sort: 'oldest' }), RangeError);
    assert.throws(() => know.knownBy('b', { sort: () => 0 }), RangeError);
  });

  it('supports P1-1 cancelPending by seq, claimId, via, or single recipient to', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'guild', text: 'Raid south warehouse.', tags: ['salt', 'raid'], at: 24 });
    const s1 = know.share(c1, ['north_branch', 'east_branch'], { from: 'guild', via: 'courier', due: 48 });

    // Cancel only north_branch; east_branch still receives it
    assert.equal(know.cancelPending({ seq: s1.pendingSeq, to: 'north_branch' }), 1);
    const ev = know.deliver(48);
    assert.deepEqual(ev.map(e => e.actor), ['east_branch']);
    assert.deepEqual(know.knownBy('north_branch'), []);

    // Cancel entire pending entry and GC unreferenced claim
    const c2 = know.record({ by: null, to: 'north_branch', text: 'Intercepted letter', at: 50, due: 80, via: 'pigeon' });
    assert.equal(know.cancelPending({ claimId: c2, via: 'pigeon' }), 1);
    assert.deepEqual(know.deliver(80), []);
    assert.equal(Object.hasOwn(know.state.claims, String(c2)), false);
  });

  it('supports P1-2 onRehear callback for second-source corroboration while staying idempotent on deliver', () => {
    const know = createKnowledge();
    const cAmbush = know.record({
      by: 'driver_a',
      to: 'boss',
      text: 'Ambush in Red Canyon.',
      tags: ['canyon', 'ambush'],
      at: 30,
      stance: 'unsure',
    });

    const rehearHook = ({ note, from, at }) => {
      const prev = note.meta?.sources ?? [note.from];
      const sources = prev.includes(from) ? prev : [...prev, from];
      return {
        at,
        stance: sources.length >= 2 ? 'believe' : note.stance,
        meta: { ...note.meta, sources },
      };
    };

    const r2 = know.share(cAmbush, 'boss', { from: 'driver_b', at: 42, onRehear: rehearHook });
    assert.deepEqual(r2, { delivered: [], updated: ['boss'], skipped: [], scheduled: false, pendingSeq: null });

    const bossNote = know.knownBy('boss')[0];
    assert.equal(bossNote.stance, 'believe');
    assert.equal(bossNote.at, 42);
    assert.deepEqual(bossNote.meta, { sources: ['driver_a', 'driver_b'] });

    // Scheduled third corroboration via deliver(now, { onRehear })
    know.share(cAmbush, 'boss', { from: 'driver_c', due: 55 });
    const ev = know.deliver(55, { onRehear: rehearHook });
    assert.deepEqual(ev, [{ actor: 'boss', claimId: cAmbush, from: 'driver_c', via: null, at: 55, reheard: true }]);
    assert.deepEqual(know.knownBy('boss')[0].meta, { sources: ['driver_a', 'driver_b', 'driver_c'] });

    // Second deliver call does NOT re-trigger onRehear
    assert.deepEqual(know.deliver(55, { onRehear: rehearHook }), []);
  });

  it('supports P1-3 forget(actor, claimId?) including pinned notes, pending cleanup, and GC', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'informant', text: 'Secret dock code', at: 10, pinned: true });
    const c2 = know.record({ by: 'boss', to: 'informant', text: 'Shared order', at: 20, pinned: true });
    const c3 = know.record({ by: 'boss', to: ['informant', 'scout'], text: 'Pending memo', at: 25, due: 60 });

    // Forget single pinned note
    assert.equal(know.forget('informant', c1), 1);
    assert.equal(know.forget('informant', c1), 0);
    assert.equal(Object.hasOwn(know.state.claims, String(c1)), false);

    // Forget exited actor entirely: removes notes AND strips actor from pending
    assert.equal(know.forget('informant'), 1);
    assert.deepEqual(know.knownBy('informant'), []);
    assert.equal(Object.hasOwn(know.state.notes, 'informant'), false);

    // c2 still held by boss, so it survives
    assert.equal(Object.hasOwn(know.state.claims, String(c2)), true);

    // Pending c3 delivers only to scout, not forgotten informant
    const ev = know.deliver(60);
    assert.deepEqual(ev.map(e => e.actor), ['scout']);
    assert.deepEqual(know.knownBy('informant'), []);
    assert.ok(know.knownBy('scout').some(x => x.id === c3));
  });

  it('supports P1-4 optional co-present audience snapshot (with) that is never mutated by later shares', () => {
    const know = createKnowledge();
    const c1 = know.record({
      by: 'chief',
      to: ['a', 'b', 'c'],
      text: 'Cut off north harbor water tomorrow.',
      tags: ['water'],
      at: 50,
      via: 'council',
      revealAudience: true,
    });

    assert.deepEqual(know.knownBy('a')[0].with, ['chief', 'b', 'c']);
    assert.deepEqual(know.knownBy('chief')[0].with, ['a', 'b', 'c']);

    // Later private share NEVER modifies earlier `with` and does NOT expose `with` to new listener
    know.share(c1, 'outsider', { from: 'a', via: 'private', at: 55 });
    assert.deepEqual(know.knownBy('a')[0].with, ['chief', 'b', 'c']);
    assert.equal('with' in know.knownBy('outsider')[0], false);
  });

  it('supports P0-2 updateNote with perceived: null restoring claim.text while preserving explicit note tags/meta', () => {
    const know = createKnowledge();
    const cCipher = know.record({
      by: 'enemy',
      to: 'player',
      text: 'Smugglers pass Well 3 at midnight.',
      tags: ['smuggle', 'well_3'],
      meta: { well: 3 },
      at: 100,
      perceived: 'White camel drinks three springs.',
      perceivedTags: ['cipher'],
      perceivedMeta: { cipherId: 'A7' },
    });

    // Encoded view
    const before = know.knownBy('player')[0];
    assert.equal(before.text, 'White camel drinks three springs.');
    assert.deepEqual(before.tags, ['cipher']);
    assert.deepEqual(before.meta, { cipherId: 'A7' });

    // Decode text only: text restores, explicit note.tags & note.meta remain until explicitly cleared
    assert.equal(know.updateNote('player', cCipher, { perceived: null }), true);
    const decoded = know.knownBy('player')[0];
    assert.equal(decoded.text, 'Smugglers pass Well 3 at midnight.');
    assert.deepEqual(decoded.tags, ['cipher']);
    assert.deepEqual(decoded.meta, { cipherId: 'A7' });

    // Clearing explicit note tags/meta restores claim tags/meta
    know.updateNote('player', cCipher, { perceivedTags: null, perceivedMeta: null });
    const full = know.knownBy('player')[0];
    assert.deepEqual(full.tags, ['smuggle', 'well_3']);
    assert.deepEqual(full.meta, { well: 3 });
  });

  it('enforces P2-2: rejects non-persistable options (onReceive, onRehear, share at) when due is set', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'a', text: 'Hello', at: 10 });

    assert.throws(() => know.share(c1, 'b', { due: 50, onReceive: () => {} }), TypeError);
    assert.throws(() => know.share(c1, 'b', { due: 50, onRehear: () => {} }), TypeError);
    assert.throws(() => know.share(c1, 'b', { due: 50, at: 20 }), TypeError);
    assert.throws(() => know.record({ by: 'a', to: 'b', text: 'Hi', due: 50, onReceive: () => {} }), TypeError);
    assert.throws(() => know.record({ by: 'a', to: 'b', text: 'Hi', due: 50, onRehear: () => {} }), TypeError);
  });

  it('updateNote modifies only an existing note and never creates one for an unheard claim', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'a', to: 'b', text: 'Rumor', at: 10 });

    assert.equal(know.updateNote('c', c1, { stance: 'know_false' }), false);
    assert.deepEqual(know.knownBy('c'), []);

    assert.equal(know.updateNote('b', c1, { stance: 'doubt', read: true, pinned: true }), true);
    const note = know.knownBy('b')[0];
    assert.equal(note.stance, 'doubt');
    assert.equal(note.read, true);
    assert.equal(note.pinned, true);
  });

  it('whoKnows and trace work for GM/rule logic without mutating state', () => {
    const know = createKnowledge();
    const c1 = know.record({ by: 'heir', to: ['maid', 'lawyer'], text: 'She took the key.', at: 100, byStance: 'fabricated', stance: 'unsure' });
    know.updateNote('maid', c1, { stance: 'believe' });
    const c2 = know.record({ by: 'maid', to: 'butler', derivedFrom: c1, text: 'She burned the will!', at: 110, stance: 'believe' });
    const c3 = know.record({ by: 'butler', to: 'cook', derivedFrom: c2, text: 'The study caught fire!', at: 120 });

    assert.deepEqual(know.whoKnows(c1).map(x => x.actor), ['heir', 'lawyer', 'maid']);
    assert.deepEqual(know.whoKnows(c1, { stance: 'believe' }).map(x => x.actor), ['maid']);
    assert.deepEqual(know.whoKnows(999), []);

    const chain = know.trace(c3);
    assert.deepEqual(chain.map(x => x.id), [c1, c2, c3]);
    assert.equal(chain[0].by, 'heir');
    assert.equal(chain[1].by, 'maid');
    assert.equal(chain[2].by, 'butler');
    assert.deepEqual(know.trace(999), []);
  });

  it('enforces maxNotes (preserving pinned, evicting read-first then oldest), maxAge, and dead-claim GC', () => {
    const know = createKnowledge({ limits: { maxNotes: 2, maxAge: 100 } });
    const c1 = know.record({ by: 'a', to: 'b', text: 'Pinned secret', at: 10, pinned: true });
    const c2 = know.record({ by: 'a', to: 'b', text: 'Second note', at: 20 });
    const c3 = know.record({ by: 'a', to: 'b', text: 'Third note', at: 30 });
    assert.deepEqual(know.knownBy('b').map(x => x.id), [c3, c1]);

    know.updateNote('b', c3, { read: true });
    const c4 = know.record({ by: 'a', to: 'b', text: 'Fourth note', at: 40 });
    assert.deepEqual(know.knownBy('b').map(x => x.id), [c4, c1]);

    know.deliver(200);
    assert.deepEqual(know.knownBy('b').map(x => x.id), [c1]);
    assert.equal(Object.hasOwn(know.state.claims, String(c2)), false);
    assert.equal(Object.hasOwn(know.state.claims, String(c3)), false);
    assert.equal(Object.hasOwn(know.state.claims, String(c4)), false);
    assert.equal(Object.hasOwn(know.state.claims, String(c1)), true);
  });

  it('round-trips through plain JSON cleanly and replays identically', () => {
    const know = createKnowledge({ limits: { maxNotes: 8, maxAge: 2880 } });
    const c1 = know.record({ by: 'baker', text: 'Price rose.', tags: ['market'], at: 100 });
    know.share(c1, ['miller', 'potter'], { from: 'baker', via: 'square', due: 200 });

    const serialized = JSON.stringify(know.state);
    const restored = createKnowledge({ state: JSON.parse(serialized) });

    const hook = ({ actor }) => ({ stance: actor === 'miller' ? 'believe' : 'doubt' });
    const ev1 = know.deliver(200, { onReceive: hook });
    const ev2 = restored.deliver(200, { onReceive: hook });

    assert.deepEqual(ev1, ev2);
    assert.deepEqual(know.state, restored.state);
    assert.deepEqual(know.knownBy('miller'), restored.knownBy('miller'));
  });

  it('rejects forbidden keys (truth, secretTruth, systemPrompt, prototype keys) and oversized meta', () => {
    const know = createKnowledge();
    const before = JSON.stringify(know.state);

    for (const key of ['truth', 'secretTruth', 'groundTruth', 'systemPrompt', 'worldbook', 'lorebook', 'preset', 'definition', 'regex', 'regexes']) {
      assert.throws(() => know.record({ by: 'a', text: 'Hi', [key]: true }), TypeError);
      assert.throws(() => know.record({ by: 'a', text: 'Hi', meta: { [key]: 'x' } }), TypeError);
    }
    assert.throws(() => know.record({ by: '__proto__', text: 'Hi' }), TypeError);
    assert.throws(() => know.record({ by: 'a', to: 'constructor', text: 'Hi' }), TypeError);
    assert.throws(() => know.record({ by: 'a', text: '   ' }), TypeError);
    assert.throws(() => know.record({ by: 'a', text: 'Hi', meta: { big: 'x'.repeat(600) } }), RangeError);
    assert.throws(() => createKnowledge({ state: { v: 2 } }), TypeError);

    assert.equal(JSON.stringify(know.state), before);
  });

  it('handles 100 actors x 1,000 claims accurately and quickly', () => {
    const know = createKnowledge();
    const tagsPool = ['study', 'hall', 'garden', 'key', 'letter', 'wax', 'coat', 'clock', 'tea', 'window'];
    for (let i = 1; i <= 1000; i++) {
      know.record({
        by: `a${i % 100}`,
        to: [`a${(i + 1) % 100}`, `a${(i + 2) % 100}`],
        text: `Claim number ${i}`,
        tags: [tagsPool[i % 10], tagsPool[(i + 3) % 10]],
        at: 1000 + i,
      });
    }
    const t0 = performance.now();
    const res = know.knownBy('a0', { allTags: ['study'] });
    const who = know.whoKnows(42);
    const elapsed = performance.now() - t0;

    assert.ok(res.length > 0);
    assert.equal(who.length, 3);
    assert.ok(elapsed < 50, `Expected fast query, got ${elapsed}ms`);
  });

  it('rolls back state in-place (preserving state reference) if onReceive/onRehear throws or returns invalid data in deliver, record, or share', () => {
    // 1) deliver() with throwing onReceive & invalid return value
    {
      const know = createKnowledge();
      const stateRef = know.state;
      know.record({ by: 'a', to: 'b', text: 'xb', due: 5 });
      know.record({ by: 'a', to: 'c', text: 'xc', due: 5 });
      const before = JSON.stringify(know.state);

      // Throws on first item
      assert.throws(() => know.deliver(6, { onReceive() { throw new Error('author bug'); } }), /author bug/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      // Throws on second item (after first item would have been delivered)
      assert.throws(() => know.deliver(6, {
        onReceive({ actor }) { if (actor === 'c') throw new Error('second bug'); return { stance: 'believe' }; },
      }), /second bug/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      // Returns invalid patch (forbidden key / empty stance) on second item
      assert.throws(() => know.deliver(6, {
        onReceive({ actor }) { return actor === 'c' ? { truth: true } : { stance: 'believe' }; },
      }), TypeError);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      // Fixed hook delivers all 2 cleanly, with no duplicates
      const delivered = know.deliver(6, { onReceive: () => ({ stance: 'believe' }) });
      assert.equal(delivered.length, 2);
      assert.equal(know.knownBy('b').length, 1);
      assert.equal(know.knownBy('c').length, 1);
      assert.deepEqual(know.deliver(6), []);
    }

    // 2) deliver() with throwing / invalid onRehear
    {
      const know = createKnowledge();
      const stateRef = know.state;
      const cid = know.record({ by: 'a', to: ['b', 'c'], text: 'intel', at: 1 });
      know.share(cid, ['b', 'c'], { from: 'd', due: 10 });
      const before = JSON.stringify(know.state);

      assert.throws(() => know.deliver(10, {
        onRehear({ actor }) {
          if (actor === 'c') throw new Error('rehear boom');
          return { stance: 'believe' };
        },
      }), /rehear boom/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      assert.throws(() => know.deliver(10, {
        onRehear({ actor }) {
          return actor === 'c' ? { stance: '' } : { stance: 'believe' };
        },
      }), TypeError);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      const ev = know.deliver(10, { onRehear: () => ({ stance: 'believe' }) });
      assert.equal(ev.length, 2);
      assert.equal(know.knownBy('b')[0].stance, 'believe');
      assert.equal(know.knownBy('c')[0].stance, 'believe');
    }

    // 3) record() with throwing / invalid onReceive on 2nd recipient
    {
      const know = createKnowledge();
      const stateRef = know.state;
      const before = JSON.stringify(know.state);

      assert.throws(() => know.record({
        by: 'a',
        to: ['b', 'c'],
        text: 'x',
        onReceive({ actor }) { if (actor === 'c') throw new Error('record bug'); },
      }), /record bug/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);
      assert.equal(know.knownBy('a').length, 0);
      assert.equal(know.knownBy('b').length, 0);
      assert.equal(know.knownBy('c').length, 0);

      assert.throws(() => know.record({
        by: 'a',
        to: ['b', 'c'],
        text: 'x',
        onReceive({ actor }) { return actor === 'c' ? 'not-an-object' : { stance: 'believe' }; },
      }), TypeError);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before);

      // Retry succeeds with clean id=1 and all 3 characters updated
      const id = know.record({ by: 'a', to: ['b', 'c'], text: 'x', onReceive: () => ({ stance: 'believe' }) });
      assert.equal(id, 1);
      assert.equal(know.knownBy('a').length, 1);
      assert.equal(know.knownBy('b').length, 1);
      assert.equal(know.knownBy('c').length, 1);
    }

    // 4) share() with throwing / invalid onReceive and onRehear
    {
      const know = createKnowledge();
      const stateRef = know.state;
      const cid = know.record({ by: 'a', text: 'secret', at: 1 });
      const before1 = JSON.stringify(know.state);

      assert.throws(() => know.share(cid, ['b', 'c'], {
        from: 'a',
        at: 2,
        onReceive({ actor }) { if (actor === 'c') throw new Error('share bug'); return { stance: 'believe' }; },
      }), /share bug/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before1);
      assert.equal(know.knownBy('b').length, 0);

      assert.throws(() => know.share(cid, ['b', 'c'], {
        from: 'a',
        at: 2,
        onReceive({ actor }) { return actor === 'c' ? { stance: '   ' } : { stance: 'believe' }; },
      }), TypeError);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before1);

      const ok = know.share(cid, ['b', 'c'], { from: 'a', at: 2, onReceive: () => ({ stance: 'unsure' }) });
      assert.deepEqual(ok.delivered, ['b', 'c']);

      // Now test onRehear rollback in share()
      const before2 = JSON.stringify(know.state);
      assert.throws(() => know.share(cid, ['b', 'c'], {
        from: 'd',
        at: 3,
        onRehear({ actor }) { if (actor === 'c') throw new Error('share rehear bug'); return { stance: 'believe' }; },
      }), /share rehear bug/);
      assert.equal(know.state, stateRef);
      assert.equal(JSON.stringify(know.state), before2);
      assert.equal(know.knownBy('b')[0].stance, 'unsure');

      const ok2 = know.share(cid, ['b', 'c'], { from: 'd', at: 3, onRehear: () => ({ stance: 'believe' }) });
      assert.deepEqual(ok2.updated, ['b', 'c']);
      assert.equal(know.knownBy('b')[0].stance, 'believe');
      assert.equal(know.knownBy('c')[0].stance, 'believe');
    }
  });
});
