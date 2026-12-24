# 打击感效果

让打击、捡东西、过关更有感觉：画面震动、命中瞬间停一下、闪光、飘出数字、按钮弹一下。给一个名称，例如 `crit`，就会一次播出整组效果。

它不发出声音，也不画粒子；要一起播，把 `community/sfx-synth` 和 `community/particle-fx` 传进来。

**什么时候用**：有打击、得分或升级的游戏，网页、Phaser 和 Three.js 都能用。只有文字的卡片不需要它。

![用 game-juice 播出暴击效果：闪光、飘字与放大](media/cover.webp)

*用 game-juice 播出暴击效果：闪光、飘字与放大*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-juice --dir my-game
hearthroom media manifest my-game
```

接着设置三个文件。每张卡片只要做一次，之后再装别的组件不用重做。

1. `rules.json`：没有这个文件，就用最小示例里的整份内容；已经有的话，把 `game-launch` 那条加进 `rules`，并把 `pageMode` 设为 `sandbox`。原来是 `classic` 的话，改完要再看一遍原有的样式。
2. `welcome.md`：加一行 `⟦hearthroom-game-launch⟧`，玩家看不到它。有备选开场白时，每一条都要加。
3. `assets/game/main.mjs`：放你的代码，写法照最小示例。示例里还有 `contexts/` 的文件或 `card.json` 的工具时，也要一起放进来。

三个文件放好后，更新素材清单再打开预览。之后 `assets/` 里的文件有增减或修改，也要重做这一步：

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

出现 `Cannot read properties of undefined (reading 'url')`，就是素材清单还没更新。开场白露出 `⟦hearthroom-game-launch⟧` 时，先看 `rules.json` 有没有 `game-launch` 那条，再更新素材清单。检查现有的卡片用 `hearthroom card check`；`game check` 只适用于 `game init` 建的卡。

还没有 `hearthroom` 命令的话，见[安装说明](https://cli.hearthroom.club/zh-Hans/)。

## 最小示例

照下面四步，从空文件夹做到在本机预览里跑起来，过程不花积分。

**1. 新建一张卡，并安装组件。**

```sh
hearthroom game init my-game --engine dom --language zh-Hans
hearthroom component add community/game-juice --dir my-game
```

**2. 把 `my-game/rules.json` 整份换成下面的内容。** 这条规则负责启动你的程序，只要设置一次。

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

**3. 新建 `my-game/assets/game/main.mjs`，粘贴这段代码。**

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

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。`autoLoop: true` 让它自己播放动画。已经有游戏循环时，拿掉它，改成每一帧调用 `juice.step(毫秒)`。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：深色区块中央有一个大按钮。按下去，画面震一下，按钮闪光并放大，上方飘出“-42”。

## API

### `createJuice(options)`

所有选项都可以不填。

| 选项 | 默认 | 说明 |
|---|---|---|
| `container` | 无 | 飘字放在这个元素里，它要有宽高。没给就没有飘字。 |
| `shakeTarget` | 无 | 要震动的元素。 |
| `autoLoop` | `false` | 自己播放动画。`false` 时一定要每帧调用 `step()`，不然效果会停在画面上。 |
| `sfx`、`particles` | 无 | `sfx-synth` 和 `particle-fx` 创建的对象。 |
| `reducedMotion` | `'auto'` | 玩家开了减少动态时，不震动也不停顿，其他效果变轻。 |
| `maxShakePx`、`maxShakeDeg`、`shakeDecay` | `14`、`2.5`、`2.6` | 震动的最大距离、角度，以及停下来的速度。 |
| `maxHitstopMs`、`maxFloatingTexts` | `250`、`40` | 停顿最长时间、同时最多几个飘字。 |
| `onCue(cue)` | 无 | 每次播放时通知，收到 `{ preset, sfx, particle, … }`。 |

| 成员 | 说明 |
|---|---|
| `cue(name, options?)` | 播一整组效果，见下。 |
| `impact(options)` | 自己指定每一项的强度。 |
| `shake(强度)`、`hitstop(毫秒)`、`setTimeScale(倍率, 毫秒?)` | 震动（0 到 1）、停顿、放慢或加快。 |
| `flash(元素, { color, durationMs, opacity })`、`punch(元素, { scale, durationMs })` | 闪光、弹一下。也可以传函数，自己应用到游戏对象上。 |
| `floatingText({ text, x, y, preset })` | 飘字。样式有 `damage`、`crit`、`heal`、`coin`、`combo`、`info`。 |
| `tween({ from, to, durationMs, ease, onUpdate, onDone })` | 数值慢慢变化。 |
| `step(毫秒)` | 推进一帧，返回画面动画该前进的时间，停顿时是 0。 |
| `shakeOffset()`、`applyShake(元素?)` | 当前的震动位移、应用到元素。 |
| `setSfx`、`setParticles`、`setReducedMotion`、`clear()`、`destroy()` | 更换设置、清掉效果、移除。 |

### `cue()` 需要什么

| 想看到的效果 | 要传的东西 |
|---|---|
| 震动 | 创建时的 `shakeTarget` |
| 闪光 | `flashTarget` |
| 放大 | `punchTarget` |
| 飘字 | `text`、`x`、`y`，以及创建时的 `container` |
| 粒子 | `x`、`y`，以及创建时的 `particles` |
| 音效 | 创建时的 `sfx` |

内置名称：`hit`、`crit`、`hurt`、`slash`、`explode`、`pickup`、`comboUp`、`powerup`、`heal`、`levelUp`、`victory`、`gameover`、`stamp`、`click`、`reject`。其中 `heal` 和 `click` 不会震动。

另外导出 `JUICE_PRESETS`、`JUICE_PRESET_NAMES`、`FLOATING_TEXT_PRESETS`、`EASINGS`、`JUICE_CSS_VARS`。

## 错误处理

| 情况 | 原因与处理 |
|---|---|
| `Unknown game-juice preset: …` | `cue()` 的名称写错。可用的名称在 `JUICE_PRESET_NAMES`。 |
| 飘字停住不动，按钮一直放大 | 没有开 `autoLoop`，也没有每帧调用 `step()`。 |
| 没有某个效果 | 少传了上表的东西。这种情况不会报错。 |

## 限制与常见问题

**命中时想让画面定格？**
用 `step()` 返回的时间推进画面动画。停顿时它返回 0，画面就会定格。游戏规则不要用这个时间，否则 `game-core` 重播的结果会不一样。

**可以停久一点吗？**
一次最多 250 毫秒，一秒内加起来约 360 毫秒，再久看起来就像卡死。

**在 Phaser 或 Three.js 里怎么用？**
`flash` 和 `punch` 可以传函数，收到数值后应用到对象上；震动用 `shakeOffset()` 读出来，加到镜头位置。

**离开时要做什么？**
调用 `destroy()`。传进来的 `sfx` 和 `particles` 要另外处理。
