# AI 即時旁白與賽評

這個組件（`community/ai-narrator`）監聽 `official/game-core` 的事件流，只挑精彩瞬間（例如暴擊、殘血反殺、連勝或結算戰報）串流播報有性格的即時旁白或毒舌賽評。內建重要度門檻、冷卻時間、回合間隔與每局次數上限，避免連發消耗點數。它走純敘事子上下文（只輸出文字、不掛載卡片工具的獨立 AI 頻道），不綁定工具即可相容輕量模型，也絕不會修改 `game.state` 或消耗 `ctx.rng`。

組件同時附上選用的輕量字幕條（`mountNarratorBar`），內建播報中狀態、關閉旁白按鈕與五語文案，配色自動跟隨聊天頁主題變數。

**什麼時候用**：適合替遊戲加上即時賽評、精彩瞬間吐槽或結算戰報，只做氣氛播報、不改動遊戲規則。如果要顯示系統層「AI 思考中」或等待冷卻狀態條，請用 `community/game-turn-ux`；如果需要 AI 回傳裁決或分數來改寫遊戲狀態，請改用 `community/ai-judge` 或 `official/game-core` 步驟。

![使用 community/ai-narrator 在《怪咖星港海關》示範中即時播報毒舌賽評與顯示節流計數](media/live-commentary.webp)

*使用 `community/ai-narrator` 在《怪咖星港海關》示範中即時播報毒舌賽評與顯示節流計數*

## 安裝

```sh
hearthroom component add community/ai-narrator --dir my-game
hearthroom media manifest my-game
```

安裝時會一併帶上 `official/game-core`。執行第二行後，建議在素材清單裡幫 `dist/index.mjs` 取一個短鍵名（例如 `ai-narrator`），以後升級組件就不必改程式碼。

## 最小範例

```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // 純敘事上下文，不綁定卡片工具
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? '漂亮的一擊！' : null),
  onLine: (line) => bar.setLine(line),
});

const bar = mountNarratorBar({ container: subtitleEl, narrator, speaker: '賽評', locale: 'zh-Hant' });

// 結算時手動觸發戰報：
// await narrator.trigger('match_end', { winner: 'player' });

// 離開畫面時清理監聽與字幕條：
// narrator.destroy();
// bar.destroy();
```

在 `contexts/arena_caster.json` 宣告旁白子上下文時，設 `"voice": "narrative"` 且不填 `"tools"`：

```json
{
  "id": "arena_caster",
  "name": "競技場賽評",
  "preset": "contexts/arena_caster.preset.json",
  "history": "none",
  "assembly": "platform",
  "playerLore": "deny",
  "playerPersona": "omit",
  "voice": "narrative",
  "stream": true
}
```

`url(key)` 從卡片的素材清單取得網址，`game` 是 `official/game-core` 的 `createGame` 建立的實例。

## API

### `createAiNarrator(options)`

把帶重要度篩選與節流保護的 AI 旁白接到 `official/game-core` 實例上。

| 參數 | 必填 | 說明 |
|---|---|---|
| `game` | 是 | `official/game-core` 建立的遊戲實例（需提供 `on()` 與 `ai.narrate()`） |
| `context` | 是 | 在 `contexts/` 宣告的旁白子上下文 ID |
| `project(state, events)` | 是 | 白名單投影函式，只回傳要送給模型的公開戰況；會攔截私密或敏感鍵名 |
| `scoreEvent(event, state)` | 是 | 替每個動作事件評重要度分數（`0`–`100`）；低於 `threshold` 直接略過 |
| `threshold` | 否 | 觸發播報的最低重要度門檻（預設 `60`） |
| `cooldownMs` | 否 | 兩次自動播報之間的最短間隔毫秒數（預設 `12000`） |
| `cooldownTurns` | 否 | 兩次自動播報之間的最少回合數，即時制則以動作次數計算（預設 `2`） |
| `maxCallsPerMatch` | 否 | 每局 AI 旁白次數上限，用完改走 `localFallback`（預設 `12`） |
| `overlapPolicy` | 否 | `'drop'`（預設）播報中略過新亮點；`'abortPrevious'` 中止前一段改播最新亮點 |
| `localFallback(event, state, reason)` | 否 | 靜音、額度用完、忙碌或上游錯誤時回傳的本地短句 |
| `onLine(line)` | 否 | 串流片段、完成或本地備援時收到 `{ text, streaming, source, reason, eventType }` |
| `enabled` | 否 | 初始是否開啟 AI 旁白（預設 `true`） |
| `maxLineChars` | 否 | 單句純文字上限字數（預設 `360`，範圍 `20`–`2000`） |
| `now()` | 否 | 自訂時間函式，回傳毫秒時間戳（預設 `Date.now`） |

