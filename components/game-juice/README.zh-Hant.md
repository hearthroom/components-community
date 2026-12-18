# 遊戲手感與回饋核心

這個組件（`community/game-juice`）幫你把單純的分數變化與碰撞做成有重量的打擊回饋：畫面震動、頓幀（hitstop，命中瞬間讓畫面短暫定格幾十毫秒以凸顯力道的效果）、受擊閃光、物件池飄字、按鈕彈性縮放與補間動畫。適用於 DOM、Canvas 2D、Phaser 與 Three.js，不需要準備任何圖片素材；內建 15 組手感預設都對應 `community/sfx-synth` 與 `community/particle-fx`，讓畫面、粒子與聲音在同一幀落下。

所有效果都留在表現層，不會讀寫 `official/game-core` 的 `ctx.rng` 與 `game.state`，並自動配合系統的減少動態設定。

**什麼時候用**：適合任何 DOM、Canvas 2D、Phaser 或 Three.js 遊戲需要畫面震動、頓幀、受擊閃光、傷害或得分飄字，以及按鈕彈性回饋時。如果是物理模擬與場景鏡頭跟隨，改用 `official/engine-phaser` 或 `official/engine-three`；全畫面劇情轉場改用 `community/adv-kit`；音效合成本身請搭配 `community/sfx-synth`。

![由 community/game-juice 驅動的畫面震動、受擊閃光與得分飄字回饋](media/preview.webp)

*由 `community/game-juice` 驅動的畫面震動、受擊閃光與得分飄字回饋*

## 安裝

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `game-juice`）。

## 最小範例

```js
const { createJuice } = await import(url('game-juice'));

const juice = createJuice({
  container: playArea,  // 掛載物件池飄字層
  shakeTarget: host,    // 選填：供 applyShake() 套用震動的 DOM 元素
  sfx,                  // 選填：接上 community/sfx-synth 同幀播音
  particles: fx,        // 選填：接上 community/particle-fx 同幀噴發粒子
});

// 同一幀觸發震動、閃光、飄字、粒子與對應音效：
juice.cue('pickup', { x: 180, y: 220, text: '+30', punchTarget: scoreEl });
juice.cue('hurt', { x: 180, y: 220, text: '撞擊', flashTarget: playArea });
```

### 四種渲染器接線方式

```js
// 1. DOM 遊戲（開啟 autoLoop: true，閒置時自動休眠）
const domJuice = createJuice({ container: root, shakeTarget: boardEl, autoLoop: true, sfx });
domJuice.cue('stamp', { x: 160, y: 120, text: '放行', punchTarget: stampBtn });

// 2. Canvas 2D 主迴圈
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
ctx.save();
ctx.translate(off.x, off.y);
ctx.rotate((off.angleDeg * Math.PI) / 180);
drawScene(dt);
ctx.restore();

// 3. Phaser 場景 update(time, delta)
const dt = juice.step(delta);
const off = juice.shakeOffset();
this.cameras.main.setScroll(off.x, off.y);
this.cameras.main.setRotation((off.angleDeg * Math.PI) / 180);
fx.step(dt);

// 4. Three.js tick(rawDtMs)
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
camera.position.set(baseX + off.x * 0.02, baseY + off.y * 0.02, baseZ);
camera.rotation.z = (off.angleDeg * Math.PI) / 180;
fx.step(dt);
```

## API

### `createJuice(options)`

建立表現層回饋控制器。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `container` | 否 | `null` | 掛載物件池飄字層的容器元素 |
| `shakeTarget` | 否 | `null` | `applyShake()` 預設套用位移的 DOM 元素 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 自動跟隨系統 `prefers-reduced-motion: reduce`，亦可傳布林值 |
| `maxShakePx`、`maxShakeDeg` | 否 | `14`、`2.5` | 最大震動強度下的位移像素與旋轉角度上限 |
| `maxHitstopMs` | 否 | `250` | 單次頓幀定格的毫秒上限 |
| `maxFloatingTexts` | 否 | `40` | 飄字 DOM 節點池的固定大小 |
| `autoLoop` | 否 | `false` | 設為 `true` 時由內部驅動動畫迴圈，無特效時自動休眠 |
| `sfx`、`particles` | 否 | `null` | 選接 `community/sfx-synth` 與 `community/particle-fx`，呼叫 `cue()` 時同步觸發 |
| `onCue(preset, payload)` | 否 | — | 每次呼叫 `cue()` 時觸發的監聽回呼 |

### 回傳物件的成員

