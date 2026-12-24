# Line-by-line dialogue box

Splits an AI reply into single lines and draws the kind of dialogue box visual novels use: a name plate, an expression tag, the previous few lines, and Previous, Next and Auto-read buttons. The player taps once to finish the current line and again to see the next one.

It only handles the dialogue box. Backgrounds, sprites, choices and sound effects are up to your card, and it does not remember how far the player has read.

**When to use it**: Story cards with long replies that you want players to read line by line. To change backgrounds and sprites, pair it with `community/adv-kit`. If your players like to read the whole text at once, you don’t need it.

![Dialogue shown line by line with beat-pager, with a name plate, an expression and paging buttons](media/cover.webp)

*Dialogue shown line by line with beat-pager, with a name plate, an expression and paging buttons*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/beat-pager --dir my-game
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
hearthroom component add community/beat-pager --dir my-game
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
  const { createBeatPager } = await use('beat-pager');
  const pager = createBeatPager({
    sdk,
    parser: {
      speakers: ['Mia'],
      expressions: ['normal', 'smile'],
      expressionAliases: { 'smiling': 'smile' },
    },
    onEnd: () => console.log('last line'),
  });

  sdk.stage.open('content');
  pager.mount(sdk.stage.el());

  pager.setPage('demo', [
    'It’s still raining.',
    'Mia（smiling）：「You came.」',
    'She sets a cup of hot tea down in front of you.',
  ].join('\n'));
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. To have it receive AI replies automatically, replace the final `pager.setPage(...)` with `pager.bindSdk(sdk)`.

The component knows who is speaking only when the AI writes replies in the forms below. Paste these forms into `my-game/definition.md`:

| Written as | Shown as |
|---|---|
| `Mia (smiling): "You came."`, `Mia: "You came."` | Mia’s line; “smiling” becomes the expression tag |
| `[scene] Teahouse \| 20:00` | Scene header. It is not a line of its own; its data is attached to the next line in `beat.pre` |
| `【System】…` | System message |
| Any other text | Narration |

Everything in a reply from a `[status]` or `[choices]` line onward is hidden.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** The dialogue box types out “It’s still raining.”, with 1 / 3 below it. Once it has finished, tap the box and Mia’s name plate, the “smiling” tag and the spoken line appear.

## API

### `createBeatPager(options)`

Every option can be left out.

| Option | Default | Description |
|---|---|---|
| `sdk` | None | Used to read the player’s language. To receive replies you still call `bindSdk(sdk)`. |
| `locale` | The player’s language | Interface language. With neither `sdk` nor `locale`, it is Traditional Chinese. |
| `parser` | `{}` | Which characters and expressions to recognize. See the table below. |
| `speakerColors` | `{}` | Name plate colors, for example `{ 'Mia': '#e88' }`. |
| `showExpressionTag` | `true` | Whether to show the expression tag. |
| `backlogLines` | `2` | How many previous lines stay above. 0 shows none. |
| `charsPerSecond` | `72` | Characters typed per second. |
| `autoPlayDelayMs` | `1400` | How long auto-read stays on each line. |
| `streamBuffer` | `1` | While a reply is still being generated, this many of its last lines are held back. |
| `keyboard` | `true` | Space, Enter and → go forward; ← goes back. |
| `reducedMotion` | `'auto'` | No typing effect when the system’s reduced motion setting is on. |
| `copy` | `{}` | Changes button text: `prev`, `next`, `finish`, `autoOn`, `autoOff` and others. |
| `onBeat(beat, meta)` | None | Called on every new line; use it to change sprites or play sounds. `meta.isHistory` is `true` for an old reply. |
| `onEnd(meta)` | None | Called when the last line is shown and the player taps once more. A good moment to open choices. |
| `onFinish(beat, meta)`, `onTypeTick(visible, full, beat)`, `onStateChange(state)` | None | Called when a line finishes typing, every few characters typed, and when the state changes. |

Common `parser` fields:

| Field | Description |
|---|---|
| `speakers` | The list of characters. Filling it in makes narration less likely to be mistaken for speech. |
| `speakerAliases` | Other names, for example `{ 'Mimi': 'Mia' }`. |
| `expressions`, `expressionAliases` | The expressions you have, and the words the AI may use for them. Anything not on the list becomes `defaultExpression` (`'normal'` by default). |
| `sceneKeys` | Maps place names to scene keys, for use with `adv-kit`. |
| `maxLineLength` | The length at which narration is split. Default 110. |

The object `createBeatPager` returns:

| Member | Description |
|---|---|
| `mount(container)` | Draws the dialogue box. Returns a function that removes it. |
| `bindSdk(sdk, options?)` | Starts receiving AI replies. Returns a function that stops. |
| `setPage(key, text, { complete, startAt, history })` | Shows text you provide. It starts from the beginning only when `key` changes. |
| `next()`, `prev()`, `goTo(index)`, `skipToEnd()` | Paging. |
| `finishTyping()`, `setAutoPlay(on)`, `toggleAutoPlay()` | Finish the line at once; auto-read. |
| `getState()`, `getBeats()` | Where the reader is now; all the lines. |
| `reset()`, `dispose()` | Clear; shut down. |

### Other functions

| Function | Description |
|---|---|
| `parseBeatScript(text, options?)` | Splits text into lines without drawing anything. Returns `{ beats, tail, sceneHint }`. The options are the same as `parser`. |
| `toAdvKitStep(beat)` | Converts a line into the format the `adv-kit` scene director expects. It carries only the scene header and scene key. |
| `createBeatPagerCore(options)` | The version with no interface, for drawing your own dialogue box. |

## Errors

This component has no error codes of its own. Text it can’t make sense of becomes narration, and nothing stops.

| Situation | What to do |
|---|---|
| `mount()` throws a `TypeError` | The element you passed does not exist. Check that the container is already on the page. |
| Speech turns into narration | Speech needs quotation marks. Names with a space or `-` are not recognized, so use a name without spaces. |
| An error thrown inside `onBeat` | It is passed straight out. Catch it yourself with `try`. |

## Limits and FAQ

**Why is the screen one line behind while a reply is being generated?**
The last line may not be finished yet, so it is held until the next line appears or the reply ends. Set `streamBuffer` to 0 to wait one line less.

**What happens when the page is opened again?**
The platform sends the old messages again, and `onBeat` is called once for the first line of each old reply. Check `meta.isHistory` before playing a sound or changing the scene.

**What should I do when leaving?**
Call the two functions that `mount` and `bindSdk` returned, then call `dispose()`.
