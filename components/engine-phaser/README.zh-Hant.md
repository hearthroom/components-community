# Phaser 2D 引擎

用 Phaser 4 做全頁 2D 遊戲畫面。它把 Phaser 接到遊戲規則上：你依狀態畫出圖案，玩家的點擊變成動作。縮放、切到背景時暫停、手機第一次點擊才能出聲、離開時清理，這些都已經處理好。Phaser 本體也包含在內，不用另外下載。

分數、規則和存檔由 `game-core` 負責，這個組件只畫畫面。

**什麼時候用**：有角色移動、碰撞、動畫的 2D 遊戲。只有文字和按鈕的遊戲用一般網頁元素就好，3D 請用 `community/engine-three`。

![用 engine-phaser 畫的港口小遊戲](media/harbor-2d.webp)

*用 engine-phaser 畫的港口小遊戲*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

接著設定三個檔案。每張卡片只要做一次，之後再裝別的組件不用重做。

1. `rules.json`：沒有這個檔案，就用最小範例裡的整份內容；已經有的話，把 `game-launch` 那條加進 `rules`，並把 `pageMode` 設成 `sandbox`。原本是 `classic` 的話，改完要再看一次原有的樣式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有備選開場白時，每一則都要加。
3. `assets/game/main.mjs`：放你的程式，寫法照最小範例。範例裡還有 `contexts/` 的檔案或 `card.json` 的工具時，也要一起放進來。

三個檔案放好後，更新素材清單再打開預覽。之後 `assets/` 裡的檔案有增減或修改，也要重做這一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出現 `Cannot read properties of undefined (reading 'url')`，就是素材清單還沒更新。開場白露出 `⟦hearthroom-game-launch⟧` 時，先看 `rules.json` 有沒有 `game-launch` 那條，再更新素材清單。檢查現有的卡片用 `hearthroom card check`；`game check` 只適用 `game init` 建的卡。

還沒有 `hearthroom` 指令的話，見[安裝說明](https://cli.hearthroom.club/zh-Hant/)。

## 最小範例

照下面四步，從空資料夾做到在本機預覽裡跑起來，過程不花積分。

**1. 建一張新卡，並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/engine-phaser --dir my-game
```

**2. 把 `my-game/rules.json` 整份換成下面的內容。** 這條規則負責啟動你的程式，只要設定一次。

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

新卡已經內附 `game-core`，不用另外安裝。

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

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
      ctx.label.setText('金幣 ' + ctx.game.state.coins);
    },
    onEvents(ctx) {
      ctx.game.save.checkpoint();
      ctx.label.setText('金幣 ' + ctx.game.state.coins);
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

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。第二個參數指定組件裡的其他檔案，Phaser 本體在 `dist/phaser.esm.min.js`。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：深藍色畫面中央一枚金幣，左上角「金幣 0」。每點一次金幣，數字加一，金幣彈一下，並存檔一次。重新整理後數字還在。

## API

### `createPhaserAdapter(options)`

| 選項 | 必填 | 說明 |
|---|---|---|
| `Phaser` | 是 | 從 `dist/phaser.esm.min.js` 載入的 Phaser。 |
| `sdk` | 是 | 平台介面。 |
| `scene` | 是 | 你的場景，見下表。 |
| `config` | 否 | 加進 Phaser 設定的選項，例如 `backgroundColor`。縮放方式固定跟著容器。 |
| `returnEntry` | 否 | 傳 `false` 就不顯示玩家關掉畫面後的「回到遊戲」按鈕，預設 `true`。 |

### 場景

| 函式 | 什麼時候執行 |
|---|---|
| `create(ctx)` | 必填。依 `ctx.game.state` 畫出東西。 |
| `preload(ctx)` | 在 `create` 之前，用 `ctx.load(key)` 載入素材。 |
| `onEvents(ctx, events)` | 動作完成後，收到它產生的事件。 |
| `update(ctx, time, delta)` | 每一幀，暫停時不執行。 |
| `rebuild(ctx, state)` | 讀檔或倒帶之後。沒寫就清空場景，重新執行 `create`。 |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 保留不屬於遊戲狀態的效果。不會自動執行：收起前呼叫 `adapter.snapshotTransient()` 取得資料，再打開後用 `adapter.restoreTransient(data)` 放回。 |

`ctx` 裡有 `scene`（Phaser 場景）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`load(key, kind?)`。

### 回傳的物件

| 成員 | 說明 |
|---|---|
| `await mount(element, game)`、`unmount()` | 在元素裡開始、收掉。元素要有高度。 |
| `pause()`、`resume()` | 暫停、繼續。 |
| `resize()` | 立刻配合容器的大小。 |
| `setMuted(on)` | 靜音。 |

## 錯誤處理

| 訊息 | 原因與處理 |
|---|---|
| `createPhaserAdapter: Phaser is required` | 沒傳 `Phaser`，或載入的不是 `dist/phaser.esm.min.js`。要用它的 `default`。 |
| `createPhaserAdapter: scene.create is required` | 場景沒有 `create` 函式。 |
| `engine-phaser: unsupported asset kind …` | `ctx.load` 只支援 `image`、`audio`、`json`。其他檔案用 `ctx.url(key)` 取得網址自己載入。 |

圖片或音效載入失敗不會讓遊戲停下，場景的 `onEvents` 會收到 `asset:error` 事件。

**更新舊卡時出現 `conflicting sources for game-core`**：`hearthroom` 0.13.42 以前的版本才會這樣，更新 `hearthroom` 後再執行一次就好。在這之前卡片沒有被改動，照常能用。

```sh
hearthroom upgrade
hearthroom component update community/engine-phaser --dir my-game
```

## 限制與常見問題

**畫面一片空白？**
放畫面的元素沒有高度。範例用 `height:100dvh` 撐滿整頁。

**可以在場景裡直接改 `game.state` 嗎？**
不行，用 `ctx.dispatch` 送出動作。直接改的內容不會存檔，也不會通知畫面。

**圖片放哪裡？**
放在 `assets/` 底下，執行 `hearthroom media manifest my-game`，再用素材清單裡的名稱呼叫 `ctx.load`。

**自己的關閉按鈕按了，遊戲還在背景跑？**
`sdk.stage.close()` 不會通知組件。請用 `community/game-barrier` 的 `closeButton()`。

**玩家關掉畫面後，怎麼再回來？**
組件會在輸入區上方顯示「回到遊戲」按鈕。按下後重新打開舞台，並依現在的狀態重畫場景，進度不會少。換到另一段對話後，引擎的按鈕會消失。搭配 `community/game-barrier` 時，入口一律由它管理，換對話後也只保留它的按鈕。卡片有自己的入口，或會在舞台關閉時自己呼叫 `adapter.unmount()`，請傳 `returnEntry: false`。按「回到遊戲」只會重新掛上場景，`await adapter.mount()` 後面的程式不會再跑一次。每次進遊戲都要做的事，請放進 `scene.create`。

**從 1.0 升級要改什麼？**
卡片已有自己的入口時，升版請加上 `returnEntry: false`，否則玩家會看到兩個。其他卡不用改。
