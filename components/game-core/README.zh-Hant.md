# 遊戲規則與存檔

遊戲卡的規則與存檔。你寫好開局狀態和每個動作的規則，它負責檢查動作合不合法、更新狀態、通知畫面重畫，並把進度存在這段對話裡。玩家按按鈕和 AI 走一步，走的是同一套規則，所以 AI 不能亂改分數。

它不畫畫面。畫面用一般網頁元素寫，或搭配 `community/engine-phaser`（2D）、`community/engine-three`（3D）。

這個社群版和 `official/game-core` 在同一張卡只能留一個，其他組件搭配哪一個都可以（需要 `hearthroom` 0.13.43 以上）。

**什麼時候用**：有分數、回合、勝負、存檔，或要讓 AI 依規則行動的卡片。只靠 AI 寫文字推進、沒有程式規則的卡片不需要。

![玩家和 AI 用同一套規則撿金幣，重新打開頁面後進度還在](media/cover.webp)

*玩家和 AI 用同一套規則撿金幣，重新打開頁面後進度還在*

## 安裝

用 `hearthroom game init` 建的新卡已經內附官方版，不用另外安裝。要換成社群版，直接安裝就會取代官方版：

```sh
hearthroom component add community/game-core --dir my-game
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
hearthroom component remove official/game-core --dir my-game
hearthroom component add community/game-core --dir my-game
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

`contexts/starter.json` 和 `card.json` 裡的 `collect` 工具是建卡時就有的。做自己的遊戲時，工具名稱要和動作名稱一樣。

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const game = createGame({
    id: 'token-demo',
    saveVersion: 1,
    initial: () => ({ tokens: 0 }),
    commands: {
      collect: {
        description: 'Collect one token',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.tokens < 5 ? null : 'Round complete'),
        apply(state) {
          state.tokens += 1;
          return [{ type: 'token:collected' }];
        },
      },
    },
    steps: {
      aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ tokens: state.tokens }) },
    },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p id="count"></p><button id="me">撿一枚</button> <button id="ai">請 AI 撿一枚</button><p id="note"></p>';
  const $ = (id) => root.querySelector('#' + id);

  const draw = () => {
    $('count').textContent = game.state.tokens + ' / 5';
    $('me').disabled = $('ai').disabled = game.state.tokens >= 5;
  };
  game.on('state:change', draw);

  $('me').onclick = () => {
    const move = game.dispatch('collect', {});
    if (move.ok) game.save.checkpoint();
    $('note').textContent = move.ok ? '' : move.error;
  };
  $('ai').onclick = async () => {
    $('ai').disabled = true;
    try {
      const { rows } = await game.turn.run([{ step: 'aiCollect' }]);
      $('note').textContent = rows[0].status === 'applied' ? 'AI 撿了一枚' : 'AI 這一步沒有完成';
    } catch (err) {
      $('note').textContent = 'AI 這一步沒有完成 (' + err.code + ')';
    }
    draw();
  };

  if (!(await game.save.restore())) game.save.startNew();
  draw();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：「0 / 5」和兩顆按鈕。按「撿一枚」數字加一；按「請 AI 撿一枚」，AI 也照同一條規則加一，下方出現「AI 撿了一枚」。到 5 之後兩顆按鈕都停用。重新整理後數字還在。預覽裡的 AI 是模擬的，不花積分。

## API

### `createGame(definition, sdk, options)`

`definition` 是遊戲的規則：

| 欄位 | 必填 | 說明 |
|---|---|---|
| `id` | 是 | 遊戲代號。存檔跟著它，發布後不要改。 |
| `saveVersion` | 是 | 存檔版本，正整數。狀態的格式改了就加一，並提供 `migrate`。 |
| `initial(seed)` | 是 | 回傳開局狀態。狀態只能放可以轉成 JSON 的東西。 |
| `commands` | 是 | 動作。每個動作有 `description`、`schema`（參數格式）、`sources`（誰能用：`player`、`model`、`system`）、選填的 `validate(state, args)`（回傳字串就是拒絕的原因），以及 `apply(state, args, ctx)`。 |
| `steps` | 否 | AI 回合的步驟：`version`、`channel`、`context`、`tool`、`vars(state, input)`，選填 `fallback`。 |
| `derive(state)`、`project(state)` | 否 | 算出不用存的值；決定哪些內容可以公開。 |

`apply` 直接修改收到的 `state`，並且一定要回傳事件陣列，沒有事件就回傳 `[]`。隨機請用 `ctx.rng`，不要用 `Math.random()`，重播才會得到同樣的結果。

`options`：`assetManifest` 是素材清單；`seed` 固定隨機種子；`slots: true` 開啟多格存檔，`slots: { label, max }` 可以替存檔取名、限制格數（1 到 10）。

### 遊戲進行

| 成員 | 說明 |
|---|---|
| `game.state` | 目前的狀態，只拿來讀。 |
| `game.dispatch(name, args)` | 執行一個動作，回傳 `{ ok, error }`。 |
| `game.on(event, fn)` | 監聽事件，回傳取消函式。`state:change` 在狀態改變或讀檔後發出；動作回傳的事件也用這個收。 |
| `game.locked` | 進度被鎖住的原因，沒鎖是空值。 |
| `game.log()`、`game.replay(log)`、`hashState(state)` | 匯出動作紀錄、重播、比對狀態，找問題用。 |

### AI 回合

| 成員 | 說明 |
|---|---|
| `await game.turn.run([{ step, input }])` | 執行 1 到 16 個步驟，回傳 `{ rows, charged }`。每一列的 `status` 是 `applied`（完成）、`fallback`（改用備用結果）、`failed`、`stopped` 或 `unknown`（結果還不確定）。 |
| `game.turn.stop()` | 停止正在跑的 AI，已產生的部分照用量扣積分。 |
| `game.turn.retryable()`、`game.turn.retry()` | 查看並重做失敗的步驟，已完成的不會重做。 |
| `game.turn.pending()`、`game.turn.resume({ manual: true })` | 查看還沒確定結果的步驟，並在玩家按下按鈕時核對。 |

### 存檔與素材

| 成員 | 說明 |
|---|---|
| `await game.save.restore()` | 讀取這段對話的存檔，讀到回傳 `true`。 |
| `game.save.startNew(seed?, { replace })` | 開新局。自己做的「開新局」按鈕請傳 `replace: true`，才會取代已有的存檔。 |
| `await game.save.checkpoint()` | 存檔，回傳 `{ ok, reason }`。AI 回合會自己存；玩家自己的動作不會，要在過關、結束回合這類時機呼叫。 |
| `await game.save.restorable()` | 能不能從對話紀錄把遊戲接回來：`true`、`false`，不確定時是 `null`。1.9.12 起才有。是 `true` 才顯示還原按鈕，按下時呼叫 `game.save.restore(undefined, { manual: true })`。 |
| `game.save.continueFromSave()` | 出現 `unsaved_progress` 時，改從存檔接著玩。 |
| `game.slots.list()`、`saveAs(key?)`、`load(key)`、`startNew()`、`remove(key)`、`usage()` | 多格存檔：列出、另存、載入、開新局、刪除、用量。要開啟 `slots`。 |
| `game.assets.url(key)`、`game.assets.preload(group)` | 取得素材網址、預先載入一組素材。 |

顯示隔天前先暫停操作，呼叫 `await game.save.checkpoint(undefined, { critical: true })`。只在 `ok` 時繼續。失敗時顯示 `code`，重試同一份狀態，別再發一次獎勵。`SAVE_TIMEOUT` 表示八秒內未確認，寫入仍可能完成。同一局等待中的普通無名存檔可合併，成功後用 `requestedRevision` 與 `savedRevision` 對照請求與實存版次。具名存檔和付費紀錄分開保存。

存檔格、多位 AI 的記憶與斷線後的核對，細節在[開發說明](https://github.com/hearthroom/components-community/blob/main/components/game-core/AGENTS.md)（英文）。

## 錯誤處理

動作不合規則時不會丟錯，`game.dispatch` 會回傳 `{ ok: false, error }`：

| `error` | 原因與處理 |
|---|---|
| `Unknown command` | 動作名稱打錯，或沒有寫在 `commands`。 |
| `Command source is unavailable` | `sources` 沒有列出這個來源，例如 AI 用的動作少了 `model`。 |
| `Command arguments do not match the schema` | 參數不符合 `schema`。 |
| 你在 `validate` 寫的字串 | 規則不允許，可以直接顯示給玩家。 |
| `Command must return an array of typed events`、`Expected a JSON value` | `apply` 沒有回傳事件陣列，或狀態裡放了不能轉成 JSON 的東西。 |

`game.turn.run`、`retry` 失敗時會丟錯，用 `err.code` 判斷。`err.sent === false` 表示這一步沒有送到 AI。

| `err.code` | 原因與處理 |
|---|---|
| `BUSY` | 上一步還在跑。執行中先停用按鈕。 |
| `not_ready` | 還沒讀檔或開新局。先完成 `restore()` 或 `startNew()`。 |
| `invalid_plan` | 步驟名稱不存在，或數量不在 1 到 16 之間。 |
| `capability_missing` | 這張卡或這段對話不能用 AI 或存檔，看 `err.data.capability`。 |
| `save_unavailable`、`save_over_budget` | 存檔讀寫不了，或這一局太大。後者請玩家刪掉不要的存檔。 |
| `conversation_changed` | 玩家換了對話，這一步作廢。 |
| `newer_progress` | 1.9.12 起。另一個分頁有更新的進度，這一步沒有送出。請玩家重新整理。 |
| `unsaved_progress` | 存檔之後的進度接不回來。讓玩家按按鈕呼叫 `game.save.continueFromSave()`。 |
| `slots_full`、`slot_busy`、`slot_unreadable` | 存檔格滿了、那一格還有結果沒確定、那一格讀不出來。 |

`game.locked` 有值時，請玩家重新整理頁面。不想自己做這些提示，可以裝 `community/game-barrier` 和 `community/game-turn-ux`。

安裝時出現 `conflicting sources for game-core`，表示 `hearthroom` 是 0.13.42 以前的版本。執行 `hearthroom upgrade` 後再裝一次。卡片沒有被改動，照常能用。

## 限制與常見問題

**重新整理後，為什麼少了幾步，或回到開局？**
玩家的動作之後沒有呼叫 `game.save.checkpoint()`。操作很頻繁的遊戲不要每次都存，停手約 2 秒存一次，一直在動就約 10 秒存一次，因為平台限制每分鐘的寫入次數。另外，開頁時要先 `await game.save.restore()`，回傳 `false` 才開新局。

**同一份紀錄重播，結果為什麼不一樣？**
規則裡用了 `Math.random()` 或現在時間。隨機改用 `ctx.rng`，時間改由動作參數傳入。

**隱藏資訊會不會被 AI 看到？**
AI 只會看到 `vars` 回傳的內容，不要把答案放進去。步驟的參數本身就是祕密時，再加上 `replay: 'none'`。

**換了遊戲 `id`，舊存檔會怎樣？**
讀不到，等於另一個遊戲。只是改規則或狀態格式，請保留 `id`，提高 `saveVersion` 並提供 `migrate`。

**存檔不見了，還能從對話紀錄接回來嗎？**
有機會。進度要能完整從 AI 回合的紀錄推算出來才行；最後一次 AI 回合之後才做的動作，以及設了 `replay: 'none'` 的步驟，不在紀錄裡。

**多格存檔可以存幾格？**
每張卡 10 格，一格一局。`saveAs()` 存的是副本，之後的回合不會改到它；`load()` 會取代這段對話正在玩的那一局。
