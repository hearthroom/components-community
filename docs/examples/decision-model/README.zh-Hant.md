[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# 用六筆示範教搭檔先救誰

同一批求救者，換一組示範，搭檔就會改選另一個人。這是兩個特徵的線性模型，離線訓練和執行都不用平台積分。適用於已經能列出候選，想從例子學取捨的場合。若永遠只看距離，直接寫規則更簡單。

## 在自己的電腦試兩次

複製此目錄，在目錄裡用 Node.js 22 以上執行。不需安裝套件。以下用終端機的標準輸入和輸出傳檔。訓練結果請寫到新檔，勿蓋過範例資料。

```sh
node train.mjs near.json > near-weights.json
node check.mjs < near-weights.json
# model near

node train.mjs urgent.json > urgent-weights.json
node check.mjs < urgent-weights.json
# model urgent

echo '{}' | node check.mjs
# rules near
```

[check.mjs](check.mjs) 每次給相同的三位求救者。第一位離兩格、危險度 0.1，第二位離八格、危險度 0.9，第三位雖然最近也最危險，路已封閉。模型只能替前兩位排序。最後一趟讀到壞檔，改選最近的合法目標。

## 換成自己的示範

複製 [near.json](near.json)。每列依序填距離（0 到 10 格）、危險度（0 到 1）、你會不會優先救他（1 或 0）。例如 `[2, 0.9, 1]`。兩類都要有，試著固定距離只改危險度，對照 [urgent.json](urgent.json)。用新檔名再跑上面的兩個指令。

[train.mjs](train.mjs) 先把距離除以 10，算出兩類的平均位置。對每位候選人，算出他到「不優先救」中心的平方距離，減去到「優先救」中心的平方距離。差值最高的人先獲救。展開後得到線性式 `w[0] × 距離 / 10 + w[1] × 危險度 + bias`。兩類中心相同時無法區分，訓練會報錯。這種方法學不到「只有兩個條件剛好相反才選」一類的非線性偏好。換一批沒拿來教的局面，再跟原規則比較。

## 接到自己的遊戲

只把 [policy.mjs](policy.mjs) 與選定的權重 JSON 放入卡片素材，訓練資料和 Node 腳本留在電腦。可下載的權重視為公開資料。新增或替換素材後，在卡片目錄外執行 `hearthroom media manifest my-game`，將 my-game 換成卡片路徑。用自己的素材清單對照鍵名。

以下提供一個回合開始時的接法。傳入同步的素材網址解析函式 `url(key)`，已使用 game-core 時可傳 `key => game.assets.url(key)`。`policyKey` 與 `weightsKey` 分別是上面兩份檔案的清單鍵。`signal` 可省略，離場時可用 AbortController 取消取檔。

```js
export async function prepare(url, policyKey, weightsKey, signal) {
  const { loadPolicy } = await import(url(policyKey))
  return loadPolicy(() => url(weightsKey), { signal })
}
```

```js
const policy = await prepare(url, policyKey, weightsKey, signal)
const next = policy.choose([
  { id: 'near',   legal: true, distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true, distance: 8, danger: 0.9 }
])
```

- 每回合只載一次。`policy.source` 是 `model` 或 `rules`。遊戲提供穩定、唯一的非空字串 id 和已判定的 legal。只考慮 legal 嚴格為 true、特徵在範圍內的目標。同分取第一位，沒有候選時回 null。離場或換局後丟棄結果，執行前再驗合法性。
- 讀取器檢查版本、特徵順序、數字與維度，並用三個已知輸入對比訓練時直接算的距離差。這能發現格式或計分錯誤，無法證明來源可信，也無法衡量好不好玩。
- 本例對權重檔採 4 KiB 與預設 1 秒取檔預算。缺權重、取檔失敗、取消、超時或驗算不符都會退回就近規則。程式模組本身必須能載入。若改特徵或單位，訓練、讀取、驗算三處一起改並升版。
