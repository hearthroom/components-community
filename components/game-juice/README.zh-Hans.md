# 游戏手感与反馈核心

这个组件（`community/game-juice`）帮你把单纯的分数变化与碰撞做成有分量的打击反馈：画面震动、顿帧（hitstop，命中瞬间让画面短暂定格几十毫秒以凸显力道的效果）、受击闪光、对象池飘字、按钮弹性缩放与补间动画。适用于 DOM、Canvas 2D、Phaser 与 Three.js，不需要准备任何图片素材；内置 15 组手感预设都对应 `community/sfx-synth` 与 `community/particle-fx`，让画面、粒子与声音在同一帧落下。

所有效果都留在表现层，不会读写 `official/game-core` 的 `ctx.rng` 与 `game.state`，并自动适配系统的减少动态设置。

**什么时候用**：适合任何 DOM、Canvas 2D、Phaser 或 Three.js 游戏需要画面震动、顿帧、受击闪光、伤害或得分飘字，以及按钮弹性反馈时。如果是物理模拟与场景镜头跟随，改用 `official/engine-phaser` 或 `official/engine-three`；全画面剧情转场改用 `community/adv-kit`；音效合成本身请搭配 `community/sfx-synth`。

![由 community/game-juice 驱动的画面震动、受击闪光与得分飘字反馈](media/preview.webp)

*由 `community/game-juice` 驱动的画面震动、受击闪光与得分飘字反馈*

## 安装

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `game-juice`）。

## 最小示例

```js
const { createJuice } = await import(url('game-juice'));

const juice = createJuice({
  container: playArea,  // 挂载对象池飘字层
  shakeTarget: host,    // 选填：供 applyShake() 套用震动的 DOM 元素
  sfx,                  // 选填：接上 community/sfx-synth 同帧播音
  particles: fx,        // 选填：接上 community/particle-fx 同帧喷发粒子
});

// 同一帧触发震动、闪光、飘字、粒子与对应音效：
juice.cue('pickup', { x: 180, y: 220, text: '+30', punchTarget: scoreEl });
juice.cue('hurt', { x: 180, y: 220, text: '撞击', flashTarget: playArea });
```

### 四种渲染器接线方式

