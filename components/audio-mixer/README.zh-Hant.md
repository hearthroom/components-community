# 音檔混音器

在 Web Audio 上混合實錄配樂、多組環境循環與短音效。內建手機第一次點擊解鎖、平順換場淡換（快速切換不重疊）、重點音效自動壓低背景音、切走分頁立刻靜音，以及離場完整回收資源。

組件只管混音、解碼緩衝與聲音生命週期；遊戲狀態、素材清單與換場規則留在你的卡片或引擎裡。載入可直接接 `game-core` 的 `assets.audioBytes` 共用下載與釋放，也可以不裝 `game-core` 單獨使用，並支援傳入引擎既有的 `AudioContext` 與輸出節點。

**什麼時候用**：作品使用實錄音檔（MP3、OGG、WAV），需要在不同場景間淡換配樂、疊加多條環境音或讓重點音效壓低背景時。不需要音檔的程式音效請用 `community/sfx-synth`。

![音檔混音器匯流排路由、淡換、壓低背景與生命週期示意圖](media/cover.webp)

*`community/audio-mixer` — 匯流排混音、換場淡換、重點音效壓低背景與切頁靜音。*

## 安裝

```sh
hearthroom component add community/audio-mixer --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/audio-mixer@1.0.0/` → `use('audio-mixer')`

建議透過 `use('audio-mixer')` 或素材清單短鍵載入入口，之後升級版本不必改路徑；新增或調整音檔後記得重跑 `hearthroom media manifest my-game`。

## 最小範例

### 搭配 `game-core` 與引擎既有的 `AudioContext`

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,                     // 直接接 game-core 的 audioBytes 與 releaseAudio
  audioContext: threeCtx.listener.context, // 可選：共用引擎既有的 AudioContext
  destination: threeCtx.listener.gain,     // 可選：接到引擎的輸出點
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageEl, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

mixer.setScene({
  music: 'harbor-theme',
  loops: ['sea-wind', 'rain'],
  preload: ['bell', 'coin'],
});

// 重點音效播放時自動壓低配樂與環境音，播完平順回升
mixer.play('bell', { priority: true });

