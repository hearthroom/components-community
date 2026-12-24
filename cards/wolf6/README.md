# Werewolf, complete game

The full source of a Werewolf game card: one player at a table with 5 to 11 AI players, from the deal through the nights, speeches and votes to the final reveal. It is a whole card, not a part to add to another one.

The full source is in [`cards/wolf6`](https://github.com/hearthroom/components-community/tree/main/cards/wolf6). The “Repository” button on this page goes there too.

**When to use it**: you want to build a game where several AI players share a table and keep secrets, see how a finished game fits together, or make your own Werewolf rules. If you only need several AI players with separate memories, use `community/multi-context-table`.

![The vote, showing the role each player claims and how many suspect them](promo/vote.webp)

*The vote, showing the role each player claims and how many suspect them*

To try it first, press “Play the demo” on this page of the component library.

## Install

Download the repository:

```sh
git clone --depth 1 https://github.com/hearthroom/components-community
cd components-community
```

Werewolf is in the `cards/wolf6` folder. Downloading needs no sign-in and uses no credits.

`hearthroom component add community/wolf6` is not for whole cards: it only puts a license file in your card.

## Minimal example

Start with the rules; you do not need to open the game. You need Node.js 22 or later. In the `components-community` folder, create `boards.mjs` and paste:

```js
import { SIZES, levelsFor, boardOf, nightSteps } from './cards/wolf6/rules.mjs';

for (const seats of SIZES) {
  for (const level of levelsFor(seats)) {
    console.log(seats, level, boardOf(seats, level), nightSteps(seats, level).join(' > '));
  }
}
```

Run it:

```sh
node boards.mjs
```

It lists the roles for every table of 6 to 12 players at each difficulty, and the order of the night. A standard table of 6, for example, has two wolves, a seer, a witch, a hunter and a villager, and the night goes wolves, witch, seer.

To change a table, edit `BOARDS` in `cards/wolf6/rules.mjs`, save, and run it again. Then check your change with the tests that are already there:

```sh
node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs
```

These two finish quickly. The rest are also in `test/`, with names starting with `wolf6`; those starting with `wolf6-long` take minutes.

## API

### What each file does

| File | What it holds |
|---|---|
| [`rules.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/rules.mjs) | The rules: roles, night order, votes, who wins, and what each AI player may see. Nothing about the screen. |
| [`contexts`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/contexts) | Prompts and settings for each AI player and for the advisor. |
| [`app.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/app.mjs), [`model.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/model.mjs), [`facts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/facts.mjs), [`pages.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/pages.mjs) | Running the match: reads the state, remembers how far the player has read, handles taps, and asks the AI players to act. |
| [`view.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view.mjs), [`view-parts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view-parts.mjs), [`style.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/style.mjs) | Screens and styles. The layout follows the space available, not the device. |
| [`text.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/text.mjs), [`copy.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/copy.mjs) | All the text, in five languages. |
| [`night.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/night.mjs), [`talk.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/talk.mjs), [`status.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/status.mjs) | The pace of the night, finding seats and roles in a speech, and what to say when something goes wrong. |
| [`packs.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/packs.mjs), [`own-cast.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/own-cast.mjs) | Changing the cast at the table. |
| [`card.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/card.json), [`definition.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/definition.md), [`welcome.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/welcome.md) | Card settings, AI tools and the opening. |
| [`launch.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/launch.mjs), [`build.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/build.json) | The start-up script and the components it uses. |
| [`docs/strategy-guide.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/strategy-guide.md) | The playing guide the AI players read. |
| [`art`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/art), [`promo`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/promo) | Portraits, backgrounds and screenshots. |

### Main exports of `rules.mjs`

| Name | What it does |
|---|---|
| `makeWolf(options)` | Builds the game definition for `createGame` in `game-core`. |
| `BOARDS`, `boardOf(seats, level)` | The roles for each table size and difficulty. |
| `levelsFor(seats)` | The difficulties available for a table size. |
| `nightSteps(seats, level)` | The order of the night. |
| `PERSONAS` | How the built-in characters talk. |

## Errors

| What you see | Cause and fix |
|---|---|
| `ERR_MODULE_NOT_FOUND` | `boards.mjs` is not in the `components-community` folder, or you ran it from another folder. |
| You changed `BOARDS` and nothing changed | A misspelled difficulty gives no error; `boardOf` uses the standard table instead. The names are `easy`, `standard` and `advanced`. |
| Tests fail after a rule change | The tests describe the current rules. If the change is intended, update them too. |

## Limits and FAQ

**Can I turn it into my own game and publish it?**
Yes. It is under the MIT license; keep the license file. The pictures are AI-generated and included.

**How do I turn it into a card I can preview and push?**
You cannot yet; for now you can read and change the source. `scripts/build-demo-card.mjs` in [the official repository](https://github.com/hearthroom/components) makes a card folder, but leaves out the game's main program, so the card opens to a black screen. You can change and test the rules as in the minimal example, or use the files you need in a card of your own.

**Does it include characters from other works?**
No. Fan-made character packs are built separately and are not in this source. To make your own cast, read [the character pack guide](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/character-packs.md).

**Is it the same as the card people play?**
Yes. When the live card is updated, this is updated too.

**Does a match use credits?**
Yes. Every time an AI player speaks or acts, it makes an AI call. Reading the source and running the tests is free.
