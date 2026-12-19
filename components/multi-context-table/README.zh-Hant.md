# 多 AI 獨立記憶

這個組件（`community/multi-context-table`）讓你把好幾位 AI 角色放到同一張桌上輪流發言與行動，而且每個人只知道自己該知道的事。不管是狼人殺的狼隊夜聊、拍賣會的底價、談判桌上的私下條件，還是宮鬥劇裡的暗線盤算，都不會串戲，也不會漏給其他座位看到；對局結束後，還能逐席攤開每位 AI 當下的記憶與想法做復盤。

在底層，每位 AI 角色各自綁定獨立的對話 context（`history: "append"`）與依局次分開的 `instanceKey`，輪到它時只會收到自己頻道白名單內的新事件。整張桌子的狀態都是純 JSON，可直接存進 `community/game-core` 的遊戲狀態並在命令的 `apply(draft)` 裡原地更新，完整支援存檔還原與重播。這個組件不含畫面，也不會發起對外連線。

**什麼時候用**：只要卡片裡有兩位以上 AI 角色需要各自保有秘密、分陣營私聊、輪流決策或局末復盤，就裝這個組件；可搭配 `community/game-core`、`community/game-turn-ux` 與 `community/ai-player-roster` 使用。如果整張卡所有資訊都公開、或只有單一共用 AI 對話，就不需要裝。

![使用 community/multi-context-table 讓各席 AI 接收公開事件並各自保留獨立私密記憶](media/cover.webp)

*使用 `community/multi-context-table` 讓各席 AI 接收公開事件並各自保留獨立私密記憶*

## 安裝

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

安裝時會一併帶入 `community/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `table`）。

## 最小範例

```js
const {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  validateSeatTarget,
  assertAllStepsIsolated,
} = await import(url('table'));

const def = {
  id: 'werewolf-demo',
  saveVersion: 1,
  requires: ['contexts', 'cardTools', 'saves'],
  initial(seed) {
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '你' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '預言家' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '狼人' },
      ],
    });
    return { round: 1, matchNo: 1, seed, table };
  },
  project(state) {
    return attachTable(state.table).publicView();
  },
  commands: {
    begin_turn: {
      description: 'Bind the acting AI seat before running its step',
      schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
      sources: ['system'],
      apply(draft, args) {
        attachTable(draft.table).beginSeatTurn(args.actor);
        return [{ type: 'turn:bound', actor: args.actor }];
      },
    },
    night_act: {
      description: 'Record the active AI seat night decision',
      schema: { type: 'object', required: ['target'], additionalProperties: false, properties: { target: { type: ['string', 'null'] }, privateNote: { type: 'string' } } },
      sources: ['model'],
      apply(draft, args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.requireActiveSeat();
        const allowed = t.getAliveSeats().map((s) => s.seatId);
        const checked = validateSeatTarget(args.target, allowed, {
          selfSeatId: actor,
          excludeSelf: true,
          rng: ctx.rng,
        });
        if (args.privateNote) {
          t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
        }
        t.endSeatTurn({ advanceCursor: true });
        return [{ type: 'night:acted', seatId: actor }];
      },
    },
    night_fallback: {
      description: 'Fallback on failed AI turn without advancing the cursor',
      schema: { type: 'object', additionalProperties: false, properties: {} },
      sources: ['system'],
      apply(draft, _args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.getActiveSeat();
        if (actor) {
          validateSeatTarget(null, t.getAliveSeats().map((s) => s.seatId), { selfSeatId: actor, excludeSelf: true, rng: ctx.rng });
        }
        t.endSeatTurn({ advanceCursor: false });
        return [{ type: 'night:fallback', seatId: actor }];
      },
    },
  },
  steps: {
    wolf_night: defineTableStep({
      context: 'ai_4',
      tool: 'night_act',
      purpose: 'wolf_night',
      extraVars: (state) => ({ round: state.round }),
      fallback: () => ({ name: 'night_fallback', args: {} }),
    }),
  },
};

assertAllStepsIsolated(def.steps);

