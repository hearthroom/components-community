# 网页游戏加载器

在卡片中运行网页游戏，让玩家操作、请 AI 回应并继续存档。

**什么时候用** — 适合用可信的 JS 模块在画布绘制或挂载自有 DOM。整页 HTML 需先将启动代码移到默认导出函数。状态由游戏核心管理。

![网页游戏加载器](media/cover.webp)

*Web / WASM · 网页游戏加载器*

## 安装

```sh
hearthroom component add community/engine-web --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/engine-web@0.1.0/`

## 最小示例

沿用已定义 collect 指令的游戏，把安装后的 dist/index.mjs 映射到 engine/web。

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

**找不到文件？**

逐个设置素材键。素材库与转发服务接受 .mjs、.wasm，每个文件最多 100 MiB。

**如何运行 WASM？**

将 files.wasm 设为素材键，在加载函数调用 await ctx.instantiate(imports)。请用单线程。

**如何暂停？**

返回对象实现 pause、resume 和 dispose，自行控制动画与音频。
