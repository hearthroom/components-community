# 音效合成器

用程式產生音效，不需要音檔。內建 32 種，從點擊、金幣到爆炸；也可以用文字描述，例如「濕潤史萊姆被木棒打到」，它會選出最接近的內建音效，再依材質和形容詞調整。

它只做短音效，沒有背景音樂，也不能播放你自己的音檔。

**什麼時候用**：按鈕、打擊、得分這類短音效。需要音樂、人聲或錄好的聲音時，請用自己的音檔。

![用 sfx-synth 製作的音效試聽頁，每顆按鈕是一種音效](media/cover.webp)

*用 sfx-synth 製作的音效試聽頁，每顆按鈕是一種音效*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/sfx-synth --dir my-game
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
hearthroom component add community/sfx-synth --dir my-game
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
export async function start({ sdk, use }) {
  const { createSfxSynth, describe } = await use('sfx-synth');
  const sfx = createSfxSynth();

  const sounds = {
    '金幣': 'coin',
    '開門': 'door',
    '打史萊姆': describe('濕潤史萊姆被木棒打到'),
  };

  sdk.stage.open('full');
  for (const [label, sound] of Object.entries(sounds)) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'min-height:44px;margin:8px';
    button.onclick = async () => {
      await sfx.unlock();
      sfx.play(sound);
    };
    sdk.stage.el().append(button);
  }
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。瀏覽器規定要等玩家點過畫面才能出聲，所以在點擊裡先 `await sfx.unlock()`，再播放。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：三顆按鈕，按下去各播一種音效。第三顆的聲音是用文字描述產生的。

## API

### `createSfxSynth(options)`

所有選項都可以不填。

| 選項 | 預設 | 說明 |
|---|---|---|
| `volume` | `0.8` | 音量，0 到 1。 |
| `muted` | `false` | 一開始要不要靜音。 |
| `maxVoices` | `8` | 同時最多幾個聲音，1 到 32。超過時最舊的會淡出。 |
| `audioContext`、`destination` | 自己建立 | 想接到自己的音訊系統時才需要。只給 `audioContext` 也可以；給 `destination` 時，要一起給它所屬的 `audioContext`。 |

| 成員 | 說明 |
|---|---|
| `await unlock()` | 讓瀏覽器允許出聲，要在玩家點擊時呼叫。 |
| `play(sound, { volume, pitch, pan, vary, cooldownMs })` | 播放。`sound` 是名稱或音色。`pitch` 是音高倍率，`pan` 是左右位置（-1 到 1），`vary` 讓每次略有不同（0 到 0.3），`cooldownMs` 避免同一個聲音連續重疊。 |
| `define(name, sound)` | 登記自己的音色，之後用名稱播放。 |
| `setVolume(value)`、`setMuted(on)` | 調整音量、靜音。 |
| `volume`、`muted`、`activeVoices` | 目前的音量、是否靜音、正在播幾個。 |
| `destroy()` | 停用。 |

### 產生音色

這三個函式回傳音色，交給 `play()` 或 `define()`：

| 函式 | 說明 |
|---|---|
| `describe(text, seed?)` | 用文字描述，支援中文和英文。同樣的文字每次結果相同，加上 `seed` 得到其他變化。 |
| `preset(name, seed?)` | 取出內建音色，加上 `seed` 得到小變化。 |
| `mutate(sound, amount?, seed?)` | 微調一個音色，`amount` 是 0 到 1，預設 0.15。 |

### 內建音效

名稱也可以從 `PRESET_NAMES` 取得。

| 種類 | 名稱 |
|---|---|
| 介面 | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` |
| 戰鬥 | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` |
| 獎勵與結局 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` |
| 動作與物件 | `jump`、`step`、`splash`、`magic`、`door`、`cardFlip`、`diceRoll`、`stamp`、`gavel` |

## 錯誤處理

| 訊息或情況 | 原因與處理 |
|---|---|
| `Unknown sound: …`、`Unknown preset: …` | 名稱打錯，或還沒用 `define()` 登記。 |
| `Invalid sound target` | `play()` 收到的不是名稱，也不是音色。 |
| `Bad name`、`Bad patch`、`Bad layer` | `define()` 的名稱是空白，或音色格式不對。 |
| 沒有聲音 | 還沒 `unlock()`、已經靜音、音量是 0，或瀏覽器不支援。這種情況不會報錯。 |

## 限制與常見問題

**第一次按沒有聲音？**
`unlock()` 需要一點時間，請先 `await` 它，再呼叫 `play()`。

**`describe` 會呼叫 AI 嗎？**
不會，它在玩家的裝置上比對關鍵字，不花積分。沒有對到任何關鍵字時，也會給一個聲音，但跟描述無關。

**可以停掉正在播的聲音嗎？**
不能單獨停一個，`setMuted(true)` 可以全部靜音。聲音都很短，會自己結束。

**怎麼跟遊戲事件接在一起？**
用 `game-core` 時，在 `game.on('state:change', …)` 裡依事件名稱呼叫 `play()`。想連畫面效果一起播，把它傳給 `community/game-juice`。
