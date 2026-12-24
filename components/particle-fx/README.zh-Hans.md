# 2D 粒子特效

在画面上播放粒子：爆炸、彩带、金币、火花，或一直飘落的雪。图形都是程序画的，不需要准备图片。

它画在一层透明的画布上，不会挡住点击。它只有 2D，不能让粒子出现在 3D 物体后面。

**什么时候用**：过关庆祝、打击、捡到宝物，或想要下雪这类气氛。要连震动和飘字一起播，搭配 `community/game-juice`。

![用 particle-fx 同时播放彩带、连击、金币与下雪](media/cover.webp)

*用 particle-fx 同时播放彩带、连击、金币与下雪*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/particle-fx --dir my-game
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
hearthroom component add community/particle-fx --dir my-game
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
  const { createParticleFx } = await use('particle-fx');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div style="height:60vh;background:#141a2c"></div>';
  const field = root.firstChild;

  const fx = createParticleFx({ container: field });
  fx.ambient('snow');
  field.onclick = (event) => {
    const box = field.getBoundingClientRect();
    fx.burst('confetti', event.clientX - box.left, event.clientY - box.top);
  };
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：深色区块里一直下雪。点任何地方，会从那一点喷出彩带。

## API

### `createParticleFx(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `container` | 必填 | 粒子画在这个元素上，它要有宽高。 |
| `maxParticles` | `360` | 同时最多几个，16 到 1200。 |
| `dprCap` | `2` | 画布分辨率上限，手机卡顿时设 1。 |
| `reducedMotion` | `'auto'` | 玩家开了减少动态时，数量变少、速度变慢。 |
| `autoLoop` | `true` | 自己播放动画。设 `false` 就要每帧调用 `step()`。 |
| `sfx` | 无 | `community/sfx-synth` 创建的对象，喷发时一起播音效。 |

| 成员 | 说明 |
|---|---|
| `burst(name, x?, y?, options?)` | 喷一次。位置是容器左上角算起的像素，不填就在正中央。 |
| `ambient(name, { rate, colors, scale, speed })` | 持续飘落，返回 `{ stop() }`。`rate` 是每秒几个。 |
| `step(毫秒)` | 推进一帧。 |
| `pause()`、`resume()` | 暂停、继续。暂停时 `step()` 也不会动。 |
| `clear()` | 清掉画面上的粒子。持续飘落的要另外调用 `stop()`。 |
| `resize()`、`setSfx()`、`setReducedMotion()` | 重新量尺寸、更换设置。 |
| `activeCount`、`maxParticles`、`reducedMotion` | 当前数量、上限、是否减少动态。 |
| `destroy()` | 移除。 |

一次喷发：`spark`、`explosion`、`confetti`、`coinShower`、`comboBurst`、`smoke`、`hitRing`、`dust`、`heal`、`slash`、`hearts`、`snow`、`embers`、`trail`。

持续飘落：`snow`、`embers`、`dust`、`bubbles`。

`burst` 的选项：

| 选项 | 说明 |
|---|---|
| `count` | 几个。 |
| `scale` | 大小倍率，0.25 到 4。 |
| `speed` | 最快速度，单位是每秒像素，例如 `400`。不是倍率。 |
| `angleDeg`、`spreadDeg` | 方向与散开角度，0 是向右，-90 是向上。 |
| `gravity`、`drag`、`lifeMs` | 重力、减速、存在多久。 |
| `colors`、`shape`、`glyph` | 颜色、形状、要喷的文字。形状是 `'glyph'` 时才会用 `glyph`。 |
| `sfx` | `false` 不播音效，或指定另一个音效名称。 |

另外导出 `PARTICLE_PRESETS`、`PARTICLE_PRESET_NAMES`、`AMBIENT_PRESETS`、`AMBIENT_PRESET_NAMES`、`PARTICLE_SHAPES`、`PARTICLE_SFX_MAP`。

## 错误处理

| 消息或情况 | 原因与处理 |
|---|---|
| `createParticleFx requires a container element` | 容器不存在，先确认它已经在页面上。 |
| `Unknown particle-fx preset: …` | `burst()` 的名称写错。 |
| `Unknown ambient preset: …` | `ambient()` 的名称写错。 |
| 什么都没出现 | 容器没有宽高，或已经调用 `destroy()`。这种情况不会报错。 |

## 限制与常见问题

**喷出来几乎不动？**
`speed` 是每秒几像素，写 `1.5` 会几乎停在原地。想快一点就给 `400` 以上。

**浅色背景看不清楚？**
内置颜色偏浅，用 `colors` 换成深一点的颜色。

**怎么换斩击的方向？**
`slash` 默认朝右上，用 `angleDeg` 改。

**粒子太多会怎样？**
超过上限时，新的会替换最快消失的那个。

**跟 `game-juice` 一起用要注意什么？**
想让粒子跟着停顿，把 `autoLoop` 设成 `false`，每帧调用 `fx.step(juice.step(毫秒))`。
