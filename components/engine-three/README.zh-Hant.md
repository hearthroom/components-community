# Three.js 3D 引擎

用 Three.js 在卡片裡畫 3D 場景。Three.js 已經包在裡面，不用另外下載；它替你處理畫布大小、每一格的更新、點選物件、分頁切到背景時暫停，以及離開時釋放資源。

場景裡有什麼、鏡頭怎麼擺，由你的程式決定。它不能載入 glTF、FBX 這類 3D 模型檔，也沒有附鏡頭旋轉功能。

**什麼時候用**：需要立體場景的全頁遊戲。只要 2D 畫面，用 `community/engine-phaser` 比較輕。需要匯入 3D 模型或完整的遊戲編輯器，用 `community/engine-godot`。

![用 engine-three 做的港口小遊戲，有船、貨箱和燈塔](media/harbor-3d.webp)

*用 engine-three 做的港口小遊戲，有船、貨箱和燈塔*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/engine-three --dir my-game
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
hearthroom component add community/engine-three --dir my-game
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

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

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

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`manifest` 是素材清單，交給 `game-core` 使用。`game-core` 在建新卡時就已經裝好。

`create` 放好燈光、鏡頭和物件；玩家點畫面時呼叫 `pick`；`update` 每一格呼叫一次，用來做動畫。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：深藍色背景上有一個粉紅色方塊。點它一下，它會轉 45 度。重新整理後，它停在上次的角度。

## API

### `createThreeAdapter({ THREE, sdk, scene, options })`

| 選項 | 說明 |
|---|---|
| `THREE` | 必填，用這個組件匯出的那一份。 |
| `scene` | 必填，你的場景，見下表。 |
| `sdk` | 給了之後，玩家關閉畫面時會自動收掉場景。 |
| `options.fov` | 鏡頭視角，預設 50 度。 |
| `options.renderer` | 傳給 Three.js 繪圖器的設定，例如 `{ alpha: true }`。 |
| `returnEntry` | 傳 `false` 就不顯示玩家關掉畫面後的「回到遊戲」按鈕，預設 `true`。 |

`scene` 只有 `create` 必填：

| 函式 | 什麼時候呼叫 |
|---|---|
| `create(ctx)` | 開始時，建立場景。可以是 `async`。 |
| `update(ctx, dt)` | 每一格，`dt` 是距離上一格的秒數，最多 0.1。 |
| `pick(ctx, hits, event)` | 玩家按下畫面。`hits` 是點擊結果，由近到遠，物件在 `hits[0].object`；點到空白是空陣列。 |
| `onEvents(ctx, events)` | 遊戲狀態改變，收到這次的事件。 |
| `resize(ctx, width, height)` | 畫面大小改變，開始時也會呼叫一次。 |
| `key(ctx, event)` | 畫布有焦點時按下鍵盤。 |
| `rebuild(ctx, state)` | 讀檔或繪圖中斷後恢復。不寫的話，會清空場景再呼叫一次 `create`。 |
| `dispose(ctx)` | 結束時，釋放你自己建立的東西。 |

`ctx` 裡有：

| 成員 | 說明 |
|---|---|
| `scene`、`camera`、`renderer`、`THREE` | Three.js 的場景、鏡頭、繪圖器。 |
| `game`、`dispatch(name, args)` | 遊戲，以及送出玩家的操作。 |
| `await texture(key)` | 載入圖片當貼圖，`key` 是素材清單裡的名稱。 |
| `await audio(key)`、`listener` | 載入音效。播放用 `new THREE.Audio(ctx.listener).setBuffer(buffer).play()`。 |
| `url(key)`、`active()` | 素材網址、這個場景還在不在。 |

回傳的物件：

| 成員 | 說明 |
|---|---|
| `await mount(element, game)` | 開始。元素要有高度。 |
| `unmount()` | 結束並釋放資源，之後可以再 `mount`。 |
| `pause()`、`resume()` | 暫停、繼續畫面更新，不會停掉聲音。 |
| `setMuted(on)`、`muted` | 靜音。 |
| `resize()`、`renderer` | 立刻重新量大小、目前的繪圖器。 |

另外附了一個港口場景範本，檔案是 `dist/templates/harbor.mjs`，用 `use('engine-three', 'dist/templates/harbor.mjs')` 載入，匯出 `harborScene`。

## 錯誤處理

| 訊息或情況 | 原因與處理 |
|---|---|
| `createThreeAdapter: THREE is required` | 沒有傳 `THREE`。 |
| `createThreeAdapter: scene.create is required` | 場景沒有 `create`。 |
| `Error creating WebGL context` | 玩家的裝置不能顯示 3D。接住 `mount` 的錯誤，改顯示文字說明。 |
| `Scene closed` | 圖片或音效還沒載完，玩家就離開了。接住它，不用處理。 |
| 圖片載入失敗 | `ctx.texture()` 會丟錯，沒接住的話整個場景都打不開。用 `try` 接住，改用單一顏色。 |
| 全黑 | 沒有燈光，或鏡頭還在原點。加一盞燈，並設定 `ctx.camera.position`。 |

`ctx.dispatch()` 不丟錯，操作不能用時回傳 `{ ok: false, error }`。

**更新舊卡時出現 `conflicting sources for game-core`**：`hearthroom` 0.13.42 以前的版本才會這樣，更新 `hearthroom` 後再執行一次就好。在這之前卡片沒有被改動，照常能用。

```sh
hearthroom upgrade
hearthroom component update community/engine-three --dir my-game
```

## 限制與常見問題

**可以載入 3D 模型檔嗎？**
不行，只有圖片和音效的載入功能。用 `THREE` 內建的形狀組合，或改用 Godot。

**看不見的物件為什麼也會被點到？**
Three.js 會把隱藏的物件也算進去。在 `pick` 裡先檢查 `hit.object.visible`。

**哪些東西會自動釋放？**
還在場景裡的形狀、材質和貼圖，以及 `ctx.texture()` 載入的圖。已經從場景拿掉的物件、背景貼圖和正在播的聲音，要在 `dispose` 自己處理。

**手機會不會太吃力？**
解析度最高 2 倍，畫面總共不超過 240 萬像素，會自動調低。畫面沒有變化時也會一直重畫，所以物件不要太多。

**可以不用 `game-core` 嗎？**
可以。傳一個有 `on` 函式的物件就能開始：`mount(element, { on: () => () => {} })`。要用 `ctx.texture`、`ctx.audio`、`ctx.url` 或 `ctx.dispatch`，還要提供 `assets` 和 `dispatch`。

**玩家關掉畫面後，怎麼再回來？**
組件會在輸入區上方顯示「回到遊戲」按鈕。按下後重新打開舞台，並依現在的狀態重畫場景，進度不會少。換到另一段對話後，引擎的按鈕會消失。搭配 `community/game-barrier` 時，入口一律由它管理，換對話後也只保留它的按鈕。卡片有自己的入口，或會在舞台關閉時自己呼叫 `adapter.unmount()`，請傳 `returnEntry: false`。按「回到遊戲」只會重新掛上場景，`await adapter.mount()` 後面的程式不會再跑一次。每次進遊戲都要做的事，請放進 `scene.create`。

**從 1.0 升級要改什麼？**
卡片已有自己的入口時，升版請加上 `returnEntry: false`，否則玩家會看到兩個。其他卡不用改。
