# Deterministic RNG, dice, decks, and daily seeds

This component (`community/game-rng-kit`) provides reproducible randomness utilities for game and story cards: weighted loot tables, soft and hard pity counters (gradually raising drop odds after misses until a guaranteed hit), RPG dice formulas, auto-reshuffling pure-JSON card decks, and UTC daily challenge seeds. Every helper produces the exact same sequence from the same seed, so reloading or replaying a run never changes a player's hand or drops.

The library has zero external dependencies, touches no DOM, and uses the same FNV-1a and mulberry32 algorithm as `official/game-core` so you can pass `ctx.rng` directly inside commands.

**When to use it**: Choose this whenever your card needs deterministic weighted picks, pity counters, dice expressions (`2d6+3`, `2d20kh1`, `4d6dl1`), draw/discard card piles, or a shared daily challenge seed. If you want a visual dice-rolling check card with hidden target difficulty for chat adventures, install `community/chat-check-roll` instead (which already includes this library).

![Deterministic dice formulas, weighted picks, pity counters, and card decks in community/game-rng-kit.](media/cover.webp)

*Deterministic dice formulas, weighted picks, pity counters, and card decks in `community/game-rng-kit`.*

## Install

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

This component has no dependency on `official/game-core`. After running the second command, give `dist/index.mjs` a short key (such as `game-rng-kit`) in your asset manifest.

## Minimal example

```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, dailySeed } =
  await import(url('game-rng-kit'));

// Inside a game-core command.apply(draft, args, { rng }):
const check = rollDice(rng, '2d6+3');
const drop = weightedPick(rng, [
  { item: 'potion', weight: 70 },
  { item: 'relic', weight: 30 },
]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;

const deck = createDeck(['strike', 'guard', 'spark', 'focus'], rng);
const { drawn, reshuffled } = drawCards(deck, 3, rng);
const todaySeed = dailySeed('2026-12-18'); // 'daily:2026-12-18'
```

## API

### Seeds and random selection

| Function | Returns | Description |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | Creates a standalone deterministic RNG stream matching `official/game-core` |
| `forkSeed(baseSeed, salt)` | `string` | Derives a collision-free hashed sub-seed for an independent subsystem without echoing raw inputs |
| `dailySeed(utcDateStr?)` | `string` | Returns `'daily:YYYY-MM-DD'` in UTC (validates calendar dates when an explicit string is passed) |
| `weightedPick(rng, items)` | `T` | Picks one item from `[{ item, weight }]`, skipping `0`-weight entries (throws if total weight `<= 0`) |
| `shuffle(rng, list)` | `T[]` | Returns a shuffled copy using Fisher-Yates without mutating `list` |
| `sample(rng, list, count)` | `T[]` | Picks `count` unique items without replacement and without mutating `list` |

### Dice expressions and pity rolls

| Function | Returns | Description |
|---|---|---|
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | Parses and validates dice notation without consuming numbers from `rng` |
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | Evaluates RPG formulas including `d20`, `2d6+3`, `2d20kh1`, `2d20kl1`, `4d6dl1`, `4d6dh1`, and `1d8+1d4-1` |
| `pityRoll(rng, options)` | `{ hit, nextStreak, rate }` | Rolls against `baseRate`, ramps linearly from `softPityAt`, guarantees a hit at `hardPityAt`, and resets `nextStreak` to `0` on hit |

### Pure-JSON card decks

| Function | Returns | Description |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | Creates a JSON-serializable deck state (shuffles `draw` when `rng` is provided) |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | Draws up to `count` cards into `hand` in place, automatically reshuffling `discard` into `draw` when empty |
| `discardCard(deck, index, exhaust?)` | `T \| null` | Moves `deck.hand[index]` to `discard`, or permanently to `exhaust` when `exhaust` is `true` |

## FAQ

**Inside an `official/game-core` command, should I call `createSeededRng` or pass `ctx.rng`?**
Pass `ctx.rng` directly into `rollDice`, `weightedPick`, `pityRoll`, and `drawCards`. Creating a fresh RNG inside a command resets the sequence on every call, whereas advancing `ctx.rng` keeps action replays deterministic.

**Can I use the same `rng` for particle bursts or sound pitch variations?**
Keep visual and audio variations on a separate stream such as `createSeededRng('fx')`. Reading `ctx.rng` from rendering or animation callbacks alters the gameplay stream when frames drop or a save reloads.

**Can `createDeck` objects live directly inside `game.state`?**
Yes, as long as each card item you pass in (strings, IDs, or plain objects) is JSON-serializable. `draw`, `hand`, `discard`, and `exhaust` are plain arrays with no class prototypes or hidden closures.

**How do I keep a daily challenge replayable on future days?**
Record the explicit UTC date string (for example `'2026-12-18'`) in your initial seed or start-match command arguments and pass it to `dailySeed(dateStr)`. Calling `dailySeed()` with no argument reads the current UTC clock, which changes the next day.
