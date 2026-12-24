# 隨機、骰子與牌堆

這是一組計算隨機結果的函式：抽獎、擲骰、洗牌、抽牌和每日種子。同一個種子永遠算出同樣的結果，所以重新整理或重播都不會變。

它只負責算，不畫畫面，也不替你存檔；結果要怎麼顯示、存在哪裡，由你的卡片決定。

**什麼時候用**：掉落、抽卡、牌組、骰子公式，或每天同一題的挑戰。如果要在聊天裡顯示擲骰畫面，改用 `community/chat-check-roll`，它已經內含這組函式。

![用 game-rng-kit 擲骰、抽獎、洗牌的示範畫面](media/cover.webp)

*用 game-rng-kit 擲骰、抽獎、洗牌的示範畫面*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-rng-kit --dir my-game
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
hearthroom component add community/game-rng-kit --dir my-game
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
  const { createSeededRng, rollDice, weightedPick, createDeck, drawCards } = await use('game-rng-kit');
  const rng = createSeededRng('demo-1');
  const deck = createDeck(['斬擊', '格擋', '火花', '專注'], rng);

  sdk.stage.open('full');
  const show = (text) => {
    const line = document.createElement('p');
    line.textContent = text;
    sdk.stage.el().append(line);
  };

  show('2d6+3 → ' + rollDice(rng, '2d6+3').total);
  show('掉落 → ' + weightedPick(rng, [{ item: '藥水', weight: 70 }, { item: '遺物', weight: 30 }]));
  show('抽三張 → ' + drawCards(deck, 3, rng).drawn.join('、'));
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：三行文字：`2d6+3 → 12`、`掉落 → 遺物`、`抽三張 → 格擋、斬擊、火花`。重新整理後結果一模一樣；把 `demo-1` 換成別的字，結果才會變。

## API

### 種子

| 函式 | 回傳 | 說明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 用字串種子建立隨機來源。`next()` 回傳 0 到 1（不含 1）的小數，`int(n)` 回傳 0 到 n−1 的整數。 |
| `forkSeed(baseSeed, salt)` | `string` | 從一個種子分出另一個種子，讓不同系統互不影響。 |
| `dailySeed(date?)` | `string` | 回傳 `daily:YYYY-MM-DD`。不填日期就用現在的 UTC 日期。 |

### 抽取

| 函式 | 回傳 | 說明 |
|---|---|---|
| `weightedPick(rng, items)` | 抽中的 `item` | `items` 是 `[{ item, weight }]`，權重越大越容易抽中，權重 0 不會被抽中。 |
| `shuffle(rng, list)` | 新陣列 | 回傳洗好的新陣列，不改原本的陣列。 |
| `sample(rng, list, count)` | 新陣列 | 抽出 `count` 個不同位置的元素，不改原本的陣列。 |
| `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt })` | `{ hit, nextStreak, rate }` | 有保底的抽獎。`streak` 是在這次之前連續沒中的次數。第 `softPityAt` 抽起機率逐步提高，第 `hardPityAt` 抽必中；不填 `softPityAt` 就只有必中。把 `nextStreak` 存起來給下一次用。 |

### 骰子

| 函式 | 回傳 | 說明 |
|---|---|---|
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | 支援 `d20`、`2d6+3`、`1d8+1d4-1`，以及取高取低：`2d20kh1` 取最高一顆、`2d20kl1` 取最低一顆、`4d6dl1` 去掉最低一顆、`4d6dh1` 去掉最高一顆。 |
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | 只檢查公式寫得對不對，不擲骰。 |

### 牌堆

| 函式 | 回傳 | 說明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 建立牌堆。給了 `rng` 會先洗牌，不給就照原順序。 |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | 抽牌到 `hand`，直接修改 `deck`。抽牌堆空了，會把 `discard` 洗回去再抽；兩邊都空了，就只給抽得到的張數。 |
| `discardCard(deck, index, exhaust?)` | 移走的牌，或 `null` | 把手上第 `index` 張（從 0 算）移到 `discard`；第三個參數填 `true` 就移到 `exhaust`，不會再洗回來。 |

`rng` 都是必填。在 `game-core` 的指令裡，直接傳指令收到的 `rng`；其他地方用 `createSeededRng` 建立。

## 錯誤處理

參數不對時會立刻丟出 `TypeError` 或 `RangeError`，訊息以 `game-rng-kit:` 開頭。常見的有：

| 訊息 | 原因與處理 |
|---|---|
| `expected an RngLike object` | `rng` 沒傳，或傳錯東西。第一個參數要是 `createSeededRng` 的結果，或 `game-core` 給的 `rng`。`drawCards` 的 `rng` 在第三個。 |
| `seed must be a string` | 種子要是字串，數字請先轉成字串。 |
| `total weight must be … greater than 0` | 每個選項的權重都是 0。至少要有一個大於 0。 |
| `sample count must be an integer between 0 and …` | 要抽的數量比清單還多。先用 `Math.min(count, list.length)`。 |
| `invalid dice term`、`malformed dice expression` | 骰子公式寫錯。讓玩家自己輸入公式時，先用 `parseDiceExpr` 試一次，並接住錯誤。 |
| `softPityAt must be … between 1 and hardPityAt` | 開始提高機率的次數不能晚於必中的次數。 |
| `dailySeed expects strict YYYY-MM-DD format` | 日期要寫成 `2026-12-18`，而且要真的存在。 |

`discardCard` 找不到那張牌時不會丟錯，只回傳 `null`。

## 限制與常見問題

**用了 `game-core`，還要自己建立隨機來源嗎？**
不用，把指令收到的 `rng` 傳進來。在指令裡另外建立，每次都會從頭開始，結果就會一直重複。

**動畫和音效的隨機也能共用同一個 `rng` 嗎？**
不要。畫面每多取一次，遊戲後面的結果就跟著變。請另外建立一個，例如 `createSeededRng('fx')`。

**牌堆可以存檔嗎？**
可以。牌堆是一般物件，只要牌本身能轉成 JSON。

**每日挑戰隔天重播會不會變？**
開局時把日期存下來，再傳給 `dailySeed(日期)`。不填日期的話，隔天算出來就是另一個種子。

**骰子有上限嗎？**
每一項最多 1,000 顆、每顆最多 1,000,000 面，一個公式最多 16 項。