// 搭配 community/game-turn-ux 執行回合：
game.dispatch('begin_turn', { actor: 'seat_5' }, { source: 'system' });
const table = attachTable(game.state.table);
await turnUx.execute([table.buildTurnStep('seat_5', { step: 'wolf_night' })]);
```

## 輸入方式與提示快取

- **增量（預設，`input: 'delta'`）**：context 設 `history: "append"`，每次只送這席還沒看過的事件，平台保留這席自己的歷史。
- **快照（`input: 'snapshot'`）**：context 設 `history: "none"`，每次送這席本局看得到的完整紀錄。座位要用好幾種工具（夜間行動、發言、投票）時建議用這個：平台每次只帶當步的工具，增量歷史在換工具時就接不上快取。

- **卡片串流（`input: 'channel'`，1.4.0，搭配 `community/game-core` 1.3.0）**：桌子把事件記進這段對話的卡片串流，每個 AI 席的記憶都放在平台上：存檔裡沒有整局的副本，桌子不做摘要也不丟棄，載入存檔就能讓每一席回到那個時間點。見[卡片串流](#卡片串流)。

快照輸入由組件排成 `brief`（整局不變：身分、人設、規則）、`chronicle`（可見事件，只往後加）、`now`（每回合變的：任務、存活席位、`unseen` 新事件數）。平台送出前會把輸入的鍵名排序，這三個頂層鍵剛好依序排列，作者的鍵都包在裡面，不會擠到前面；同一席下一次請求的開頭與上一次相同，支援提示快取的線路就以快取價計費。舊事件被淘汰時，紀錄開頭每 24 筆才移動一次，`now.olderOmitted` 會標示。作者不需要另外設定。

```js
steps[`speak_${ctx}`] = defineTableStep({
  context: ctx, tool: 'day_speak', purpose: 'An AI seat speaks', input: 'snapshot',
  brief: (s, _input, { seatId }) => ({ role: s.roles[seatId], persona: s.personas[seatId] }),
  now: (s) => ({ task: 'speak', day: s.day }),
});
```

## 卡片串流

用 `createTableState({ runId, seats, channel: true })` 建桌，並在遊戲定義加上 `channel: tableChannel()`。每次 AI 呼叫前，`game-core` 會把串流還沒有的事件寫進去；存檔、載入、開新局與刪除時，則分別固定、還原、清空或釋放這段串流。主機沒有串流時（`sdk.capabilities().channels` 為 false），該步驟會退回 `withoutChannel`（預設 `'delta'`）。

- 每個 AI 席都要有自己的 `contextId`（一席一份宣告，不可是 `public`），並在載入與開新局之間維持同一個 instance。串流桌最多容納 16 個 AI 席。
- 寫入當下所有 AI 席都看得到的事件，audience 是 `["public"]`；其他事件則帶上看得到它的 AI 席的 context id。所以每席的宣告是 `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }`，搭配 `assembly: "platform"`，不要加 `fold`。
- 每筆事件的文字是 `row`（預設 `defaultChronicleRow`）產生的一行 JSON，或 `row` 回傳的字串，並截斷在 2,048 位元組。
- `table.pushBrief(seatId, brief)` 以一筆私人事件把這席本局的身分與人設交給它；brief 不會被淘汰，所以全新的串流會再收到一次。
- `resetRun` 開始下一局，串流也跟著重新開始。載入存檔時，請照範例在定義中加上 `branch`：主機沒有串流時，`rotate: !channels` 仍會讓各席換上新的 instance。
- 桌子自己的 `events` 仍用來畫畫面和判規則（`publicView`、`getVotes`），照 `limits` 運作；它們不再是各席的記憶。它們仍會經過桌子送出：在下一次 AI 呼叫前就被淘汰的事件不會進到串流，文字也會截斷在 `maxTextChars`（預設 240）。請設定 `limits`，讓兩次 AI 呼叫之間的整回合都放得下，例如玩家發言 500 字時用 `{ maxTextChars: 600, maxStateBytes: 48000 }`。
- 平台不會壓縮串流歷史：某席的歷史超出 `contextBudget` 時，會在扣費前被拒絕（`game-core` 會把該列標成 `reason: 'context_full'`）。請依最長的一局設定 `contextBudget`。
```js
const definition = {
  // ...
  initial: (seed) => ({ table: createTableState({ runId: deriveRunId(seed), seats, channel: true }) }),
  channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.from}: ${e.text}` }),
  branch: (state, { execution, channels }) => {
    attachTable(state.table).branchRun(deriveRunId(execution), { rotate: !channels });
    return state;
  },
  steps: {
    speak_ai_1: defineTableStep({ seatId: 's3', context: 'ai_1', tool: 'day_speak', purpose: 'speak',
      input: 'channel', now: (s) => ({ task: 'speak', day: s.day }) }),
  },
};
```

