# AI 即時旁白

讓 AI 替遊戲配旁白：你決定哪些事件值得講，組件在事件發生時請 AI 說一句，邊生成邊顯示在字幕條上，也能在結束時寫戰報。間隔時間和每局次數都有上限，不會一直扣積分。

它只說話，不會改變遊戲狀態，也不會影響重播。

**什麼時候用**：用 `official/game-core` 做的遊戲，想要講評、吐槽或結算戰報。要讓 AI 評分或判斷對錯，用 `community/ai-judge`。要顯示「AI 思考中」，用 `community/game-turn-ux`。

![用 ai-narrator 在遊戲畫面下方顯示 AI 旁白字幕](media/cover.webp)

*用 ai-narrator 在遊戲畫面下方顯示 AI 旁白字幕*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/ai-narrator --dir my-game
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
hearthroom component add community/ai-narrator --dir my-game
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

**再新增兩個檔案，設定負責旁白的 AI。**

`my-game/contexts/caster.json`：

```json
{ "id": "caster", "name": "旁白", "preset": "contexts/caster.preset.json", "history": "none", "voice": "narrative", "stream": true }
```

`my-game/contexts/caster.preset.json`，第一段 `content` 是給 AI 的指示：

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "你是擂台賽評。用一句話講評剛剛發生的事，不要編造數字。" },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [
      { "identifier": "main", "enabled": true },
      { "identifier": "chatHistory", "enabled": true },
      { "identifier": "input", "enabled": true }
    ] }]
  },
  "selection": { "profileId": 0 }
}
```

這兩個檔案也可以用 `community/context-kit` 產生。

**3. 新增 `my-game/assets/game/main.mjs`，貼上這段程式。**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createAiNarrator, mountNarratorBar } = await use('ai-narrator');

  const game = createGame({
    id: 'narrator-demo',
    saveVersion: 1,
    initial: () => ({ bossHp: 100 }),
    commands: {
      strike: {
        description: 'Hit the boss',
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.bossHp > 0 ? null : 'The boss is down'),
        apply(state) {
          state.bossHp -= 25;
          return [{ type: state.bossHp > 0 ? 'boss:hit' : 'boss:down' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<button style="min-height:44px"></button><div></div>';
  const [button, slot] = root.children;

  let bar;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (state) => ({ bossHp: state.bossHp }),
    scoreEvent: (event) => (event.type === 'boss:down' ? 100 : 70),
    localFallback: () => '漂亮的一擊！',
    onLine: (line) => bar.setLine(line),
  });
  bar = mountNarratorBar({ container: slot, narrator, locale: sdk.user.get().locale });

  const render = () => { button.textContent = `攻擊 ${game.state.bossHp}`; };
  game.on('state:change', render);
  button.onclick = () => {
    if (game.dispatch('strike', {}).ok) game.save.checkpoint();
  };
  render();
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：一顆「攻擊」按鈕和一條字幕。按下去，體力減少，字幕出現一句旁白。本機預覽用的是假回覆，正式卡片才會呼叫 AI。

## API

### `createAiNarrator(options)`

| 選項 | 預設 | 說明 |
|---|---|---|
| `game` | 必填 | `createGame` 建立的遊戲。 |
| `context` | 必填 | `contexts/` 裡旁白 AI 的代號。 |
| `project(state, events)` | 必填 | 回傳要給 AI 看的資料，只放玩家也看得到的內容。 |
| `scoreEvent(event, state)` | 必填 | 替事件打分數，達到 `threshold` 才會講。 |
| `threshold` | `60` | 0 到 100。 |
| `cooldownMs` | `12000` | 兩次旁白至少隔多少毫秒。 |
| `cooldownTurns` | `2` | 兩次旁白至少隔幾回合。 |
| `maxCallsPerMatch` | `12` | 每局最多呼叫幾次 AI。 |
| `overlapPolicy` | `'drop'` | 上一句還在播時，`'drop'` 略過新的，`'abortPrevious'` 改播新的。 |
| `localFallback(event, state, reason)` | 無 | AI 無法使用時改顯示的文字，不花積分。 |
| `onLine(line)` | 無 | 有新文字時呼叫。`line.text` 是目前為止的整句，不是新增的部分。 |
| `enabled`、`maxLineChars` | `true`、`360` | 一開始要不要開、一句最多幾個字。 |

| 成員 | 說明 |
|---|---|
| `await trigger(reason, extraVars?, options?)` | 主動講一句，例如結算時的戰報。回傳 `{ spoke, source, text, skippedReason }`。 |
| `setEnabled(on)`、`enabled` | 開關 AI 旁白。 |
| `resetMatchQuota()` | 開新局時呼叫，把次數歸零。 |
| `await abort()` | 停掉正在講的這句。 |
| `getStats()` | 用了幾次、還剩幾次、略過幾次。 |
| `destroy()` | 停止監聽。 |

### `mountNarratorBar(options)`

畫出字幕條和關閉旁白的按鈕。`container` 必填；選填 `narrator`、`speaker`（名牌文字）、`locale`、`copy`、`onToggle(enabled)`。回傳 `element`、`setLine(line)`、`setEnabled(on)`、`clear()`、`destroy()`。

`assertNarratorConfigSafe(config)` 檢查設定有沒有綁到工具、次數上限是否合理，適合放在測試裡。

## 錯誤處理

設定不對時，`createAiNarrator` 會立刻丟出 `TypeError`，訊息以 `ai-narrator:` 開頭，並寫明是哪個選項。

AI 沒講話時，`trigger()` 的結果裡有 `skippedReason`。改用 `localFallback` 的字時，`spoke` 仍是 `true`：

| 值 | 原因 |
|---|---|
| `disabled` | 旁白已關閉。 |
| `quota_exhausted` | 這局的次數用完。 |
| `cooldown_ms`、`cooldown_turns` | 還在間隔時間內。`trigger()` 預設不管間隔，加上 `{ bypassCooldown: false }` 才會遇到。 |
| `busy`、`overlap_dropped` | 有 AI 回合在跑，或上一句還在播。 |
| `no_context_capability` | 平台目前不能用額外的 AI 呼叫。 |
| `aborted` | 被中止，或玩家開始了新回合。 |
| `error` | AI 沒有正常回覆。 |

旁白一直沒出現，又沒有錯誤訊息時，先檢查 `project` 回傳的欄位名稱：`answer`、`secret`、`truth`、`definition`、`preset` 等名稱不能用，自動旁白遇到這些名稱會直接略過，不顯示錯誤。改用 `await narrator.trigger('test')` 就看得到錯誤。

## 限制與常見問題

**AI 會看到哪些資料？**
`project` 回傳的內容，加上 `game-core` 的操作紀錄，裡面有種子、指令名稱和參數。要保密的東西不要放進指令參數。

**關掉旁白後，為什麼還有字？**
`setEnabled(false)` 只停止呼叫 AI，`localFallback` 的字照樣出現。不想要就不要提供 `localFallback`。

**字幕停在半句？**
旁白被中止時不會再更新字幕，呼叫 `bar.clear()` 清掉。

**結算戰報沒有出現？**
上一句還在播時會略過。先 `await narrator.abort()`，再呼叫 `trigger('match_end')`。

**會擋住玩家操作嗎？**
不會。玩家開始新的 AI 回合時，正在講的旁白會停下來，這次仍計入次數。
