# Web game loader

Run a Web module in a card and connect its actions to AI turns and saves.

**When to use it** — Use a trusted JS module that draws on a canvas or mounts its own DOM. For a standalone HTML page, move the startup code into a default export first. The game core owns the state.

![Web game loader](media/cover.webp)

*Web / WASM · Web game loader*

## Install

```sh
hearthroom component add community/engine-web --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/engine-web@0.1.0/`

## Minimal example

Use an existing game with a collect command. Map the installed dist/index.mjs to engine/web.

```js
const { createWebAdapter } = await import(game.assets.url('engine/web'));
const adapter = createWebAdapter({ sdk, files: { entry: 'game/play.mjs' } });
sdk.stage.open('full');
if (!(await game.save.restore())) game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

`assets/game/play.mjs`

```js
export default function ({ canvas, message, signal }) {
  const draw = () => {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2462ca';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'white';
    ctx.fillRect(canvas.width / 2 - 24, canvas.height / 2 - 24, 48, 48);
  };
  canvas.addEventListener('pointerdown', async () => {
    const move = await message({ type: 'dispatch', command: 'collect', args: {} });
    if (move.ok && !signal.aborted) await message({ type: 'checkpoint' });
  }, { signal });
  return { rebuild: draw, resize: draw, onEvents: draw };
}
```

## API

`createWebAdapter({sdk, files, loader?, options?})` → `mount(target, game)`, `resize()`, `pause()`, `resume()`, `unmount()`

| message(request) | Promise |
| --- | --- |
| `{type:'state'}` | `{state,turnNo}` |
| `{type:'dispatch',command,args}` | `{ok,error?,state,turnNo}` |
| `{type:'turn',steps:[{step:'aiCollect'}]}` | `{rows:[{step,status}],state,turnNo}` |
| `{type:'checkpoint'}`, `{type:'restore'}` | `{ok,reason?,state,turnNo}` |

## FAQ

**Why does a file fail?**

Map each file separately. The library and relay accept .mjs and .wasm up to 100 MiB each.

**How do I run WASM?**

Set files.wasm to its manifest key. In the loader call await ctx.instantiate(imports). Use a single thread.

**How do I pause?**

Implement pause, resume and dispose on the returned object. Stop animation and audio in those hooks.
