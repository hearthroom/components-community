# Three.js 3D engine

Draw 3D scenes inside a card with Three.js. Three.js is already bundled, so there is nothing else to download. The component takes care of canvas size, per-frame updates, tapping objects, pausing when the tab goes to the background, and freeing resources when the player leaves.

What is in the scene and where the camera sits are up to your code. It cannot load 3D model files such as glTF or FBX, and it has no camera rotation controls.

**When to use it**: Full-page games that need a 3D scene. If you only need 2D, `community/engine-phaser` is lighter. If you need to import 3D models or want a full game editor, use `community/engine-godot`.

![A small harbor game made with engine-three, with a boat, crates and a lighthouse](media/harbor-3d.webp)

*A small harbor game made with engine-three, with a boat, crates and a lighthouse*

## Install

To add it to a card you already have, install it first. Components it depends on come with it.

```sh
hearthroom component add community/engine-three --dir my-game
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
hearthroom component add community/engine-three --dir my-game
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
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { THREE, createThreeAdapter } = await use('engine-three');

  const game = createGame({
    id: 'three-demo',
    saveVersion: 1,
    initial: () => ({ turns: 0 }),
    commands: {
      spin: {
        description: 'Turn the box',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.turns += 1;
          return [{ type: 'box:spun' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  let box;
  const scene = {
    create(ctx) {
      ctx.scene.background = new THREE.Color('#1b2238');
      ctx.scene.add(new THREE.HemisphereLight('#ffffff', '#445577', 3));
      ctx.camera.position.set(4, 4, 8);
      ctx.camera.lookAt(0, 0, 0);
      box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#ff6b8f' }));
      box.rotation.y = game.state.turns * Math.PI / 4;
      ctx.scene.add(box);
    },
    pick(ctx, hits) {
      if (hits.length && ctx.dispatch('spin', {}).ok) game.save.checkpoint();
    },
    update(ctx, dt) {
      const target = game.state.turns * Math.PI / 4;
      box.rotation.y += (target - box.rotation.y) * Math.min(1, dt * 8);
    },
  };

  sdk.stage.open('full');
  const view = document.createElement('div');
  view.style.height = '100dvh';
  sdk.stage.el().append(view);
  await createThreeAdapter({ THREE, sdk, scene }).mount(view, game);
}
```

`sdk` is the platform interface every card gets. `use('name')` loads an installed component from the asset list; it takes no version number, so updating a component does not change your code. `manifest` is the asset list, passed on to `game-core`. `game-core` is already installed when you create a new card.

`create` sets up the lights, camera and objects; `pick` is called when the player taps the screen; `update` is called every frame and drives the animation.

**4. Refresh the asset list and open the preview.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

Open the address printed in the terminal. Press Ctrl-C to stop the preview.

**What you see:** A pink box on a dark blue background. Tap it and it turns 45 degrees. After a reload, it stays at the last angle.

## API

### `createThreeAdapter({ THREE, sdk, scene, options })`

| Option | Description |
|---|---|
| `THREE` | Required. Use the one this component exports. |
| `scene` | Required. Your scene; see the table below. |
| `sdk` | When given, the scene is torn down automatically when the player closes the screen. |
| `options.fov` | The camera’s field of view. 50 degrees by default. |
| `options.renderer` | Settings passed to the Three.js renderer, such as `{ alpha: true }`. |
| `returnEntry` | `false` turns off the “Back to game” button shown after the player closes the screen (default `true`). |

In `scene`, only `create` is required:

| Function | When it is called |
|---|---|
| `create(ctx)` | At the start, to build the scene. It can be `async`. |
| `update(ctx, dt)` | Every frame. `dt` is the number of seconds since the previous frame, at most 0.1. |
| `pick(ctx, hits, event)` | The player presses on the screen. `hits` is the result of the press, nearest first, with the object at `hits[0].object`. It is an empty array for empty space. |
| `onEvents(ctx, events)` | The game state changed; you get the events from that change. |
| `resize(ctx, width, height)` | The screen size changed. Also called once at the start. |
| `key(ctx, event)` | A key is pressed while the canvas has focus. |
| `rebuild(ctx, state)` | After a save is loaded or drawing recovers from an interruption. Without it, the scene is cleared and `create` is called again. |
| `dispose(ctx)` | At the end, to free what you created yourself. |