// 離場時清理全部發聲節點與監聽；傳入的外部 AudioContext 不會被關閉
sdk.on('dispose', () => {
  ac.abort();
  mixer.dispose();
});
```

### 不裝 `game-core` 單獨使用

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
const ac = new AbortController();
mixer.attachUnlock(document, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## API

### `createAudioMixer(options)`

| 選項 | 預設值 | 說明 |
|---|---|---|
| `assets` | `null` | `game-core` 的素材介面（優先走 `audioBytes` 並於解碼後呼叫 `releaseAudio`，舊版退回 `url`）。 |
| `fetchBuffer` / `load` | `null` | 單獨使用的載入函式 `(key) => Promise<ArrayBuffer \| TypedArray \| AudioBuffer>`。 |
| `buffers` | `null` | 預先解碼好的 `AudioBuffer` 對照表（`Map` 或物件）。 |
| `tracks` | `null` | 單軌設定：`{ gain?, loopStart?, loopEnd?, offset?, duration? }`。 |
| `audioContext`, `destination` | 首次解鎖才建立 | 傳入既有的 `AudioContext` 與輸出節點；外部所有權保留，`dispose()` 絕不關閉它。 |
| `volumes` | `{ master: 1, music: 0.8, effects: 1, muted: false }` | 各匯流排音量（`0..1`）；未指定 `loops` 時環境音跟隨 `effects`。 |
| `fadeSeconds` | `0.25` | 換場淡入淡出秒數。 |
| `duckLevel`, `duckAttack`, `duckRelease` | `0.45`, `0.015`, `0.08` | `priority: true` 播放時的背景壓低倍率與壓低／回升時間。 |
| `maxEffects`, `maxCachedBuffers` | `16`, `64` | 同時短音效上限與解碼快取上限（不淘汰目前場景使用中的曲目）。 |
| `boost` | `1` | 所有聲音一起放大（`1..16`，1 為不變）。適合錄得偏小聲、手機上聽不清楚的音檔。 |
| `retryBaseMs`, `retryMaxMs` | `1500`, `30000` | 場景音檔下載失敗時的指數退避重試上下限（毫秒），網路恢復會自動接回且不在斷線時狂打。 |
| `onError` | `null` | 選填錯誤回呼 `(error, { key, stage })`，涵蓋 `load`、`decode`、`unlock`。 |

### 實例方法與屬性

| 成員 | 說明 |
|---|---|
| `await unlock()` | 建立或喚醒 `AudioContext`，解鎖成功後自動開始已設定的場景；回傳布林值。 |
| `attachUnlock(target?, signal?)` | 監聽 `pointerdown`、`pointerup`、`touchend`、`keydown` 直到 `detach()`／`abort`／`dispose()`，首擊解鎖與接完電話變 `interrupted` 後再點都能救回；回傳 `detach()`。 |
| `attachLifecycle({ document?, window?, sdk?, signal? })` | 切頁隱藏、`pagehide` 與舞台關閉時立刻靜音（監看 `sdk.stage.el()` 屬性，不搶佔平台返回列，重開舞台自動恢復）、`online` 自動補載，於 `sdk` `dispose` 自動回收；回傳 `detach()`。 |
| `setScene({ music?, loops?, preload?, fadeSeconds? })` | 新配樂解碼完成才與舊曲同步淡換（避免慢網空拍；新曲下載不到時，舊曲繼續播並自動重試；`music: null` 立刻淡出）、比對環境循環保留續播不中斷，並預載 `preload` 音檔。 |
| `await preload(keys)` | 預先載入並解碼指定音檔。 |
| `play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration? })` | 播放短音效，回傳 `{ stop() }`；未解鎖、靜音或尚未解碼完成時回傳 `null` 不堆疊舊撞擊音。 |
| `setVolumes({ master?, music?, loops?, effects?, muted? })`, `setMuted(bool)` | 平順更新音量與靜音狀態。靜音時，自建的 `AudioContext` 會一併休眠省電，取消靜音後音樂從原處接著播；外部傳入的不受影響。 |
| `pause()`, `resume()`, `stop({ fadeSeconds? })` | 暫停／恢復輸出，或停止所有進行中的聲音並清空目前場景。 |
| `setBuffer(key, audioBuffer)`, `evict(key)` | 直接註冊或移出解碼緩衝。 |
| `dispose()` | 停止所有聲音、釋放未完成 `assets.releaseAudio`、移除全部監聽、斷開匯流排，僅關閉自建的 `AudioContext`。 |
| `unlocked`, `muted`, `paused`, `disposed`, `volumes`, `scene`, `activeVoices`, `cachedKeys`, `context` | 唯讀狀態與診斷資訊。 |

## 常見問題

**手機還沒點之前、或接完電話回來沒聲音怎麼辦？**
手機瀏覽器必須在第一次手勢後才能開啟音訊，iOS Safari 接完電話也會把 `AudioContext` 切到 `interrupted`。`attachUnlock(root, signal)` 會持續待命直到 `dispose()` 或 `signal` 中止，首擊與後續中斷都能靠下一次點擊救回。

**玩家按返回離開舞台、再點「回到遊戲」時會一直靜音嗎？**
不會。`attachLifecycle({ sdk, signal })` 直接監看 `sdk.stage.el()` 的 `data-stage` 屬性（不訂閱 `stage:close`，不影響平台自己的返回遊戲列），離開舞台立刻靜音、重開舞台自動恢復，作者不必記得呼叫 `resume()`。

**傳入 Three.js 或 Phaser 的 `AudioContext` 後，呼叫 `dispose()` 會把它關掉嗎？**
不會。外部傳入的 `AudioContext` 與 `destination` 所有權仍歸引擎，`dispose()` 只會停止混音器自己的聲音並斷開內部節點。

**MP3 循環接縫有一點空白怎麼處理？**
MP3 編碼頭尾常帶少量填補取樣，可在 `tracks` 指定精確循環點（例如 `{ rain: { loopStart: 0.03, loopEnd: 7.96 } }`），或改用 OGG／WAV。

**快速連續換場三次，還沒下載完的舊配樂會不會突然疊出來？**
不會。每次 `setScene()` 都會推進場景世代號，已被取代的下載或解碼完成時會直接忽略，確保同一時間不會有兩首配樂重疊。

**很多聲音同時響起會破音嗎？**
不會。輸出設有上限，再多聲音也不會超過滿音量。短音效有自己的限制器，大聲的音效幾乎不會把音樂壓下去。音樂與環境音在滿音量的 89% 以下、短音效在 70% 以下、合計在 85% 以下時，聲音維持原樣；比這更大聲的音效會稍微變小。限制器會讓所有聲音晚 6 毫秒，並在混音器啟動 0.25 秒後開始作用。

**靜音期間觸發的音效，取消靜音後會補播嗎？**
不會。靜音時 `play()` 回傳 `null`；使用自建的 `AudioContext` 時，靜音當下還沒播完的音效也會直接結束。
