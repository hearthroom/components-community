# 游戏顶栏与组件抽屉

这个组件（`community/game-hud-kit`）为全屏游戏卡提供自己的顶栏：返回键、游戏标题、可选的操作设置与音效按钮，以及一个“组件”按钮。点开后会打开抽屉，列出这张卡用到的官方组件；每一行都有一键复制的安装命令和组件页链接，玩家如果也是作者，就能把刚玩到的功能直接拿去用。另外还提供回合状态栏的位置、场上单行引导条和短暂的阶段横幅。

所有界面文字内置繁体中文、简体中文、英文、日文、韩文五种语言，配色跟随对话页主题，深浅色都适用。

**什么时候用**：适合全屏游戏卡，尤其是值得把组件介绍给其他作者的示范卡和模板卡。如果卡片已经自己画了顶栏，或者只在对话里运行、不打开全屏画面，就不需要装。

![使用 community/game-hud-kit 呈现的全屏游戏顶栏与组件抽屉](media/preview.webp)

*使用 `community/game-hud-kit` 呈现的全屏游戏顶栏与组件抽屉*

## 安装

```sh
hearthroom component add community/game-hud-kit --dir my-game
hearthroom media manifest my-game
```

需要 `community/game-barrier`（顶栏的返回键就是它的关闭键）。运行完第二行后，在素材清单里给 `dist/index.mjs` 起一个短键名（例如 `game-hud-kit`）。

## 最小示例

```js
const { createGameHud } = await import(url('game-hud-kit'));

const hud = createGameHud({
  container: root,          // 卡片在舞台内的根元素
  barrier,                  // 来自 community/game-barrier
  sdk,
  field: playArea,          // 引导条和横幅叠在这个元素上
  title: '星港操纵场',
  components: [
    { id: 'community/virtual-input', name: '虚拟输入', role: '一套动作表同时驱动摇杆、冲刺键和改键。' },
    { id: 'official/game-core', name: '游戏核心', role: '记录输入，局末重播轨迹。' },
  ],
  settingsAction: { onClick: () => input.openSettings() },
  audio: { muted: false, onToggle: (muted) => adapter.setMuted(muted) },
});

hud.showTip('按 WASD 移动飞船，吃掉前方核心', { autoHideMs: 0 });
// 玩家第一次操作时：
hud.playerActed();
// 抽屉打开时暂停游戏循环：
if (hud.drawerOpen) return;
```

## API

### `createGameHud(options)`

在 `container` 顶部插入顶栏和状态栏位置，返回控制对象。缺少 `container` 时抛出 `TypeError`。

| 参数 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `container` | 是 | — | 卡片根元素；顶栏和 `statusSlot` 放在最上方，抽屉覆盖整个元素 |
| `title` | 否 | `''` | 顶栏显示的游戏标题 |
| `components` | 否 | `[]` | `[{ id, name, role, installCmd? }]`：目录 ID，加上玩家语言的名称和一句话说明它在这张卡负责什么 |
| `barrier` | 否 | — | `community/game-barrier` 的控制对象；它的关闭键会成为顶栏的返回键 |
| `field` | 否 | `container` | 游戏场地元素；引导条和横幅叠在它上面 |
| `settingsAction` | 否 | — | `{ onClick, label? }`：显示 ⚙ 按钮，通常用来打开操作设置 |
| `audio` | 否 | — | `{ muted, onToggle(muted) }`：显示音效按钮 |
| `drawerToggle` | 否 | — | `{ label, checked, onChange(on) }`：抽屉最上方的一个开关 |
| `header` | 否 | `true` | `false` 不绘制顶栏；自己放 `barrier.closeButton()` 和调用 `openComponentsDrawer()` 的按钮 |
| `buttons` | 否 | `{}` | `{ settings?, sound?, components? }`：设 `false` 隐藏该按钮（返回键不能隐藏） |
| `icons` | 否 | `{}` | `{ settings?, sound?, muted?, components? }`：SVG 字符串或元素，替换内置图标 |
| `sdk`、`locale`、`copy` | 否 | 自动检测 | 语言来源、指定语言，或覆盖 `HUD_TEXT` 里的任意字符串 |
| `hostname` | 否 | `location.hostname` | 组件页和指南链接使用的网站 |