| 方法 | 說明 |
|---|---|
| `step(rawDtMs)` | 推進震動、閃光、飄字、彈性縮放與補間，回傳視覺用 `dt`（頓幀期間回傳 `0`） |
| `cue(preset, overrides?)` | 依名稱觸發手感預設，並同幀觸發配對的音效與粒子 |
| `impact(options)` | 一次自訂組合觸發震動、頓幀、閃光、飄字與縮放 |
| `shake(trauma, { dirX?, dirY?, decay? })`、`shakeOffset()`、`applyShake(el?)` | 疊加震動強度（`0`–`1`）、讀取目前 `{ x, y, angleDeg, trauma }`，或套用 CSS 位移到元素 |
| `hitstop(durationMs)` | 凍結視覺 `dt`（上限 `maxHitstopMs`，內建滑動時間窗防死鎖保護） |
| `setTimeScale(scale, durationMs?)` | 在 `[0.05, 4]` 範圍縮放視覺時間流速，到期後依真實時間恢復為 `1` |
| `flash(target, { color?, durationMs?, opacity? })` | 讓指定 DOM 元素閃光，或驅動 `(ratio) => void` 自訂回呼 |
| `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })` | 以 `textContent` 顯示池化飄字（`preset`：`'damage'`、`'crit'`、`'heal'`、`'coin'`、`'combo'`、`'info'`） |
| `punch(target, { scale?, durationMs?, ease? })` | 對元素或 `(scale) => void` 回呼套用彈性點擊縮放 |
| `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })` | 執行數值補間（支援 `'linear'`、`'outCubic'`、`'inOutQuad'`、`'outBack'`、`'outElastic'`、`'outBounce'`） |
| `setSfx(sfx)`、`setParticles(fx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 更新關聯引擎、清空進行中特效，或卸載節點與迴圈 |

### 內建手感預設與 CSS 變數

| 預設名稱 | 畫面回饋 | 配對 `sfx-synth` | 配對 `particle-fx` |
|---|---|---|---|
| `hit` | 中度震動、55 ms 頓幀、白閃 | `hit` | `spark` |
| `crit` | 重度震動、95 ms 頓幀、金閃 | `crit` | `hitRing` |
| `hurt` | 強震動、75 ms 頓幀、紅閃 | `hurt` | `hitRing` |
| `pickup` | 輕震、金閃、得分飄字 | `pickup` | `coinShower` |
| `comboUp` | 連擊震動、36 ms 頓幀、青閃、1.55 倍縮放 | `levelUp` | `comboBurst` |
| `powerup` | 俐落震動、40 ms 頓幀、青閃 | `powerup` | `spark` |
| `explode` | 強震、85 ms 頓幀、橘閃 | `explosion` | `explosion` |
| `heal` | 柔和綠閃、治療飄字 | `heal` | `heal` |
| `slash` | 短促震動、45 ms 頓幀、白閃 | `slash` | `slash` |
| `stamp` | 沉穩落印震動、35 ms 頓幀 | `stamp` | `dust` |
| `levelUp` | 升級震動、金閃 | `levelUp` | `confetti` |
| `victory` | 輕震、金閃 | `victory` | `confetti` |
| `gameover` | 重震、110 ms 頓幀、紅閃 | `gameover` | `smoke` |
| `click` | 1.12 倍彈性縮放 | `click` | — |
| `reject` | 短震、淡紅閃光 | `cancel` | `dust` |

飄字配色與字型可透過 CSS 自訂屬性（`JUICE_CSS_VARS`）調整：`--hr-juice-font`、`--hr-juice-stroke`、`--hr-juice-damage`、`--hr-juice-crit`、`--hr-juice-heal`、`--hr-juice-coin`、`--hr-juice-combo`、`--hr-juice-info`。另匯出常數 `JUICE_PRESETS`、`FLOATING_TEXT_PRESETS` 與 `EASINGS`。

## 常見問題

**可以把 `juice.step(rawDtMs)` 回傳的 `dt` 拿去跑 `official/game-core` 的遊戲規則嗎？**
不要。`juice.step(rawDtMs)` 的回傳值只給畫面動畫與粒子使用；固定步長的遊戲規則請維持使用原始時間，避免頓幀或減少動態設定導致重播結果不一致。

**`game-juice` 和 `particle-fx` 都接了同一個 `sfx` 時，呼叫 `juice.cue()` 會重複播兩次音效嗎？**
不會。`juice.cue()` 觸發粒子時會自動傳入 `{ sfx: false }`，確保同一幀只發出一聲配對音效。

**高頻連擊連續觸發 `hitstop` 時，畫面會不會一直被定格卡死？**
不會。單次定格受 `maxHitstopMs`（預設 `250` ms）限制，且內建一秒滑動時間窗的累積上限，密集命中也不會鎖死畫面迴圈。

**玩家在系統開啟「減少動態」時會發生什麼事？**
預設 `reducedMotion: 'auto'` 會自動關閉畫面震動與頓幀並柔化閃光，原地顯示的飄字與音效則照常運作。
