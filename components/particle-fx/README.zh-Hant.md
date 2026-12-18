# 零素材 2D 粒子特效

這個組件（`community/particle-fx`）在任何 DOM、Canvas 2D、Phaser 或 Three.js 畫面上疊一層透明 2D 畫布，不用準備任何圖片貼圖，就能畫出火花、爆炸、彩帶、金幣雨、衝擊波環、刀光、治療光點與環境天氣。底層採用預先配置的 `TypedArray` 物件池（固定記憶體槽位重複回收，避免頻繁產生垃圾回收卡頓），在手機上也能穩定維持 60 fps；內建爆裂預設並對應 `community/sfx-synth` 音效名，畫面與聲音同幀落下。

所有粒子都留在表現層並使用獨立的視覺隨機流，不會讀寫 `official/game-core` 的 `ctx.rng` 與 `game.state`；偵測到系統開啟減少動態時，會自動將粒子數降為兩成並停用閃光環。

**什麼時候用**：適合 DOM、Canvas 2D、Phaser 或 Three.js 遊戲想加入爆裂特效或環境天氣粒子，又不想管理精靈圖與貼圖檔時。如果需要會被 3D 模型前後遮擋的 3D 空間貼圖粒子，改用 `official/engine-three`；需要畫面震動、頓幀或飄字，請搭配 `community/game-juice`。

![使用 community/particle-fx 繪製的零素材爆裂粒子與環境特效畫面](media/preview.webp)

*使用 `community/particle-fx` 繪製的零素材爆裂粒子與環境特效畫面*

## 安裝

```sh
hearthroom component add community/particle-fx --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `particle-fx`）。

## 最小範例

```js
const { createParticleFx } = await import(url('particle-fx'));

// 獨立使用（預設 autoLoop: true，場上無粒子時自動休眠）：
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
fx.burst('coinShower', 195, 320);
fx.burst('hitRing', 195, 320, { colors: ['#ff4d6d', '#ffffff'] });
const weather = fx.ambient('embers', { rate: 12 });

// 停止環境粒子或離開時清理：
weather.stop();
fx.destroy();
```

### 與 `community/game-juice` 共用頓幀 `dt`

```js
const fx = createParticleFx({ container: playArea, autoLoop: false });
const juice = createJuice({ container: playArea, particles: fx, sfx });

// 在 requestAnimationFrame、Phaser update(time, delta) 或 Three tick(rawDtMs) 內：
const dt = juice.step(rawDtMs);
fx.step(dt); // 頓幀期間粒子會同步定格在空中
```

## API

### `createParticleFx(options)`

在 `container` 內建立透明粒子疊加畫布並回傳控制器。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `container` | 是 | — | 承載粒子畫布的容器元素，畫布會自動對齊其尺寸 |
| `maxParticles` | 否 | `360` | 固定粒子池容量上限（手機版面建議維持 `<= 360`） |
| `dprCap` | 否 | `2` | 粒子畫布的裝置像素比上限 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 自動跟隨系統 `prefers-reduced-motion: reduce`，亦可傳布林值 |
| `autoLoop` | 否 | `true` | 內部自動跑繪製迴圈並在無粒子時零耗電休眠；自行呼叫 `fx.step(dt)` 時設為 `false` |
| `sfx` | 否 | `null` | 選接 `community/sfx-synth`，噴發有配對音效的預設時自動同幀發聲 |

### 回傳物件的成員

| 方法 | 說明 |
|---|---|
| `burst(preset, x, y, overrides?)` | 在相對於 `container` 左上角的 CSS 像素座標 `(x, y)` 噴發粒子，回傳 `{ spawned, sfx }`；傳 `{ sfx: false }` 可單次靜音 |
| `ambient(preset, { rate?, colors?, scale?, speed? })` | 啟動持續環境粒子發射器，回傳 `{ stop() }` |
| `step(dtMs)` | 手動推進物理並重繪畫布（回傳目前場上存活粒子數） |
| `pause()`、`resume()` | 暫停或恢復內部繪製迴圈 |
| `resize()` | 立刻將疊加畫布尺寸對齊 `container` |
| `setSfx(sfx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 更新音效實例、切換減少動態、清空場上粒子，或移除畫布與監聽 |

`burst()` 的 `overrides` 支援覆寫 `count`、`colors`、`scale`、`speed`、`gravity`、`spreadDeg`、`angleDeg`、`shape`、`glyph`、`lifeMs`、`drag`、`sfx` 與 `sfxOpts`。

### 內建預設與幾何形狀

| 爆裂預設 | 畫面效果 | 配對 `sfx-synth` |
|---|---|---|
| `spark` | 高速放射光線與星芒 | `hit` |
| `explosion` | 擴張衝擊波環、火焰方塊與上升煙霧 | `explosion` |
| `confetti` | 多色翻轉彩帶與飄落擺動 | `victory` |
| `coinShower` | 向上噴發的金幣光點與閃耀星芒 | `coin` |
| `comboBurst` | 雙層霓虹環、星芒與慶祝彩帶 | `levelUp` |
| `smoke` | 膨脹緩升的柔和煙塵 | `explosion` |
| `hitRing` | 快速打擊衝擊環與放射火花 | `hit` |
| `dust` | 踏步與落地用的輕柔散煙 | `step` |
| `heal` | 上升翠綠光點與 `+` 符號 | `heal` |
| `slash` | 集中斜向刀光線條與星芒 | `slash` |
| `hearts` | 輕擺上升的粉紅 `♥` 符號 | `powerup` |
| `snow` | 柔和飄落雪花 | — |
| `embers` | 緩緩升起的暖色餘燼 | — |
| `trail` | 移動尾跡用的淡出光點 | — |

環境持續預設（`AMBIENT_PRESETS`，供 `fx.ambient` 使用）：`'snow'`、`'embers'`、`'dust'`、`'bubbles'`。零素材形狀（`PARTICLE_SHAPES`）：`'circle'`、`'square'`、`'star'`、`'line'`、`'ring'`、`'glyph'`。另匯出 `PARTICLE_PRESETS` 與 `PARTICLE_SFX_MAP`。

## 常見問題

**疊在最上層的粒子畫布會擋住底下按鈕的點擊或觸控嗎？**
不會。粒子 `<canvas>` 自動設定 `pointer-events: none` 與 `aria-hidden="true"`，點擊事件與螢幕閱讀器都會直接穿透到底下的遊戲介面。

**`fx.burst(preset, x, y)` 的 `x` 與 `y` 是什麼座標單位？**
以 `container` 左上角為原點的 CSS 像素座標（不必自己乘上裝置像素比 DPR）。

**噴發粒子的隨機方向與速度會影響 `official/game-core` 的重播一致性嗎？**
不會。粒子使用組件內部獨立的視覺隨機流，不會讀取 `ctx.rng`，也不會改動 `game.state`。

**玩家在系統開啟「減少動態」時會怎樣？**
預設 `reducedMotion: 'auto'` 會自動將每次噴發的粒子數量降為約兩成，並略過擴張閃光環，維持溫和清楚的回饋。
