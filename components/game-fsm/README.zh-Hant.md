# 回合階段與冷卻狀態機

這個組件（`community/game-fsm`）提供有限狀態機（把遊戲拆成明確階段、規定哪個階段能執行哪些操作與條件轉移）與回合冷卻計時器，而且全程使用純 JSON 資料、不藏閉包狀態。AI 行動中或勝負已分時會自動鎖住不該觸發的指令，存檔與重播雜湊 100% 一致。

**什麼時候用**：適合有明確回合階段（例如抽牌、玩家行動、敵方反擊、結算）、條件式勝負分支，或需要記錄技能冷卻與狀態持續回合的遊戲卡。標題、暫停、結算與載入畫面改用 `community/game-flow-shell`；確定性抽牌與亂數工具改用 `community/game-rng-kit`；毫秒級受擊頓幀與畫面回饋改用 `community/game-juice`。

![community/game-fsm 回合階段流轉與冷卻計時概念圖](media/cover.webp)

*`community/game-fsm` 回合階段流轉與冷卻計時概念圖*

## 安裝

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

檔案會放在 `assets/components/community/game-fsm@<版本>/`。素材清單預設用路徑當鍵名，建議幫 `dist/index.mjs` 取一個短鍵名（例如 `game-fsm`），以後升級組件就不必改程式碼。

## 最小範例

```js
const { defineFsm, createTimers, setTimer, isTimerReady, tickTimers } = await import(url('game-fsm'));

const combatFsm = defineFsm({
  initial: 'player',
  states: {
    player: {
      allowedCommands: ['fireball', 'end_turn'],
      on: {
        CAST: [
          { target: 'victory', guard: (state) => state.enemyHp <= 0 },
          { target: 'player' },
        ],
        END_TURN: 'enemy',
      },
    },
    enemy: {
      allowedCommands: ['enemy_act'],
      on: {
        RESOLVED: [
          { target: 'defeat', guard: (state) => state.hp <= 0 },
          { target: 'player' },
        ],
      },
    },
    victory: {},
    defeat: {},
  },
});

const gameDef = {
  id: 'harbor-duel',
  saveVersion: 1,
  initial: () => ({ phase: combatFsm.initial, hp: 20, enemyHp: 18, timers: createTimers() }),
  commands: {
    fireball: {
      schema: { type: 'null' },
      validate: (state) =>
        combatFsm.validateCommand(state.phase, 'fireball') ||
        (!isTimerReady(state.timers, 'fireball') ? '火球術冷卻中' : null),
      apply(draft) {
        draft.enemyHp = Math.max(0, draft.enemyHp - 9);
        setTimer(draft.timers, 'fireball', 3);
        draft.phase = combatFsm.transition(draft.phase, 'CAST', draft);
        return [{ type: 'combat:fireball', phase: draft.phase }];
      },
    },
    end_turn: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'end_turn'),
      apply(draft) {
        draft.phase = combatFsm.transition(draft.phase, 'END_TURN', draft);
        return [{ type: 'phase:enemy' }];
      },
    },
    enemy_act: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'enemy_act'),
      apply(draft) {
        draft.hp = Math.max(0, draft.hp - 5);
        const expired = tickTimers(draft.timers);
        draft.phase = combatFsm.transition(draft.phase, 'RESOLVED', draft);
        return [{ type: 'combat:enemy', expired, phase: draft.phase }];
      },
    },
  },
};
```

`url(key)` 從卡片的素材清單取得網址，`gameDef` 可直接傳給 `official/game-core` 的 `createGame`。

## API

### `defineFsm(definition)`

啟動時驗證所有階段、轉移目標與條件函式（`guard`），拒絕保留鍵名並回傳無可變狀態的凍結狀態機物件。每個階段可設定 `allowedCommands`（支援 `'*'` 萬用許可）與 `on` 事件表（字串目標、單一 `{ target, guard }`，或依序取第一個通過條件的分支陣列）。

### 狀態機物件的成員

| 方法／屬性 | 說明 |
|---|---|
| `initial`、`phases` | 初始階段名稱與所有已宣告階段的凍結清單 |
| `hasPhase(phase)` | 判斷 `phase` 是否為已宣告階段 |
| `can(phase, event, state?)` | 檢查某階段觸發 `event` 時是否有條件通過的合法轉移 |
| `transition(phase, event, state?)` | 回傳下一個階段名稱；非法階段、非法事件或條件皆未通過時拋出錯誤 |
| `allowsCommand(phase, cmd)` | 檢查 `cmd` 在 `phase` 是否允許執行（適合介面決定按鈕是否禁用） |
| `allowedCommands(phase)` | 回傳該階段允許指令的新陣列複本 |
| `validateCommand(phase, cmd)` | 合法回傳 `null`，不合法回傳錯誤訊息，可直接接上 `game-core` 的 `command.validate` |
| `availableEvents(phase, state?)` | 回傳當下條件皆通過的可用事件清單 |
| `isTerminal(phase)` | 該階段沒有任何外出轉移（例如勝負終局）時回傳 `true` |

### 回合冷卻與計時器函式

| 函式 | 說明 |
|---|---|
| `createTimers(initial?)` | 建立純 JSON 計時表（`Record<string, number>`），自動略過 0 值 |
| `setTimer(timers, key, turns)` | 設定正整數回合倒數；設為 `0` 會直接清除該鍵 |
| `getTimer(timers, key)` | 取得剩餘回合數（未設定或已歸零回傳 `0`） |
| `isTimerReady(timers, key)` | 剩餘回合為 `0` 時回傳 `true` |
| `clearTimer(timers, key)` | 立即移除指定計時鍵，若原本存在則回傳 `true` |
| `tickTimers(timers, delta = 1)` | 所有進行中計時扣除 `delta` 回合，移除到期鍵並依字典序確定性回傳剛到期的鍵名 |

## 常見問題

**為什麼狀態機不自己把 `currentPhase` 存在物件裡？**
`official/game-core` 會把整份 `game.state` 序列化存檔並在重播時驗證雜湊。把 `phase` 與 `timers` 留在 `game.state` 裡、讓狀態機本身保持無狀態，存檔還原和倒帶就永遠不會與記憶體脫鉤。

**可以在 `guard` 裡呼叫 `Math.random()` 或改動 `state` 嗎？**
不要這樣做。`guard` 應該只讀取傳入的 `state` 回傳布林值，亂數與狀態修改一律放在 `game-core` 的指令 `apply` 裡，才能確保重播雜湊一致。

**`tickTimers` 為什麼會照字典序回傳到期鍵名，並且自動刪掉歸零的鍵？**
自動刪除 0 值鍵可保持存檔精簡且與未設定狀態完全同構；依字典序回傳到期清單則保證不同引擎下事件順序完全確定。

**可以用來做 300 毫秒的攻擊前搖或畫面震動計時嗎？**
不適合。這個組件只管回合數等離散整數步進；即時幀率動畫、頓幀或震動請改用 `community/game-juice`。
