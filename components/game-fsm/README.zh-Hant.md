# 回合階段與冷卻

管理遊戲現在是哪個階段、這個階段可以做什麼，以及技能還要等幾回合。你先寫好有哪些階段、怎麼切換，它就能擋下不該出現的操作。

它只做判斷，不畫畫面，也不替你記住目前的階段；階段和冷卻都放在你的遊戲狀態裡，跟著一起存檔。

**什麼時候用**：有固定流程的回合制遊戲，例如「抽牌、行動、敵人回合」，或技能用過要等幾回合。只有一種畫面、隨時都能按的小遊戲不需要它。冷卻是以回合計算的，要用秒數倒數，請自己計時。

![用 game-fsm 控制的回合階段：只有現在能用的操作會亮起來，重擊還在冷卻](media/cover.webp)

*用 game-fsm 控制的回合階段：只有現在能用的操作會亮起來，重擊還在冷卻*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-fsm --dir my-game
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
hearthroom component add community/game-fsm --dir my-game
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

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { defineFsm, createTimers, setTimer, getTimer, isTimerReady, tickTimers } = await use('game-fsm');

  const phases = defineFsm({
    initial: 'player',
    states: {
      player: { allowedCommands: ['attack', 'slam'], on: { NEXT: 'enemy' } },
      enemy: { allowedCommands: ['enemyTurn'], on: { NEXT: 'player' } },
    },
  });

  const command = (name, check, apply) => ({
    description: name,
    schema: { type: 'object', additionalProperties: false },
    validate: (state) => phases.validateCommand(state.phase, name) ?? check(state),
    apply(state) {
      apply(state);
      state.phase = phases.transition(state.phase, 'NEXT', state);
      return [{ type: name }];
    },
  });

  const game = createGame({
    id: 'fsm-demo',
    saveVersion: 1,
    initial: () => ({ phase: phases.initial, enemyHp: 30, cooldowns: createTimers() }),
    commands: {
      attack: command('attack', () => null, (state) => { state.enemyHp -= 3; }),
      slam: command('slam', (state) => (isTimerReady(state.cooldowns, 'slam') ? null : '重擊還在冷卻'), (state) => {
        state.enemyHp -= 9;
        setTimer(state.cooldowns, 'slam', 2);
      }),
      enemyTurn: command('enemyTurn', () => null, (state) => { tickTimers(state.cooldowns); }),
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<h2></h2><p></p><button data-do="attack">攻擊</button> <button data-do="slam">重擊</button> <button data-do="enemyTurn">敵人行動</button><p></p>';
  const [title, info, , , , note] = root.children;

  const names = { player: '玩家回合', enemy: '敵人回合' };
  const render = () => {
    title.textContent = names[game.state.phase];
    info.textContent = `敵人體力 ${game.state.enemyHp} · 重擊 ${getTimer(game.state.cooldowns, 'slam')}`;
  };
  game.on('state:change', render);
  for (const button of root.querySelectorAll('button')) {
    button.style.minHeight = '44px';
    button.onclick = () => {
      const result = game.dispatch(button.dataset.do, {});
      if (result.ok) game.save.checkpoint();
      note.textContent = result.ok ? '' : result.error;
    };
  }
  render();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`manifest` 是素材清單，交給 `game-core` 使用。`game-core` 在建新卡時就已經裝好。

重點有三個：`validateCommand` 在操作前檢查階段，`transition` 換到下一個階段，`tickTimers` 讓冷卻少一回合。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：標題是「玩家回合」。按「重擊」，敵人體力變成 21，換成敵人回合；這時按「攻擊」，下方會出現一行英文，說明這個階段不能用。按「敵人行動」回到玩家回合，再按「重擊」會顯示還在冷卻。

## API

### 階段

`defineFsm({ initial, states })` 建立流程。`initial` 是第一個階段，`states` 寫每個階段：

| 欄位 | 說明 |
|---|---|
| `allowedCommands` | 這個階段能用的操作名稱。寫 `['*']` 是全部都能用，不寫就全部不能用。 |
| `on` | 發生什麼事件會換到哪個階段，例如 `{ NEXT: 'enemy' }`。 |

換階段可以加條件：`{ target: 'win', guard: (state) => state.enemyHp <= 0 }`。給一組清單時，由上到下用第一個符合條件的。

| 成員 | 說明 |
|---|---|
| `validateCommand(phase, name)` | 可以用回傳 `null`，不行回傳原因。直接放在 `game-core` 指令的 `validate` 裡。 |
| `transition(phase, event, state)` | 回傳下一個階段的名稱，不能換就丟錯。 |
| `can(phase, event, state)` | 能不能換，回傳 `true` 或 `false`。 |
| `allowsCommand(phase, name)`、`allowedCommands(phase)` | 某個操作能不能用、能用的操作有哪些，用來開關按鈕。 |
| `availableEvents(phase, state)` | 現在可以發生的事件。 |
| `hasPhase(name)`、`isTerminal(phase)` | 有沒有這個階段、是不是最後一個階段（沒有下一步）。 |
| `initial`、`phases` | 第一個階段、全部階段的名稱。 |

### 冷卻與倒數

冷卻是一般物件，例如 `{ slam: 2 }`，時間到了就會移除。`setTimer`、`tickTimers` 和 `clearTimer` 會直接修改它。

| 函式 | 說明 |
|---|---|
| `createTimers(initial?)` | 建立一份。 |
| `setTimer(timers, key, turns)` | 設定要等幾回合，0 是清除。 |
| `getTimer(timers, key)` | 還剩幾回合，沒有就是 0。 |
| `isTimerReady(timers, key)` | 可以用了沒有。 |
| `tickTimers(timers, turns?)` | 全部減少，預設 1 回合。回傳這次到期的名稱。 |
| `clearTimer(timers, key)` | 立刻移除，有移除到就回傳 `true`。 |

## 錯誤處理

流程寫錯時，`defineFsm` 會立刻丟出 `TypeError`：

| 訊息 | 原因與處理 |
|---|---|
| `FSM initial phase "…" must exist in states` | `initial` 寫的階段不存在。 |
| `Transition from "…" on "…" points to unknown target "…"` | 要換過去的階段名稱打錯。 |
| `Transition guard on "…" must be a function` | `guard` 要是函式。 |
| `… cannot use reserved property name "…"` | 不能用 `constructor` 這類名稱。 |

使用時會丟出的錯誤：

| 訊息 | 原因與處理 |
|---|---|
| `Event "…" is not allowed in phase "…"` | 這個階段沒有這個事件。先用 `can()` 檢查。 |
| `Transition from "…" on "…" blocked by guard` | 條件不符合。 |
| `Unknown phase "…"` | 傳進來的階段不存在，常見原因是狀態裡忘了存 `phase`。 |
| `Timer turns must be a non-negative safe integer` | 回合數要是 0 以上的整數。 |
| `timers must be a plain object` | 冷卻資料不見了，或傳錯東西。 |

`validateCommand`、`can` 和 `allowsCommand` 不會丟錯。

## 限制與常見問題

**階段要存在哪裡？**
放在遊戲狀態裡，例如 `state.phase`。這個組件不會記住它，所以讀檔和重播都能回到正確的階段。

**冷卻設 2，實際要等多久？**
看你在哪裡呼叫 `tickTimers`。範例在敵人行動時減 1，所以重擊之後，隔一個玩家回合就能再用。

**`guard` 裡可以用隨機嗎？**
不要。它可能被呼叫很多次，重播時結果會不一樣。先在指令裡用 `rng` 決定好，存進狀態，再讓 `guard` 讀。

**玩家看到英文的原因怎麼辦？**
`validateCommand` 的原因是給開發時看的。畫面上請用 `allowsCommand` 關掉按鈕，或自己寫提示。