```js
// 1. DOM 游戏（开启 autoLoop: true，闲置时自动休眠）
const domJuice = createJuice({ container: root, shakeTarget: boardEl, autoLoop: true, sfx });
domJuice.cue('stamp', { x: 160, y: 120, text: '放行', punchTarget: stampBtn });

// 2. Canvas 2D 主循环
const dt = juice.step(rawDtMs);
const off = juice.shakeOffset();
ctx.save();
ctx.translate(off.x, off.y);
ctx.rotate((off.angleDeg * Math.PI) / 180);
drawScene(dt);
ctx.restore();

// 3. Phaser 场景 update(time, delta)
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

创建表现层反馈控制器。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `container` | 否 | `null` | 挂载对象池飘字层的容器元素 |
| `shakeTarget` | 否 | `null` | `applyShake()` 默认套用位移的 DOM 元素 |
| `reducedMotion` | 否 | `'auto'` | `'auto'` 自动跟随系统 `prefers-reduced-motion: reduce`，也可传布尔值 |
| `maxShakePx`、`maxShakeDeg` | 否 | `14`、`2.5` | 最大震动强度下的位移像素与旋转角度上限 |
| `maxHitstopMs` | 否 | `250` | 单次顿帧定格的毫秒上限 |
| `maxFloatingTexts` | 否 | `40` | 飘字 DOM 节点池的固定大小 |
| `autoLoop` | 否 | `false` | 设为 `true` 时由内部驱动动画循环，无特效时自动休眠 |
| `sfx`、`particles` | 否 | `null` | 选接 `community/sfx-synth` 与 `community/particle-fx`，调用 `cue()` 时同步触发 |
| `onCue(preset, payload)` | 否 | — | 每次调用 `cue()` 时触发的监听回调 |

### 返回对象的成员

| 方法 | 说明 |
|---|---|
| `step(rawDtMs)` | 推进震动、闪光、飘字、弹性缩放与补间，返回视觉用 `dt`（顿帧期间返回 `0`） |
| `cue(preset, overrides?)` | 按名称触发手感预设，并同帧触发配对的音效与粒子 |
| `impact(options)` | 一次自定义组合触发震动、顿帧、闪光、飘字与缩放 |
| `shake(trauma, { dirX?, dirY?, decay? })`、`shakeOffset()`、`applyShake(el?)` | 叠加震动强度（`0`–`1`）、读取当前 `{ x, y, angleDeg, trauma }`，或套用 CSS 位移到元素 |
| `hitstop(durationMs)` | 冻结视觉 `dt`（上限 `maxHitstopMs`，内置滑动时间窗防死锁保护） |
| `setTimeScale(scale, durationMs?)` | 在 `[0.05, 4]` 范围缩放视觉时间流速，到期后按真实时间恢复为 `1` |
| `flash(target, { color?, durationMs?, opacity? })` | 让指定 DOM 元素闪光，或驱动 `(ratio) => void` 自定义回调 |
| `floatingText({ text, x, y, preset?, color?, scale?, durationMs? })` | 以 `textContent` 显示池化飘字（`preset`：`'damage'`、`'crit'`、`'heal'`、`'coin'`、`'combo'`、`'info'`） |
| `punch(target, { scale?, durationMs?, ease? })` | 对元素或 `(scale) => void` 回调套用弹性点击缩放 |
| `tween({ from, to, durationMs, ease?, onUpdate, onDone?, ignoreHitstop? })` | 执行数值补间（支持 `'linear'`、`'outCubic'`、`'inOutQuad'`、`'outBack'`、`'outElastic'`、`'outBounce'`） |
| `setSfx(sfx)`、`setParticles(fx)`、`setReducedMotion(on)`、`clear()`、`destroy()` | 更新关联引擎、清空进行中特效，或卸载节点与循环 |

### 内置手感预设与 CSS 变量

| 预设名称 | 画面反馈 | 配对 `sfx-synth` | 配对 `particle-fx` |
|---|---|---|---|
| `hit` | 中度震动、55 ms 顿帧、白闪 | `hit` | `spark` |
| `crit` | 重度震动、95 ms 顿帧、金闪 | `crit` | `hitRing` |
| `hurt` | 强震动、75 ms 顿帧、红闪 | `hurt` | `hitRing` |
| `pickup` | 轻震、金闪、得分飘字 | `pickup` | `coinShower` |
| `comboUp` | 连击震动、36 ms 顿帧、青闪、1.55 倍缩放 | `levelUp` | `comboBurst` |
| `powerup` | 干脆震动、40 ms 顿帧、青闪 | `powerup` | `spark` |
| `explode` | 强震、85 ms 顿帧、橘闪 | `explosion` | `explosion` |
| `heal` | 柔和绿闪、治疗飘字 | `heal` | `heal` |
| `slash` | 短促震动、45 ms 顿帧、白闪 | `slash` | `slash` |
| `stamp` | 沉稳落印震动、35 ms 顿帧 | `stamp` | `dust` |
| `levelUp` | 升级震动、金闪 | `levelUp` | `confetti` |
| `victory` | 轻震、金闪 | `victory` | `confetti` |
| `gameover` | 重震、110 ms 顿帧、红闪 | `gameover` | `smoke` |
| `click` | 1.12 倍弹性缩放 | `click` | — |
| `reject` | 短震、淡红闪光 | `cancel` | `dust` |

飘字配色与字体可通过 CSS 自定义属性（`JUICE_CSS_VARS`）调整：`--hr-juice-font`、`--hr-juice-stroke`、`--hr-juice-damage`、`--hr-juice-crit`、`--hr-juice-heal`、`--hr-juice-coin`、`--hr-juice-combo`、`--hr-juice-info`。另导出常数 `JUICE_PRESETS`、`FLOATING_TEXT_PRESETS` 与 `EASINGS`。

## 常见问题

**可以把 `juice.step(rawDtMs)` 返回的 `dt` 拿去跑 `official/game-core` 的游戏规则吗？**
不要。`juice.step(rawDtMs)` 的返回值只给画面动画与粒子使用；固定步长的游戏规则请保持使用原始时间，避免顿帧或减少动态设置导致回放结果不一致。

**`game-juice` 和 `particle-fx` 都接了同一个 `sfx` 时，调用 `juice.cue()` 会重复播两次音效吗？**
不会。`juice.cue()` 触发粒子时会自动传入 `{ sfx: false }`，确保同一帧只发出一声配对音效。

**高频连击连续触发 `hitstop` 时，画面会不会一直被定格卡死？**
不会。单次定格受 `maxHitstopMs`（默认 `250` ms）限制，且内置一秒滑动时间窗的累积上限，密集命中也不会锁死画面循环。

**玩家在系统开启“减少动态”时会发生什么？**
默认 `reducedMotion: 'auto'` 会自动关闭画面震动与顿帧并柔化闪光，原地显示的飘字与音效则照常运行。
