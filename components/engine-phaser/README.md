# Phaser 2D engine

Full-page 2D game screens with Phaser 4. It connects Phaser to your game rules: you draw from the state, and the player’s taps become commands. Scaling, pausing in the background, sound that starts only after the first tap on phones and cleanup on leaving are already handled. Phaser itself is included, so there is nothing else to download.

Scores, rules and saves belong to `game-core`. This component only draws the screen.

**When to use it**: 2D games with moving characters, collisions and animation. A game made of only text and buttons does fine with ordinary web elements. For 3D, use `community/engine-three`.

![A small harbor game drawn with engine-phaser](media/harbor-2d.webp)

*A small harbor game drawn with engine-phaser*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/engine-phaser --dir my-game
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
hearthroom component add community/engine-phaser --dir my-game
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

A new card already includes `game-core`, so you do not install it separately.

**3. Create `my-game/assets/game/main.mjs` with this code.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createPhaserAdapter } = await use('engine-phaser');
  const { default: Phaser } = await use('engine-phaser', 'dist/phaser.esm.min.js');

  const game = createGame({
    id: 'coin-demo',
    saveVersion: 1,
    initial: () => ({ coins: 0 }),
    commands: {
      collect: {
        description: 'Collect one coin',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.coins += 1;
          return [{ type: 'coin:collected' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });

  const scene = {
    create(ctx) {
      const { width, height } = ctx.scene.scale;
      ctx.label = ctx.scene.add.text(20, 20, '', { fontSize: '24px', color: '#ffffff' });
      ctx.coin = ctx.scene.add.circle(width / 2, height / 2, 48, 0xf2c14e).setInteractive();
      ctx.coin.on('pointerdown', () => ctx.dispatch('collect', {}));
      ctx.label.setText('Coins ' + ctx.game.state.coins);
    },
    onEvents(ctx) {
      ctx.game.save.checkpoint();
      ctx.label.setText('Coins ' + ctx.game.state.coins);
      ctx.scene.tweens.add({ targets: ctx.coin, scale: 1.2, duration: 90, yoyo: true });
    },
  };

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="position:relative;height:100dvh"></div>';

  if (!(await game.save.restore())) game.save.startNew();
  const adapter = createPhaserAdapter({ Phaser, sdk, scene, config: { backgroundColor: '#1b2440' } });
  await adapter.mount(root.firstChild, game);
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. The second argument picks another file inside the component. Phaser itself is in `dist/phaser.esm.min.js`.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A dark blue screen with one gold coin in the middle and “Coins 0” at top left. Each tap on the coin adds one, the coin bounces, and the game saves. The number is still there after a reload.

## API

### `createPhaserAdapter(options)`

| Option | Required | Description |
|---|---|---|
| `Phaser` | Yes | Phaser, loaded from `dist/phaser.esm.min.js`. |
| `sdk` | Yes | The platform interface. |
| `scene` | Yes | Your scene. See the table below. |
| `config` | No | Options added to the Phaser config, such as `backgroundColor`. The scale mode always follows the container. |
| `returnEntry` | No | `false` turns off the “Back to game” button shown after the player closes the screen (default `true`). |

### Scene

| Function | When it runs |
|---|---|
| `create(ctx)` | Required. Draws from `ctx.game.state`. |
| `preload(ctx)` | Before `create`. Load assets with `ctx.load(key)`. |
| `onEvents(ctx, events)` | After a command finishes, with the events it produced. |
| `update(ctx, time, delta)` | Every frame. Not run while paused. |
| `rebuild(ctx, state)` | After a save is loaded or a rewind. Without it, the scene is cleared and `create` runs again. |
| `snapshotTransient(ctx)`, `restoreTransient(ctx, data)` | Keep effects that are not part of the game state when the screen is put away and opened again. They do not run automatically: call `adapter.snapshotTransient()` before putting the screen away to get the data, and `adapter.restoreTransient(data)` after opening it again to put it back. |

`ctx` holds `scene` (the Phaser scene), `Phaser`, `game`, `adapter`, `dispatch(name, args)`, `url(key)` and `load(key, kind?)`.

### The returned object

| Member | Description |
|---|---|
| `await mount(element, game)`, `unmount()` | Start inside an element, and take down. The element needs a height. |
| `pause()`, `resume()` | Pause and continue. |
| `resize()` | Fit the size of the container right away. |
| `setMuted(on)` | Mute the sound. |

## Errors

| Message | Cause and fix |
|---|---|
| `createPhaserAdapter: Phaser is required` | `Phaser` is missing, or what was loaded is not `dist/phaser.esm.min.js`. Use its `default`. |
| `createPhaserAdapter: scene.create is required` | The scene has no `create` function. |
| `engine-phaser: unsupported asset kind …` | `ctx.load` supports only `image`, `audio` and `json`. For other files, get the URL with `ctx.url(key)` and load them yourself. |

An image or sound that fails to load does not stop the game. The scene’s `onEvents` receives an `asset:error` event.

**If `conflicting sources for game-core` appears when you update an older card**: this only happens with `hearthroom` 0.13.42 or earlier. Upgrade it and run the update again. Until then the card has not been changed and works as before.

```sh
hearthroom upgrade
hearthroom component update community/engine-phaser --dir my-game
```

## Limits and FAQ

**The screen is blank?**
The element that holds the screen has no height. The example fills the page with `height:100dvh`.

**Can I change `game.state` directly in a scene?**
No. Send a command with `ctx.dispatch`. Direct changes are not saved, and the screen is not told about them.

**Where do images go?**
Put them under `assets/`, run `hearthroom media manifest my-game`, then call `ctx.load` with the name in the asset list.

**I pressed my own close button and the game is still running in the background?**
`sdk.stage.close()` does not notify the component. Use `closeButton()` from `community/game-barrier`.

**After the player closes the screen, how do they get back?**
The component shows a “Back to game” button above the chat input. Pressing it opens the stage and mounts your scene again from the current state, so progress is kept. The engine’s button goes away when the player switches chats. If you use `community/game-barrier`, it manages the only button, including after a switch. If your card has its own way back, or calls `adapter.unmount()` when the stage closes, pass `returnEntry: false`. “Back to game” only mounts the scene again; code after `await adapter.mount()` does not run a second time. Put anything needed on every entry in `scene.create`.

**What changes when I update from 1.0?**
If your card already has its own way back, add `returnEntry: false` when you update, or players will see two. Other cards need no change.
