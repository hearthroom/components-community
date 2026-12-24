# 多 AI 各自記憶

讓多位 AI 坐在同一桌，各自只記得自己看到、聽到的事。你把每件事記下來並標明誰看得到，輪到某一位時，它只會收到上次之後、自己看得到的新內容。這樣臥底不會說出不該知道的事，對局變長也不用每次重送全部紀錄。

它只管誰知道什麼，發言順序和勝負由你的遊戲規則決定。

**什麼時候用**：狼人殺、臥底、談判桌這類各有祕密的多人遊戲。只有一位 AI，或大家看到的都一樣時不需要。

![同一桌的兩位 AI 看到不同的紀錄，只有 AI 1 知道祕密](media/cover.webp)

*同一桌的兩位 AI 看到不同的紀錄，只有 AI 1 知道祕密*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

接著設定三個檔案。每張卡片只要做一次，之後再裝別的組件不用重做。

1. `rules.json`：沒有這個檔案，就用最小範例裡的整份內容；已經有的話，把 `game-launch` 那條加進 `rules`，並把 `pageMode` 設成 `sandbox`。原本是 `classic` 的話，改完要再看一次原有的樣式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有備選開場白時，每一則都要加。
3. `assets/game/main.mjs`：放你的程式，寫法照最小範例。範例裡還有 `contexts/` 的檔案或 `card.json` 的工具時，也要一起放進來。

三個檔案放好後，更新素材清單再打開預覽。之後 `assets/` 裡的檔案有增減或修改，也要重做這一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出現 `Cannot read properties of undefined (reading 'url')`，就是素材清單還沒更新。開場白露出 `⟦hearthroom-game-launch⟧` 時，先看 `rules.json` 有沒有 `game-launch` 那條，再更新素材清單。檢查現有的卡片用 `hearthroom card check`；`game check` 只適用 `game init` 建的卡。

