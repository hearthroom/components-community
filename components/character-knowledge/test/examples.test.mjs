import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runMarketTownExample } from '../examples/market-town.mjs';
import { runSnowboundManorExample } from '../examples/snowbound-manor.mjs';

describe('character-knowledge runnable examples', () => {
  it('runs the neutral Harbor Market Town example end-to-end', () => {
    const r = runMarketTownExample();
    assert.equal(r.cancelledFerry, 1);
    assert.deepEqual(r.day1Delivered.map(e => e.actor), ['baker', 'miller']);
    assert.deepEqual(r.potterDay1Known, []);
    assert.deepEqual(r.aware.map(a => a.actor), ['miller', 'baker', 'courier']);
    assert.deepEqual(r.trustDeltas, [
      { actor: 'miller', delta: -1 },
      { actor: 'courier', delta: -1 },
    ]);
    assert.equal(r.bakerPrompt.length, 1);
    assert.equal(r.bakerPrompt[0].id, r.fixId);
    assert.equal(r.bakerPrompt[0].ref, r.boastId);
    assert.deepEqual(r.bakerWheatManifest.map(x => x.id), [r.fixId]);
    assert.ok(r.savedBytes < 4096);
    assert.deepEqual(r.afterDay6Baker, []);
  });

  it('runs the Snowbound Manor 4-beat mystery example end-to-end', () => {
    const r = runSnowboundManorExample();

    // Beat 1: fail-closed mishearing before explicit perceivedTags
    assert.equal(r.butlerFailClosed.length, 1);
    assert.equal(r.butlerFailClosed[0].text, 'There was movement in the study at 20:00.');
    assert.deepEqual(r.butlerFailClosed[0].tags, []);
    assert.equal('meta' in r.butlerFailClosed[0], false);

    // Beat 2 & 3: doctor recall, butler recall, unattributed origin, distortion chain, corroboration, bait
    assert.deepEqual(r.doctorRecall.map(x => x.id), [r.ids.c1]);
    assert.deepEqual(r.butlerRecall.map(x => x.id), [r.ids.c4, r.ids.c2]);
    assert.equal(r.butlerRecall[0].from, 'maid');
    assert.equal(r.butlerRecall[0].origin, null);
    assert.deepEqual(r.distortionChain.map(x => x.id), [r.ids.c3, r.ids.c4]);
    assert.equal(r.distortionChain[0].by, 'heir');
    assert.equal(r.heirKnowsC1, false);
    assert.equal(r.heirBaitNote?.from, 'maid');
    assert.equal(r.heirBaitNote?.origin, null); // P0-1: bait relay never exposes 'player'!
    assert.equal(r.lawyerC1AfterCorroboration?.stance, 'believe');
    assert.deepEqual(r.lawyerC1AfterCorroboration?.meta, { corroboratedBy: ['player', 'doctor'] });

    // Beat 4: perjury stays in lawyer's memory with original co-present `with`, butler never gets c3, ally leaves cleanly
    assert.equal(r.butlerUpdateOnC3, false);
    const lawyerC3 = r.lawyerAfter.find(x => x.id === r.ids.c3);
    const lawyerC6 = r.lawyerAfter.find(x => x.id === r.ids.c6);
    assert.equal(lawyerC3?.stance, 'know_false');
    assert.deepEqual(lawyerC3?.with, ['heir', 'sister', 'maid']); // unaffected by later private share to ally
    assert.equal(lawyerC6?.ref, r.ids.c3);

    const butlerC6 = r.butlerAfter.find(x => x.id === r.ids.c6);
    assert.equal(butlerC6?.ref, null);
    assert.equal(r.butlerAfter.some(x => x.id === r.ids.c3), false);
    assert.equal(r.allyStanceBeforeLeave, 'believe');
    assert.equal(r.allyForgotten, 2);
    assert.deepEqual(r.allyAfterLeave, []);
  });
});
