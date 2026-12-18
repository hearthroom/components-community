# Deterministic RNG, Dice, Decks & Daily Seeds (`community/game-rng-kit`)

## 1. When to use / Do NOT use
- **Use when:** A game or text-adventure card needs reproducible weighted loot/skill picks, soft/hard pity rolls, RPG dice formulas (`2d6+3`, `2d20kh1`, `4d6dl1`), pure-JSON draw/hand/discard/exhaust decks, sub-seed splitting, or globally matching UTC daily challenge seeds.
- **Do NOT use when:** You need a visual dice-rolling UI card with hidden-DC checks and prompt formatting for chat — use `community/chat-check-roll` (which builds on this library). Inside `official/game-core` commands, pass `ctx.rng` directly instead of creating a new PRNG.

## 2. Minimal wiring (copy-paste ready)
```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, discardCard, dailySeed, createSeededRng } =
  await import(game.assets.url('game-rng-kit'));

// Inside a game-core command.apply(draft, args, { rng }):
const roll = rollDice(rng, '2d6+3');
const loot = weightedPick(rng, [{ item: 'gold', weight: 70 }, { item: 'relic', weight: 30 }]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;
const { drawn, reshuffled } = drawCards(draft.deck, 3, rng);

// Outside game-core (or for a daily run seed):
const fxRng = createSeededRng(dailySeed('2026-12-17'));
```

## 3. Core API
- `createSeededRng(seed: string) -> { next(), int(maxExclusive) }` — UTF-8 FNV-1a + mulberry32 stream matching `official/game-core`.
- `forkSeed(baseSeed: string, salt: string) -> string` — collision-free hashed sub-seed (never echoes raw inputs).
- `dailySeed(utcDateStr?: string) -> string` — `'daily:YYYY-MM-DD'` UTC challenge seed (validates real calendar dates).
- `weightedPick(rng, [{ item, weight }]) -> item` — skips `weight === 0`; throws if total weight <= 0.
- `shuffle(rng, list) -> copy[]` — non-mutating Fisher-Yates shuffle.
- `sample(rng, list, count) -> picked[]` — unique elements without replacement, non-mutating.
- `parseDiceExpr(expr) -> { expr, terms, modifier }` — validates dice notation without consuming `rng`.
- `rollDice(rng, expr) -> { total, rolls, kept, dropped, modifier, expr }` — supports `d20`, `2d6+3`, `2d20kh1`, `2d20kl1`, `4d6dl1`, `4d6dh1`, multi-term (`1d8+1d4-1`).
- `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt }) -> { hit, nextStreak, rate }` — linear ramp from `softPityAt`, guaranteed hit at `hardPityAt`.
- `createDeck(cards, rng?) -> { draw, hand, discard, exhaust }` — pure-JSON deck state.
- `drawCards(deck, count, rng) -> { drawn, reshuffled }` — mutates `deck` in place; auto-reshuffles `discard` into `draw`; `exhaust` never returns.
- `discardCard(deck, index, exhaust?) -> card | null` — moves `deck.hand[index]` to `discard` or `exhaust`.

## 4. Non-negotiable rules & gotchas
1. **Keep replay determinism:** Inside `game-core` `command.apply`, always pass `ctx.rng`; never use `Math.random()` or `Date.now()`.
2. **Isolate presentation randomness:** Visual effects, particles, or sound variations must use a separate `createSeededRng('fx')`, never `ctx.rng`.
3. **Deck purity:** Store only JSON-serializable values in `DeckState` so `game-core` snapshots and replay hashes stay exact.
4. **Daily seeds across timezones:** Pass an explicit `'YYYY-MM-DD'` string into `game-core` initial seed or command args so replays stay identical on later days.
5. **Local preview:** Run `hearthroom game preview <card-dir>` to verify your card on phone (`390x844`) and desktop (`1440x900`) with zero console errors.
