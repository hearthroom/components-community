# AI 角色與子對話產生器

這個組件（`community/context-kit`）讓你用一行程式產生遊戲卡的子對話檔案（`contexts/<id>.json` 與 `contexts/<id>.preset.json`）。子對話是指主對話之外獨立運作的 AI 角色，例如桌遊裡的 AI 座位、一對一 NPC、裁判、旁白或純 JSON 結算器。組件內建五種標準範本，自動接上平台的 `voice` 文風（由伺服器在快取穩定的靜態前綴補上說話風格，組件不含平台私有原文），並在推卡前先做靜態防呆檢查。

組件本體為純 ES2022 零依賴模組，不依賴瀏覽器 DOM，也不會發起網路連線，Node 建置腳本與瀏覽器都能直接使用。

**什麼時候用**：只要你的遊戲卡在 `contexts/` 下宣告了子對話，就建議用這個組件——例如多席桌遊 AI 座位（搭配 `official/multi-context-table`）、有記憶的一對一 NPC、AI 裁判（搭配 `community/ai-judge`）、即時旁白（搭配 `community/ai-narrator`），或後台純 JSON 運算。如果整張卡只用預設主對話 `main`、沒有任何 `contexts/`，就不需要裝。

![community/context-kit 內建的五種標準子對話範本總覽：seat-speaker、npc-chat、judge、narrator 與 compute](media/cover.webp)

*`community/context-kit` 內建的五種標準子對話範本總覽：`seat-speaker`、`npc-chat`、`judge`、`narrator` 與 `compute`*

## 安裝

```sh
hearthroom component add community/context-kit --dir my-game
```

這個組件沒有其他組件依賴。檔案會放在 `assets/components/community/context-kit@<版本>/`，安裝路徑記錄在 `hearthroom.lock.json`。在 Node 建置腳本中匯入 `dist/index.mjs`，就能產生並檢查卡片的 `contexts/` 檔案。

## 最小範例

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createContext,
  assertContextSafe,
} from './assets/components/community/context-kit@1.0.0/dist/index.mjs';

const npc = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '酒館老闆娘',
  persona: '嘴硬心軟的深夜酒館老闆娘，愛吐槽常客但總會多倒半杯熱茶。',
});

