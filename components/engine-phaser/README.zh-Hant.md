# Phaser 2D 遊戲引擎

這個組件（`community/engine-phaser`）讓你用 Phaser（一套常見的 2D 網頁遊戲引擎）畫全頁遊戲畫面。分數、規則和存檔交給 `community/game-core`，Phaser 只負責把狀態畫出來、把玩家點擊轉成動作。畫面縮放、切到背景暫停、手機首次點擊解鎖音效和離開時清理，都由這個組件代管。

組件內含 Phaser 4.3.0 本體、銜接層，以及一份可以直接玩的港口範本畫面（`dist/templates/harbor.mjs`，匯出 `harborScene` 與港口遊戲定義，詳見 `community/template-harbor`）。

**什麼時候用**：適合做 2D 遊戲，例如圖片角色、格子地圖、簡單物理或補間動畫。要做 3D 改用 `community/engine-three`；如果整張卡只有按鈕、文字、卡牌這類一般網頁元素，兩個引擎都不需要，直接用 HTML 寫就好。

![使用 community/engine-phaser 繪製的 2D 港口範本畫面](media/harbor-2d.webp)

*使用 `community/engine-phaser` 繪製的 2D 港口範本畫面*

## 安裝

```sh
hearthroom component add community/engine-phaser --dir my-game
hearthroom media manifest my-game
```

安裝時會自動帶上 `community/game-core`。檔案會放在 `assets/components/community/engine-phaser@<版本>/`。素材清單預設用路徑當鍵名，建議幫兩個主檔改短鍵名，例如把 `dist/phaser.esm.min.js` 叫 `engine/phaser`、`dist/index.mjs` 叫 `engine/adapter`，以後升級組件就不必改程式碼。

## 最小範例

```js
const Phaser = (await import(url('engine/phaser'))).default;
const { createPhaserAdapter } = await import(url('engine/adapter'));

const scene = {
  preload(ctx) { ctx.load('boat'); },              // 素材清單裡的鍵名
  create(ctx) {
    const { boat } = ctx.game.state;
    ctx.sprite = ctx.scene.add.image(boat.x * 64, boat.y * 64, 'boat');
    ctx.scene.input.on('pointerdown', (p) => ctx.dispatch('move', { x: p.x, y: p.y }));
  },
  onEvents(ctx, events) {
    for (const e of events) if (e.type === 'boat:moved') ctx.sprite.setPosition(e.x * 64, e.y * 64);
  },
};

sdk.stage.open('full');
const adapter = createPhaserAdapter({ Phaser, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 從卡片的素材清單取得網址，`game` 是 `community/game-core` 的 `createGame` 建立的實例。

## API

### `createPhaserAdapter(options)`

建立 Phaser 畫面控制器，綁定你的場景定義與遊戲環境。

| 參數 | 必填 | 說明 |
|---|---|---|
| `Phaser` | 是 | 從 `engine/phaser` 匯入的 Phaser 4 物件 |
| `sdk` | 是 | 遊戲環境提供的 SDK 物件 |
| `scene` | 是 | 你的場景生命週期物件（見下表） |
| `config` | 否 | 合併進 Phaser 遊戲設定的選項，例如 `backgroundColor`、`scale.min`、`scale.max`；縮放模式固定隨容器調整，圖片一律以 CORS 載入 |

### `scene` 物件回呼

| 函式 | 呼叫時機 |
|---|---|
| `create(ctx)` | 必填。依 `ctx.game.state` 建立畫面物件 |
| `preload(ctx)` | `create` 之前執行，用 `ctx.load(key)` 排入素材 |
| `update(ctx, time, delta)` | 沒暫停時每一幀執行 |
| `onEvents(ctx, events)` | 動作執行後收到產生的事件清單 |
| `rebuild(ctx, state)` | 載入、倒帶或切換對話還原進度後執行；沒寫時會清空場景再呼叫一次 `create` |
| `snapshotTransient(ctx)`、`restoreTransient(ctx, data)` | 重新掛載時保留不屬於遊戲狀態的暫時效果 |

`ctx` 物件包含 `scene`（Phaser 場景）、`Phaser`、`game`、`adapter`、`dispatch(name, args)`（送出玩家動作）、`url(key)`，以及 `load(key, kind?)`（載入素材清單裡的圖片、音效或 JSON）。

### 回傳物件的成員

| 方法 | 說明 |
|---|---|
| `mount(el, game)` | 在指定容器元素 `el` 裡啟動 Phaser |
| `unmount()` | 收掉 Phaser 並清理資源 |
| `pause()`、`resume()` | 暫停或恢復遊戲迴圈與音效 |
| `resize()` | 立刻把畫布尺寸調整成目前容器大小 |
| `setMuted(on)` | 切換靜音狀態 |

## 常見問題

**可以在場景裡直接改 `game.state` 嗎？**
不要直接改，透過 `ctx.dispatch(name, args)` 送出動作。直接改狀態會讓重播結果跟玩家看到的畫面不一致。

**版面變動時，要怎麼調整畫布大小？**
在開放新一回合輸入前呼叫 `adapter.resize()`，不要自己呼叫 Phaser 的 `scale.refresh()`。

**切到背景暫停、手機解鎖音效和離開清理要自己寫嗎？**
不用。頁面隱藏時會自動暫停，玩家第一次點擊時自動解鎖音效，收到 `stage:close` 與 `dispose` 時會自動收掉。

**用自己的按鈕關掉全頁遊戲時，為什麼畫面沒有自動收掉？**
直接呼叫 `sdk.stage.close()` 不會發出 `stage:close` 事件。改用 `community/game-barrier` 的關閉按鈕，它會一併做好收尾。

**為什麼腳本和圖片都要透過素材清單載入？**
從素材清單載入，同一張遊戲卡不管放在站內素材庫還是 GitHub 託管都能正常跑。
