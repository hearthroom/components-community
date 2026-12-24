# Random draws, dice and decks

A set of functions for random results: weighted draws, dice, shuffles, card decks and daily seeds. The same seed always gives the same results, so a page reload or a replay changes nothing.

It only does the math. It draws nothing on screen and saves nothing; your card decides how to show the result and where to keep it.

**When to use it**: Loot, card draws, decks, dice formulas, or a daily challenge that is the same for everyone. To show a dice roll in the chat, use `community/chat-check-roll` instead. It already includes these functions.

![A demo page rolling dice, drawing loot and dealing cards with game-rng-kit](media/cover.webp)

*A demo page rolling dice, drawing loot and dealing cards with game-rng-kit*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

Then connect three files. You do this once per card, not once per component.

1. `rules.json`: if the card has none, use the whole file from the minimal example. If it has one, add the `game-launch` rule to `rules` and set `pageMode` to `sandbox`. If it was `classic`, check your existing styles afterwards.
2. `welcome.md`: add a line with `⟦hearthroom-game-launch⟧`. Players do not see it. Add it to each alternate opening too.
3. `assets/game/main.mjs`: your code, written like the minimal example. If the example also has files in `contexts/` or a tool for `card.json`, add those too.

When the files are in place, refresh the asset list and open the preview. Do this again whenever you add, change or remove a file under `assets/`:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

The error `Cannot read properties of undefined (reading 'url')` means the asset list has not been refreshed. If the opening shows `⟦hearthroom-game-launch⟧`, first make sure `rules.json` has the `game-launch` rule, then refresh the asset list. Check an existing card with `hearthroom card check`; `game check` is only for cards made with `game init`.

New to the `hearthroom` command? See the [install guide](https://cli.hearthroom.club/guides/install/).

## Minimal example

These steps start from an empty folder and give you something running in the local preview. No credits are used.

**1. Create a card and install the component.**

```sh
hearthroom game init my-game --engine dom --language en
hearthroom component add community/game-rng-kit --dir my-game
```

**2. Replace the whole of `my-game/rules.json`.** This rule starts your code and only needs to be written once.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, use }) {
  const { createSeededRng, rollDice, weightedPick, createDeck, drawCards } = await use('game-rng-kit');
  const rng = createSeededRng('demo-1');
  const deck = createDeck(['Slash', 'Block', 'Spark', 'Focus'], rng);

  sdk.stage.open('full');
  const show = (text) => {
    const line = document.createElement('p');
    line.textContent = text;
    sdk.stage.el().append(line);
  };

  show('2d6+3 → ' + rollDice(rng, '2d6+3').total);
  show('Loot → ' + weightedPick(rng, [{ item: 'Potion', weight: 70 }, { item: 'Relic', weight: 30 }]));
  show('Draw three → ' + drawCards(deck, 3, rng).drawn.join(','));
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** Three lines: `2d6+3 → 12`, `Loot → Relic` and `Draw three → Block, Slash, Spark`. They stay the same after a reload. Change `demo-1` to other text to get different results.

## API

### Seeds

| Function | Returns | Description |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | Makes a random source from a text seed. `next()` returns a decimal from 0 up to but not including 1; `int(n)` returns a whole number from 0 to n−1. |
| `forkSeed(baseSeed, salt)` | `string` | Makes a second seed from the first, so separate systems do not affect each other. |
| `dailySeed(date?)` | `string` | Returns `daily:YYYY-MM-DD`. Without a date it uses today’s UTC date. |

### Draws

| Function | Returns | Description |
|---|---|---|
| `weightedPick(rng, items)` | The chosen `item` | `items` is `[{ item, weight }]`. A higher weight is drawn more often; a weight of 0 is never drawn. |
| `shuffle(rng, list)` | A new array | Returns a shuffled copy and leaves the original as it was. |
| `sample(rng, list, count)` | A new array | Takes `count` elements from different positions and leaves the original as it was. |
| `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt })` | `{ hit, nextStreak, rate }` | A draw with a guarantee. `streak` is the number of misses in a row before this draw. The chance climbs from draw `softPityAt`, and draw `hardPityAt` always hits. Leave out `softPityAt` for the guarantee alone. Keep `nextStreak` for the next draw. |

### Dice

| Function | Returns | Description |
|---|---|---|
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | Accepts `d20`, `2d6+3`, `1d8+1d4-1`, and keep or drop rules: `2d20kh1` keeps the highest, `2d20kl1` keeps the lowest, `4d6dl1` drops the lowest, `4d6dh1` drops the highest. |
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | Checks a formula without rolling. |

### Card decks

| Function | Returns | Description |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | Makes a deck. With `rng` it is shuffled first; without, the order stays. |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | Moves cards to `hand`, changing `deck` directly. When the draw pile runs out, `discard` is shuffled back in. When both are empty you get as many cards as there were. |
| `discardCard(deck, index, exhaust?)` | The removed card, or `null` | Moves the card at `index` (counting from 0) from the hand to `discard`. Pass `true` as the third argument to move it to `exhaust`, which is never shuffled back. |

`rng` is always required. Inside a `game-core` command, pass the `rng` the command receives. Anywhere else, make one with `createSeededRng`.

## Errors

Wrong arguments throw a `TypeError` or `RangeError` straight away. The message starts with `game-rng-kit:`. Common ones:

| Message | Cause and fix |
|---|---|
| `expected an RngLike object` | `rng` is missing or is something else. The first argument must come from `createSeededRng` or from `game-core`. For `drawCards`, `rng` is the third argument. |
| `seed must be a string` | The seed must be text. Turn numbers into strings first. |
| `total weight must be … greater than 0` | Every option has a weight of 0. At least one must be higher. |
| `sample count must be an integer between 0 and …` | You asked for more than the list holds. Use `Math.min(count, list.length)`. |
| `invalid dice term`, `malformed dice expression` | The dice formula is wrong. If players type formulas, try `parseDiceExpr` first and catch the error. |
| `softPityAt must be … between 1 and hardPityAt` | The chance cannot start to climb later than the guaranteed draw. |
| `dailySeed expects strict YYYY-MM-DD format` | Write the date as `2026-12-18`. It must be a real date. |

`discardCard` does not throw when there is no such card. It returns `null`.

## Limits and FAQ

**Do I still need my own random source with `game-core`?**
No. Pass in the `rng` your command receives. A new one made inside a command starts over every time, so the results repeat.

**Can animation and sound share the same `rng`?**
No. Every extra number the screen takes changes what happens next in the game. Make a separate one, such as `createSeededRng('fx')`.

**Can I save a deck?**
Yes. A deck is a plain object, as long as your cards can be turned into JSON.

**Will a daily challenge change if it is replayed tomorrow?**
Save the date when the run starts and pass it to `dailySeed(date)`. Without a date, tomorrow gives a different seed.

**Are there limits on dice?**
Up to 1,000 dice and 1,000,000 sides per term, and 16 terms in one formula.
