# 打擊感效果

讓打擊、撿東西、過關更有感覺：畫面震動、命中瞬間停一下、閃光、飄出數字、按鈕彈一下。給一個名稱，例如 `crit`，就會一次播出整組效果。

它不發出聲音，也不畫粒子；要一起播，把 `community/sfx-synth` 和 `community/particle-fx` 傳進來。

**什麼時候用**：有打擊、得分或升級的遊戲，網頁、Phaser 和 Three.js 都能用。只有文字的卡片不需要它。

![用 game-juice 播出暴擊效果：閃光、飄字與放大](media/cover.webp)

*用 game-juice 播出暴擊效果：閃光、飄字與放大*

## 安裝

要加進現有的卡片，先安裝組件，它需要的其他組件會一起裝好。

```sh
hearthroom component add community/game-juice --dir my-game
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
hearthroom component add community/game-juice --dir my-game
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
export async function start({ sdk, use }) {
  const { createJuice } = await use('game-juice');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;display:grid;place-items:center;background:#1d2438">'
    + '<button style="width:160px;height:160px;border-radius:24px;font-size:24px">打一下</button></div>';
  const field = root.firstChild;
  const target = field.firstChild;

  const juice = createJuice({ container: field, shakeTarget: field, autoLoop: true });
  target.onclick = () => juice.cue('crit', {
    text: '-42',
    x: field.clientWidth / 2,
    y: field.clientHeight / 2 - 100,
    flashTarget: target,
    punchTarget: target,
  });
}
```

`sdk` 是平台提供給每張卡片的介面。`use('代號')` 依素材清單載入已安裝的組件，不用寫版本號，所以更新組件時程式不必改。`autoLoop: true` 讓它自己跑動畫。已經有遊戲迴圈時，拿掉它，改成每一格都呼叫 `juice.step(毫秒)`。

**4. 更新素材清單，打開預覽。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打開終端機印出的網址就能看到畫面，按 Ctrl-C 結束預覽。

**會看到什麼**：深色區塊中央有一顆大按鈕。按下去，畫面震一下，按鈕閃光並放大，上方飄出「-42」。

## API

### `createJuice(options)`

所有選項都可以不填。

| 選項 | 預設 | 說明 |
|---|---|---|
| `container` | 無 | 飄字放在這個元素裡，它要有寬高。沒給就沒有飄字。 |
| `shakeTarget` | 無 | 要震動的元素。 |
| `autoLoop` | `false` | 自己跑動畫。`false` 時每一格都要呼叫 `step()`，不然效果會停在畫面上。 |
| `sfx`、`particles` | 無 | `sfx-synth` 和 `particle-fx` 建立的物件。 |
| `reducedMotion` | `'auto'` | 玩家開了減少動態時，不震動也不停頓，其他效果變輕。 |
| `maxShakePx`、`maxShakeDeg`、`shakeDecay` | `14`、`2.5`、`2.6` | 震動的最大距離、角度，以及停下來的速度。 |
| `maxHitstopMs`、`maxFloatingTexts` | `250`、`40` | 停頓最長時間、同時最多幾個飄字。 |
| `onCue(cue)` | 無 | 每次播放時通知，收到 `{ preset, sfx, particle, … }`。 |

| 成員 | 說明 |
|---|---|
| `cue(name, options?)` | 播一整組效果，見下。 |
| `impact(options)` | 自己指定每一項的強度。 |
| `shake(強度)`、`hitstop(毫秒)`、`setTimeScale(倍率, 毫秒?)` | 震動（0 到 1）、停頓、放慢或加快。 |
| `flash(元素, { color, durationMs, opacity })`、`punch(元素, { scale, durationMs })` | 閃光、彈一下。也可以傳函式，自己套用到遊戲物件上。 |
| `floatingText({ text, x, y, preset })` | 飄字。樣式有 `damage`、`crit`、`heal`、`coin`、`combo`、`info`。 |
| `tween({ from, to, durationMs, ease, onUpdate, onDone })` | 數值慢慢變化。 |
| `step(毫秒)` | 推進一格，回傳畫面動畫該前進的時間，停頓時是 0。 |
| `shakeOffset()`、`applyShake(元素?)` | 目前的震動位移、套用到元素。 |
| `setSfx`、`setParticles`、`setReducedMotion`、`clear()`、`destroy()` | 更換設定、清掉效果、移除。 |

### `cue()` 需要什麼

| 想看到的效果 | 要傳的東西 |
|---|---|
| 震動 | 建立時的 `shakeTarget` |
| 閃光 | `flashTarget` |
| 放大 | `punchTarget` |
| 飄字 | `text`、`x`、`y`，以及建立時的 `container` |
| 粒子 | `x`、`y`，以及建立時的 `particles` |
| 音效 | 建立時的 `sfx` |

內建名稱：`hit`、`crit`、`hurt`、`slash`、`explode`、`pickup`、`comboUp`、`powerup`、`heal`、`levelUp`、`victory`、`gameover`、`stamp`、`click`、`reject`。其中 `heal` 和 `click` 不會震動。

另外匯出 `JUICE_PRESETS`、`JUICE_PRESET_NAMES`、`FLOATING_TEXT_PRESETS`、`EASINGS`、`JUICE_CSS_VARS`。

## 錯誤處理

| 情況 | 原因與處理 |
|---|---|
| `Unknown game-juice preset: …` | `cue()` 的名稱打錯。可用的名稱在 `JUICE_PRESET_NAMES`。 |
| 飄字停住不動，按鈕一直放大 | 沒有開 `autoLoop`，也沒有每一格呼叫 `step()`。 |
| 沒有某個效果 | 少傳了上表的東西。這種情況不會報錯。 |

## 限制與常見問題

**命中時想讓畫面定格？**
用 `step()` 回傳的時間推進畫面動畫。停頓時它回傳 0，畫面就會定格。遊戲規則不要用這個時間，否則 `game-core` 重播的結果會不一樣。

**可以停久一點嗎？**
一次最多 250 毫秒，一秒內加起來約 360 毫秒，再久看起來就像當機。

**在 Phaser 或 Three.js 裡怎麼用？**
`flash` 和 `punch` 可以傳函式，收到數值後套用到物件上；震動用 `shakeOffset()` 讀出來，加到鏡頭位置。

**離開時要做什麼？**
呼叫 `destroy()`。傳進來的 `sfx` 和 `particles` 要另外處理。
