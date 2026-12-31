# 時間線矛盾檢查（`community/timeline-lint`）

上架前跑一次的作者端檢查：找出世界書詞條跟時間線對不上的地方。詞條和時間線紀錄是分開寫的，改了一邊忘了另一邊，往往要實際遊玩才撞到，這個組件讓你先抓出來。它只讀資料、印報告，不會改你的詞條，也不會呼叫 AI。

檢查六類：

| 類別 | 什麼情況會報 |
|---|---|
| `dead-alive` | 時間線寫這個人死了，詞條卻沒標 `dead: true`，標題和內文也沒有「已故」「生前」這類字，等於把他寫成還活著。 |
| `era-clash` | 詞條內文提到另一個人，兩人的紀錄年分差了 80 年以上，根本不同時代。 |
| `ambiguous` | 這個名字在不只一個世界有紀錄，詞條卻沒標是哪個世界的。 |
| `unknown-world` | 詞條標的 `world` 在時間線裡找不到，名字對不上，這條詞條完全沒被檢查。 |
| `dead-year` | 詞條標了 `deadY`，跟時間線的死訊年分對不上。 |
| `attr-clash` | 詞條 `attrs` 寫的值，跟時間線 `set` 出來的最新值不一樣。 |

![上架前跑一次，詞條跟時間線打架的地方先抓出來](media/cover.webp)

*上架前跑一次，詞條跟時間線打架的地方先抓出來*

## 安裝

```sh
hearthroom component add community/timeline-lint --dir my-game
hearthroom media manifest my-game
```

檔案會放在 `assets/components/community/timeline-lint@<版本>/`。

## 資料格式

- **詞條**：`[{ name, text, world?, dead? }]`，分別是標題、內文、屬於哪個世界、是否已故。`name` 要跟紀錄 `who` 裡的名字完全一樣。`dead` 是 0/1 欄位：標 `true`（或 `1`）代表你知道他已故，`dead-alive` 就完全不看詞表；不寫或 `false` 才退回用詞表比對。已故人物建議優先用它。
- **紀錄**：`{ home, worlds: [{ name, records }] }`。只有一個世界時可以簡寫成 `{ records }`，這時詞條有沒有標 `world` 都照查。
- 每筆紀錄：`who`（名字陣列）、`text`、`when: { y }`（年分）、`died`（這筆是誰的死訊，可省略）、`raised`（這筆是誰復活，可省略）。
- 詞條可再加 `deadY`（死亡年分，數字）與 `attrs`（`{ 鍵: 值 }`，例如 `{ "年齡": 16 }`）。`dead-year` 會報「詞條「周大海」標的死亡年是第 7 年，時間線的死訊在第 3 年：兩邊有一邊寫錯了，對一下。」；`attr-clash` 會報「詞條「阿澄」的「年齡」寫 16，時間線 set 出來的最新值是 70：改了一邊忘了另一邊（轉生、性轉、返老還童最常見）。」時間線沒有 `set` 過的鍵不比、不報。
- 紀錄可再加 `set`（`{ 鍵: 值 }`，從這筆起生效）、`cred`（`"belief"` 或 `"hearsay"`，不寫＝事實），以及覆核用的 `ev`（依據原文句）與 `pending`（AI 判不動的點）；檢查時不看 `ev`、`pending`。

**傳聞不算數。** `cred: "hearsay"`（或 `"belief"`）的死訊不算死：詞條把他寫成活人，不會報 `dead-alive`；傳聞的年分也不算進 `era-clash` 的時代區間。

## 範例一：用 Node 在本機跑

`dist/index.mjs` 是給程式匯入的函式庫，直接 `node dist/index.mjs` 不會有任何輸出。在 `my-game` 資料夾放三個檔案。

`entries.json`（詞條）：

```json
[
  { "name": "周大海", "text": "碼頭工頭，每天在南岸扛貨。", "world": "北境" },
  { "name": "晴川", "text": "船家女，小時候聽過阿遠的故事。" }
]
```

`data.json`（時間線紀錄）：

```json
{
  "home": "北境",
  "worlds": [
    { "name": "北境", "records": [
      { "who": ["周大海"], "text": "周大海死於沉港", "when": { "y": 3 }, "died": ["周大海"] },
      { "who": ["晴川"], "text": "晴川在船屋找到鐵盒", "when": { "y": 1 } },
      { "who": ["阿遠"], "text": "阿遠重建碼頭", "when": { "y": 90 } }
    ] },
    { "name": "南洲", "records": [
      { "who": ["晴川"], "text": "南洲的晴川出海", "when": { "y": 5 } }
    ] }
  ]
}
```

`lint.mjs`（路徑裡的版本號換成你裝到的版本）：

