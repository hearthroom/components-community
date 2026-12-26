# 網頁遊戲載入器

在卡片執行網頁遊戲，讓玩家操作、請 AI 回應並接續存檔。

**什麼時候用** — 適合用可信任的 JS 模組在畫布繪製或掛上自己的 DOM。整頁 HTML 需先將啟動程式移到預設匯出函式。狀態由遊戲核心管理。

![網頁遊戲載入器](media/cover.webp)

*Web / WASM · 網頁遊戲載入器*

## 安裝

```sh
hearthroom component add community/engine-web --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/engine-web@0.1.0/`

## 最小範例

沿用已定義 collect 指令的遊戲，把安裝後的 dist/index.mjs 對應到 engine/web。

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

**找不到檔案？**

逐檔設定素材鍵。素材庫與轉送服務接受 .mjs、.wasm，每檔最多 100 MiB。

**怎麼執行 WASM？**

將 files.wasm 設為素材鍵，在載入函式呼叫 await ctx.instantiate(imports)。請用單執行緒。

**如何暫停？**

回傳物件實作 pause、resume 與 dispose，自行停放動畫和音訊。
