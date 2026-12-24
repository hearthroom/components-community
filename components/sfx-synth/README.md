# Sound effect synth

Makes sound effects in code, with no audio files. It has 32 built in, from clicks and coins to explosions. You can also describe a sound in words, such as “wet slime hit by a wooden stick”, and it picks the closest built-in sound, then adjusts it by the material and adjectives.

It only makes short sound effects. It has no background music and cannot play your own audio files.

**When to use it**: Short effects for buttons, hits and scoring. For music, voices or recorded sounds, use your own audio files.

![A sound test page made with sfx-synth, with one button for each sound](media/cover.webp)

*A sound test page made with sfx-synth, with one button for each sound*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/sfx-synth --dir my-game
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
hearthroom component add community/sfx-synth --dir my-game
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
  const { createSfxSynth, describe } = await use('sfx-synth');
  const sfx = createSfxSynth();

  const sounds = {
    'Coin': 'coin',
    'Open door': 'door',
    'Hit slime': describe('wet slime hit by a wooden stick'),
  };

  sdk.stage.open('full');
  for (const [label, sound] of Object.entries(sounds)) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'min-height:44px;margin:8px';
    button.onclick = async () => {
      await sfx.unlock();
      sfx.play(sound);
    };
    sdk.stage.el().append(button);
  }
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. Browsers only allow sound after the player has tapped the page, so run `await sfx.unlock()` in the click handler before playing.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** Three buttons, each playing a different sound. The third sound is made from a text description.

## API

### `createSfxSynth(options)`

All options can be left out.

| Option | Default | Description |
|---|---|---|
| `volume` | `0.8` | Volume, 0 to 1. |
| `muted` | `false` | Whether to start muted. |
| `maxVoices` | `8` | The most sounds at once, 1 to 32. Beyond that the oldest fades out. |
| `audioContext`, `destination` | Created for you | Only needed to connect to your own audio system. You can pass `audioContext` alone; with `destination`, also pass the `audioContext` it belongs to. |

| Member | Description |
|---|---|
| `await unlock()` | Lets the browser play sound. Call it when the player clicks. |
| `play(sound, { volume, pitch, pan, vary, cooldownMs })` | Plays. `sound` is a name or a timbre. `pitch` multiplies the pitch, `pan` is the left to right position (-1 to 1), `vary` makes each play slightly different (0 to 0.3), and `cooldownMs` keeps the same sound from stacking. |
| `define(name, sound)` | Registers your own timbre to play by name later. |
| `setVolume(value)`, `setMuted(on)` | Set the volume or mute. |
| `volume`, `muted`, `activeVoices` | Current volume, whether muted, and how many sounds are playing. |
| `destroy()` | Shuts it down. |

### Making timbres

These three functions return a timbre to pass to `play()` or `define()`:

| Function | Description |
|---|---|
| `describe(text, seed?)` | Describes a sound in words, in Chinese or English. The same text gives the same result every time; add `seed` for other variations. |
| `preset(name, seed?)` | Takes a built-in timbre; add `seed` for small variations. |
| `mutate(sound, amount?, seed?)` | Tweaks a timbre. `amount` is 0 to 1, default 0.15. |

### Built-in sounds

The names are also in `PRESET_NAMES`.

| Kind | Names |
|---|---|
| Interface | `click`, `hover`, `confirm`, `cancel`, `error`, `alert`, `typewriter` |
| Combat | `hit`, `crit`, `hurt`, `slash`, `laser`, `explosion`, `shield`, `whoosh` |
| Rewards and endings | `coin`, `pickup`, `powerup`, `heal`, `unlock`, `levelUp`, `victory`, `gameover` |
| Actions and objects | `jump`, `step`, `splash`, `magic`, `door`, `cardFlip`, `diceRoll`, `stamp`, `gavel` |

## Errors

| Message or situation | Cause and fix |
|---|---|
| `Unknown sound: …`, `Unknown preset: …` | The name is mistyped, or was not registered with `define()`. |
| `Invalid sound target` | `play()` got something that is neither a name nor a timbre. |
| `Bad name`, `Bad patch`, `Bad layer` | The name passed to `define()` is blank, or the timbre is malformed. |
| No sound | `unlock()` has not run, it is muted, the volume is 0, or the browser does not support it. None of these raise an error. |

## Limits and FAQ

**No sound on the first press?**
`unlock()` takes a moment. `await` it before calling `play()`.

**Does `describe` call an AI?**
No. It matches keywords on the player’s device and uses no credits. If no keyword matches you still get a sound, but it has nothing to do with the description.

**Can I stop a sound that is playing?**
Not a single one. `setMuted(true)` silences everything. The sounds are short and end on their own.

**How do I connect it to game events?**
With `game-core`, call `play()` by event name inside `game.on('state:change', …)`. To play screen effects along with it, pass it to `community/game-juice`.
