# 音效合成器

用程序生成音效，不需要音频文件。内置 32 种，从点击、金币到爆炸；也可以用文字描述，例如“湿润史莱姆被木棒打到”，它会选出最接近的内置音效，再按材质和形容词调整。

它只做短音效，没有背景音乐，也不能播放你自己的音频文件。

**什么时候用**：按钮、打击、得分这类短音效。需要音乐、人声或录好的声音时，请用自己的音频文件。

![用 sfx-synth 制作的音效试听页，每个按钮是一种音效](media/cover.webp)

*用 sfx-synth 制作的音效试听页，每个按钮是一种音效*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/sfx-synth --dir my-game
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
hearthroom component add community/sfx-synth --dir my-game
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
  const { createSfxSynth, describe } = await use('sfx-synth');
  const sfx = createSfxSynth();

  const sounds = {
    '金币': 'coin',
    '开门': 'door',
    '打史莱姆': describe('湿润史莱姆被木棒打到'),
  };

  sdk.stage.open('full');
  for (const [label, sound] of Object.entries(sounds)) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = 'min-height:44px;margin:8px';
    button.onclick = async () => {
      await sfx.unlock();
      sfx.play(sound);
    };
    sdk.stage.el().append(button);
  }
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。浏览器规定要等玩家点过画面才能出声，所以在点击里先 `await sfx.unlock()`，再播放。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：三个按钮，按下去各播一种音效。第三个的声音是用文字描述生成的。

## API

### `createSfxSynth(options)`

所有选项都可以不填。

| 选项 | 默认 | 说明 |
|---|---|---|
| `volume` | `0.8` | 音量，0 到 1。 |
| `muted` | `false` | 一开始要不要静音。 |
| `maxVoices` | `8` | 同时最多几个声音，1 到 32。超过时最旧的会淡出。 |
| `audioContext`、`destination` | 自己创建 | 想接到自己的音频系统时才需要。只给 `audioContext` 也可以；给 `destination` 时，要一起给它所属的 `audioContext`。 |

| 成员 | 说明 |
|---|---|
| `await unlock()` | 让浏览器允许出声，要在玩家点击时调用。 |
| `play(sound, { volume, pitch, pan, vary, cooldownMs })` | 播放。`sound` 是名称或音色。`pitch` 是音高倍率，`pan` 是左右位置（-1 到 1），`vary` 让每次略有不同（0 到 0.3），`cooldownMs` 避免同一个声音连续重叠。 |
| `define(name, sound)` | 登记自己的音色，之后用名称播放。 |
| `setVolume(value)`、`setMuted(on)` | 调整音量、静音。 |
| `volume`、`muted`、`activeVoices` | 当前的音量、是否静音、正在播几个。 |
| `destroy()` | 停用。 |

### 生成音色

这三个函数返回音色，交给 `play()` 或 `define()`：

| 函数 | 说明 |
|---|---|
| `describe(text, seed?)` | 用文字描述，支持中文和英文。同样的文字每次结果相同，加上 `seed` 得到其他变化。 |
| `preset(name, seed?)` | 取出内置音色，加上 `seed` 得到小变化。 |
| `mutate(sound, amount?, seed?)` | 微调一个音色，`amount` 是 0 到 1，默认 0.15。 |

### 内置音效

名称也可以从 `PRESET_NAMES` 查到。

| 种类 | 名称 |
|---|---|
| 界面 | `click`、`hover`、`confirm`、`cancel`、`error`、`alert`、`typewriter` |
| 战斗 | `hit`、`crit`、`hurt`、`slash`、`laser`、`explosion`、`shield`、`whoosh` |
| 奖励与结局 | `coin`、`pickup`、`powerup`、`heal`、`unlock`、`levelUp`、`victory`、`gameover` |
| 动作与物品 | `jump`、`step`、`splash`、`magic`、`door`、`cardFlip`、`diceRoll`、`stamp`、`gavel` |

## 错误处理

| 消息或情况 | 原因与处理 |
|---|---|
| `Unknown sound: …`、`Unknown preset: …` | 名称写错，或还没用 `define()` 登记。 |
| `Invalid sound target` | `play()` 收到的不是名称，也不是音色。 |
| `Bad name`、`Bad patch`、`Bad layer` | `define()` 的名称是空白，或音色格式不对。 |
| 没有声音 | 还没 `unlock()`、已经静音、音量是 0，或浏览器不支持。这种情况不会报错。 |

## 限制与常见问题

**第一次按没有声音？**
`unlock()` 需要一点时间，请先 `await` 它，再调用 `play()`。

**`describe` 会调用 AI 吗？**
不会，它在玩家的设备上比对关键词，不花积分。没有对到任何关键词时，也会给一个声音，但跟描述无关。

**可以停掉正在播的声音吗？**
不能单独停一个，`setMuted(true)` 可以全部静音。声音都很短，会自己结束。

**怎么跟游戏事件接在一起？**
用 `game-core` 时，在 `game.on('state:change', …)` 里按事件名称调用 `play()`。想连画面效果一起播，把它传给 `community/game-juice`。
