# Three.js 3D 場景引擎

這個組件（`community/engine-three`）讓你用 Three.js（網頁上最常見的 3D 繪圖函式庫）做全頁 3D 遊戲場景。分數、規則和存檔由 `community/game-core` 管理，Three.js 負責依狀態搭出方塊、平面與圖片貼圖物件，並把玩家點擊轉成動作。繪圖器、鏡頭、點擊選取判定和顯示卡資源釋放都由這個組件代管，瀏覽器遺失 WebGL 環境時也會自動重建。

`dist/index.mjs` 已把 Three.js r187 與銜接層打包成單一模組，另附一份可以直接玩的港口範本畫面（`dist/templates/harbor.mjs`，匯出 `harborScene` 與港口遊戲定義，詳見 `community/template-harbor`）。

**什麼時候用**：適合 3D 棋盤、地圖或小場景（幾何形狀搭配圖片貼圖，鏡頭由你控制）。要做 2D 改用 `community/engine-phaser`。目前不支援載入 3D 模型檔，需要角色模型的遊戲建議改用 2D 圖片或貼圖平面。

![使用 community/engine-three 繪製的 3D 港口範本畫面](media/harbor-3d.webp)

*使用 `community/engine-three` 繪製的 3D 港口範本畫面*

## 安裝

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

安裝時會自動帶上 `community/game-core`。檔案放在 `assets/components/community/engine-three@<版本>/`。在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `engine/three`），以後升級組件就不必改程式碼。

## 最小範例

```js
const { THREE, createThreeAdapter } = await import(url('engine/three'));

const scene = {
  async create(ctx) {
    ctx.camera.position.set(0, 8, 8);
    ctx.camera.lookAt(0, 0, 0);
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2));
    const map = await ctx.texture('crate');            // 素材清單裡的鍵名
    if (!ctx.active()) return;                         // 載入途中玩家已經離開
    ctx.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    ctx.scene.add(ctx.box);
  },
  pick(ctx, hits) { if (hits.length) ctx.dispatch('open', {}); },
  onEvents(ctx, events) { for (const e of events) if (e.type === 'box:opened') ctx.box.rotation.y += 1; },
};

sdk.stage.open('full');
const adapter = createThreeAdapter({ THREE, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)` 從卡片的素材清單取得網址，`game` 是 `community/game-core` 的 `createGame` 建立的實例。

## API

### `createThreeAdapter(options)`

建立 Three.js 場景控制器，綁定你的場景定義與遊戲環境。

| 參數 | 必填 | 說明 |
|---|---|---|
| `THREE` | 是 | 從 `engine/three` 匯入的 Three.js 物件 |
| `sdk` | 是 | 遊戲環境提供的 SDK 物件 |
| `scene` | 是 | 你的場景生命週期物件（見下表） |
| `options` | 否 | `options.renderer` 傳給 `WebGLRenderer`；`options.fov` 設定鏡頭視角，預設 `50` |

### `scene` 物件回呼

| 函式 | 呼叫時機 |
|---|---|
| `create(ctx)` | 必填。依 `ctx.game.state` 搭出 3D 場景 |
| `update(ctx, dt)` | 每一幀執行，`dt` 是距上一幀的秒數（上限 `0.1`） |
| `onEvents(ctx, events)` | 動作執行後收到產生的事件清單 |
| `rebuild(ctx, state)` | 載入、倒帶或切換對話還原進度後執行；沒寫時會清空場景再呼叫一次 `create` |
| `pick(ctx, hits, event)` | 玩家點擊畫面後觸發，帶入點擊位置的射線命中結果，通常在這裡送出動作 |
| `key(ctx, event)` | 畫布取得焦點時按下按鍵觸發 |
| `resize(ctx, width, height)` | 遊戲畫面尺寸改變時觸發（單位為 CSS 像素） |
| `dispose(ctx)` | 收掉之前觸發，用來釋放你自己建立的資源 |

`ctx` 物件包含 `THREE`、`scene`、`camera`、`renderer`、`game`、`adapter`、`dispatch(name, args)`、`url(key)`、`texture(key)`（同一張圖片貼圖只載入一次）、`audio(key)`（解碼遊戲核心預先載好的音效），以及 `active()`（這次掛載結束後會回傳 `false`）。

### 回傳物件的成員

| 方法 | 說明 |
|---|---|
| `mount(el, game)` | 在指定容器元素 `el` 裡啟動 Three.js |
| `unmount()` | 收掉 Three.js 並釋放顯示卡資源 |
| `pause()`、`resume()` | 暫停或恢復渲染迴圈與音效 |
| `resize()` | 立刻把畫布尺寸調整成目前容器大小 |
| `setMuted(on)` | 切換靜音狀態 |

## 常見問題

**可以在場景裡直接改 `game.state` 嗎？**
不要直接改，透過 `ctx.dispatch(name, args)` 送出動作。直接改狀態會讓重播結果跟玩家看到的畫面不一致。

**非同步載入貼圖時，玩家中途離開遊戲怎麼辦？**
任何 `await` 之後都先檢查 `if (!ctx.active()) return;`，再把物件加進場景，避免操作到已經收掉的實例。

**手機上的 3D 場景有什麼效能上限？**
繪圖緩衝上限為 240 萬像素、裝置像素比上限 2。手機上的場景要保持精簡，港口範本控制在 24 次繪製呼叫、2 萬個三角形以內。

**關閉遊戲或 WebGL 環境遺失時，資源會自動釋放嗎？**
會。頁面隱藏或 WebGL 環境遺失時會自動暫停，環境回來後自動重建；收到 `stage:close` 與 `dispose` 時會釋放幾何、材質、貼圖與渲染器。

**用自己的按鈕關掉全頁遊戲時，為什麼沒有觸發清理？**
直接呼叫 `sdk.stage.close()` 不會發出 `stage:close` 事件。改用 `community/game-barrier` 的關閉按鈕，它會一併做好收尾；版面變動時也請呼叫 `adapter.resize()`。