還沒有 `hearthroom` 指令的話，見[安裝說明](https://cli.hearthroom.club/zh-Hant/)。

## 最小範例

照下面四步，從空資料夾做到在本機預覽裡跑起來，過程不花積分。

**1. 建一張新卡，並安裝組件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hant
hearthroom component add community/multi-context-table --dir my-game
```

**2. 把 `my-game/rules.json` 整份換成下面的內容。** 這條規則負責啟動你的程式，只要設定一次。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

這個範例有兩位 AI，要多準備幾個檔案。

新增 `my-game/contexts/ai-1.json`；再複製一份叫 `ai-2.json`，把裡面的 `ai-1` 改成 `ai-2`、`AI 1` 改成 `AI 2`。每位 AI 要有自己的檔案，`history` 要是 `append`，它才會記得自己之前的回合：

```json
{ "id": "ai-1", "name": "AI 1", "preset": "contexts/table.preset.json", "history": "append", "assembly": "platform", "playerLore": "deny", "playerPersona": "omit", "tools": ["speak"] }
```

新增 `my-game/contexts/table.preset.json`，兩位 AI 共用這份指示：

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are one player at a table. The input is JSON: delta lists what you have heard since your last turn. Answer in character by calling speak once, with one or two sentences in the language of the other players." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [{ "identifier": "main", "enabled": true }, { "identifier": "chatHistory", "enabled": true }, { "identifier": "input", "enabled": true }] }]
  },
  "selection": { "profileId": 0 }
}
```

把下面這個工具放進 `my-game/card.json` 的 `tools` 陣列，接在原有的 `collect` 後面：

```json
{
  "name": "speak",
  "description": "Say one or two sentences to the table.",
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "text"
    ],
    "properties": {
      "text": {
        "type": "string",
        "maxLength": 200
      }
    }
  }
}
```

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTableState, attachTable, defineTableStep, deriveRunId } = await use('multi-context-table');

  const speak = {
    type: 'object', additionalProperties: false, required: ['text'],
    properties: { text: { type: 'string', maxLength: 200 } },
  };
  const seatStep = (seatId, context) => defineTableStep({ seatId, context, tool: 'speak', purpose: 'speak' });

  const game = createGame({
    id: 'table-demo',
    saveVersion: 1,
    initial(seed) {
      const state = {
        table: createTableState({
          runId: deriveRunId(seed, 1),
          seats: [
            { seatId: 's1', isHuman: true, label: '你', channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai-1', label: 'AI 1', channels: ['public', 'secret'] },
            { seatId: 's3', isHuman: false, contextId: 'ai-2', label: 'AI 2', channels: ['public'] },
          ],
        }),
      };
      attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'secret', speaker: 'system', text: '只有你知道：鑰匙在花盆底下。' });
      return state;
    },
    commands: {
      say: {
        description: 'The player speaks to the whole table',
        sources: ['player'],
        schema: speak,
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's1', text });
          return [{ type: 'table:said' }];
        },
      },
      turnOf: {
        description: 'Give the turn to one AI seat',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { type: 'string' } } },
        apply(state, { seat }) {
          attachTable(state.table).beginSeatTurn(seat);
          return [{ type: 'table:turn' }];
        },
      },
      speak: {
        description: 'The AI seat whose turn it is speaks',
        sources: ['model'],
        schema: speak,
        apply(state, { text }) {
          const table = attachTable(state.table);
          table.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: table.requireActiveSeat(), text });
          table.endSeatTurn({ advanceCursor: true });
          return [{ type: 'table:said' }];
        },
      },
    },
    steps: { speak_s2: seatStep('s2', 'ai-1'), speak_s3: seatStep('s3', 'ai-2') },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<ul></ul><button data-seat="s2">AI 1</button> <button data-seat="s3">AI 2</button><h3>他們各自聽到什麼</h3><p id="s2"></p><p id="s3"></p>';
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const table = attachTable(game.state.table);
    $('ul').replaceChildren(...table.publicView().events.map((event) => {
      const line = document.createElement('li');
      line.textContent = `${event.speaker}: ${event.text}`;
      return line;
    }));
    for (const seat of ['s2', 's3']) {
      $('#' + seat).textContent = `${table.getSeat(seat).label}: ${table.getPrivateTranscript(seat).map((event) => event.text).join(' / ')}`;
    }
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('button')) {
    button.onclick = async () => {
      const { seat } = button.dataset;
      game.dispatch('turnOf', { seat }, { source: 'system' });
      await game.turn.run([attachTable(game.state.table).buildTurnStep(seat, { step: 'speak_' + seat })]);
    };
  }

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('say', { text: '大家早，昨晚有人聽到聲音嗎？' });
  }
  draw();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：最上面是大家都看得到的發言，接著是兩顆按鈕。按「AI 1」或「AI 2」，那一位就會發言。下方「他們各自聽到什麼」裡，AI 1 的紀錄多了一句鑰匙的祕密，AI 2 沒有。這一區是為了讓你看清楚差別，正式遊戲不要顯示。預覽裡的 AI 是模擬的，發言固定是「preview」，不花積分。

## API

### 建立

| 函式 | 說明 |
|---|---|
| `createTableState({ runId, seats, limits })` | 建立一桌的資料，放進 `game-core` 的開局狀態。每個座位有 `seatId`、`isHuman`、`label`、`channels`，AI 座位另外要有 `contextId`。 |
| `attachTable(state.table)` | 取得操作這一桌的物件。每個動作裡都要重新取得。 |
| `defineTableStep({ seatId, context, tool, purpose, … })` | 建立這個座位的 AI 步驟，放進 `steps`。 |
| `deriveRunId(seed, matchNo)` | 產生這一局的編號。不要自己寫死，否則新的一局會接到舊記憶。 |

### 記錄與發言

