# 游戏顶栏

全页游戏上方的一条顶栏：游戏名称、当前阶段、设置、音效，以及“组件”按钮，打开后列出这张卡用了哪些组件。另外可以显示操作提示和阶段横幅。

它不显示分数或血量，也不会播放声音；按下音效按钮时，它通知你的程序去静音。

**什么时候用**：想要统一顶栏的全页游戏。标题、暂停和结算画面用 `community/game-flow-shell`。

![用 game-hud-kit 显示的游戏顶栏与打开的组件列表](media/cover.webp)

*用 game-hud-kit 显示的游戏顶栏与打开的组件列表*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: '星港操纵场',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: '游戏顶栏', role: '这条顶栏与组件列表。' },
    ],
  });
  hud.setPhase('第 1 波');
  hud.showTip('按右上角的“组件”看看', { autoHideMs: 0 });
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：上方是顶栏，写着游戏名称和“第 1 波”，下面有一条提示。按“组件”打开列表，每一项都能复制安装指令。

## API

### `createGameHud(options)`

| 选项 | 默认 | 说明 |
|---|---|---|
| `container` | 必填 | 顶栏放在最上方，组件列表会盖满它，所以要有高度。 |
| `title` | 空白 | 游戏名称。 |
| `components` | `[]` | 组件列表：`{ id, name, role }`，由你填写。`id` 要写完整，例如 `community/game-hud-kit`。 |
| `barrier` | 无 | `community/game-barrier` 的 `createBarrier()` 创建的对象。给了才有返回键。 |
| `field` | 同 `container` | 提示和横幅显示在哪个元素里。 |
| `settingsAction` | 无 | `{ onClick, label }`，给了才有设置按钮。 |
| `audio` | 无 | `{ muted, onToggle(muted) }`，给了才有音效按钮。 |
| `drawerToggle` | 无 | 列表最上方的一个开关：`{ label, checked, onChange }`。 |
| `header`、`buttons` | 全部显示 | `header` 设成 `false` 隐藏整条；`buttons` 用 `{ sound: false }` 隐藏某一个按钮。 |
| `icons` | 内置 | 换图标，可以是 SVG 文字或元素。 |
| `sdk`、`locale`、`copy` | 玩家的语言 | 界面语言与文字。`sdk` 和 `locale` 都没给时是英文。 |

| 成员 | 说明 |
|---|---|
| `setTitle(text)`、`setPhase(text)` | 改名称、改阶段，空白就隐藏阶段。 |
| `setMuted(on)` | 更新音效按钮的样子。 |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | 显示提示，一次一条，最多两行。默认 5 秒收起，0 是不自动收。 |
| `hideTip()`、`playerActed()` | 收起提示。玩家有动作时调用 `playerActed()`，提示会自己收起来。 |
| `showBanner(text, subtitle?, ms?)` | 显示横幅，默认 1.2 秒。 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 打开、关闭列表，以及现在有没有打开。 |
| `statusSlot` | 顶栏下方的空位，可以放自己的状态栏，例如 `community/game-turn-ux`。 |
| `destroy()` | 移除。 |

另外导出 `installCommand(id)`、`componentUrl(id, options)`、`guideUrl(options)`、`drawerItems`、`copyText`、`siteOf`、`headerButtons`、`iconSource`、`hudLocale`，以及 `HUD_TEXT`、`HUD_BUTTONS`、`HUD_CSS_VARS`（可以改的颜色变量，例如 `--hr-hud-bg`）。

## 错误处理

| 消息或情况 | 原因与处理 |
|---|---|
| `createGameHud needs a container` | 容器不存在。 |
| `Component ids look like official/<name>` | 某个组件的 `id` 没有写 `official/` 或 `community/`。这个错误在按下“组件”时才会出现，请先自己按一次。 |
| `components must be an array` | `components` 不是数组。同样在按下“组件”时才会出现。 |
| 复制失败 | 不抛错，画面会改成可以选取的文字。 |

## 限制与常见问题

**为什么没有返回键？**
返回键由 `community/game-barrier` 提供。安装这个组件时会一起装好，创建后把它传给 `barrier`。

**列表会自动找出卡片装了哪些组件吗？**
不会，请自己填 `components`。

**列表打开时，游戏会停吗？**
不会。在游戏循环里检查 `hud.drawerOpen`。

**可以中途换语言吗？**
要先 `destroy()`，再用新的 `locale` 创建一次。
