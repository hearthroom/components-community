# 零素材 2D 粒子特效

这个组件（`community/particle-fx`）在任何 DOM、Canvas 2D、Phaser 或 Three.js 画面上叠一层透明 2D 画布，不用准备任何图片贴图，就能画出火花、爆炸、彩带、金币雨、冲击波环、刀光、治疗光点与环境天气。底层采用预先分配的 `TypedArray` 对象池（固定内存槽位重复回收，避免频繁触发垃圾回收卡顿），在手机上也能稳定维持 60 fps；内置爆裂预设并对应 `community/sfx-synth` 音效名，画面与声音同帧落下。

所有粒子都留在表现层并使用独立的视觉随机流，不会读写 `official/game-core` 的 `ctx.rng` 与 `game.state`；检测到系统开启减少动态时，会自动将粒子数降为两成并停用闪光环。

**什么时候用**：适合 DOM、Canvas 2D、Phaser 或 Three.js 游戏想加入爆裂特效或环境天气粒子，又不想管理精灵图与贴图文件时。如果需要会被 3D 模型前后遮挡的 3D 空间贴图粒子，改用 `official/engine-three`；需要画面震动、顿帧或飘字，请搭配 `community/game-juice`。

![使用 community/particle-fx 绘制的零素材爆裂粒子与环境特效画面](media/preview.webp)

*使用 `community/particle-fx` 绘制的零素材爆裂粒子与环境特效画面*

## 安装

```sh
hearthroom component add community/particle-fx --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `particle-fx`）。

## 最小示例

```js
const { createParticleFx } = await import(url('particle-fx'));

// 独立使用（默认 autoLoop: true，场上无粒子时自动休眠）：
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
fx.burst('coinShower', 195, 320);
fx.burst('hitRing', 195, 320, { colors: ['#ff4d6d', '#ffffff'] });
const weather = fx.ambient('embers', { rate: 12 });

// 停止环境粒子或离开时清理：
weather.stop();
fx.destroy();
```

### 与 `community/game-juice` 共用顿帧 `dt`

```js
const fx = createParticleFx({ container: playArea, autoLoop: false });
const juice = createJuice({ container: playArea, particles: fx, sfx });

// 在 requestAnimationFrame、Phaser update(time, delta) 或 Three tick(rawDtMs) 内：
const dt = juice.step(rawDtMs);
fx.step(dt); // 顿帧期间粒子会同步定格在空中
```

## API

### `createParticleFx(options)`

在 `container` 内创建透明粒子叠加画布并返回控制器。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `container` | 是 | — | 承载粒子画布的容器元素，画布会自动对齐其尺寸 |
| `maxParticles` | 否 | `360` | 固定粒子池容量上限（手机版面建议维持 `<= 360`） |
| `dprCap` | 否 | `2` | 粒子画布的设备像素比上限 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 自动跟随系统 `prefers-reduced-motion: reduce`，也可传布尔值 |
| `autoLoop` | 否 | `true` | 内部自动跑绘制循环并在无粒子时零耗电休眠；自行调用 `fx.step(dt)` 时设为 `false` |
| `sfx` | 否 | `null` | 选接 `community/sfx-synth`，喷发有配对音效的预设时自动同帧发声 |

### 返回对象的成员

| 方法 | 说明 |
|---|---|
| `burst(preset, x, y, overrides?)` | 在相对于 `container` 左上角的 CSS 像素坐标 `(x, y)` 喷发粒子，返回 `{ spawned, sfx }`；传 `{ sfx: false }` 可单次静音 |
| `ambient(preset, { rate?, colors?, scale?, speed? })` | 启动持续环境粒子发射器，返回 `{ stop() }` |
| `step(dtMs)` | 手动推进物理并重绘画布（返回当前场上存活粒子数） |
| `pause()`、`resume()` | 暂停或恢复内部绘制循环 |
| `resize()` | 立刻将叠加画布尺寸对齐 `container` |
| `setSfx(sfx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 更新音效实例、切换减少动态、清空场上粒子，或移除画布与监听 |

`burst()` 的 `overrides` 支持覆盖 `count`、`colors`、`scale`、`speed`、`gravity`、`spreadDeg`、`angleDeg`、`shape`、`glyph`、`lifeMs`、`drag`、`sfx` 与 `sfxOpts`。

### 内置预设与几何形状

| 爆裂预设 | 画面效果 | 配对 `sfx-synth` |
|---|---|---|
| `spark` | 高速放射光线与星芒 | `hit` |
| `explosion` | 扩张冲击波环、火焰方块与上升烟雾 | `explosion` |
| `confetti` | 多色翻转彩带与飘落摆动 | `victory` |
| `coinShower` | 向上喷发的金币光点与闪耀星芒 | `coin` |
| `comboBurst` | 双层霓虹环、星芒与庆祝彩带 | `levelUp` |
| `smoke` | 膨胀缓升的柔和烟尘 | `explosion` |
| `hitRing` | 快速打击冲击环与放射火花 | `hit` |
| `dust` | 踏步与落地用的轻柔散烟 | `step` |
| `heal` | 上升翠绿光点与 `+` 符号 | `heal` |
| `slash` | 集中斜向刀光线条与星芒 | `slash` |
| `hearts` | 轻摆上升的粉红 `♥` 符号 | `powerup` |
| `snow` | 柔和飘落雪花 | — |
| `embers` | 缓缓升起的暖色余烬 | — |
| `trail` | 移动尾迹用的淡出光点 | — |

环境持续预设（`AMBIENT_PRESETS`，供 `fx.ambient` 使用）：`'snow'`、`'embers'`、`'dust'`、`'bubbles'`。零素材形状（`PARTICLE_SHAPES`）：`'circle'`、`'square'`、`'star'`、`'line'`、`'ring'`、`'glyph'`。另导出 `PARTICLE_PRESETS` 与 `PARTICLE_SFX_MAP`。

## 常见问题

**叠在最上层的粒子画布会挡住底下按钮的点击或触控吗？**
不会。粒子 `<canvas>` 自动设置 `pointer-events: none` 与 `aria-hidden="true"`，点击事件和屏幕阅读器都会直接穿透到底下的游戏界面。

**`fx.burst(preset, x, y)` 的 `x` 与 `y` 是什么坐标单位？**
以 `container` 左上角为原点的 CSS 像素坐标（不必自己乘上设备像素比 DPR）。

**喷发粒子的随机方向与速度会影响 `official/game-core` 的回放一致性吗？**
不会。粒子使用组件内部独立的视觉随机流，不会读取 `ctx.rng`，也不会改动 `game.state`。

**玩家在系统开启“减少动态”时会怎样？**
默认 `reducedMotion: 'auto'` 会自动将每次喷发的粒子数量降为约两成，并跳过扩张闪光环，保持温和清晰的反馈。