| 成員 | 說明 |
|---|---|
| `pushEvent({ round, phase, channel, speaker, text })` | 記下一件事。有這個頻道的座位看得到；`visibleTo` 可以直接指定座位。 |
| `pushThought(seatId, { round, phase, text })` | 記下只有這個座位知道的想法。 |
| `recordVote({ round, voter, target, privateReason })`、`getVotes(round)` | 記下、讀取公開投票，`target` 是 `null` 表示棄票。 |
| `beginSeatTurn(seatId)` | 輪到這個 AI 座位。 |
| `requireActiveSeat()` | 在 AI 用的動作裡取得現在是誰，不要相信 AI 自己報的座位。 |
| `endSeatTurn({ advanceCursor: true })` | 這一輪完成，下次只給它更新的內容。用備用結果時傳 `false`。 |
| `buildTurnStep(seatId, { step, input })` | 產生給 `game.turn.run` 的步驟。 |

### 讀取與管理

| 成員 | 說明 |
|---|---|
| `publicView()` | 只有公開發言、投票和座位狀態，畫面用這個。 |
| `getPrivateTranscript(seatId)` | 某個座位知道的全部，賽後回顧用。 |
| `getSeats()`、`getAliveSeats()`、`validateSeatTarget(…)` | 讀取座位，檢查 AI 選的對象能不能選。 |
| `eliminateSeat(seatId)`、`setSeatChannels(seatId, channels)` | 出局；改變之後看得到的頻道。 |
| `resetRun(runId)`、`branchRun(runId)` | 開新的一局；載入存檔後換新編號接著玩。 |
| `snapshot()`、`restore(data)` | 匯出、還原。放在 `game-core` 狀態裡時不用自己做。 |

搭配 `community/ai-player-roster` 時，用 `seatsFromRoster(roster)` 直接產生座位。

`limits` 可以調整保留的量：`maxEvents`（120）、`maxStateBytes`（32768）、`maxTextChars`（240）、`maxThoughtChars`（160）。超過時從最舊的開始移除，太長的文字會截斷。

直播式的共用紀錄（`tableChannel`、`pushBrief`、`channelOutbox`）、測試用的檢查函式和其他選項，見[開發說明](https://github.com/hearthroom/components-community/blob/main/components/multi-context-table/AGENTS.md)（英文）。

## 錯誤處理

用法不對時會直接丟錯，動作裡丟出的錯會讓這個動作不生效：

| 訊息 | 原因與處理 |
|---|---|
| `seats must list at least one seat` | 沒有座位。 |
| `seat … needs boolean isHuman` | 每個座位都要寫 `isHuman: true` 或 `false`。 |
| `no active seat turn in progress — call beginSeatTurn(seatId)…` | 沒有先呼叫 `beginSeatTurn`。 |
| `human seat "…" does not run an AI turn` | 真人座位不能叫 AI 發言。 |
| `eliminated seat "…" cannot begin an AI turn` | 這個座位已經出局。 |
| `StepDef must set replay: "none"…` | 步驟請用 `defineTableStep` 建立。 |

**更新舊卡時出現 `conflicting sources for game-core`**：1.5.1 以前的版本用的是社群版核心，和現在的不能並存。依序執行下面三行就好。在這之前卡片沒有被改動，照常能用。

```sh
hearthroom component remove community/multi-context-table --dir my-game
hearthroom component remove community/game-core --dir my-game
hearthroom component add community/multi-context-table --dir my-game
```

## 限制與常見問題

**AI 還是說出了不該知道的事？**
先用 `getPrivateTranscript(seatId)` 看它到底收到什麼。常見原因是頻道給錯，或把祕密寫進共用的指示裡。

**每位 AI 都要有自己的檔案嗎？**
對，`contexts/` 裡每位一份。指示可以共用同一份 preset。

**玩家看得到祕密嗎？**
畫面只用 `publicView()` 就不會顯示。但整份狀態在玩家的瀏覽器裡，懂技術的人找得到，不要放一旦被看到就會壞事的內容。

**對局很長時，AI 會忘記開頭嗎？**
這裡只保留最近的 120 件事，但 AI 自己的對話紀錄還在。重要的事可以在新的一天再記一次。