```js
import { readFileSync } from 'node:fs';
import { lint, report } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const [entriesFile = 'entries.json', dataFile = 'data.json', lang = 'zh-Hant'] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const result = lint(read(entriesFile), read(dataFile));

console.log(report(result, lang));
process.exitCode = result.problems.length ? 1 : 0;   // 有矛盾時回傳 1，方便接在發布流程前
```

執行：

```sh
node lint.mjs
```

輸出：

```text
❌ 找到 3 處詞條跟時間線打架：
- 詞條「周大海」把他寫成還活著，時間線〈北境〉第 3 年已經有他的死訊。標 dead: true，或改詞條、加「生前」「已故」這類字。
- 詞條「晴川」這個名字在 〈北境〉、〈南洲〉 都有紀錄，詞條沒標是哪個世界的：加 world 欄位，不然查閱會選錯人。
- 詞條「晴川」提到阿遠，但晴川的紀錄在 1 年、阿遠的在 90 年，兩人差了一個時代：別把他們寫成見過面。
（共查了 2 條詞條）
```

## 範例二：在卡片開發階段呼叫

下面是 `assets/game/main.mjs` 的完整內容，開發時跑一次，報告會印在主控台。它是作者工具，確認完就拿掉，不要留給玩家。

```js
export async function start({ use }) {
  const { lint, report } = await use('timeline-lint');

  // 換成你自己的詞條與紀錄
  const ENTRIES = [{ name: '周大海', text: '碼頭工頭，每天在南岸扛貨。' }];
  const DATA = { records: [{ who: ['周大海'], text: '周大海死於沉港', when: { y: 3 }, died: ['周大海'] }] };

  console.log(report(lint(ENTRIES, DATA), 'zh-Hant'));
}
```

## 覆核總表（review）

蒸餾或手寫完時間線，給原作者過目的那一頁。它回傳一整頁 HTML 字串，存成檔案用瀏覽器打開即可。

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { review } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
writeFileSync('覆核.html', review(read('entries.json'), read('data.json')));   // 用瀏覽器打開 覆核.html
```

- 最上面嵌著 lint 報告；帶 `pending` 的紀錄集中成「待裁清單」，先看這裡。
- 每筆紀錄一列，附依據原文 `ev`；證據等級與「誰認為／誰傳的」可以直接改，不要的列把勾拿掉。
- 按「匯出改好的時間線 JSON」拿回改好的資料：`pending` 與取消勾選的列自動清掉。
- 紀錄不必有 `id`：匯出按列的位置對應。頂層其他欄位（例如 `rels`、`open`）在匯出裡原樣保留。

## API

- `lint(entries, data)` → `{ problems, checked }`。`problems` 每一項有 `kind`、`entry`，另依類別帶 `world`、`year`、`who`、`a`、`b`、`worlds`；`checked` 是詞條數。
- `report(result, lang?)` → 給人看的文字。
- `lang`：報告的語言，`zh-Hant`（預設）、`zh-Hans`、`en`。其他值一律用 `zh-Hant`。
- `textOf(lang)` → 該語言的句型表。
- `review(entries, data)` → 覆核總表的 HTML 字串（見上節）。

`data` 一定要傳物件（沒有紀錄就傳 `{ records: [] }`）。

## 常見問題

**詞條裡的人在時間線查不到，為什麼不報？** 世界書本來就會有很多時間線沒寫到的人（路人、店家、背景角色）。查無紀錄不代表矛盾，全報出來反而蓋掉真正的問題。

**內文寫了「死」，為什麼還是報 `dead-alive`？** 單一個「死」字不算已故標記，因為「死黨」「死對頭」這類詞講的是活人。要用「已故」「生前」「死於」「去世」「陣亡」這類明確的詞。

**怎麼讓詞條明確算作已故？** 在詞條加 `dead: true`。這是結構化欄位，不用靠內文用字，建議優先用。沒標的舊詞條才看詞表。

**英文詞條呢？** 認得的英文詞只有這幾個：`deceased`、`the late`、`died`、`killed`、`passed away`、`posthumous`。比對是**整個詞、不分大小寫**：`The late`、`Deceased` 認得，`skilled` 不算 `killed`，`studied` 不算 `died`。清單以外的寫法（例如 `fallen`、`perished`）不認得。中文詞照子字串比對。

**提到的人名怎麼比對？** `era-clash` 掃內文時，拉丁字母的名字要整個詞才算、不分大小寫（提到 `Anna` 不算提到 `Ann`）；中文名照子字串比對。

**出現 `unknown-world` 怎麼辦？** 檢查詞條的 `world` 有沒有打錯字，要跟 `worlds[].name` 一模一樣。修好之前，這條詞條沒有被檢查過。

**死了又復活的角色？** 在紀錄裡加 `raised`。時間最晚的生死紀錄是復活，就不報。

**差幾年才算不同時代？** 80 年。取兩人各自最早到最晚的紀錄年分，兩段之間相差 80 年以上才報。沒有年分的紀錄不參與這一類。

## 測試

```
node test/timeline-lint.test.mjs
```
