# 多人聯機聊天紀錄

維護多人房間裡依序排列的聊天紀錄，在斷線重連或晚加入時自動補齊漏掉的訊息、標出斷線後第一則未讀分隔線（`firstUnreadSeq`）、區分系統與代打訊息以免誤檢舉真人，並提供與平台規則一致的安全網址連結工具。

這個組件只管理訊息紀錄與輔助工具，不畫任何畫面；請直接依 `snapshot().messages` 繪製聊天介面。

**什麼時候用**：需要房間群聊、等待室聊天或玩家對話紀錄的聯機卡片，可完全獨立使用，不必搭配 `multiplayer-seats` 或 `multiplayer-turns`。單人對話變數同步請用 `community/chat-state-sync`。

![多人聯機房間裡的群聊畫面：依序顯示角色與各位玩家的發言、私密提示，以及正在輸入狀態](media/cover.webp)

*多人聯機房間裡的群聊畫面：依序顯示角色與各位玩家的發言、私密提示，以及正在輸入狀態*

## 安裝

```sh
hearthroom component add community/multiplayer-chat --dir my-game
hearthroom media manifest my-game
```

每張卡設定一次 `rules.json`（`pageMode: "sandbox"` 與 `game-launch` 規則）、`welcome.md`（加一行 `⟦hearthroom-game-launch⟧`）與 `assets/game/main.mjs`，改完更新素材清單並預覽：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 指令？請參考[安裝指南](https://cli.hearthroom.club/guides/install/)。

## 最小範例

**1. 建立卡片並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/multiplayer-chat --dir my-game
```

**2. 在 `my-game/rules.json` 放入標準 `game-launch` 沙箱規則。**

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "啟動遊戲",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. 建立 `my-game/assets/game/main.mjs`。**

```js
export async function start({ sdk, use }) {
  const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

  const chat = createRoomChat({ sdk, persist: false });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  chat.subscribe((snap) => {
    root.textContent = snap.messages
      .map((m) => `#${m.seq} ${m.speaker}: ${m.text}`)
      .join('\n');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await chat.send('大家晚安！');
    console.log(tokenizePlainTextLinks('規則見 https://sukisuki.ai/guide', ['sukisuki.ai']));
  }
}
```

**4. 更新素材清單並預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomChat(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `namespace` | `'chat'` | 訊息命名空間（`DEFAULT_NAMESPACE`）。 |
| `persist` | `true` | 在聯機房間中請傳入 `false`（進房後的頁面不能寫入 `sdk.save`，以免房內對話混進或蓋掉玩家平常的單人存檔）。 |
| `maxMessages` | `500` | 記憶體保留訊息上限。 |
| `isBlocked` | — | 選填 `(memberId) => boolean`，標記已封鎖成員的訊息。 |
| `filter` | — | 選填 `(msg) => boolean`，自訂訊息過濾條件。 |

### 常用方法與匯出

| 匯出／方法 | 說明 |
|---|---|
| `snapshot()` | `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, roomEnded }`；每則訊息含 `{ seq, from, speaker, kind, aiTakeover, reportableHuman, lead, text, at, self, blocked }`。 |
| `send(text, opts?)` | 真人發言一律經 `sdk.room.send({ text })` 送出，自動套用平台審核、檢舉與封鎖。 |
| `sendAsLead(text, opts?)` | 僅主控可呼叫的系統或代打訊息，由伺服器驗證 `m.lead === true`；設 `aiTakeover: true` 時 `reportableHuman` 為 `false`。 |
| `catchUp()` / `markRead(seq?)` | 重連後補齊遺漏訊息，並清除 `firstUnreadSeq`。 |
| `tokenizePlainTextLinks(text, ownHosts?)` / `extractUrlSpans(text, ownHosts?)` | 依平台房間文字規則找出純文字裡的網址，只把安全網址標成可點擊連結。 |
| `subscribe(fn)` / `destroy()` | 訂閱更新與釋放監聽器。 |

## 錯誤處理

| 錯誤碼 | 原因與處理 |
|---|---|
| `NOT_IN_ROOM` | 尚未進房或房間已結束。 |
| `NOT_ALLOWED` | 非主控呼叫 `sendAsLead()`。 |
| `RATE_LIMITED` | 短時間送出過多訊息（`err.retryAfterMs` 為等待毫秒數）；保留輸入框草稿讓玩家稍後重送。 |
| `CONTENT_BLOCKED` | 未通過平台文字審核；保留草稿供玩家修改。 |

## 限制與常見問題

**送給主控的私密指令（`to: 'lead'`）會混進聊天紀錄嗎？**
不會。即使在主控裝置上，`multiplayer-chat` 也只收集聊天訊息，不會把 `to === 'lead'` 的遊戲操作或其他組件的內部資料（`data.$part`）混進對話串。

**房間裡可以把聊天紀錄寫進 `sdk.save` 嗎？**
不行。頁面一旦進房，平台會停用該頁的 `sdk.save` 寫入，避免房間內容混進或蓋掉玩家平常的單人存檔；在聯機房間請一律傳入 `persist: false`。

**平常在線聊天時為什麼 `firstUnreadSeq` 是 `null`？**
它只會在斷線重連或晚加入補齊時指向第一則漏看的訊息，方便畫面畫出「斷線期間未讀」分隔線，呼叫 `markRead()` 後清除。
