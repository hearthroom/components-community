# 触控与键鼠输入

这个组件（`community/virtual-input`）用同一份动作表同时处理手机触控和电脑键鼠输入。你声明游戏有哪些动作（移动摇杆、主副动作键、滑动、指针位置），组件会按设备自动在手机显示虚拟摇杆和动作键、在电脑显示可收起的键位提示卡，并附带完整的控制设置界面（切换方案、浮动 / 固定摇杆、左右手对调、自定义改键和冲突交换）。

所有界面文字都内置繁体中文、简体中文、英文、日文、韩文五种语言，配色自动跟随对话页主题。

**什么时候用**：适合同时在手机和电脑游玩、需要摇杆、动作键或键盘快捷键的动作、即时或桌游卡。如果游戏完全只靠按钮点击（没有摇杆也没有键盘快捷键），就不需要装。

![使用 community/virtual-input 呈现的虚拟摇杆与触控动作键](media/preview.webp)

*使用 `community/virtual-input` 呈现的虚拟摇杆与触控动作键*

## 安装

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

这个组件不依赖 `official/game-core`。跑完第二行后，在素材清单里给 `dist/index.mjs` 起个短键名（例如 `virtual-input`）。

## 最小示例

```js
const { createVirtualInput } = await import(url('virtual-input'));

const input = createVirtualInput({
  container: document.querySelector('#stage'),
  storageKey: 'my-game-controls',
  sdk,
  actions: {
    move: {
      type: 'axis2d', label: '移动', touch: 'joystick',
      keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
      altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    },
    fire: { type: 'button', label: '开火', touch: { kind: 'button', slot: 'primary' }, keys: ['Space'] },
  },
});

// 在游戏循环里读取：
const { x, y } = input.axis('move');
if (input.pressed('fire')) shoot();

// 打开控制设置（通常挂在顶栏设置按钮）：
settingsButton.onclick = () => input.openSettings();
// 离开时清理：input.destroy();
```

## API

### `createVirtualInput(options)`

创建输入层、挂载触控控制和键位提示卡并返回控制对象。缺少 `container` 或 `storageKey` 会抛出 `TypeError`。

| 参数 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `container` | 是 | — | 游戏画面容器元素，触控层、提示卡和设置层都会挂在里面 |
| `storageKey` | 是 | — | 保存玩家改键和摇杆偏好的键名 |
| `actions` | 是 | — | 动作定义表，支持 `axis2d`（`keys` 每方向放单个键码字符串，第二键放 `altKeys`）、`button`（`keys` 为数组，可加 `mouse: 'left' \| 'right'` 和 `hint: { group?, hidden? }`）、`swipe4`、`pointer2d` |
| `touchLayout` | 否 | `{}` | 触控布局配置：`joystickMode`（`'floating' \| 'fixed'`）、`handedness`（`'left-stick' \| 'right-stick'`）、`radiusPx`（默认 `52`）、`deadzone`（默认 `0.14`）、`safeBottomPx` |
| `showKeyHints` | 否 | `true` | 电脑方案下是否显示右下角键位提示卡 |
| `sdk` | 否 | `null` | 选填，用来读取玩家语系 |
| `locale`、`copy` | 否 | 自动检测 | 指定语系或覆盖 `VIRTUAL_INPUT_TEXT` 里的任意字符串 |
| `storage` | 否 | `localStorage` | 自定义 `{ get(key), set(key, value) }` 存储接口 |

### 返回对象与其他导出

| 成员 | 说明 |
|---|---|
| `scheme` | 当前生效的输入方案（`'touch'` 或 `'kbm'`） |
| `axis(name)` | 读取二维轴动作当前数值 `{ x, y }` |
| `pressed(name)` | 读取按钮动作当前是否按下 |
| `pointer(name)` | 读取指针动作的 `{ x, y, nx, ny, down }` |
| `on(event, cb)` | 监听 `'action'`、`'axis'`、`'swipe'`、`'scheme:change'`、`'bindings:change'`、`'settings'`，返回取消函数 |
| `openSettings()`、`closeSettings()` | 打开或关闭控制设置层（开着时游戏输入会暂停） |
| `resetBindings()` | 恢复全部默认按键 |
| `setEnabled(on)` | 启用或暂停全部输入 |
| `showMonitor(on)`、`subscribeDebug(cb)` | 显示单行调试监看条或订阅实时输入快照 |
| `destroy()` | 移除监听和所有 DOM 元素 |
| `createInputCore`、`keyLabel`、`shapeStick`、`isTextTarget`、`VIRTUAL_INPUT_TEXT`、`inputLocale` | 无界面核心和辅助工具 |

## 常见问题

**为什么在 AZERTY 或其他非 QWERTY 键盘上，键帽显示的是 W / A / S / D？**
按键绑定以实体键位（`KeyboardEvent.code`）为准，键帽显示名称固定采用 QWERTY 对应，让不同语系键盘的相对位置保持一致。

**支持游戏手柄（Gamepad）或鼠标指针锁定（Pointer Lock）吗？**
不支持。游戏环境不开放这两项浏览器 API，本组件只处理触控、键盘和普通鼠标输入。

**玩家正在输入框打字时，单键快捷键会误触吗？**
不会。当焦点落在文本输入框时，单键动作会自动暂停，键位胶囊会提示暂停原因，离开输入框后自动恢复。

**如果卡片只用键鼠快捷键、没有触控摇杆和按钮会怎样？**
只要 `actions` 里没有声明 `touch` 字段，触控层一个像素都不会画出来。

**固定摇杆或右手对调后，左下角的按钮会被平台的状态胶囊挡到吗？**
不会。当固定摇杆或右手对调把控件放在左下角时，组件会自动把底距抬高到 144px 以上，避开左下角区域。
