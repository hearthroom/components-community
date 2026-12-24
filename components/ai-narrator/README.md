# AI live narrator

AI commentary for your game: you decide which events are worth a comment, and when one happens the component asks the AI for a line and shows it in a subtitle bar as it is generated. It can also write a match report at the end. The interval and the number of calls per match are capped, so it does not keep using credits.

It only talks. It does not change the game state and does not affect replays.

**When to use it**: Games built with `official/game-core` that want commentary, banter or an end-of-match report. To have AI score or judge answers, use `community/ai-judge`. To show that the AI is thinking, use `community/game-turn-ux`.

![AI commentary subtitles from ai-narrator at the bottom of a game screen](media/cover.webp)

*AI commentary subtitles from ai-narrator at the bottom of a game screen*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/ai-narrator --dir my-game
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
hearthroom component add community/ai-narrator --dir my-game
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

**Add two more files to set up the AI that does the commentary.**

`my-game/contexts/caster.json`:

```json
{ "id": "caster", "name": "Caster", "preset": "contexts/caster.preset.json", "history": "none", "voice": "narrative", "stream": true }
```

`my-game/contexts/caster.preset.json`, where the first `content` is the instruction for the AI:

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are a ringside commentator. Comment in one sentence on what just happened. Do not make up numbers." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [
      { "identifier": "main", "enabled": true },
      { "identifier": "chatHistory", "enabled": true },
      { "identifier": "input", "enabled": true }
    ] }]
  },
  "selection": { "profileId": 0 }
}
```

You can also generate these two files with `community/context-kit`.

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createAiNarrator, mountNarratorBar } = await use('ai-narrator');

  const game = createGame({
    id: 'narrator-demo',
    saveVersion: 1,
    initial: () => ({ bossHp: 100 }),
    commands: {
      strike: {
        description: 'Hit the boss',
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.bossHp > 0 ? null : 'The boss is down'),
        apply(state) {
          state.bossHp -= 25;
          return [{ type: state.bossHp > 0 ? 'boss:hit' : 'boss:down' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<button style="min-height:44px"></button><div></div>';
  const [button, slot] = root.children;

  let bar;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (state) => ({ bossHp: state.bossHp }),
    scoreEvent: (event) => (event.type === 'boss:down' ? 100 : 70),
    localFallback: () => 'What a hit!',
    onLine: (line) => bar.setLine(line),
  });
  bar = mountNarratorBar({ container: slot, narrator, locale: sdk.user.get().locale });

  const render = () => { button.textContent = `Attack ${game.state.bossHp}`; };
  game.on('state:change', render);
  button.onclick = () => {
    if (game.dispatch('strike', {}).ok) game.save.checkpoint();
  };
  render();
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** An `Attack` button and a subtitle bar. Select the button: HP goes down and a line of commentary appears in the bar. The local preview uses a fake reply; only the real card calls the AI.

## API

### `createAiNarrator(options)`

| Option | Default | Description |
|---|---|---|
| `game` | Required | The game made by `createGame`. |
| `context` | Required | The ID of the commentary AI in `contexts/`. |
| `project(state, events)` | Required | Returns the data the AI gets to see. Include only what players can see too. |
| `scoreEvent(event, state)` | Required | Scores an event. It gets a comment only if the score reaches `threshold`. |
| `threshold` | `60` | 0 to 100. |
| `cooldownMs` | `12000` | Minimum milliseconds between two comments. |
| `cooldownTurns` | `2` | Minimum turns between two comments. |
| `maxCallsPerMatch` | `12` | Maximum AI calls per match. |
| `overlapPolicy` | `'drop'` | What happens while the previous line is still playing: `'drop'` skips the new one, `'abortPrevious'` switches to it. |
| `localFallback(event, state, reason)` | None | Text to show instead when the AI cannot be used. Costs no credits. |
| `onLine(line)` | None | Called when there is new text. `line.text` is the whole line so far, not just the new part. |
| `enabled`, `maxLineChars` | `true`, `360` | Whether it starts switched on, and the maximum characters per line. |

| Member | Description |
|---|---|
| `await trigger(reason, extraVars?, options?)` | Asks for a line yourself, such as a report at the end of a match. Returns `{ spoke, source, text, skippedReason }`. |
| `setEnabled(on)`, `enabled` | Switches AI commentary on or off. |
| `resetMatchQuota()` | Call it when a new match starts to reset the count to zero. |
| `await abort()` | Stops the line being spoken now. |
| `getStats()` | Calls used, calls left and comments skipped. |
| `destroy()` | Stops listening. |

### `mountNarratorBar(options)`

Draws the subtitle bar and a button that turns commentary off. `container` is required; `narrator`, `speaker` (name tag text), `locale`, `copy` and `onToggle(enabled)` are optional. Returns `element`, `setLine(line)`, `setEnabled(on)`, `clear()` and `destroy()`.

`assertNarratorConfigSafe(config)` checks that the settings bind no tool and that the call limit is reasonable. It fits well in a test.

## Errors

With wrong settings, `createAiNarrator` throws a `TypeError` straight away. The message starts with `ai-narrator:` and names the option.

When the AI says nothing, the result of `trigger()` has a `skippedReason`. When the text from `localFallback` is used instead, `spoke` is still `true`:

| Value | Reason |
|---|---|
| `disabled` | Commentary is off. |
| `quota_exhausted` | This match has no calls left. |
| `cooldown_ms`, `cooldown_turns` | The interval has not passed yet. `trigger()` ignores the interval by default; you only get this with `{ bypassCooldown: false }`. |
| `busy`, `overlap_dropped` | An AI turn is running, or the previous line is still playing. |
| `no_context_capability` | The platform cannot make extra AI calls right now. |
| `aborted` | It was stopped, or the player started a new turn. |
| `error` | The AI did not reply properly. |

If commentary never appears and there is no error message either, check the field names that `project` returns first: names such as `answer`, `secret`, `truth`, `definition` and `preset` are not allowed, and automatic commentary that meets one is skipped without showing an error. Use `await narrator.trigger('test')` to see the error.

## Limits and FAQ

**What data does the AI see?**
What `project` returns, plus the action log from `game-core`, which holds the seed, command names and arguments. Keep secrets out of command arguments.

**Why is there still text after I turn commentary off?**
`setEnabled(false)` only stops the AI calls. Text from `localFallback` still appears. If you do not want it, leave out `localFallback`.

**The subtitle stopped mid-sentence?**
A comment that was stopped no longer updates the bar. Call `bar.clear()` to remove it.

**The end-of-match report did not appear?**
It is skipped while the previous line is still playing. Run `await narrator.abort()` first, then call `trigger('match_end')`.

**Will it block the player?**
No. When the player starts a new AI turn, the comment being spoken stops. That call still counts toward the limit.