### 回傳物件的成員

| 成員 | 說明 |
|---|---|
| `trigger(reason, extraVars?, triggerOpts?)` | 手動觸發旁白（例如結算戰報）。預設 `bypassCooldown: true`、`bypassQuota: false`，回傳 `{ spoke, source, text, skippedReason? }` |
| `setEnabled(next)` | 開啟或關閉 AI 旁白；關閉時會中止正在播報的串流 |
| `enabled` | 目前是否開啟的布林值 |
| `resetMatchQuota()` | 新局開始時重置已播次數、冷卻計時與略過統計 |
| `abort()` | 只中止本次旁白自己的 `AbortSignal` 並清空待播佇列，絕不呼叫 `game.turn.cancel()` |
| `getStats()` | 回傳 `{ callsUsed, maxCallsPerMatch, remainingCalls, enabled, inFlight, lastCallAt, lastCallTurn, droppedCount, localFallbackCount }` |
| `destroy()` | 解除所有事件監聽並中止待播或進行中的旁白 |

### `mountNarratorBar(options)`

在 `container` 內掛載只使用 `textContent` 渲染的字幕條，並自動注入去重的樣式表（`#hr-comp-ai-narrator-css`）。

| 選項 | 必填 | 說明 |
|---|---|---|
| `container` | 是 | 掛載字幕條的 DOM 容器元素 |
| `narrator` | 否 | 與關閉／開啟按鈕聯動的旁白實例 |
| `speaker` | 否 | 自訂講者標籤文字（預設使用對應語系的內建標籤） |
| `locale` | 否 | 介面語系（`'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'`；預設 `'zh-Hant'`） |
| `copy` | 否 | 覆寫 `{ speaker, live, mute, unmute, mutedHint }` 文案 |
| `onToggle(enabled)` | 否 | 玩家點擊關閉／開啟旁白按鈕後的回呼 |

回傳物件包含 `element`、`setLine(line)`、`setEnabled(next)`、`clear()` 與 `destroy()`。

### 輔助函式與常數

`assertNarratorConfigSafe(config)` 檢查設定是否具合法上下文 ID、未綁定 `tool` 且節流上限有效。組件同時匯出 `DEFAULT_NARRATOR_OPTIONS`、`DEFAULT_NARRATOR_VOICE`（`'narrative'`）、`FORBIDDEN_NARRATOR_KEYS` 與 `RESERVED_NARRATOR_VAR_KEYS`。

## 常見問題

**旁白串流會不會擋住玩家操作，或誤殺正在跑的 AI 回合？**
搭配 `official/game-core` `^1.0.6` 時，`game.ai.narrate` 不會擋住 `game.dispatch()` 與 `game.turn.run()`。`narrator.abort()` 只中止本次旁白自己的 `AbortSignal`，絕不呼叫 `game.turn.cancel()`，因此按靜音或重疊覆蓋不會影響玩家回合。（舊版 `1.0.4`/`1.0.5` 走獨佔鎖且不吃 `signal`，請升級至 `1.0.6`。）

**播報到一半重開新局、讀檔或切換對話會怎樣？**
收到 `route:invalidate`、`dispose` 或 `state:change`（`reason: 'restore'`）時，組件會同步清空待播佇列、計時器並中止串流。取消與切換對話錯誤會靜默丟棄，不會把舊局的 `localFallback` 吐到新局畫面上。

**怎麼避免快速連點或長局一直消耗點數？**
每次自動觸發都會依序檢查 `scoreEvent >= threshold`、`cooldownMs`、`cooldownTurns` 與 `maxCallsPerMatch`，同一 tick 內連續發出的動作也會合併成重要度最高的一筆。玩家也能隨時透過 `setEnabled(false)` 關閉旁白。

**旁白會不會改動遊戲狀態、影響重播，或外洩卡片未公開設定？**
不會。組件從不呼叫 `game.dispatch()`、不改動 `game.state`，也不碰 `ctx.rng`。`project` 與 `extraVars` 都會檢查並擋掉世界書、預設、正則、謎底等敏感鍵名，內建字幕條也只用 `textContent` 顯示。

**為什麼不填 `"tools"` 還要設 `"voice": "narrative"`？點數怎麼算？**
旁白只需要輸出純文字，不掛載工具能讓輕量模型穩定播報。所有呼叫皆經由 `official/game-core`（`game.ai.narrate`）並遵循卡片預設模型序列，由平台依實際用量結算，實際花費顯示在宿主紀錄面板。
