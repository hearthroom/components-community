# 參數音效引擎

這個組件（`community/sfx-synth`）為遊戲卡提供 32 組即用互動音效與中英文文字描述合成器。整個檔案約 20 KB，不需要準備任何音檔、不載入 WASM，也不發起網路請求；直接透過瀏覽器內建的即時聲音合成介面（Web Audio）疊加打擊瞬態、音程與共振濾波器，讓點擊、命中、撿金幣、翻牌、蓋章與爆炸零等待發聲。

所有合成都在表現層本地運算並使用獨立隨機流，不會讀寫 `official/game-core` 的 `ctx.rng` 與 `game.state`。

**什麼時候用**：適合即時互動音效回饋，例如按鈕點擊、戰鬥命中、拾取道具、翻牌、擲骰、施法、蓋章、落槌與警報。如果需要會隨劇情張力或等待 AI 回覆自動變化的持續背景配樂，改用 `official/adaptive-music`（兩者可共用同一個 `AudioContext`）。

![community/sfx-synth 內建預設音效試聽面板與即時合成波形](media/preview.webp)

*`community/sfx-synth` 內建預設音效試聽面板與即時合成波形*

## 安裝

```sh
hearthroom component add community/sfx-synth --dir my-game
hearthroom media manifest my-game
```

這個組件不依賴 `official/game-core`。跑完第二行後，在素材清單裡幫 `dist/index.mjs` 取個短鍵名（例如 `sfx-synth`）。

## 最小範例

```js
const { createSfxSynth } = await import(url('sfx-synth'));

const sfx = createSfxSynth({ volume: 0.85 });
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

sfx.define('slimeHit', sfx.describe('濕潤史萊姆被木棒打到', 'v1'));

game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', () => sfx.play('slimeHit', { vary: 0.14 }));
sdk.on('dispose', () => sfx.destroy());
```

### 與 `official/adaptive-music` 共用 `AudioContext`

```js
const ctx = new AudioContext();
const music = new SoundEngine(ctx, score, { wasmUrl, workletUrl });
const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx });
// sfx.destroy() 只會斷開自己的節點，不會關閉外部傳入的共用 AudioContext。
```

## API

### `createSfxSynth(options)`

建立音效合成器實例。

| 參數 | 必填 | 預設值 | 說明 |
|---|---|---|---|
| `audioContext` | 否 | 按需建立 | 傳入既有 Web Audio `AudioContext`，可與背景配樂共用 |
| `destination` | 否 | `ctx.destination` | 合成聲部輸出的目標 `AudioNode` |
| `volume` | 否 | `0.8` | 總輸出音量（`0`–`1`） |
| `muted` | 否 | `false` | 初始靜音狀態 |
| `maxVoices` | 否 | `8` | 同時發聲的聲部上限，超過時自動回收最舊聲部 |

### 回傳物件與獨立匯出

| 成員／匯出 | 說明 |
|---|---|
| `sfx.unlock()` | 解鎖暫停中的 `AudioContext`，請放在玩家點擊或按鍵手勢裡呼叫 |
| `sfx.play(nameOrPatch, options?)` | 播放預設名、自訂名稱或 `SfxPatch`（`options`：`volume` `0`–`2`、`pitch` `0.25`–`4`、`pan` `-1`–`1`、`vary` `0`–`0.3`、`cooldownMs` 預設 `30`） |
| `sfx.define(name, patch)` | 註冊或覆寫具名自訂音色，供遊玩時零延遲呼叫 |
| `sfx.setVolume(v)`、`sfx.setMuted(on)` | 調整總音量（`0`–`1`）或靜音狀態；可由 `sfx.volume` 與 `sfx.muted` 讀取 |
| `sfx.activeVoices` | 目前正在發聲的聲部數量（不超過 `maxVoices`） |
| `sfx.destroy()` | 停止所有聲部並釋放節點（僅關閉內部自建的 `AudioContext`） |
| `preset(name, seed?)` | 取得內建預設的獨立複本，傳入 `seed` 可產生可重現的微調變體（亦掛於 `sfx.preset`） |
| `describe(prompt, seed?)` | 本機中英文規則解析器，將短句描述轉成 `SfxPatch`，零 AI 費用（亦掛於 `sfx.describe`） |
| `mutate(patch, amount?, seed?)` | 依幅度（`0`–`1`，預設 `0.15`）回傳突變後的新音色複本，不改動原物件（亦掛於 `sfx.mutate`） |
| `PRESET_NAMES` | 全部 32 個內建預設名稱的凍結陣列 |

### 內建預設一覽（32 組）

| 分類 | 預設名稱 | 常見用途 |
|---|---|---|
| 介面與回饋 | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` | 按鈕點擊、游標懸停、確認送出、關閉返回、操作無效、危機警示與對話打字機聲 |
| 戰鬥與動作 | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` | 普攻打擊、要害暴擊、玩家受創、刀劍揮斬、能量射線、爆炸震波、格擋與閃避破風 |
| 獎勵與進度 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` | 撿金幣、拾取道具、強化充能、回血淨化、解鎖線索、升級號角、過關勝利與戰敗 |
| 移動、世界與魔法 | `jump`、`step`、`splash`、`magic`、`door` | 起跳彈跳、踏步走格（建議搭 `{ vary: 0.15 }`）、落水氣泡、詠唱施法與開門開箱 |
| 桌遊、卡牌與裁判 | `cardFlip`、`diceRoll`、`stamp`、`gavel` | 抽牌翻牌、TRPG 擲骰碰撞、海關蓋章與拍賣／法庭落槌 |

## 常見問題

**為什麼玩家第一次點擊畫面之前呼叫 `sfx.play()` 沒有聲音？**
瀏覽器在收到使用者互動手勢前會將 Web Audio 維持在暫停狀態。請在 `pointerdown` 或 `keydown` 事件裡呼叫一次 `sfx.unlock()`；解鎖前的播放會安靜略過，不會拋出錯誤。

**`describe()` 文字生成音效會呼叫 AI 或消耗積分嗎？**
不會。`describe()` 是純本機的確定性語意與聲學參數映射，在記憶體裡即時算完，不連網也不扣任何積分。

**與 `official/adaptive-music` 共用 `AudioContext` 時，呼叫 `sfx.destroy()` 會把背景音樂關掉嗎？**
不會。只要 `audioContext` 是從外部傳進 `createSfxSynth` 的，`sfx.destroy()` 就只會斷開自己的合成節點，不會關閉共用的 `AudioContext`。

**連續踏步、打字或連擊時，怎麼避免聲音聽起來像機關槍或破音？**
呼叫 `sfx.play()` 時傳入 `{ vary: 0.08 }` 到 `{ vary: 0.15 }` 加入微幅音高與音色變化；內建的 `cooldownMs: 30` 與 `maxVoices: 8` 也會自動防止同幀重疊破音。

**要怎麼在本機一次試聽全部 32 組預設音效？**
在本機對組件倉庫根目錄啟動靜態伺服器後，用瀏覽器打開 `components/sfx-synth/demo/audition.html`，就能點播全部預設並測試 `vary` 與 `describe()`。