## API

### 建立與掛接狀態

| 函式 | 說明 |
|---|---|
| `createTableState({ runId, seats, limits?, channel? })` | 建立純 JSON 的 `TableState`，可直接放在 `game-core` 的 `initial(seed)`；`channel: true` 表示記進卡片串流 |
| `attachTable(tableState)` | 直接掛接到既有 `TableState` 或命令 `apply(draft)` 的可變草稿上操作 |
| `createMultiContextTable(configOrState)` | 傳入設定建立獨立實例，或傳入既有 `TableState` 直接掛接 |
| `restoreMultiContextTable(snapshot)` | 深拷貝並驗證已存檔的 `TableSnapshot`（檢查座位、游標與私密頻道名單），回傳新的操作物件 |

### 回合桌方法

| 成員 | 說明 |
|---|---|
| `pushEvent(event)` | 寫入事件（`round`、`phase`、`channel`、`speaker`、`text`，選填 `kind`、`target`、`visibleTo`、`action`），並在寫入時鎖定可見席位 |
| `pushBrief(seatId, brief)` | 串流桌：這席本局的私人 brief（物件或字串，最多 2,048 位元組），不會被淘汰 |
| `channelOutbox(afterSeq, { row?, at? })` | 串流桌：桌上 seq 在 `afterSeq` 之後的事件，轉成 `sdk.channel.append` 的事件，並附 `seqs`、`ids`、`through` 與 `tail`；`stale` 表示桌子已不再持有 `at` 所指的那一行（另一局或狀態被替換）。`game-core` 透過 `tableChannel()` 呼叫它 |
| `pushThought(seatId, { round, phase, text, target?, action? })` | 寫入只屬於 `seatId` 的每夜盤算（鎖定 `private:<seatId>`），永不進入其他座位的增量或復盤 |
| `recordVote({ round, phase?, voter, target, text?, privateReason? })` | 寫入公開投票（`voter -> target`，棄票為 `null`；目標是否存活請先用 `validateSeatTarget` 檢查），並可附帶只給投票者本人看的私密理由 |
| `getVotes(round?)` | 取得指定輪次（省略則取全部輪次）的公開投票清單 `[{ seq, round, phase, voter, target, text }]` |
| `getVisibleDelta(seatId)` | 取得 `seatId` 自上次游標後新增的可見事件（已出局座位回傳空陣列） |
| `recordTurnCursor(seatId, lastSeenSeq, { source })` | 單調推進 `seatId` 的已讀游標並限制在可見範圍內；`source` 為必填，只在 `source === 'model'` 時推進 |
| `beginSeatTurn(seatId)`、`getActiveSeat()`、`requireActiveSeat()`、`endSeatTurn({ advanceCursor? })`、`advanceCursor(seatId)` | 在狀態裡綁定目前行動的 AI 席位，避免模型工具冒用其他座位，只在模型回合提交時推進游標（備援時傳 `advanceCursor: false`）；當前席於回合內淘汰自己或未綁定就進備援時，`endSeatTurn` 會平穩收尾不拋錯 |
| `buildVars(seatId, extra?)` | 組裝純 JSON 的 `vars`（含 `seatId`、`runId`、`instanceKey`、`alive`、`aliveSeats`、`cursor`、`lastSeenSeq`、`evictedThroughSeq`、`deltaTruncated`、`delta` 與卡片傳入的 `extra`），自動攔截作者私密欄位與不安全原型鍵 |
| `buildSeatInput(seatId, { brief?, now?, row?, chronicleStep? })` | 組裝快照輸入 `{ brief, chronicle, now }`：`chronicle` 是這席可見的事件（出局席到出局為止，`row` 可自訂每筆的欄位），`now` 附 `alive`、`aliveSeats`、`unseen`；同樣攔截作者私密欄位 |
| `buildTurnStep(seatId, { step, input?, actorLabel? })` | 產生符合 `community/game-turn-ux` 與 `game.turn.run` 的 `{ step, input?, instance, actorLabel }`；傳入人類席或已出局席會直接報錯 |
| `getPrivateTranscript(seatId, opts?)` | 依時間序回傳 `seatId` 可見的對局紀錄（出局席保留至出局為止），供局末記憶復盤（`opts`：`privateOnly`、`kinds`、`round`、`phase`） |
| `publicView()` | 回傳只含公開事件、公開投票與座位存活狀態的唯讀投影，供畫面與 `game-core` 的 `project(state)` 使用，不暴露私密頻道或每夜盤算 |
| `eliminateSeat(seatId)` | 將座位標記為出局：停止接收後續增量且不能執行回合，復盤紀錄保留至出局前 |
| `setSeatChannels(seatId, channels)` | 更新 `seatId` 後續事件的頻道白名單（不會回溯放寬既有事件） |
| `resetRun(newRunId, newSeats?)` | 以全新 `runId` 開新局，清空事件與游標並全面替換各 AI 席的 `instanceKey`（串流桌會保留原本的 instance） |
| `branchRun(newRunId, { rotate? })` | 載入存檔後用新的 `runId` 接著同一局：保留事件，每個 AI 席位換新的 `instanceKey`、游標歸零，讓席位重新收到它看得到的事件，不會帶到被載入取代的那幾回合。在 game-core 的 `definition.branch` 裡呼叫。串流桌只採用新的 `runId`（各席跟著串流走），除非傳 `rotate: true`；從 game-core 的 `branch` 傳入 `rotate: !channels` |
| `snapshot()`、`restore(snapshot)` | 匯出或還原深拷貝的純 JSON 快照 |
| `getSeat(seatId)`、`getSeats()`、`getAliveSeats()`、`getInstanceKey(seatId)`、`getCursor(seatId)`、`getRunId()`、`getEvictedThroughSeq()`、`validateSeatTarget(...)` | 唯讀查詢與綁定當桌存活席位的目標檢查 |

