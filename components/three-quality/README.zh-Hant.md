# 3D 畫質設定

讓玩家選擇抗鋸齒與畫質。持續卡頓時能調低特效，保留玩家手動選的項目。

**什麼時候用**：Three.js 遊戲想讓玩家在自己的選單裡調畫質。2D 卡片，或畫面簡單、本來就順的場景不需要。遊戲負責畫面更新、控制與存檔。

![3D 畫質設定](media/cover.webp)

*Three.js r187 · MSAA / FXAA*

## 安裝

```sh
hearthroom component add community/three-quality --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-quality@0.1.0/` → `use('three-quality')`

## 最小範例

```js
const { createQuality, createPace } = await use('three-quality')
const profile = createQuality({ full: { glow: true }, light: { glow: false } })
const pace = createPace({ steps: 2 })
function update(ms, overrides) {
  pace.frame(ms)
  return profile(pace.level ? 'light' : 'full', overrides)
}
```

## 介面

| API | → |
|---|---|
| createQuality(presets) | (preset, overrides?) → settings |
| createPace({steps, warmup, frames, slow, gap}?) | level, frame(ms), rest(), reset() |
| createSampling({budget}?) | (gl, width, height, requested, allowHigher?) → 0 / 2 / 4 |
| createFXAA(FXAAPass, width, height) | Three.js FXAAPass |

[完整 Three.js 範例](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs) 示範如何調整尺寸與切換場景。安裝組件不會下載這個檔案，請從公開倉複製。

`width` 和 `height` 填繪圖緩衝區的實體像素數，`budget` 用位元組，`slow` 和 `gap` 用毫秒。

## 常見問題

- 像素畫怎麼選？幾何邊緣用 MSAA，FXAA 可能模糊人臉。
- 換場景怎麼辦？用 `rest()` 保留目前檔位並重新暖機。想從初始檔位重試時用 `reset()`。
- 找不到共同樣本數？關掉 MSAA 再畫。
- 很慢的裝置為什麼沒有降畫質？預設只把每幀 42 到 250 毫秒算成卡頓，更久會當成切走分頁，重新計算。要照顧更慢的裝置，把 `gap` 調大，例如 1000，並在分頁切走時自己呼叫 `rest()`。
- 手機上邊緣為什麼還有鋸齒？抗鋸齒用量超過 `budget` 時，`createSampling` 會回傳 0，預設是 32 MiB。1000×1000 是 4 倍取樣，1920×1080 是 2 倍，手機整頁 1080×2400 是 0。可以調大，例如 `createSampling({ budget: 64 * 1024 * 1024 })`，或降低繪圖解析度。