// 建置或 CI 時只要有 error 或任何 warning 直接擋下
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [filePath, content] of Object.entries(npc.files)) {
  writeFileSync(filePath, content, 'utf8');
}
```

接著在卡片前端呼叫 `sdk.context.run('tavern_keeper', { message: '老闆娘，來杯熱的。' })` 即可開始多輪對話，平台會自動在靜態前綴注入對應語言的 `dialogue` 台詞文風。

## API

### `createContext(options)`

產生一份子對話宣告、伺服器端 preset、可直接寫檔的字串對照表，以及靜態防呆檢查結果。

| 參數 | 必填 | 說明 |
|---|---|---|
| `template` | 是 | `'seat-speaker'`、`'npc-chat'`、`'judge'`、`'narrator'` 或 `'compute'` |
| `id` | 是 | 子對話 ID，須符合 `^[A-Za-z0-9_-]{1,64}$`（`'main'` 為保留字） |
| `name` | 是 | 顯示名稱（1–100 字元、單行） |
| `rules` | 否 | 遊戲規則、獲勝條件或僅放伺服器端的隱藏真相，寫入靜態前綴 |
| `persona` | 否 | 角色人設、說話口癖或背景設定 |
| `tools` | 否 | 允許這個子對話呼叫的工具 ID 清單（最多 32 個不重複 ID） |
| `voice` | 否 | 覆寫範本預設的 `'dialogue'`、`'narrative'` 或 `'none'` 文風 |
| `history` | 否 | `'none'`、`'append'` 或 `'window'`；設為 `'append'` 時預設 `contextBudget` 自動保底 `16000` |
| `thinking` | 否 | `'off'`（五種範本預設皆關閉）或 `'default'` |
| `maxOutputTokens` | 否 | 輸出 token 上限，未填時依範本預設 |
| `contextBudget` | 否 | 上下文 token 預算（`1`–`2000000`） |
| `stream`、`visible` | 否 | 覆寫是否串流輸出與是否對玩家可見 |
| `playerPersona`、`playerLore` | 否 | 玩家人設（`'include'`／`'omit'`）與玩家世界書權限（`'deny'`／`'allow'`） |
| `voiceSlot` | 否 | 傳入 `true`（等同 `'after-persona'`）或 `'before-rules'`／`'after-rules'`／`'after-persona'`／`'end'`，在指定位置插入 `{{voiceSlot}}` |
| `input`、`include`、`worldbooks`、`model`、`maxChargePerCall` | 否 | 選填的宣告欄位，產生時會依伺服器規範檢查 |
| `outputConstraints`、`locale`、`preset` | 否 | 額外輸出限制、骨架語言（`'zh'`／`'en'`），或傳入自訂 preset 物件 |

### 回傳物件的成員

| 成員 | 說明 |
|---|---|
| `id`、`template` | 驗證後的子對話 ID 與範本 ID |
| `declarationPath`、`presetPath` | 相對檔案路徑（`contexts/<id>.json` 與 `contexts/<id>.preset.json`） |
| `declaration`、`preset` | 產生後的純 JSON 物件 |
| `files` | `{ [相對路徑]: JSON 字串 }` 對照表，可直接交給 `writeFileSync` |
| `warnings` | `lintContext` 回傳的靜態檢查結果陣列 |

### 五種標準範本

| 範本 ID | 適用場景 | `voice` | `history` | `thinking` | `stream` | `playerPersona` | 預設 `maxOutputTokens` |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | 狼人殺席位、輪盤嘴砲、多人桌遊 AI 發言 | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `240`（建議 `160–320`） |
| `npc-chat` | 商店老闆、隊友、審訊對象等有記憶 1v1 NPC | `'dialogue'` | `'append'` | `'off'` | `true` | `'include'` | `360`（建議 `240–512`） |
| `judge` | AI 裁判評語、毒舌點評、海龜湯主持（`community/ai-judge`） | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `320`（建議 `240–400`） |
| `narrator` | ADV 旁白、TRPG 場景描寫、即時賽評（`community/ai-narrator`） | `'narrative'` | `'none'` | `'off'` | `true` | `'include'` | `900`（建議 `600–1500`） |
| `compute` | 純 JSON 結算、數值判定、狀態機、工具路由 | `'none'` | `'none'` | `'off'` | `false` | `'omit'` | `256`（建議 `128–512`） |

### 批次產生與查詢函式

| 函式 | 說明 |
|---|---|
| `createContexts(items)` | 一次產生 1–32 個子對話，會擋下重複 ID 與重複檔案路徑；回傳 `{ contexts, files, warnings }` |
| `formatContextBundle(result)` | 整理出 `{ files, summary }`，方便建置腳本印出摘要 |
| `getTemplateSpec(templateId)` | 取得單一範本的唯讀預設規格 |
| `listTemplates()` | 依序回傳全部五種範本規格 |

### `lintContext(target)` 與 `assertContextSafe(target, options?)`

`lintContext` 接受 `createContext` 的回傳值或手寫的 `{ declaration, preset }` 物件，回傳 `{ code, severity, field, message }` 陣列。`assertContextSafe(target, { failOnWarn = false })` 遇到 `error` 直接拋錯，加上 `failOnWarn: true` 時連 `warn` 也會拋錯。

| 檢查代碼 | 等級 | 偵測的問題 |
|---|---|---|
| `thinking-budget-risk` | `warn` | `maxOutputTokens <= 300` 且 `thinking !== 'off'`，思考可能吃光輸出上限導致空回或工具 JSON 截斷 |
| `hardcoded-seat-address` | `warn` | 規則或 preset 中硬寫死 `Seat 1`、`Player A` 等英文代號，容易讓非英文台詞漏出英文標籤 |
| `writing-style-slot-conflict` | `warn` | 子對話 preset 誤放 `{{writingStyleSlot}}`，會跳過子對話 `voice` 注入 |
| `unknown-preset-macro` | `error` | 伺服器 preset 編譯器不支援或放錯位置的 `{{...}}` 巨集 |
| `append-budget-low` | `warn` | `history: 'append'` 卻把 `contextBudget` 設得低於 `8000` |
| `voice-slot-with-none` | `warn` | `voice` 設為 `'none'` 卻在 preset 放了 `{{voiceSlot}}` |
| `cooling-analysis-phrase` | `warn` | `voice: 'dialogue'` 下出現「客觀冷靜分析」等與口語文風打架的指令 |
| `dynamic-state-in-static-prompt` | `warn` | 靜態前綴裡誤拼 `${var}` 動態表達式，破壞前綴快取 |

## 常見問題

**preset 裡需要自己加 `{{voiceSlot}}` 或 `{{writingStyleSlot}}` 嗎？**
不需要。預設骨架兩者都不放，讓平台統一把 `voice` 注入在靜態前綴之後、對話紀錄之前，快取命中率最好。只有你想把平台文風精準放進 `main` 特定段落時才傳 `voiceSlot`；子對話裡絕不要放 `{{writingStyleSlot}}`。

**什麼時候該開 `history: 'append'`，什麼時候維持 `'none'`？**
需要角色記住多輪私人互動（例如 1v1 NPC 或各自獨立記憶的狼人殺座位）時開 `history: 'append'`，組件會自動把 `contextBudget` 保底設為 `16000`。如果 AI 只需要最近幾輪公開紀錄，維持 `history: 'none'` 並在 `input` 傳精簡 `recent` 陣列，成本更低也更穩。

**玩家看得到 `contexts/<id>.preset.json` 裡的隱藏湯底或真相嗎？**
看不到。`contexts/` 底下的檔案只留在伺服器端，不會下發到瀏覽器或寫進 `game.state`。隱藏真相請寫在 preset 的 `rules`，不要放在前端程式裡。

**這個組件會把平台私有文風原文包進卡片嗎？**
不會。自然口語、去翻譯腔、稱呼本地化與不寫壞工具 JSON 都由平台在伺服器端注入；作者骨架只需寫遊戲規則、獲勝條件、角色人設與工具限制。

**怎麼搭配 `official/multi-context-table`、`community/ai-judge` 和 `community/ai-narrator`？**
桌遊多席用 `seat-speaker` 加上 `history: 'append'`（或用 `multi-context-table` 匯出的 `buildSeatContextOptions`）；裁判用 `judge`（或 `ai-judge` 的 `buildJudgeContextOptions`）；旁白用 `narrator` 且不綁 `tools` 搭配 `ai-narrator`。