### 獨立輔助函式

| 匯出 | 說明 |
|---|---|
| `tableChannel({ selectTable?, row? })` | 串流桌用的 `game-core` `definition.channel` |
| `defineTableStep(options)` | 建立 `game-core` 的 `StepDef`（`input: 'snapshot'` 時改傳 `brief`、`now`，`vars` 由 `buildSeatInput` 產生；`input: 'channel'` 時 `vars` 是 `now` 加上 `seatId`、`alive`、`aliveSeats`，主機沒有串流時改用 `withoutChannel`），強制鎖定 `channel: 'context'` 與 `replay: 'none'`，並將 `vars` 與 `fallback` 接到 `TableState`（單步省略 `seatId` 時讀取 `activeSeat`，多步 `game.turn.plan([stepA, stepB])` 請每步明確傳 `seatId`；`fallback` 遇未綁定席位時降級不拋錯） |
| `deriveRunId(seed, matchNo?)` | 依 `seed` 與局數產生固定的 `runId`，避免新局撞號 |
| `redactTableState(tableState)` | `attachTable(tableState).publicView()` 的獨立捷徑 |
| `validateSeatTarget(target, allowedSeatIds, options?)` | 檢查目標是否合法（存活、非自己、在允許清單內），無效或逾時時改用 `ctx.rng`（或棄票、第一個合法席位）選出固定結果 |
| `seatsFromRoster(rosterState, { runId?, channelsForSeat? })` | 將 `community/ai-player-roster` 的 `getState()` 轉為 `TableSeatConfig[]`（略過空位、不複製 `promptVars`） |
| `assertContextConfig(contextDecl, stepDef?)`、`assertAllStepsIsolated(steps)` | 在測試中檢查 context 宣告的 `history`（增量步驟要 `'append'`、快照步驟要 `'none'`、串流步驟要選取 `public` 與該席），且 `def.steps` 每個步驟皆設 `replay: 'none'` |
| `makeInstanceKey(runId, seatId)`、`channelInstanceKey(contextId)`、`DEFAULT_LIMITS`、`FORBIDDEN_VAR_KEYS`、`TABLE_STATE_VERSION`、`CHANNEL_PUBLIC_TAG`、`CHANNEL_TEXT_MAX_BYTES`、`CHANNEL_APPEND_MAX` | 防撞號 `instanceKey` 產生器（符合 `^[A-Za-z0-9_-]{1,64}$`）與常數 |

