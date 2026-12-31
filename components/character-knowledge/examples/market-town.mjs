// Neutral daily-life example: Harbor Market Town
// Demonstrates private vs public events, scheduled circle delivery, cancelling an in-flight route,
// next-day manifest verification, tags (OR) + allTags (AND), and bounded memory with automatic expiry.
import { createKnowledge } from '../dist/index.mjs';

const toClock = (day, minute) => day * 1440 + minute;
const MARKET_SQUARE = ['courier', 'baker', 'miller'];

export function runMarketTownExample() {
  const relations = {
    courier: { trust: 1, defaultStance: 'believe' },
    baker: { trust: -1, defaultStance: 'doubt' },
    miller: { trust: 2, defaultStance: 'believe' },
    potter: { trust: 0, defaultStance: 'unsure' },
  };
  // Objective world ledger lives in the game, NEVER inside character-knowledge.
  const harborShipments = { 2: { wheatSacks: 0 } };

  const know = createKnowledge({
    limits: { maxNotes: 8, maxAge: 2 * 1440 },
  });

  // 1) Anonymous gift to the courier: omit `to`, so only the courier knows.
  know.record({
    by: 'courier',
    text: 'Someone left a basket of fresh figs at the dock.',
    tags: ['gift', 'figs'],
    at: toClock(1, 540),
    via: 'witness',
  });

  // 2) Public parcel: courier witnesses it, game schedules afternoon delivery to the square.
  const parcelId = know.record({
    by: 'courier',
    text: 'The potter delivered two glazed pitchers to the bakery.',
    tags: ['delivery', 'pitchers'],
    at: toClock(1, 600),
    via: 'witness',
  });
  know.share(parcelId, MARKET_SQUARE, {
    from: 'courier',
    via: 'square',
    due: toClock(1, 840),
  });

  // Also schedule a ferry notice, then cancel it before delivery due to storm.
  const ferryId = know.record({
    by: 'courier',
    text: 'Evening ferry departs at dusk.',
    tags: ['ferry'],
    at: toClock(1, 620),
  });
  const ferrySched = know.share(ferryId, ['baker', 'potter'], {
    from: 'courier',
    via: 'ferry_bell',
    due: toClock(1, 840),
  });
  const cancelledFerry = know.cancelPending({ seq: ferrySched.pendingSeq });

  const day1Delivered = know.deliver(toClock(1, 840));

  // 3) Day 3 morning boast + afternoon delivery with game-owned trust stances.
  const boastId = know.record({
    by: 'miller',
    text: 'My barge shipped ten sacks of winter wheat last night!',
    tags: ['shipment', 'wheat'],
    at: toClock(3, 600),
    via: 'chat',
    byStance: 'believe',
  });
  know.share(boastId, MARKET_SQUARE, {
    from: 'miller',
    via: 'square',
    due: toClock(3, 840),
  });

  know.deliver(toClock(3, 840), {
    onReceive: ({ actor, claim }) => ({
      stance: claim.tags.includes('shipment')
        ? (relations[actor]?.trust < 0 ? 'doubt' : relations[actor]?.defaultStance ?? 'unsure')
        : 'unsure',
    }),
  });

  // 4) Day 4 morning manifest check against game-owned harborShipments.
  // Note: fixId carries its own 'wheat' tag explicitly (no implicit ref tag inheritance).
  const confirmed = (harborShipments[2]?.wheatSacks ?? 0) > 0;
  const aware = know.whoKnows(boastId);
  const fixId = know.record({
    by: null,
    to: aware.map(entry => entry.actor),
    text: confirmed ? 'The manifest confirms winter wheat shipped.' : 'The manifest shows no winter wheat shipped that night.',
    tags: ['manifest', 'wheat', confirmed ? 'verified' : 'refuted'],
    ref: boastId,
    at: toClock(4, 600),
    via: 'manifest',
    stance: 'know',
  });
  if (!confirmed) {
    for (const { actor } of aware) {
      know.updateNote(actor, boastId, { stance: 'refuted' });
    }
  }
  const trustDeltas = [];
  for (const { actor, stance } of aware) {
    if (confirmed || stance === 'believe') {
      const delta = confirmed ? 1 : -1;
      relations[actor].trust += delta;
      trustDeltas.push({ actor, delta });
    }
  }

  // 5) Pre-dialogue recall for the baker: OR (`tags`) + AND (`allTags`) queries.
  const bakerPrompt = know.knownBy('baker', {
    tags: ['wheat', 'pitchers'],
    excludeStances: ['refuted'],
    sort: 'unread-first',
    limit: 2,
  });
  const bakerWheatManifest = know.knownBy('baker', {
    allTags: ['manifest', 'wheat'],
  });
  for (const item of bakerPrompt) {
    know.updateNote('baker', item.id, { read: true });
  }

  // 6) Plain-JSON save round-trip and Day 6 expiry check.
  const savedJson = JSON.stringify(know.state);
  const restored = createKnowledge({ state: JSON.parse(savedJson) });
  restored.deliver(toClock(6, 700));

  return {
    cancelledFerry,
    day1Delivered,
    boastId,
    fixId,
    aware,
    trustDeltas,
    bakerPrompt,
    bakerWheatManifest,
    potterDay1Known: know.knownBy('potter'),
    savedBytes: new TextEncoder().encode(savedJson).length,
    afterDay6Baker: restored.knownBy('baker'),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runMarketTownExample();
  console.log('Market town example completed:', {
    cancelledFerry: result.cancelledFerry,
    day1Delivered: result.day1Delivered.length,
    bakerPromptIds: result.bakerPrompt.map(x => x.id),
    trustDeltas: result.trustDeltas,
    savedBytes: result.savedBytes,
    afterDay6Baker: result.afterDay6Baker.length,
  });
}
