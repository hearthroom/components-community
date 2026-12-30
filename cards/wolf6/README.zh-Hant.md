# 狼人殺完整範例

一整張 6～12 人狼人殺遊戲卡的原始碼：支援一個人與 5～11 位 AI 同桌，也能開房間傳連結和朋友一起玩、空位由 AI 補滿，從發牌、夜晚行動、發言、投票到終局公開身分。它是整張卡，不是能加進別張卡的零件。

完整原始碼在 [`cards/wolf6`](https://github.com/hearthroom/components-community/tree/main/cards/wolf6)，按這一頁的「儲存庫」也會到那裡。

**什麼時候用**：想做單人或多人連線、多位玩家與 AI 同桌且各有祕密的遊戲，想看完整作品怎麼組成（包含房間座位與個人軍師），或想改出自己的狼人殺規則。只需要讓幾位 AI 各記各的，用 `community/multi-context-table` 就好；只需要多人房間零件，可參考 `community/multiplayer-seats`、`community/multiplayer-turns` 與 `community/multiplayer-lobby`。

![多人等待室。朋友加入後，房主就能開始。](promo/lobby.webp)

*多人等待室。朋友加入後，房主就能開始。*

想先玩玩看，按組件庫這一頁的「試玩示範卡」。

## 安裝

下載整個儲存庫：

```sh
git clone https://github.com/hearthroom/components-community
cd components-community
npm ci
```

狼人殺在 `cards/wolf6` 資料夾。下載不需要登入，也不花積分。

`hearthroom component add community/wolf6` 不適用整張卡，只會在你的卡片裡放一份授權檔。

## 最小範例

先從規則看起，不用打開遊戲。需要 Node.js 22 以上。在 `components-community` 資料夾裡新增 `boards.mjs`，貼上：

```js
import { SIZES, levelsFor, boardOf, nightSteps } from './cards/wolf6/rules.mjs';

for (const seats of SIZES) {
  for (const level of levelsFor(seats)) {
    console.log(seats, level, boardOf(seats, level), nightSteps(seats, level).join(' > '));
  }
}
```

執行：

```sh
node boards.mjs
```

會列出 6～12 人每種難度有哪些身分，以及夜晚的行動順序。例如 6 人標準局有兩狼、預言家、女巫、獵人和一位平民，夜晚依序是狼人、女巫、預言家。

想改配置，就改 `cards/wolf6/rules.mjs` 裡的 `BOARDS`，存檔後再執行一次。改完用現成的測試檢查：

```sh
node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs
```

這兩組很快就跑完。其他測試也在 `test/` 裡，檔名是 `wolf6` 開頭，其中 `wolf6-long` 開頭的要跑幾分鐘。

## API

### 每個檔案做什麼

| 檔案 | 內容 |
|---|---|
| [`rules.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/rules.mjs) | 規則：身分、夜晚順序、投票、勝負，以及每一席看得到什麼。不碰畫面。 |
| [`room.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/room.mjs)、[`party.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/party.mjs)、[`advisor-room.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/advisor-room.mjs) | 多人房間：房間狀態同步、依席位隔離的私人視角、房間 AI 席位與離線代打、大廳銜接，以及提問人專屬的個人軍師。 |
| [`contexts`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/contexts) | 每一席 AI 和軍師的提示詞與設定。 |
| [`app.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/app.mjs)、[`model.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/model.mjs)、[`facts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/facts.mjs)、[`pages.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/pages.mjs) | 遊戲進行：讀取規則的狀態、記住玩家看到哪裡、處理點擊、叫 AI 行動。 |
| [`view.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view.mjs)、[`view-parts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view-parts.mjs)、[`style.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/style.mjs) | 畫面和樣式。版面依可用空間調整，不看裝置。 |
| [`text.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/text.mjs)、[`copy.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/copy.mjs) | 五種語言的全部文字。 |
| [`night.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/night.mjs)、[`talk.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/talk.mjs)、[`status.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/status.mjs) | 夜晚的等待節奏、從發言找出席位和身分、出錯時的說明。 |
| [`packs.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/packs.mjs)、[`own-cast.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/own-cast.mjs) | 換一桌人物的功能。 |
| [`card.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/card.json)、[`definition.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/definition.md)、[`welcome.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/welcome.md) | 卡片設定、AI 工具和開場。 |
| [`launch.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/launch.mjs)、[`build.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/build.json) | 啟動程式，以及用到哪些組件。 |
| [`docs/strategy-guide.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/strategy-guide.md) | 給 AI 席位讀的打法手冊。 |
| [`art`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/art)、[`promo`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/promo) | 立繪、背景和實機截圖。 |

### `rules.mjs` 常用的匯出

| 名稱 | 說明 |
|---|---|
| `makeWolf(options)` | 產生遊戲定義，交給 `game-core` 的 `createGame`。 |
| `BOARDS`、`boardOf(seats, level)` | 各人數與難度的身分配置。 |
| `levelsFor(seats)` | 這個人數有哪些難度。 |
| `nightSteps(seats, level)` | 夜晚的行動順序。 |
| `PERSONAS` | 內建人物的說話方式。 |

## 錯誤處理

| 狀況 | 原因與處理 |
|---|---|
| `ERR_MODULE_NOT_FOUND` | `boards.mjs` 沒有放在 `components-community` 資料夾，或在別的資料夾執行。 |
| 改了 `BOARDS`，結果沒變 | 難度名稱寫錯時不會報錯，`boardOf` 會改用標準局。名稱只有 `easy`、`standard`、`advanced`。 |
| 改規則後測試失敗 | 測試寫的是現在的規則。確認是刻意改的，再一起改測試。 |

## 限制與常見問題

**可以改成自己的遊戲發布嗎？**
可以，程式採 MIT 授權，請保留授權檔。圖片由 AI 產生，也包含在內。

**怎麼變成可以預覽、推送的卡片？**
在剛才下載的 `components-community` 裡執行以下指令。需要 Node.js 22 以上和 [Hearthroom CLI](https://cli.hearthroom.club)。請保留完整的 Git 歷史和標籤，建置時會用它們鎖定組件版本。

```sh
cd ..
git clone https://github.com/hearthroom/components
cd components
npm ci
node scripts/build-demo-card.mjs --card ../components-community/cards/wolf6 --engine dom --hosting library --out ../my-werewolf
cd ../my-werewolf
hearthroom card check
hearthroom game preview --serve --open
```

最後一行會開啟單人預覽。AI 回覆是模擬的，不用登入或花積分。要改試多人，先按 Ctrl+C 停止預覽。

- 改過的檔案要先在 `components-community` 提交（commit）再建置，腳本不接受還沒提交的檔案。
- 在 `cards/wolf6/card.json` 換上自己的名稱和簡介。
- 遊戲主程式會成為一個有公開網址的檔案，任何人都讀得到。

**怎麼試多人房間？**
想在本機瀏覽器直接體驗模擬多人房（不用登入、不花積分），在 `my-werewolf` 裡執行：

```sh
hearthroom game preview --players 2 --open
```

先開 P1，點「和朋友玩」。等待室出現「邀請朋友」後，再開 P2。P2 入座後，房主按「開始」。每局發牌時，真人和 AI 一起隨機排座。看身分牌確認自己的號碼，重新連線也不會換號。也可在 `components-community` 執行離線測試。

```sh
node --test test/wolf6-multi-human.test.mjs test/wolf6-multiplayer-ending.test.mjs
```

要在站上試玩，先在建好的卡片資料夾執行 `hearthroom card push`。打開自己的卡片，點「和朋友玩」再點「邀請朋友」，把連結傳給能開啟這張卡的朋友。朋友可以入座或旁觀。啟用 AI 補位時，空位會由 AI 補滿。分出勝負後，玩家和旁觀者都能看到身分與復盤。

**包含其他作品的人物嗎？**
不包含。同人角色包另外製作，不在這份原始碼裡。要做自己的一桌人物，看[角色包說明](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/character-packs.md)（英文）。

**和正在玩的卡片是同一份嗎？**
0.2.0 收錄單人局、多人房間與隨機排座。範例和線上卡片分開發布。

**玩一局要花積分嗎？**
線上使用 AI 可能會花積分，請看遊戲裡的提示。看原始碼、跑測試和本機預覽都免費。
