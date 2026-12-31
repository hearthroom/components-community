// Neutral mystery example: Snowbound Manor (4 beats)
// Demonstrates witnessing, fail-closed mishearing, deliberate lies with co-present `with`,
// multi-hop hearsay with per-note `origin`, `onRehear` corroboration, bait traps,
// public exposure preserving perjury, and `forget()` cleanup on departure.
import { createKnowledge } from '../dist/index.mjs';

const LOUNGE = ['heir', 'sister', 'lawyer', 'maid'];
const SERVANTS = ['maid', 'butler'];
const ALL_GUESTS = ['player', 'heir', 'sister', 'doctor', 'maid', 'butler', 'lawyer', 'ally'];

export function runSnowboundManorExample() {
  // Ground truth stays strictly inside the game, never inside character-knowledge.
  const know = createKnowledge();

  // ── Beat 1 (20:50–21:05): Witnessing & Fail-Closed Mishearing ──
  const c1 = know.record({
    by: 'doctor',
    text: 'At 21:00, a figure in a dark coat entered the study.',
    tags: ['study', '21:00', 'dark_coat'],
    meta: { actualMinute: 1260 },
    at: 1260,
    via: 'witness',
    byStance: 'unsure',
    pinned: true,
  });

  // Butler mishears 21:00 as 20:00. With perceivedTags/perceivedMeta omitted, both stay stripped.
  const c2 = know.record({
    by: null,
    to: 'butler',
    text: 'There was movement in the study at 21:00.',
    tags: ['study', '21:00'],
    meta: { realHour: 21 },
    at: 1265,
    via: 'overheard',
    perceived: 'There was movement in the study at 20:00.',
    stance: 'believe',
  });
  const butlerFailClosed = know.knownBy('butler');
  know.updateNote('butler', c2, { perceivedTags: ['study', '20:00'] });

  // ── Beat 2 (21:30–21:45): Deliberate Lie (co-present `with`) & Embellished Relay ──
  const c3 = know.record({
    by: 'heir',
    to: LOUNGE,
    text: 'At 21:00, I saw my sister slip out of the study with the key!',
    tags: ['study', '21:00', 'sister', 'key'],
    at: 1290,
    via: 'lounge',
    byStance: 'fabricated',
    pinned: true,
    revealAudience: true, // Everyone in the lounge sees who else was present at 21:30
    onReceive: ({ actor }) => {
      if (actor === 'sister') return { stance: 'know_false', pinned: true };
      if (actor === 'lawyer') return { stance: 'unsure', pinned: true };
      return { stance: 'believe' }; // maid
    },
  });

  // Maid tells butler an embellished version without naming who started it (origin defaults to null).
  const c4 = know.record({
    by: 'maid',
    to: SERVANTS,
    derivedFrom: c3,
    text: 'Word is the sister stole the key and burned the will!',
    tags: ['study', 'sister', 'key', 'will'],
    at: 1305,
    via: 'servants',
    stance: 'believe',
  });

  // ── Beat 3 (22:15–22:45): Interrogation, Private Sharing, Corroboration, Bait ──
  const doctorRecall = know.knownBy('doctor', { allTags: ['study', '21:00'] });

  // Player learns c1 from doctor and privately tells lawyer, naming doctor as source.
  know.share(c1, 'player', { from: 'doctor', via: 'interrogation', at: 1335, stance: 'believe', pinned: true });
  know.share(c1, 'lawyer', { from: 'player', origin: 'doctor', via: 'private', at: 1340, stance: 'unsure', pinned: true });

  // Doctor later corroborates c1 directly to lawyer -> onRehear flips lawyer to believe & tracks sources.
  know.share(c1, 'lawyer', {
    from: 'doctor',
    at: 1345,
    onRehear: ({ note, from, at }) => ({
      at,
      stance: 'believe',
      meta: { ...(note.meta ?? {}), corroboratedBy: [note.from, from] },
    }),
  });

  // Lawyer cross-checks c1 (dark coat at 21:00) against c3 (sister wore cream shawl) -> flips to doubt.
  know.updateNote('lawyer', c3, { stance: 'doubt' });

  const butlerRecall = know.knownBy('butler', { tags: ['study', '20:00', 'key', 'will'] });
  const distortionChain = know.trace(c4);

  // Player plants fake bait privately with maid; maid repeats it in the lounge WITHOUT naming player.
  // Fail-closed P0-1: share() relay sets origin: null so heir never learns player planted the bait!
  const c5 = know.record({
    by: 'player',
    to: 'maid',
    text: 'I found fresh mud footprints outside the study window.',
    tags: ['study', 'window', 'mud'],
    at: 1365,
    via: 'private',
    byStance: 'fabricated',
    stance: 'believe',
  });
  know.share(c5, LOUNGE, { from: 'maid', via: 'lounge', at: 1370, stance: 'believe' });

  // Loyal ally heard c3 privately earlier (does NOT mutate lawyer's 21:30 `with` snapshot).
  know.share(c3, 'ally', { from: 'heir', via: 'corridor', at: 1310, stance: 'believe' });

  // ── Beat 4 (23:00): Great Hall Exposure (Perjury Preserved) & Guest Departure ──
  const c6 = know.record({
    by: 'player',
    to: ALL_GUESTS,
    ref: c3,
    text: 'The heir has study sealing wax on his cuff; his 21:30 accusation was a lie.',
    tags: ['heir', 'sister', 'study', 'wax'],
    at: 1380,
    via: 'hall',
    stance: 'believe',
    pinned: true,
  });

  const butlerUpdateOnC3 = know.updateNote('butler', c3, { stance: 'know_false' });
  know.updateNote('lawyer', c3, { stance: 'know_false' });
  know.updateNote('maid', c3, { stance: 'know_false' });
  know.updateNote('butler', c4, { stance: 'know_false' });

  const allyStanceBeforeLeave = know.knownBy('ally').find(x => x.id === c3)?.stance;
  const heirBaitNote = know.knownBy('heir').find(x => x.id === c5);

  // Ally leaves the manor -> forget() clears ally's notes cleanly.
  const allyForgotten = know.forget('ally');

  return {
    ids: { c1, c2, c3, c4, c5, c6 },
    butlerFailClosed,
    doctorRecall,
    butlerRecall,
    distortionChain,
    butlerUpdateOnC3,
    heirKnowsC1: know.knownBy('heir').some(x => x.id === c1),
    heirBaitNote,
    lawyerC1AfterCorroboration: know.knownBy('lawyer').find(x => x.id === c1),
    lawyerAfter: know.knownBy('lawyer', { tags: ['heir', 'sister', 'study'] }),
    butlerAfter: know.knownBy('butler', { tags: ['heir', 'study'] }),
    allyStanceBeforeLeave,
    allyForgotten,
    allyAfterLeave: know.knownBy('ally'),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runSnowboundManorExample();
  console.log('Snowbound Manor example completed:', {
    distortionChainIds: result.distortionChain.map(x => x.id),
    heirKnowsC1: result.heirKnowsC1,
    heirBaitOrigin: result.heirBaitNote?.origin,
    lawyerC3With: result.lawyerAfter.find(x => x.id === result.ids.c3)?.with,
    allyStanceBeforeLeave: result.allyStanceBeforeLeave,
    allyForgotten: result.allyForgotten,
  });
}
