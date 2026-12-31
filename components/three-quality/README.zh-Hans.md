# 3D 画质设置

让玩家选择抗锯齿与画质。持续卡顿时能调低特效，保留玩家手动选择的项目。

**什么时候用**：Three.js 游戏想让玩家在自己的菜单里调画质。2D 卡片，或画面简单、本来就流畅的场景不需要。游戏负责画面更新、控制与存档。

![3D 画质设置](media/cover.webp)

*Three.js r187 · MSAA / FXAA*

## 安装

```sh
hearthroom component add community/three-quality --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-quality@0.1.0/` → `use('three-quality')`

## 最小示例

```js
const { createQuality, createPace } = await use('three-quality')
const profile = createQuality({ full: { glow: true }, light: { glow: false } })
const pace = createPace({ steps: 2 })
function update(ms, overrides) {
  pace.frame(ms)
  return profile(pace.level ? 'light' : 'full', overrides)
}
```

## 接口

| API | → |
|---|---|
| createQuality(presets) | (preset, overrides?) → settings |
| createPace({steps, warmup, frames, slow, gap}?) | level, frame(ms), rest(), reset() |
| createSampling({budget}?) | (gl, width, height, requested, allowHigher?) → 0 / 2 / 4 |
| createFXAA(FXAAPass, width, height) | Three.js FXAAPass |

[完整 Three.js 示例](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs) 演示如何调整尺寸和切换场景。安装组件不会下载这个文件，请从公开仓库复制。

`width` 和 `height` 填绘图缓冲区的物理像素数，`budget` 用字节，`slow` 和 `gap` 用毫秒。

## 常见问题

- 像素画怎么选？几何边缘用 MSAA，FXAA 可能模糊人脸。
- 切换场景时怎么办？用 `rest()` 保留当前档位并重新预热。想从初始档位重试时用 `reset()`。
- 没有共同采样数？关闭 MSAA 再绘制。
- 很慢的设备为什么没有降画质？默认只把每帧 42 到 250 毫秒算成卡顿，更久会当成切走标签页，重新计算。要照顾更慢的设备，把 `gap` 调大，例如 1000，并在标签页切走时自己调用 `rest()`。
- 手机上边缘为什么还有锯齿？抗锯齿用量超过 `budget` 时，`createSampling` 会返回 0，默认是 32 MiB。1000×1000 是 4 倍采样，1920×1080 是 2 倍，手机整页 1080×2400 是 0。可以调大，例如 `createSampling({ budget: 64 * 1024 * 1024 })`，或降低绘图分辨率。
