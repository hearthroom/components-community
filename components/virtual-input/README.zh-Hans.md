# 触控摇杆与按键

触控、键鼠和手柄共用一套动作，玩家可以自行改键。

**什么时候用**：需要即时操作的游戏，例如移动、跳跃、射击。只有菜单和按钮的卡片不需要。

![同一个游戏：手机用摇杆和按钮，电脑显示键位提示](media/cover.webp)

*同一个游戏：手机用摇杆和按钮，电脑显示键位提示*

## 安装

要加进现有的卡片，先安装组件，它需要的其他组件会一起装好。

```sh
hearthroom component add community/virtual-input --dir my-game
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
hearthroom component add community/virtual-input --dir my-game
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
  const { createVirtualInput } = await use('virtual-input');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <div id="field" style="position:relative;height:100dvh;overflow:hidden;background:#1b2440">
      <button id="keys" style="position:absolute;top:12px;right:12px;min-height:44px">控制设置</button>
      <div id="ship" style="position:absolute;left:50%;top:40%;font-size:32px">▲</div>
    </div>`;
  const field = root.querySelector('#field');
  const ship = root.querySelector('#ship');

  const input = createVirtualInput({
    container: field,
    storageKey: 'my-game-controls',
    sdk,
    actions: {
      move: {
        type: 'axis2d', label: '移动', touch: 'joystick',
        keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
        altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
      },
      boost: { type: 'button', label: '加速', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
    },
  });
  root.querySelector('#keys').onclick = () => input.openSettings();

  let x = 0;
  let y = 0;
  let frame = 0;
  const step = () => {
    const speed = input.pressed('boost') ? 6 : 3;
    const move = input.axis('move');
    x += move.x * speed;
    y += move.y * speed;
    ship.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(step);
  };
  step();

  sdk.on('dispose', () => {
    cancelAnimationFrame(frame);
    input.destroy();
  });
}
```

`sdk` 是平台提供给每张卡片的接口。`use('代号')` 按素材清单加载已安装的组件，不用写版本号，所以更新组件时代码不必改。

**4. 更新素材清单，打开预览。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

打开终端里显示的网址就能看到画面，按 Ctrl-C 结束预览。

**会看到什么**：画面中间有一个三角形。手机上，用左下方的摇杆移动它，按住“加速”会变快；电脑上用 WASD 或方向键移动，按住空格键加速，角落有键位提示。按“控制设置”可以改键。

## API

### `createVirtualInput(options)`

| 选项 | 必填 | 说明 |
|---|---|---|
| `container` | 是 | 游戏画面的元素，摇杆和按钮会放在里面。要设 `position: relative`。 |
| `storageKey` | 是 | 保存玩家改键的名称，每个游戏用不同的。 |
| `actions` | 是 | 你的动作，见下表。 |
| `touchLayout` | 否 | 触屏布局：`joystickMode`（`floating` 跟着手指、`fixed` 固定）、`handedness`（`left-stick`、`right-stick`）、`radiusPx`（52）、`deadzone`（0.14）、`safeBottomPx`（16）。`dragStick` 可以做到轻点选取、拖动才移动，见最后一节。 |
| `gamepad` | 否 | 启用手柄，字段见下表。 |
| `showKeyHints` | 否 | 电脑上要不要显示键位提示，默认要。 |
| `autoOnly` | 否 | 始终跟随最近一次使用的输入，并隐藏模式切换，玩家仍可改键。默认关闭。 |
| `acceptKey` | 否 | 接收按键事件的函数。返回 `true` 就处理这个键，`false` 交还游戏或浏览器。松开按键时一定会解除按住状态。 |
| `sdk`、`locale`、`copy` | 否 | 界面语言与文字。给 `sdk` 就会用玩家的语言。 |
| `storage` | 否 | 自己的保存方式 `{ get, set }`，默认存在浏览器里。 |

### `gamepad` 的字段

| 字段 | 说明 |
|---|---|
| `axis` | 左摇杆和十字键要控制的 `axis2d` 动作名称。 |
| `buttons` | 每个动作用哪个按键，写成 `{ 动作: 按键 }`。按键填 `'accept'`、`'cancel'` 或标准编号 0–11，不能重复。 |
| `deadzone` | 摇杆要推多远才算数，0 以上、小于 1，默认 0.2。 |
| `back` | 玩家在输入框打字时，用来离开输入框的动作。不填就用手柄本身的返回键。 |
| `accept` | 函数。返回 `false` 就暂停读取手柄，例如自己的菜单盖住游戏时。 |

### 动作种类

每个动作都要有 `type` 和 `label`：

| `type` | 用途 | 设置 |
|---|---|---|
| `axis2d` | 移动 | `keys: { up, down, left, right }` 各填一个键码，第二组放 `altKeys`；`touch: 'joystick'`。 |
| `button` | 按一下或按住 | `keys` 是键码数组；`mouse: 'left'` 或 `'right'`；`touch: { kind: 'button', slot: 'primary' }`。 |
| `pointer2d` | 瞄准、点击位置 | 不用设按键。 |
| `swipe4` | 上下左右滑动 | 用 `on('swipe', …)` 接收。 |

键码是浏览器的 `KeyboardEvent.code`，例如 `KeyW`、`Space`、`ArrowUp`。

### 返回的对象

| 成员 | 说明 |
|---|---|
| `axis(name)` | 移动方向 `{ x, y }`，各在 -1 到 1 之间，往下是正。 |
| `pressed(name)` | 按钮是不是按着。 |
| `pointer(name)` | 指针位置 `{ x, y, nx, ny, down }`，`nx`、`ny` 是 0 到 1 的比例。 |
| `scheme` | `touch` / `kbm` / `gamepad` |
| `padHint(action)` | 返回按键名称和图标，未绑定时为 null。 |
| `bindings()` | 当前键盘鼠标按键设置的副本。收到 `bindings:change` 后要重新读取。 |
| `padBindings()` | 当前手柄按键设置的副本。 |
| `rebindPad(action, index)` | 交换这类手柄的按键。无效或固定的设置会返回 false。 |
| `customized()` | 键盘或手柄按键与默认设置不同时为 true。 |
| `on(event, fn)` | 监听 `action`、`axis`、`swipe`、`navigate`、`gamepad:change`、`scheme:change`、`bindings:change`、`settings`，返回取消函数。 |
| `openSettings()`、`closeSettings()` | 打开、关闭控制设置。打开时游戏收不到操作。 |
| `resetBindings()` | 恢复默认按键。 |
| `setEnabled(on)` | 暂停或恢复所有操作，例如播放剧情时。 |
| `showMonitor(on)`、`subscribeDebug(fn)` | 显示当前的输入值，调试用。 |
| `destroy()` | 移除所有元素和监听。 |

另外导出没有画面的 `createInputCore`，以及 `keyLabel`、`shapeStick`、`isTextTarget`、`inputLocale`、`VIRTUAL_INPUT_TEXT`。

## 错误处理

设置不对时，`createVirtualInput` 会抛出 `TypeError`：

| 消息 | 原因与处理 |
|---|---|
| `container must be an element` | 元素还没放进页面，或选择器写错。 |
| `storageKey is required` | 没有填 `storageKey`。 |
| `actions must name at least one action` | `actions` 是空的。 |
| `action "…" needs a type and a label` | 这个动作少了 `label`。 |
| `action "…" keys need up, down, left and right` | `axis2d` 的四个方向要写齐，不要的方向填 `null`。 |
| `action "…" keys must be a list of key codes` | `button` 的 `keys` 要是数组，例如 `['Space']`。 |

浏览器不能保存时不会出错，只是刷新后会回到默认按键。

## 限制与常见问题

**摇杆跑到画面外或位置不对？**
`container` 没有设 `position: relative`，或没有高度。

**每一帧都要读吗？**
移动和按住这类操作要，在游戏循环里读 `axis()` 和 `pressed()`。只要知道按了一下，用 `on('action', …)`。

**玩家在输入框打字时，角色会跟着动吗？**
不会，焦点在输入框时按键不算游戏操作。

**支持游戏手柄吗？**
支持。让游戏获得焦点，按一下手柄按键。浏览器提供标准布局时，可以使用 Xbox、PlayStation 和 Nintendo Switch Pro。其他标准手柄用位置图标。

左摇杆和十字键都能移动。确认与返回根据手柄使用 A／B 或 ×／○。自动模式会根据最近的操作切换提示。在控制设置中选动作，再按新按键即可交换。每种手柄单独保存设置。

浏览器禁止读取或没有标准布局时，仍可使用触控或键鼠。

```js
const input = createVirtualInput({
  container: field, storageKey: 'my-controls', autoOnly: true,
  actions: {
    move: { type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } },
    use: { type: 'button', label: 'Use', keys: ['Space'] },
    back: { type: 'button', label: 'Back', keys: ['Escape'] }
  },
  gamepad: { axis: 'move', buttons: { use: 'accept', back: 'cancel' }, back: 'back' }
})
input.on('gamepad:change', () => { field.title = input.padHint('use').label })
```

## 轻点选择，拖动才移动

设置 `touchLayout.dragStick` 后，手指拖动才会显示浮动摇杆，轻点仍由游戏处理。

| 字段 | 说明 |
|---|---|
| `region` | 可以开始拖动的范围：`'half'` 是摇杆那半边，`'all'` 是整个画面。默认 `'half'`。 |
| `thresholdPx` | 手指移动多远才算拖动，单位是 CSS 像素，默认 10。 |
| `accept` | `(start, event)`，达到距离时调用一次。返回 `true` 交给摇杆，`false` 留给游戏。不填就一律交给摇杆。 |

```js
const pad = createVirtualInput({
  container: field, storageKey: 'controls', autoOnly: true,
  actions: { move: { type: 'axis2d', label: 'Move', touch: 'joystick',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } } },
  touchLayout: { dragStick: { region: 'all', thresholdPx: 10,
    accept: (start, event) => start.target === field && event.isPrimary } },
  acceptKey: event => !event.isComposing && !event.ctrlKey && !event.metaKey,
})
const refresh = () => { field.title = pad.bindings().move.up.filter(Boolean).join(' / ') }
refresh()
pad.on('bindings:change', refresh)
```