`ctx` contains:

| Member | Description |
|---|---|
| `scene`, `camera`, `renderer`, `THREE` | The Three.js scene, camera and renderer. |
| `game`, `dispatch(name, args)` | The game, and sending a player action. |
| `await texture(key)` | Loads an image as a texture. `key` is the name in the asset list. |
| `await audio(key)`, `listener` | Loads a sound effect. Play it with `new THREE.Audio(ctx.listener).setBuffer(buffer).play()`. |
| `url(key)`, `active()` | The URL of an asset, and whether this scene is still there. |

The returned object:

| Member | Description |
|---|---|
| `await mount(element, game)` | Starts. The element must have a height. |
| `unmount()` | Stops and frees resources. You can call `mount` again afterwards. |
| `pause()`, `resume()` | Pauses and resumes screen updates. Sound keeps playing. |
| `setMuted(on)`, `muted` | Mute. |
| `resize()`, `renderer` | Measures the size again right away, and the current renderer. |

A harbor scene template is also included, in the file `dist/templates/harbor.mjs`. Load it with `use('engine-three', 'dist/templates/harbor.mjs')`; it exports `harborScene`.

## Errors

| Message or symptom | Cause and fix |
|---|---|
| `createThreeAdapter: THREE is required` | `THREE` was not passed in. |
| `createThreeAdapter: scene.create is required` | The scene has no `create`. |
| `Error creating WebGL context` | The player’s device cannot display 3D. Catch the error from `mount` and show a text explanation instead. |
| `Scene closed` | The player left before an image or sound finished loading. Catch it; there is nothing else to do. |
| An image fails to load | `ctx.texture()` throws, and if nothing catches it the whole scene fails to open. Catch it with `try` and use a plain color instead. |
| Everything is black | There is no light, or the camera is still at the origin. Add a light and set `ctx.camera.position`. |

`ctx.dispatch()` does not throw. When an action is not allowed, it returns `{ ok: false, error }`.

**If `conflicting sources for game-core` appears when you update an older card**: this only happens with `hearthroom` 0.13.42 or earlier. Upgrade it and run the update again. Until then the card has not been changed and works as before.

```sh
hearthroom upgrade
hearthroom component update community/engine-three --dir my-game
```

## Limits and FAQ

**Can I load 3D model files?**
No. There are only loaders for images and sound. Build from the shapes that come with `THREE`, or use Godot instead.

**Why can invisible objects still be tapped?**
Three.js counts hidden objects too. Check `hit.object.visible` first in `pick`.

**What is freed automatically?**
Shapes, materials and textures still in the scene, plus images loaded with `ctx.texture()`. Objects you already removed from the scene, background textures and sounds that are playing are yours to handle in `dispose`.

**Is it too heavy for phones?**
The resolution is at most 2x and the whole picture no more than 2.4 million pixels; it is lowered automatically. The scene keeps redrawing even when nothing changes, so do not use too many objects.

**Can I skip `game-core`?**
Yes. Passing an object with an `on` function is enough to start: `mount(element, { on: () => () => {} })`. To use `ctx.texture`, `ctx.audio`, `ctx.url` or `ctx.dispatch`, you also need to provide `assets` and `dispatch`.

**After the player closes the screen, how do they get back?**
The component shows a “Back to game” button above the chat input. Pressing it opens the stage and mounts your scene again from the current state, so progress is kept. The engine’s button goes away when the player switches chats. If you use `community/game-barrier`, it manages the only button, including after a switch. If your card has its own way back, or calls `adapter.unmount()` when the stage closes, pass `returnEntry: false`. “Back to game” only mounts the scene again; code after `await adapter.mount()` does not run a second time. Put anything needed on every entry in `scene.create`.

**What changes when I update from 1.0?**
If your card already has its own way back, add `returnEntry: false` when you update, or players will see two. Other cards need no change.
