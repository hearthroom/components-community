# 角色知情與傳話

記錄每位角色知道什麼、從誰聽來、記得哪個版本與信不信，只把角色聽過的事交給 AI。

`community/character-knowledge` 是零依賴的純 JSON 資料函式庫。它把「說過的話」和「每個人各自的筆記」分開存，支援耳背聽錯、刻意說謊、二手變形傳話、第二來源印證與可攔截的定時送達；遊戲規則、客觀真相、畫面與存檔交由作品自行掌控。

**什麼時候用**：角色對同一件事有不同版本、立場或知情範圍時使用（推理審問、宮廷秘辛、商團情報、城鎮傳聞、私下放風聲）。如果同頻道內每個人看到的客觀文字完全一致，單用 `community/multi-context-table` 就夠了。

![莊園範例中三位角色對同一晚持有各自隔離的記憶與立場。](media/cover.webp)

*莊園範例中三位角色對同一晚持有各自隔離的記憶與立場。*

## 安裝

```sh
hearthroom component add community/character-knowledge --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/character-knowledge@1.0.0/dist/index.mjs`

在素材清單載入器把安裝路徑對應到短鍵，交給 `url(...)` 讀取；日後換版只需改一處對應。

## 最小範例

最簡單的遊戲只需要三個名字：`createKnowledge`、`record`、`knownBy`。

```js
const { createKnowledge } = await use('character-knowledge');

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: '北門橋今天重新開放了。' });

know.knownBy('chen'); // [{ id: 1, text: '北門橋今天重新開放了。', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // []（周沒聽過，所以是空的）
```

## API

| 方法 | 用途 |
|---|---|
| `createKnowledge(options?)` | 建立全新純 JSON 狀態，或接上存檔中的 `state`（選填 `limits`、`onReceive`、`onRehear`）。 |
| `record(input)` | 記下一條新宣稱（`by`、`to`、`text`，選填 `tags`、`byStance`、`derivedFrom`、`ref`、`due`、`perceived`、`revealAudience`）。 |
| `share(claimId, to, opts?)` | 把既有宣稱立刻轉告更多人（可接 `onRehear` 處理第二來源印證），或加 `due` 排程之後送達。 |
| `deliver(now, opts?)` | 按確定順序派發到期排程、遺忘過期非固定筆記，並回收無引用的舊宣稱。 |
| `cancelPending(filter?)` | 按 `seq`、`claimId`、`to`、`via`、`from` 攔截取消尚未到期的排程項目。 |
| `updateNote(actor, claimId, patch)` | 更新單一角色的 `stance`、`origin`、`read`、`pinned`、`perceived`（傳 `null` 還原原文）、`perceivedTags`、`perceivedMeta`、`with`；沒聽過則回傳 `false`。 |
| `forget(actor, claimId?)` | 移除單筆筆記（含 `pinned`），或清空退場角色全部筆記與待送排程，並回收無引用舊宣稱。 |
| `knownBy(actor, query?)` | **餵給 AI 的唯一讀取入口。** 只回傳 `actor` 聽過的事，可篩 `tags`（任一命中）、`allTags`（全部命中）、`stances`、`excludeStances`、`unreadOnly`、`sort`（`'recent'` 或 `'unread-first'`）與 `limit`。 |
| `whoKnows(claimId, filter?)` | **遊戲規則專用。** 查目前有哪些角色持有這條筆記與各自立場，切勿直接塞給 AI。 |
| `trace(claimId)` | **遊戲規則專用。** 沿 `derivedFrom` 回溯轉述改寫鏈，切勿直接塞給 AI。 |

## 常見問題

**為什麼不收客觀真假 `truth`？** 真相留在遊戲自己的狀態（或伺服器端 `context-kit` 裁判 preset）。組件裡沒有真相，`knownBy` 就不會帶出真相。

**`stance` 有會自動隱藏條目的特殊關鍵字嗎？** 沒有。除了預設 `'know'`（發言者）與 `'heard'`（聽聞者），`stance` 只是普通字串，沒有任何魔術字；寫成 `'refuted'`、`'fabricated'` 或 `'doubt'` 都不會自動隱藏，需要過濾時由查詢端傳 `excludeStances`。

**聽錯或轉述時少填了選填欄位會不會漏資料？** 預設採保守原則——少填只會讓 AI 知道得更少，不會更多。有 `perceived` 卻沒填 `perceivedTags` 時標籤為空陣列，也不會帶出原宣稱的 `meta`；凡轉述（帶 `derivedFrom` 或由非原發言者 `share`）未明說 `origin` 時一律為 `null`；同場見證人 `with` 預設不記，除非明確開啟 `revealAudience: true` 或傳 `with`。

**怎麼把存檔控制在 64 KiB 內？** 設 `limits: { maxNotes, maxAge }` 讓過期閒聊自動淘汰、退場角色呼叫 `forget(actor)` 釋放空間、關鍵線索掛 `pinned: true`；全場人人都知道的世界大事留在一般遊戲狀態，不要複製成每人一份筆記。

**用了這個組件，AI 還會說漏嗎？** 會。組件只管你從 `knownBy()` 拿到的內容。寫在角色設定、世界書、共用提示詞或同一段對話紀錄裡的事，角色一樣看得到，AI 也可能自己猜中。秘密不要寫在那些地方，絕對不能曝光的事由遊戲規則把關。