### 狀態大小限制

為了讓存檔穩定落在 `community/game-core` 的 64 KiB 空間內，`TableState` 內建筆數與位元組限制（可在 `createTableState` 透過 `limits` 調整）：

| 參數 | 預設值 | 行為 |
|---|---|---|
| `maxEvents` | `120` | 超過時依先進先出移除最舊事件，`seq` 持續單調遞增並更新 `evictedThroughSeq` |
| `maxStateBytes` | `32768` | 限制 `TableState` 的 UTF-8 JSON 位元組數，超過時依先進先出移除最舊事件並在 `buildVars` 標記 `deltaTruncated` |
| `maxTextChars` | `240` | 超長事件文字截斷並補 `…`，不切斷 emoji 等代理字組 |
| `maxThoughtChars` | `160` | 超長私密盤算文字截斷並補 `…` |
| `maxMetaBytes` | `512` | 超過位元組數的 `action.meta` 直接拒絕寫入（`phase`、`kind`、`action.kind` 限 48 字元、`seat.label` 限 64 字元，非空 `target` 必須是已知 `seatId`） |

## 常見問題

**中途擴大某席的頻道權限，會看到更早之前的私密訊息嗎？**
不會。每筆事件在 `pushEvent` 寫入時就已凍結可見席位名單，事後呼叫 `setSeatChannels` 只影響之後的新事件。

**局末記憶復盤或重播封包會暴露私密身分、每夜盤算或卡片的世界書（Lorebook）與提示詞嗎？**
只要把私密內容留在回合桌內就不會：畫面與 `project(state)` 只傳 `publicView()`，私密目標與盤算不放進公開命令事件或公開狀態，且 `def.steps` 全部設為 `replay: 'none'`（可用 `assertAllStepsIsolated` 檢查）。`buildVars` 也會主動拒絕作者私密欄位（完整清單見 `FORBIDDEN_VAR_KEYS`）。

**開新局或回溯存檔時怎麼避免 AI 殘留舊記憶？**
開局用 `deriveRunId(seed, matchNo)` 產生 `runId`，開新局呼叫 `resetRun(nextRunId)` 即可讓所有 AI 席換上防撞號的新 `instanceKey`。若卡片支援回溯既有存檔，`community/game-core` 不會在回溯時自動截斷 `history: "append"` 的對話歷史，請替各 AI 席呼叫 `sdk.context.truncate`，或用 `resetRun` 換新 `runId`（單一 context 宣告最多 64 個實例）。

**AI 座位用 `history: "append"` 會不會一開局就卡住新手玩家的餘額？**
不會。每個座位開局以及歷史尚未接近整理記憶門檻前，平台准入只看該次請求本身的花費，不會多留整理記憶的額度，只有註冊贈點的新玩家也能正常進行 AI 回合。歷史累積到接近整理門檻時，准入才會依該座位宣告的 `contextBudget` 與目前歷史長度計入相應的整理成本，結算一律以實際用量為準。短局桌遊建議替各座位設定貼合需求的 `contextBudget`（例如 `12000`–`16000`，不必沿用預設 `64000`），能讓整理回合的准入門檻更輕。
