# 参数音效引擎

这个组件（`community/sfx-synth`）为游戏卡提供 32 组即用互动音效与中英文文字描述合成器。整个文件约 20 KB，不需要准备任何音频文件、不加载 WASM，也不发起网络请求；直接通过浏览器内置的实时声音合成接口（Web Audio）叠加打击瞬态、音程与共振滤波器，让点击、命中、捡金币、翻牌、盖章与爆炸零等待发声。

所有合成都在表现层本地运算并使用独立随机流，不会读写 `official/game-core` 的 `ctx.rng` 与 `game.state`。

**什么时候用**：适合即时互动音效反馈，例如按钮点击、战斗命中、拾取道具、翻牌、掷骰、施法、盖章、落槌与警报。如果需要会随剧情张力或等待 AI 回复自动变化的持续背景配乐，改用 `official/adaptive-music`（两者可共用同一个 `AudioContext`）。

![community/sfx-synth 内置预设音效试听面板与实时合成波形](media/preview.webp)

*`community/sfx-synth` 内置预设音效试听面板与实时合成波形*

## 安装

```sh
hearthroom component add community/sfx-synth --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `sfx-synth`）。

## 最小示例

```js
const { createSfxSynth } = await import(url('sfx-synth'));

const sfx = createSfxSynth({ volume: 0.85 });
stage.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

sfx.define('slimeHit', sfx.describe('湿润史莱姆被木棒打到', 'v1'));

game.on('coin', () => sfx.play('coin', { vary: 0.08 }));
game.on('hit', () => sfx.play('slimeHit', { vary: 0.14 }));
sdk.on('dispose', () => sfx.destroy());
```

### 与 `official/adaptive-music` 共用 `AudioContext`

```js
const ctx = new AudioContext();
const music = new SoundEngine(ctx, score, { wasmUrl, workletUrl });
const sfx = createSfxSynth({ audioContext: ctx, destination: music.g.sfx });
// sfx.destroy() 只会断开自己的节点，不会关闭外部传入的共用 AudioContext。
```

## API

### `createSfxSynth(options)`

创建音效合成器实例。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `audioContext` | 否 | 按需创建 | 传入已有 Web Audio `AudioContext`，可与背景配乐共用 |
| `destination` | 否 | `ctx.destination` | 合成声部输出的目标 `AudioNode` |
| `volume` | 否 | `0.8` | 总输出音量（`0`–`1`） |
| `muted` | 否 | `false` | 初始静音状态 |
| `maxVoices` | 否 | `8` | 同时发声的声部上限，超过时自动回收最旧声部 |

### 返回对象与独立导出

| 成员 / 导出 | 说明 |
|---|---|
| `sfx.unlock()` | 解锁暂停中的 `AudioContext`，请放在玩家点击或按键手势里调用 |
| `sfx.play(nameOrPatch, options?)` | 播放预设名、自定义名称或 `SfxPatch`（`options`：`volume` `0`–`2`、`pitch` `0.25`–`4`、`pan` `-1`–`1`、`vary` `0`–`0.3`、`cooldownMs` 默认 `30`） |
| `sfx.define(name, patch)` | 注册或覆盖具名自定义音色，供游玩时零延迟调用 |
| `sfx.setVolume(v)`、`sfx.setMuted(on)` | 调整总音量（`0`–`1`）或静音状态；可由 `sfx.volume` 与 `sfx.muted` 读取 |
| `sfx.activeVoices` | 当前正在发声的声部数量（不超过 `maxVoices`） |
| `sfx.destroy()` | 停止所有声部并释放节点（仅关闭内部自建的 `AudioContext`） |
| `preset(name, seed?)` | 获取内置预设的独立副本，传入 `seed` 可生成可重现的微调变体（亦挂于 `sfx.preset`） |
| `describe(prompt, seed?)` | 本地中英文规则解析器，将短句描述转成 `SfxPatch`，零 AI 费用（亦挂于 `sfx.describe`） |
| `mutate(patch, amount?, seed?)` | 按幅度（`0`–`1`，默认 `0.15`）返回突变后的新音色副本，不改动原对象（亦挂于 `sfx.mutate`） |
| `PRESET_NAMES` | 全部 32 个内置预设名称的冻结数组 |

### 内置预设一览（32 组）

| 分类 | 预设名称 | 常见用途 |
|---|---|---|
| 界面与反馈 | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` | 按钮点击、光标悬停、确认提交、关闭返回、操作无效、危机警示与对话打字机声 |
| 战斗与动作 | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` | 普攻打击、要害暴击、玩家受创、刀剑挥斩、能量射线、爆炸震波、格挡与闪避破风 |
| 奖励与进度 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` | 捡金币、拾取道具、强化充能、回血净化、解锁线索、升级号角、通关胜利与战败 |
| 移动、世界与魔法 | `jump`、`step`、`splash`、`magic`、`door` | 起跳弹跳、踏步走格（建议搭 `{ vary: 0.15 }`）、落水气泡、咏唱施法与开门开箱 |
| 桌游、卡牌与裁判 | `cardFlip`、`diceRoll`、`stamp`、`gavel` | 抽牌翻牌、TRPG 掷骰碰撞、海关盖章与拍卖 / 法庭落槌 |

## 常见问题

**为什么玩家第一次点击画面之前调用 `sfx.play()` 没有声音？**
浏览器在收到用户交互手势前会将 Web Audio 保持在暂停状态。请在 `pointerdown` 或 `keydown` 事件里调用一次 `sfx.unlock()`；解锁前的播放会安静跳过，不会抛出错误。

**`describe()` 文字生成音效会调用 AI 或消耗积分吗？**
不会。`describe()` 是纯本地的确定性语义与声学参数映射，在内存里即时算完，不联网也不扣任何积分。

**与 `official/adaptive-music` 共用 `AudioContext` 时，调用 `sfx.destroy()` 会把背景音乐关掉吗？**
不会。只要 `audioContext` 是从外部传进 `createSfxSynth` 的，`sfx.destroy()` 就只会断开自己的合成节点，不会关闭共用的 `AudioContext`。

**连续踏步、打字或连击时，怎么避免声音听起来像机关枪或破音？**
调用 `sfx.play()` 时传入 `{ vary: 0.08 }` 到 `{ vary: 0.15 }` 加入微幅音高与音色变化；内置的 `cooldownMs: 30` 与 `maxVoices: 8` 也会自动防止同帧重叠破音。

**要怎么在本地一次试听全部 32 组预设音效？**
在本地对组件仓库根目录启动静态服务器后，用浏览器打开 `components/sfx-synth/demo/audition.html`，就能点播全部预设并测试 `vary` 与 `describe()`。