### 返回对象与其他导出

| 成员 | 说明 |
|---|---|
| `statusSlot` | 顶栏下方的空元素，放回合状态栏（`community/game-turn-ux`） |
| `setTitle(text)`、`setPhase(text)` | 修改标题，或在标题后显示简短的阶段名 |
| `setMuted(on)` | 更新音效按钮，不触发 `onToggle` |
| `showTip(text, { autoHideMs?, dismissOnAction?, inline?, host? })` | 在场上显示一条引导（默认 5 秒，`0` 表示不自动收起）；`inline` 改放在 `host` 最上方 |
| `hideTip()`、`playerActed()` | 收起引导；`playerActed` 会收起，除非显示时带了 `dismissOnAction: false` |
| `showBanner(text, subtitle?, ms?)` | 居中的阶段横幅，显示 `ms` 毫秒（默认 1200）；减少动态时改为静态淡出 |
| `openComponentsDrawer()`、`closeComponentsDrawer()`、`drawerOpen` | 打开或关闭抽屉，或查询抽屉是否盖住游戏 |
| `destroy()` | 移除它添加的所有元素和监听 |
| `HUD_CSS_VARS`、`headerButtons`、`iconSource`、`HUD_BUTTONS` | 主题变量名称，以及 `buttons`、`icons` 背后的工具 |
| `siteOf`、`componentUrl`、`guideUrl`、`drawerItems`、`installCommand`、`copyText`、`HUD_TEXT`、`hudLocale` | 抽屉使用的链接生成器和工具 |

### 自定义外观与按钮

用 CSS 自定义属性修改组件的外观。变量按页面层叠读取，所以卡片可以在自己的深浅色选择器下各设一组值。

```css
/* Set on the card root or any ancestor; anything left unset follows the chat theme. */
.my-game {
  --hr-hud-bg: #10192b;        /* header background */
  --hr-hud-fg: #f4f1e8;        /* header text and icons */
  --hr-hud-muted: #9aa6bd;     /* phase text, muted sound button */
  --hr-hud-border: #2b3954;    /* header line and button borders */
  --hr-hud-surface: #18233a;   /* header buttons */
  --hr-hud-accent: #ffb547;    /* focus rings, drawer links and switch */
  --hr-hud-font: "Noto Sans TC", system-ui, sans-serif;
  --hr-hud-radius: 8px;        /* header buttons */
  --hr-hud-height: 48px;       /* keep 44px or more for touch */
}
```

用 `buttons` 关掉任意右侧按钮，或用 `icons` 替换图标（`settings`、`sound`、`muted`、`components`）。返回键属于 `community/game-barrier`，只要顶栏显示就一定保留。设 `header: false` 时不绘制顶栏，状态栏位置、引导条、横幅和抽屉照常可用。

```js
createGameHud({
  container: root, barrier, sdk, title, components,
  audio: { muted: false, onToggle },
  buttons: { sound: false },                       // hide one right-hand button
  icons: { components: '<svg viewBox="0 0 18 18">…</svg>' },  // SVG markup or an element
});

// No header at all: place your own entry points.
const hud = createGameHud({ container: root, sdk, components, header: false });
myBar.append(barrier.closeButton());
myMenuItem.onclick = () => hud.openComponentsDrawer();
```

## 常见问题

**顶栏为什么没有模型、点数或录制按钮？**
卡片上方的宿主控制栏已经显示这些信息。顶栏再放一份，玩家会看到两个可能不一致的地方。

**组件链接会打开到哪里？**
打开卡片当前所在网站的组件页，并按玩家语言切换。在本地预览时改为打开公开网站。

**剪贴板被拦截时会怎样？**
该行会改为显示只读输入框，里面是已选中的安装命令，玩家可以手动复制。

**抽屉打开时，Esc 会传到游戏吗？**
不会。Esc 先关闭抽屉并在这里停住，输入层里绑定在 Esc 上的动作不会同时触发。同一目标上的监听按添加顺序执行，所以请先创建顶栏再创建输入组件，或在自己的 Esc 处理里先检查 `hud.drawerOpen`。
