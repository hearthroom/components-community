# 可重現隨機、骰子公式、牌堆與每日種子

這個組件（`community/game-rng-kit`）為遊戲卡與劇情卡提供可重現的隨機工具：加權抽取、漸進機率與必中計數（隨未命中次數提高機率，達到指定次數必定命中的軟硬保底機制）、RPG 骰子公式、自動重洗的純 JSON 牌堆，以及全球一致的 UTC 每日挑戰種子。同一個種子每次重播都會算出完全一樣的序列，重新整理網頁也不會改變玩家的手牌或掉落結果。

函式庫零外部依賴、不碰 DOM，並採用與 `official/game-core` 相同的 FNV-1a 與 mulberry32 演算法，可以在指令裡直接傳入 `ctx.rng` 共用隨機流。

**什麼時候用**：適合需要可重現加權掉落、必中計數（`pityRoll`）、骰子公式（`2d6+3`、`2d20kh1`、`4d6dl1`）、抽牌棄牌管理，或同日同關每日種子的卡片。如果需要在聊天冒險裡顯示帶動畫的檢定擲骰卡與隱藏難度防火牆，改裝 `community/chat-check-roll`（它已內含本組件）。

![community/game-rng-kit 提供的可重現骰子公式、加權抽取、保底計數與牌堆工具](media/cover.webp)

*`community/game-rng-kit` 提供的可重現骰子公式、加權抽取、保底計數與牌堆工具*

## 安裝

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `game-rng-kit`）。

## 最小範例

```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, dailySeed } =
  await import(url('game-rng-kit'));

// 在 game-core 的 command.apply(draft, args, { rng }) 裡直接傳入 ctx.rng：
const check = rollDice(rng, '2d6+3');
const drop = weightedPick(rng, [
  { item: '藥水', weight: 70 },
  { item: '遺物', weight: 30 },
]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;

const deck = createDeck(['斬擊', '格擋', '火花', '專注'], rng);
const { drawn, reshuffled } = drawCards(deck, 3, rng);
const todaySeed = dailySeed('2026-12-18'); // 'daily:2026-12-18'
```

## API

### 種子與隨機抽取

| 函式 | 回傳值 | 說明 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 建立與 `official/game-core` 同演算法的獨立確定性隨機數流 |
| `forkSeed(baseSeed, salt)` | `string` | 雜湊派生不撞號的子種子，供獨立子系統分流，且不外洩原始種子字串 |
| `dailySeed(utcDateStr?)` | `string` | 回傳 UTC 日期種子 `'daily:YYYY-MM-DD'`（傳入日期字串時會驗證真實曆法日期） |
| `weightedPick(rng, items)` | `T` | 依 `[{ item, weight }]` 加權抽取一項，自動略過權重為 `0` 的項目（總權重 `<= 0` 時拋錯） |
| `shuffle(rng, list)` | `T[]` | 以 Fisher-Yates 演算法回傳洗牌後的新陣列，不改動原陣列 |
| `sample(rng, list, count)` | `T[]` | 不放回抽取 `count` 個不重複元素，不改動原陣列 |

### 骰子公式與必中計數

| 函式 | 回傳值 | 說明 |
|---|---|---|
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | 解析並驗證骰子公式語法，不消耗 `rng` 隨機數 |
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | 計算 RPG 骰子公式，支援 `d20`、`2d6+3`、`2d20kh1`、`2d20kl1`、`4d6dl1`、`4d6dh1` 與多項加減 `1d8+1d4-1` |
| `pityRoll(rng, options)` | `{ hit, nextStreak, rate }` | 依 `baseRate` 判定，從 `softPityAt` 起線性提高機率，達 `hardPityAt` 必定命中並將 `nextStreak` 歸零 |

### 純 JSON 牌堆管理

| 函式 | 回傳值 | 說明 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 建立可 JSON 序列化的牌堆狀態（傳入 `rng` 時會先洗勻抽牌堆） |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | 原地抽出最多 `count` 張牌進 `hand`；`draw` 抽空時自動將 `discard` 洗回 `draw` |
| `discardCard(deck, index, exhaust?)` | `T \| null` | 將 `deck.hand[index]` 移入棄牌堆 `discard`；`exhaust` 為 `true` 時移入不再洗回的消耗堆 `exhaust` |

## 常見問題

**在 `official/game-core` 的指令裡，要自己呼叫 `createSeededRng` 還是傳入 `ctx.rng`？**
請直接把 `ctx.rng` 傳給 `rollDice`、`weightedPick`、`pityRoll` 與 `drawCards`。在指令裡每次新建隨機流會重設序列，共用 `ctx.rng` 才能確保操作紀錄重播結果一致。

**特效粒子或音效的隨機微調，可以共用同一個 `rng` 嗎？**
不要共用。畫面與音效屬於表現層，請另外建立獨立的 `createSeededRng('fx')`；若在畫面幀迴圈裡消耗 `ctx.rng`，掉幀或重新載入存檔時就會改變遊戲規則的隨機序列。

**`createDeck` 產生的牌堆可以直接放進 `game.state` 存檔嗎？**
可以，只要你放進牌堆的每張牌（字串、ID 或純資料物件）都能序列化成 JSON 即可。`draw`、`hand`、`discard` 與 `exhaust` 都是純陣列，不含類別原型或閉包。

**每日挑戰要怎麼確保隔天重播舊紀錄時種子不會變？**
開局時把當天的 UTC 日期字串（例如 `'2026-12-18'`）記進開局種子或指令參數，再傳入 `dailySeed(dateStr)`。不帶參數呼叫 `dailySeed()` 會讀取當下 UTC 時間，隔天重播就會拿到不同日期。
