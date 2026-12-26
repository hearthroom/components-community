# 多人聯機回合與倒數

管理多人房間裡的輪流行動與同時選擇，提供全房對齊的倒數計時（`sdk.room.now()`）、逾時自動預設動作、更換主控時不重新計時、不重複結算、離線期間個人回顧（`myMissedSteps`），以及全房無真人操作時自動暫停的保護機制。

這個組件只管回合節奏與結算，不畫任何畫面；需要倒數條與離線摘要畫面可搭配 `community/multiplayer-lobby`，或直接依 `snapshot()` 自行繪製。

**什麼時候用**：有計時發言、同時投票、秘密選擇，或有代打座位需要在沒真人操作時自動暫停的聯機卡片。沒有回合與倒數的純群聊房間不需要，直接用 `community/multiplayer-chat` 即可。

![多人聯機夜晚回合在不同身分視角下的倒數提示，顯示輪到你行動與時間到自動處理前的剩餘秒數](media/cover.webp)

*多人聯機夜晚回合在不同身分視角下的倒數提示，顯示輪到你行動與時間到自動處理前的剩餘秒數*

## 安裝

把組件加進既有的卡片資料夾：

```sh
hearthroom component add community/multiplayer-turns --dir my-game
hearthroom media manifest my-game
```

每張卡接好一次 `rules.json`（`pageMode: "sandbox"` 與 `game-launch` 規則）、`welcome.md`（加一行 `⟦hearthroom-game-launch⟧`）與 `assets/game/main.mjs`，改完更新素材清單並開預覽：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

第一次使用 `hearthroom` 指令？請參考[安裝指南](https://cli.hearthroom.club/guides/install/)。

## 最小範例

**1. 建立卡片並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/multiplayer-turns --dir my-game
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
  const { createRoomTurns } = await use('multiplayer-turns');

  const turns = createRoomTurns({
    sdk,
    secretPicks: true,
    defaultAction: () => ({ choice: 'pass' }),
    onStepComplete: (res) => console.log('本步結算：', res),
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  turns.subscribe((snap) => {
    const sec = Math.ceil((snap.remainingMs?.() ?? 0) / 1000);
    root.textContent = `第 ${snap.stepId ?? '-'} 步 · ${snap.status} · 剩餘 ${sec} 秒 · 錯過 ${snap.myMissedSteps.length} 步`;
  });

  if (sdk.capabilities?.().rooms && sdk.room.info() && sdk.room.lead.get()?.self) {
    const self = sdk.room.info().self;
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 'p1', memberId: self }, { id: 'p2', memberId: null }],
      durationMs: 30_000,
    });
  }
}
```

**4. 更新素材清單並預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

## API

### `createRoomTurns(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `sdk` | 必填 | 沙箱 SDK（需 `protocol >= 2` 且 `capabilities().rooms === true`）。 |
| `hiddenInfo` | `false` | 預設開啟 `hideOffline: true`，不讓其他玩家看出誰逾時或代打。 |
| `secretPicks` | `false` | 結算前隱藏已送出的選擇內容（預設同時將 `hideSubmitted` 設為 `true`）。 |
| `hideSubmitted` | `secretPicks` | 進行中是否隱藏已提交名單。 |
| `defaultAction` | `() => null` | 逾時時由主控自動套用的預設動作。 |
| `idleRoundsBeforePause` | `1` | 連續幾整輪無任何真人操作後進入提示與暫停（設 `null` 或 `0` 關閉）。 |
| `idlePromptMs` | `15000` | 無人操作提示倒數毫秒數（依共用房鐘）。 |
| `onStepComplete` | — | 每步完成結算時觸發一次的回呼。 |
| `keyPrefix` | `'turns'` | 房間資料鍵前綴（`DEFAULT_KEY_PREFIX`）。 |

### 常用方法

| 方法 | 權限 | 說明 |
|---|---|---|
| `snapshot()` | 任何人 | 玩家安全視角（`stepId`、`round`、`mode`、`status`、`submitted`、`picks`、`deadlineAt`、`remainingMs(at?)`、`canSubmit`、`myMissedSteps`、`idleStatus`、`paused`、`aiPaused`、`canResume`）。 |
| `leadState()` | 僅主控 | 主控端真實狀態，含實際 `sources`（`'human'\|'ai-takeover'\|'ai-seat'\|'timeout'`）與 `timedOut`（非主控回 `null`）。 |
| `startStep(spec)` | 僅主控 | 開啟 `'sequential'` 或 `'simultaneous'` 步驟並設定 `actors` 與 `durationMs`；暫停中會丟 `ROOM_PAUSED`。 |
| `submit(action, opts?)` | 行動玩家 | 經 `to: 'lead'` 送出本人選擇。 |
| `submitForAi(actorId, action, opts?)` | 僅主控 | 替代打座位送出選擇；暫停中會丟 `ROOM_PAUSED`。 |
| `updateActorOwner(actorId, memberId, opts?)` | 僅主控 | 步驟中途換手接管，不重設截止時間。 |
| `completeRound()` | 僅主控 | 標記一輪結束並評估無人閒置狀態。 |
| `resume()` | 房內任何人 | 關閉閒置提示或解除暫停，不顯示是誰按的。 |
| `clearRecap()` / `reset()` / `tick()` / `subscribe(fn)` / `destroy()` | 依功能 | 清除個人回顧、重置回合、推進檢查、訂閱與釋放資源。 |

## 錯誤處理

| 錯誤碼 | 原因與處理 |
|---|---|
| `NOT_IN_ROOM` | 尚未進房或房間已結束。呼叫前先檢查 `sdk.room.info()`。 |
| `NOT_ALLOWED` | 非主控呼叫 `startStep()`、`submitForAi()` 或 `completeRound()`。 |
| `ROOM_PAUSED` | `idleStatus === 'paused'` 時主控仍呼叫 `startStep()` 或 `submitForAi()`；等任一人呼叫 `resume()` 再續跑。 |
| `CONFLICT` | 房間資料同時寫入發生 `ifVersion` 衝突；主控會自動重讀對齊，不重複結算。 |

## 限制與常見問題

**主控剛好在倒數結束前斷線，會重新計時或結算兩次嗎？**
不會。新主控會先補齊排隊訊息，沿用共用資料裡的同一個 `deadlineAt`，並確保只結算一次，不會重新計時也不會重複執行。

**玩家按下送出的瞬間斷線，連回來時已經過期怎麼辦？**
主控已依逾時或代打結算該步，並把 `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }` 寫進該玩家的私人 `myMissedSteps`，畫面可據此提醒他這一步沒趕上。

**如果卡片的真人操作直接走 `sdk.room.send` 而不是 `turns.submit`？**
請傳入 `idleRoundsBeforePause: null`，避免 `multiplayer-turns` 誤判成全輪無真人操作而自動暫停。
