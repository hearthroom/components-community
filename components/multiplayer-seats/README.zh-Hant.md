# 多人聯機座位管理

管理多人房間裡誰坐在哪一席、開局時要不要補齊空位、旁觀者入座或預約下一局，以及真人離線後的代打、回來在下個回合接回控制權。組件只切換座位狀態並通知卡片，不呼叫模型；代打座位怎麼行動由卡片決定。

**什麼時候用**：有固定或可調座位、需要補位、旁觀入座，或是隱藏身分玩法（如狼人殺）不能讓別人看出誰離線（`hiddenInfo: true`）的聯機卡片。沒有座位的純群聊房間不需要，直接用 `community/multiplayer-chat` 即可。

![六人聯機桌從房主開房、朋友陸續入座到全員到齊準備開始的座位狀態](media/cover.webp)

*六人聯機桌從房主開房、朋友陸續入座到全員到齊準備開始的座位狀態*

## 安裝

把組件加進既有的卡片資料夾：

```sh
hearthroom component add community/multiplayer-seats --dir my-game
hearthroom media manifest my-game
```

接著接好三個檔案（每張卡只做一次，不必每個組件重做）：

1. `rules.json`：若還沒有，直接沿用下方最小範例；已有則加上 `game-launch` 規則並把 `pageMode` 設成 `sandbox`。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`（玩家看不到）；其他備選開場也要加。
3. `assets/game/main.mjs`：照下方最小範例寫入啟動程式。

放好檔案後更新素材清單並開本機預覽：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 指令？請參考[安裝指南](https://cli.hearthroom.club/guides/install/)。

## 最小範例

**1. 建立卡片並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/multiplayer-seats --dir my-game
```

**2. 把 `my-game/rules.json` 換成標準 `game-launch` 沙箱規則。**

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
  const { createRoomSeats } = await use('multiplayer-seats');

  const seats = createRoomSeats({
    sdk,
    count: 6,
    hiddenInfo: true,
    handback: 'next-turn',
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  const render = (snap) => {
    root.textContent = snap.seats
      .map((s) => `${s.seatId}: ${s.kind === 'human' ? s.name : s.kind}`)
      .join(' | ');
  };
  seats.subscribe(render);

  // 大廳內入座，房主鎖定座位並補齊空席
  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await seats.sit();
    await seats.lock({ aiFill: true });
  }
}
```

**4. 更新素材清單並預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomSeats(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `count` | `6` | 未指定 `seatIds` 時的座位數。 |
| `seatIds` | `seat_1..N` | 自訂座位代號陣列。 |
| `hiddenInfo` | `false` | 預設啟用 `hideOffline: true` 並將房間在線狀態限縮至主控端，不讓他人看出誰斷線。 |
| `hideOffline` | `hiddenInfo` | 不讓其他玩家的 `snapshot()` 看出誰斷線或正在代打。 |
| `aiFill` | `true` | `lock()` 時將剩餘空席補成代打座位（`kind: 'ai'`）。 |
| `takeoverOnOffline` | `true` | 真人離線超過房間寬限秒數後轉為代打。 |
| `handback` | `'next-turn'` | `'next-turn'` 等主控呼叫 `applyReturns()` 才交還；`'immediate'` 回來即交還。 |
| `autoSeat` | `true` | 大廳未鎖定時自動替新進成員入座。 |
| `keyPrefix` | `'seats'` | 房間資料鍵前綴（`DEFAULT_KEY_PREFIX`）。 |

### 常用方法

| 方法 | 權限 | 說明 |
|---|---|---|
| `snapshot()` | 任何人 | 玩家安全視角（`seats[]`、`spectators[]`、`locked`、`selfSeat`、`selfTakeover`、`selfPendingReturn`、`selfNotice`、`nextRoundQueue`、`rematch`）。 |
| `leadState()` | 僅主控 | 主控端真實狀態，含實際 `control` 與 `pendingReturn`（非主控回 `null`）。 |
| `subscribe(fn)` | 任何人 | 訂閱狀態變化，回傳取消訂閱函式。 |
| `sit(seatId?)` | 任何人 | 未鎖定大廳中入座（旁觀者會自動先切回玩家）。 |
| `stand()` | 在座玩家 | 未鎖定大廳中離席。 |
| `lock({ aiFill? })` / `unlock()` | 房主／主控 | 鎖定座位開局，或於大廳解鎖。 |
| `applyReturns()` | 僅主控 | 在安全回合邊界把已回來的玩家交還控制權，回傳交還的座位清單。 |
| `queueForNextRound(want)` | 旁觀者 | 預約或取消下一局入座排隊。 |
| `wantRematch(want)` / `startRematch()` / `followRematch()` | 成員／房主 | 收集再來一局意願、由房主開下一間房並帶領成員跟進。 |
| `destroy()` | 任何人 | 移除 `sdk.room` 監聽與計時器。 |

## 錯誤處理

| 錯誤碼 | 原因與處理 |
|---|---|
| `NOT_IN_ROOM` | 尚未進房或房間已結束。呼叫前先檢查 `sdk.room.info()`。 |
| `NOT_ALLOWED` | 非主控呼叫 `applyReturns()`／`setTakeover()`，或非房主嘗試開下一間房。 |
| `SEAT_TAKEN` / `SEAT_LOCKED` | 目標座位已被佔用或座位表已鎖定；以最新 `snapshot()` 更新畫面即可。 |
| `CONFLICT` | 房間資料同時寫入發生衝突；主控端會自動重試。 |

## 限制與常見問題

**開啟 `hideOffline: true` 後，本人還看得到自己的座位已轉為代打嗎？**
看得到。`snapshot().selfTakeover`、`selfPendingReturn` 與 `selfNotice` 只寫進本人的私人鍵，本人看得到提示，但其他玩家畫面完全不受影響。

**對局中途主控斷線換人接手，座位與接管狀態會亂掉嗎？**
不會。平台選出新主控後，`multiplayer-seats` 會從 `<keyPrefix>.lead` 接手原本的座位與代打狀態，不會重設已鎖定的座位或已經開始的代打。

**旁觀者想參加下一局怎麼處理？**
旁觀者呼叫 `queueForNextRound(true)` 後，房主透過 `startRematch()` 開下一間房時，會依排隊順序優先安排入座。
