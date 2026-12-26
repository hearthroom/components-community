# Web ゲームローダー

カードで Web ゲームを動かし、AI の応答やセーブ機能を使えます。

**使いどころ** — 信頼できる JS モジュールで描画したり DOM を組み込んだりできます。HTML の起動処理は先にデフォルトエクスポートに移します。状態はゲームコアが管理します。

![Web ゲームローダー](media/cover.webp)

*Web / WASM · Web ゲームローダー*

## インストール

```sh
hearthroom component add community/engine-web --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/engine-web@0.1.0/`

## 最小例

collect コマンドのあるゲームで、導入した dist/index.mjs に engine/web というキーを割り当てます。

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

**ファイルが見つからない場合は？**

各ファイルにキーを設定します。素材庫と中継サービスでは .mjs と .wasm を各 100 MiB まで扱えます。

**WASM の実行方法は？**

files.wasm に素材キーを指定し、ローダーで await ctx.instantiate(imports) を呼びます。シングルスレッドで実行してください。

**一時停止は？**

戻り値に pause、resume、dispose を実装して、アニメーションと音声を制御します。
